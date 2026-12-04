import test from "node:test";
import assert from "node:assert/strict";
import { loadUserscript } from "./load-userscript.mjs";

const { createPlayerController, createNetworkController } = loadUserscript({
  exports: ["createPlayerController", "createNetworkController"],
});

const host = "upos-sz-mirrorcosov.bilivideo.com";
const originalHost = "upos-sz-mirrorcos.bilivideo.com";
const url = `https://${originalHost}/upgcxcode/12/34/video.m4s?token=x`;
const audio = `https://${originalHost}/upgcxcode/12/34/audio.m4s?token=x`;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const bytes = () => { const body = new Uint8Array(1024); body.set([102, 116, 121, 112], 4); return body; };
const response = (status = 206) => new Response(bytes(), { status, headers: { "content-range": "bytes 0-1023/10000", "content-type": "video/mp4", "content-length": "1024" } });
function realm() {
  class XHR extends EventTarget {
    open(...args) { this.args = args; this.readyState = 1; return "open-return"; }
    setRequestHeader(...args) { (this.headers ||= []).push(args); return "header-return"; }
    send(...args) { this.sent = args; return "send-return"; }
    abort() { this.aborted = true; this.dispatchEvent(new Event("abort")); }
    getResponseHeader(name) { return this.responseHeaders?.[name.toLowerCase()] ?? null; }
  }
  const events = new EventTarget();
  return { XMLHttpRequest: XHR, addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events) };
}
function inner() {
  return {
    values: { StableBufferTime: 20, BufferTimeAtTopQuality: 20, BufferTimeAtTopQualityLongForm: 20 },
    getBufferLength() { return 4; },
    getBitrateInfoListFor() { return [{ height: 1080, bitrate: 5 }, { height: 1080, bitrate: 10 }]; },
    getQualityFor() { return this.quality ?? 0; }, setQualityFor(type, value) { this.quality = value; },
    setDefaultQualityFor() { throw new Error("must not call without getter"); },
    on() {}, off() {},
    ...Object.fromEntries(["StableBufferTime", "BufferTimeAtTopQuality", "BufferTimeAtTopQualityLongForm"].flatMap((name) => [
      [`get${name}`, function () { return this.values[name]; }], [`set${name}`, function (value) { this.values[name] = value; }],
    ])),
  };
}
const manifest = () => ({ video: [{ baseUrl: url, codecs: "avc1", backupUrl: [] }], audio: [{ baseUrl: audio, codecs: "mp4a" }] });
const enabled = (mode = "round-robin") => ({ cdnEnabled: true, cdnPool: [host], selectedCdns: [host], cdnMode: mode });

test("player preserves this/return/throw, captures after initialize, restores safely and deduplicates", async () => {
  const window = realm();
  let settings = { bufferEnabled: true, qualityEnabled: true };
  let changes = 0;
  const sources = [];
  const controller = createPlayerController({ window, getSettings: () => settings, onPlayerChange() { changes++; throw Error("consumer"); }, onManifest(source) { sources.push(source); } });
  class Player {
    initialize(source) { this.player ||= inner(); this.source = source; return 42; }
    on(value) { if (value === "throw") throw new Error("site"); return this; }
  }
  const original = Player.prototype.initialize;
  window.DashPlayer = Player;
  const player = new Player();
  const source = manifest();
  assert.equal(player.initialize(source), 42);
  assert.equal(controller.current, player);
  assert.equal(player.player.values.StableBufferTime, 250);
  assert.equal(player.player.quality, 1);
  assert.equal(player.on("normal"), player);
  assert.throws(() => player.on("throw"), /site/);
  await tick();
  player.initialize(source);
  assert.equal(changes, 1);
  assert.equal(sources.length, 1);
  assert.ok(controller.diagnostics.skipped.some((line) => line.includes("BufferToKeep")));
  settings = {};
  controller.updateSettings();
  assert.equal(player.player.values.StableBufferTime, 20);
  assert.equal(player.player.quality, 0);
  controller.destroy();
  assert.equal(Player.prototype.initialize, original);
});

test("player SPA restores old instance, preserves third-party wrappers and handles pagehide", () => {
  const window = realm();
  class Player { initialize() { this.player = inner(); return this; } on() {} }
  window.DashPlayer = Player;
  const controller = createPlayerController({ window, getSettings: () => ({ bufferEnabled: true }) });
  const first = new Player().initialize();
  const second = new Player().initialize();
  assert.equal(first.player.values.StableBufferTime, 20);
  assert.equal(second.player.values.StableBufferTime, 250);
  const thirdParty = function () {};
  Player.prototype.initialize = thirdParty;
  window.dispatchEvent(new Event("pagehide"));
  assert.equal(second.player.values.StableBufferTime, 20);
  assert.equal(Player.prototype.initialize, thirdParty);
  assert.equal(controller.current, null);
});

test("player leaves nonconfigurable global and methods intact", () => {
  const window = realm();
  class Player { initialize() {} }
  Object.defineProperty(Player.prototype, "initialize", { configurable: false });
  Object.defineProperty(window, "DashPlayer", { value: Player, configurable: false });
  const before = Object.getOwnPropertyDescriptor(window, "DashPlayer");
  const controller = createPlayerController({ window });
  controller.destroy();
  assert.deepEqual(Object.getOwnPropertyDescriptor(window, "DashPlayer"), before);
});

test("anonymous probes validate 206, cache, reject malicious hosts and leave probe evidence separate", async () => {
  const window = realm();
  let calls = 0;
  const network = createNetworkController({ window, getSettings: () => enabled(), fetch: async (target, options) => {
    calls++; assert.equal(new URL(target).hostname, host); assert.equal(options.credentials, "omit"); assert.equal(options.redirect, "error"); assert.equal(options.referrerPolicy, "strict-origin-when-cross-origin"); assert.equal(options.headers.Range, "bytes=0-1023"); return response();
  } });
  network.observeManifest(manifest());
  const xhr = new window.XMLHttpRequest();
  assert.equal(xhr.open("GET", url), "open-return");
  await tick();
  const [available, malicious] = await network.testCandidates([host, "bilivideo.com.evil.test"]);
  assert.equal(available.status, "available"); assert.equal(available.method, "range"); assert.equal(malicious.status, "unknown");
  assert.equal(calls, 1); assert.equal(network.diagnostics.evidenceArms, 0);
  assert.ok(!JSON.stringify(network.diagnostics).includes("token"));
  assert.equal(xhr.send(), "send-return");
  assert.equal(new URL(xhr.args[1]).hostname, host);
  network.destroy();
});

test("probe HTTP200 cancels at headers without reading and timeout becomes unknown", async () => {
  let reads = 0; let canceled = 0;
  const network = createNetworkController({ window: realm(), fetch: async () => ({ status: 200, headers: new Headers(), body: { getReader() { reads++; }, cancel() { canceled++; return Promise.resolve(); } } }) });
  network.observeMedia(url, { mediaType: "video", codec: "avc1" });
  assert.equal((await network.testCandidates([host]))[0].status, "failed");
  assert.equal(reads, 0); assert.equal(canceled, 1); network.destroy();
  const timeout = createNetworkController({ window: realm(), probeTimeout: 5, fetch: (target, { signal }) => new Promise((resolve, reject) => signal.addEventListener("abort", () => reject(Error("abort")))) });
  timeout.observeMedia(url, { mediaType: "video", codec: "avc1" });
  assert.match((await timeout.testCandidates([host]))[0].reason, /逾時/); timeout.destroy();
});

test("interleaved audio/video probes complete with concurrency <=2; manifest switch cancels late results", async () => {
  const window = realm(); let active = 0; let max = 0;
  const resolvers = [];
  const network = createNetworkController({ window, getSettings: () => enabled(), fetch: () => { active++; max = Math.max(max, active); return new Promise((resolve) => resolvers.push(() => { active--; resolve(response()); })); } });
  network.observeManifest(manifest());
  new window.XMLHttpRequest().open("GET", url);
  new window.XMLHttpRequest().open("GET", audio);
  assert.equal(resolvers.length, 2);
  resolvers.splice(0).forEach((resolve) => resolve()); await tick();
  assert.equal(network.diagnostics.cacheSize, 2); assert.equal(max, 2);
  network.observeManifest(manifest());
  assert.equal(network.diagnostics.cacheSize, 0);
  network.destroy();
});

for (const mode of ["round-robin", "smart"]) test(`XHR ${mode} feedback validates body; abort neutral; credentials and sync untouched`, async () => {
  const window = realm(); let settings = enabled(mode);
  const originalOpen = window.XMLHttpRequest.prototype.open;
  const network = createNetworkController({ window, getSettings: () => settings, fetch: async () => response() });
  network.observeManifest(manifest());
  new window.XMLHttpRequest().open("GET", url); await tick();
  for (const kind of ["auth", "cookie", "credentials", "sync", "user", "post", "evil"]) {
    const xhr = new window.XMLHttpRequest();
    xhr.open(kind === "post" ? "POST" : "GET", kind === "evil" ? "https://evil.test/upgcxcode/a.m4s" : url, kind !== "sync", kind === "user" ? "name" : undefined);
    if (kind === "auth") xhr.setRequestHeader("Authorization", "x");
    if (kind === "cookie") xhr.setRequestHeader("Cookie", "x");
    if (kind === "credentials") xhr.withCredentials = true;
    xhr.send(); assert.notEqual(new URL(xhr.args[1]).hostname, host);
  }
  const xhr = new window.XMLHttpRequest(); xhr.open("GET", url); xhr.responseType = "arraybuffer"; xhr.setRequestHeader("Range", "bytes=0-1023"); xhr.send();
  xhr.status = 206; xhr.response = bytes().buffer; xhr.responseHeaders = { "content-type": "video/mp4", "content-range": "bytes 0-1023/10000" }; xhr.dispatchEvent(new Event("load"));
  assert.equal(network.diagnostics.outcomes, 1);
  const abort = new window.XMLHttpRequest(); abort.open("GET", url); abort.send(); abort.abort(); assert.equal(network.diagnostics.outcomes, 1);
  const full = new window.XMLHttpRequest(); full.open("GET", url); full.setRequestHeader("Range", "bytes=0-1023"); full.send(); full.readyState = 2; full.status = 200; full.dispatchEvent(new Event("readystatechange"));
  assert.equal(full.aborted, true); assert.equal(network.diagnostics.outcomes, 2);
  settings = {}; network.updateSettings();
  const disabled = new window.XMLHttpRequest(); disabled.open("GET", url); disabled.send(); assert.equal(disabled.args[1], url);
  network.destroy(); assert.equal(window.XMLHttpRequest.prototype.open, originalOpen);
});

test("persisted pagehide preserves player and network; null manifest invalidates visible results", async () => {
  const window = realm();
  class Player { initialize() { this.player = inner(); } on() {} }
  window.DashPlayer = Player;
  const player = createPlayerController({ window });
  const instance = new Player(); instance.initialize();
  const results = [];
  const network = createNetworkController({ window, fetch: async () => response(), onProbeResults: (items) => results.push(...items) });
  network.observeMedia(url, { mediaType: "video", codec: "avc1" });
  await network.testCandidates([host]);
  const event = new Event("pagehide"); Object.defineProperty(event, "persisted", { value: true }); window.dispatchEvent(event);
  assert.equal(player.current, instance);
  assert.equal(network.diagnostics.cacheSize, 1);
  network.observeManifest(null);
  assert.equal(network.diagnostics.cacheSize, 0);
  assert.equal(results.at(-1).status, "unknown");
  assert.equal((await network.testCandidates([host]))[0].status, "unknown");
  network.destroy(); player.destroy();
});

for (const mode of ["round-robin", "smart"]) test(`original-host + alternate-host ${mode} choices advance and collect feedback without reopening original`, async () => {
  const window = realm();
  const settings = { ...enabled(mode), cdnPool: [originalHost, host], selectedCdns: [originalHost, host] };
  let time = 1000;
  // Seed only the test realm's uniform RNG; production Beta/Gamma sampling stays intact.
  let seed = 0x244249;
  const rng = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const { createNetworkController: seededController } = loadUserscript({
    exports: ["createNetworkController"], rng,
  });
  const network = seededController({ window, now: () => time, getSettings: () => settings, fetch: async () => response() });
  network.observeManifest(manifest());
  new window.XMLHttpRequest().open("GET", url);
  await tick();
  let originalTransfers = 0;
  let alternateTransfers = 0;
  const count = mode === "round-robin" ? 4 : 100;
  for (let index = 0; index < count; index++) {
    time += 1;
    const xhr = new window.XMLHttpRequest();
    xhr.open("GET", url);
    xhr.responseType = "arraybuffer";
    xhr.setRequestHeader("Range", "bytes=0-1023");
    await network.testCandidates([originalHost, host]);
    xhr.send();
    if (xhr.args[1] === url) originalTransfers++; else alternateTransfers++;
    xhr.status = 206;
    xhr.response = bytes().buffer;
    xhr.responseHeaders = { "content-type": "video/mp4", "content-range": "bytes 0-1023/10000" };
    xhr.dispatchEvent(new Event("load"));
  }
  assert.equal(network.diagnostics.outcomes, count, "same URL also records actual transfer feedback");
  assert.ok(originalTransfers > 0);
  assert.ok(alternateTransfers > 0);
  if (mode === "round-robin") assert.equal(originalTransfers, alternateTransfers);
  assert.equal(network.diagnostics.evidenceArms, 2);
  assert.equal(network.diagnostics.rewrites, alternateTransfers);
  network.destroy();
});

test("A deferred probe cannot refill B resource results and public resource keys contain no signed URL", async () => {
  const window = realm();
  const releases = [];
  let currentKey = null;
  const visible = [];
  const allResults = [];
  const network = createNetworkController({
    window,
    fetch: () => new Promise((resolve) => releases.push(resolve)),
    onResourceChange(key) { currentKey = key; visible.length = 0; },
    onProbeResults(items) {
      allResults.push(...items);
      visible.push(...items.filter((item) => item.resourceKey === currentKey));
    },
  });
  network.observeMedia(url, { mediaType: "video", codec: "avc1" });
  const keyA = currentKey;
  const pendingA = network.testCandidates([host]);
  network.observeMedia(audio, { mediaType: "audio", codec: "mp4a" });
  const keyB = currentKey;
  const pendingB = network.testCandidates([host]);
  assert.notEqual(keyA, keyB);
  assert.equal(releases.length, 2, "audio/video probes remain concurrent");
  releases[0](response());
  const resultA = await pendingA;
  assert.equal(resultA[0].resourceKey, keyA);
  assert.equal(visible.length, 0, "late A result not shown for B");
  releases[1](response());
  await pendingB;
  assert.equal(visible.length, 1);
  assert.equal(visible[0].resourceKey, keyB);
  assert.equal(network.diagnostics.cacheSize, 2);
  const cached = await network.testCandidates([host]);
  assert.ok(!JSON.stringify([...allResults, ...cached]).includes("token"));
  assert.ok(!JSON.stringify([...allResults, ...cached]).includes("https://"));
  network.destroy();
});

test("disable cancels probes, late callbacks cannot repopulate cache, third party XHR wrapper retained", async () => {
  const window = realm(); let settings = enabled(); let release;
  const network = createNetworkController({ window, getSettings: () => settings, fetch: () => new Promise((resolve) => { release = resolve; }) });
  network.observeMedia(url, { mediaType: "video", codec: "avc1" });
  const pending = network.testCandidates([host]);
  settings = {}; network.updateSettings(); release(response());
  assert.equal((await pending)[0].status, "unknown"); assert.equal(network.diagnostics.cacheSize, 0);
  const third = function () {}; window.XMLHttpRequest.prototype.open = third; network.destroy(); assert.equal(window.XMLHttpRequest.prototype.open, third);
});
