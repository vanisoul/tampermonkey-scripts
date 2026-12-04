import test from "node:test";
import nodeAssert from "node:assert/strict";
import { loadUserscript } from "./load-userscript.mjs";

// VM results have different realm prototypes; compare their cloned data values.
const assert = {
  ...nodeAssert,
  deepEqual(actual, expected) { nodeAssert.deepEqual(structuredClone(actual), structuredClone(expected)); },
};
const {
  SETTINGS_KEY, DEFAULT_SETTINGS, HALF_LIFE_MS, normalizeSettings, shouldHandleShortcut,
  rankQualities, isTrustedCdnHost, parseMediaUrl, resourceKey, buildCandidateUrl,
  validateRangeResponse, decayEvidence, recordOutcome, sampleBeta, selectCandidate, evidenceKey,
} = loadUserscript();

const host = "upos-sz-mirrorcos.bilivideo.com";
const host2 = "upos-sz-mirrorhw.bilivideo.com";
const url = `https://${host}/upgcxcode/12/34/567/video.m4s?deadline=123&sign=secret`;
const key = resourceKey(url, "video", "avc1");
const candidate = (id) => ({ id, url: buildCandidateUrl(url, id), verified: true, resourceKey: key });
function seeded(seed = 7) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
}

test("設定使用新 namespace，功能全關且候選未選", () => {
  assert.match(SETTINGS_KEY, /bilibili-native-enhancer:v1/);
  const defaults = normalizeSettings();
  for (const name of ["skipEnabled", "bufferEnabled", "qualityEnabled", "cdnEnabled"]) assert.equal(defaults[name], false);
  assert.equal(defaults.skipKey, "j");
  assert.equal(defaults.skipSeconds, 90);
  assert.equal(defaults.bufferKey, "v");
  assert.equal(defaults.bufferSeconds, 250);
  assert.deepEqual(defaults.qualityOrder, [1080, 720, 480, 360]);
  assert.deepEqual(defaults.selectedCdns, []);
  assert.deepEqual(defaults.cdnPool, []);
  defaults.qualityOrder.push(144);
  assert.equal(DEFAULT_SETTINGS.qualityOrder.length, 4);
});

test("非法 persisted 設定與舊名稱不能繞過驗證", () => {
  for (const invalid of [undefined, null, [], "bad", 4]) assert.deepEqual(normalizeSettings(invalid), normalizeSettings());
  for (const invalid of [-1, 0, Infinity, NaN, "90", 3601]) {
    assert.equal(normalizeSettings({ skipSeconds: invalid }).skipSeconds, 90);
    assert.equal(normalizeSettings({ bufferSeconds: invalid }).bufferSeconds, 250);
  }
  const settings = normalizeSettings({ version: 99, triggerKey: "k", OPTime: 1, skipEnabled: "true", skipKey: "Ctrl+j", qualityOrder: [NaN], cdnMode: "weighted", cdnPool: [host, host, "evil.test", "bilivideo.com.evil.test"], selectedCdns: [host2, host] });
  assert.equal(settings.version, 1);
  assert.equal(settings.skipKey, "j");
  assert.equal(settings.skipEnabled, false);
  assert.deepEqual(settings.qualityOrder, [1080, 720, 480, 360]);
  assert.deepEqual(settings.cdnPool, [host]);
  assert.deepEqual(settings.selectedCdns, [host]);
  assert.notEqual(normalizeSettings({ skipKey: "V", bufferKey: "v" }).skipKey, normalizeSettings({ skipKey: "V", bufferKey: "v" }).bufferKey);
});

test("快捷鍵排除組合鍵、重複、IME、輸入與 shadow composedPath", () => {
  const event = { key: "J", target: { tagName: "DIV" } };
  assert.equal(shouldHandleShortcut(event, "j", true), true);
  assert.equal(shouldHandleShortcut(event, "j", false), false);
  for (const flag of ["ctrlKey", "altKey", "metaKey", "shiftKey", "repeat", "isComposing", "defaultPrevented"]) assert.equal(shouldHandleShortcut({ ...event, [flag]: true }, "j", true), false);
  assert.equal(shouldHandleShortcut({ ...event, keyCode: 229 }, "j", true), false);
  for (const target of [{ tagName: "INPUT" }, { tagName: "TEXTAREA" }, { isContentEditable: true }, { closest: () => ({}) }]) {
    assert.equal(shouldHandleShortcut({ ...event, target }, "j", true), false);
    assert.equal(shouldHandleShortcut({ ...event, composedPath: () => [target] }, "j", true), false);
  }
  assert.equal(shouldHandleShortcut({ ...event, composedPath: () => { throw Error(); } }, "j", true), false);
});

test("畫質以解析度順位為主、同解析度 bitrate 為次並保留原 index", () => {
  const list = [{ height: 720, bitrate: 9000 }, { height: 1080, bitrate: 1000 }, { height: 1080, bitrate: 5000 }, { height: 2160, bitrate: 20000 }];
  assert.deepEqual(rankQualities(list).map((entry) => entry.index), [2, 1, 0]);
  assert.deepEqual(rankQualities(list, [720, 1080], false).map((entry) => entry.index), [0, 1, 2]);
  assert.deepEqual(rankQualities([{ height: 1080, bitrate: Infinity }]), []);
});

test("可信 host 與媒體 URL 邊界，不接受一般 API、IP、帳密、非 HTTPS", () => {
  assert.equal(isTrustedCdnHost(host), true);
  assert.equal(parseMediaUrl(url)?.href, url);
  for (const bad of ["bilivideo.com", "evilbilivideo.com", "bilivideo.com.evil.test", `${host}:443`, "evil.akamaized.net", "127.0.0.1", "a..bilivideo.com"]) assert.equal(isTrustedCdnHost(bad), false, bad);
  for (const bad of [url.replace("https:", "http:"), url.replace(host, `${host}.evil.test`), url.replace(host, `user:password@${host}`), url.replace("/upgcxcode/12/34/567/video.m4s", "/v1/resource"), url.replace(".m4s", ".mp4"), url.replace(host, "127.0.0.1:8080"), `${url}#x`]) assert.equal(parseMediaUrl(bad), null, bad);
  assert.equal(buildCandidateUrl(url, "evil.test"), null);
  assert.equal(buildCandidateUrl(url, host2), url.replace(host, host2));
});

test("Akamai 只使用 manifest 完整 URL，不換簽章", () => {
  const akamai = "upos-hz-mirrorakam.akamaized.net";
  assert.equal(buildCandidateUrl(url, akamai), null);
  const signed = url.replace(host, akamai).replace("sign=secret", "sign=akamai");
  assert.equal(buildCandidateUrl(url, akamai, [signed]), signed);
  assert.equal(buildCandidateUrl(signed, host), signed.replace(akamai, host));
  const cosov = "upos-sz-mirrorcosov.bilivideo.com";
  assert.equal(buildCandidateUrl(signed, cosov), signed.replace(akamai, cosov));
  assert.equal(buildCandidateUrl(url, akamai, []), null);
  assert.equal(buildCandidateUrl(url, akamai, [signed.replace("video.m4s", "other.m4s")]), null);
});

test("相容性 key 區分影片、簽章、音視訊與 codec", () => {
  assert.notEqual(key, resourceKey(url.replace("video.m4s", "other.m4s"), "video", "avc1"));
  assert.notEqual(key, resourceKey(url.replace("secret", "other"), "video", "avc1"));
  assert.notEqual(key, resourceKey(url, "audio", "avc1"));
  assert.notEqual(key, resourceKey(url, "video", "av01"));
  assert.equal(resourceKey(url, "video", ""), null);
});

test("Range 成功要求 206、精確 Content-Range、大小、媒體內容", () => {
  const body = new Uint8Array(1024);
  body.set([0, 0, 0, 24, 102, 116, 121, 112]);
  const response = { status: 206, contentRange: "bytes 0-1023/20000", contentType: "video/mp4", body };
  assert.equal(validateRangeResponse(response), true);
  for (const change of [{ status: 200 }, { contentRange: "bytes 1-1024/20000" }, { contentRange: "bytes 0-1023/*" }, { contentRange: "bytes 0-1023/1023" }, { maxBytes: 512 }, { body: body.subarray(0, 1023) }, { contentType: "text/html" }, { body: new Uint8Array(1024) }]) assert.equal(validateRangeResponse({ ...response, ...change }), false);
  const html = body.slice(); html.set(new TextEncoder().encode("<!doctype html><html>"));
  assert.equal(validateRangeResponse({ ...response, body: html }), false);
  const short = body.subarray(0, 32);
  assert.equal(validateRangeResponse({ ...response, body: short, contentRange: "bytes 0-31/32" }), true);
  assert.equal(validateRangeResponse({ ...response, rangeStart: 1024, rangeEnd: 2047, contentRange: "bytes 1024-2047/20000" }), true);
});

test("dTS 一小時折半所有候選 success/failure，數日回歸先驗", () => {
  const state = { updatedAt: 0, arms: { a: { success: 8, failure: 4 }, b: { success: 2, failure: 6 } } };
  const decayed = decayEvidence(state, HALF_LIFE_MS);
  assert.deepEqual(decayed.arms.a, { success: 4, failure: 2 });
  assert.deepEqual(decayed.arms.b, { success: 1, failure: 3 });
  assert.deepEqual(state.arms.a, { success: 8, failure: 4 });
  const days = decayEvidence(state, 72 * HALF_LIFE_MS);
  assert.ok(days.arms.a.success < 1e-20);
  assert.equal(1 + days.arms.a.success, 1);
  assert.deepEqual(recordOutcome(state, "a", false, HALF_LIFE_MS).arms.a, { success: 4, failure: 3 });
});

test("clock 倒退不放大或重複折扣證據，非法 persisted 證據歸零", () => {
  const state = { updatedAt: 1000, arms: { a: { success: 8, failure: 4 } } };
  const backward = decayEvidence(state, 500);
  assert.equal(backward.updatedAt, 1000);
  assert.deepEqual(backward.arms.a, state.arms.a);
  assert.deepEqual(decayEvidence(backward, 1000).arms.a, state.arms.a);
  const invalid = decayEvidence({ updatedAt: NaN, arms: { a: { success: Infinity, failure: -1 }, b: null } }, HALF_LIFE_MS);
  assert.deepEqual(invalid.arms.a, { success: 0, failure: 0 });
  assert.equal(invalid.arms.b, undefined);
  assert.equal(decayEvidence(null, NaN).updatedAt, 0);
});

test("真實 Beta 抽樣不是 posterior mean，固定 rng 可重現且分布合理", () => {
  const rng = seeded();
  const draws = Array.from({ length: 20000 }, () => sampleBeta(2, 5, rng));
  const mean = draws.reduce((sum, value) => sum + value, 0) / draws.length;
  assert.ok(Math.abs(mean - 2 / 7) < 0.01);
  assert.ok(new Set(draws).size > 19000);
  assert.equal(sampleBeta(1, 1, seeded(123)), sampleBeta(1, 1, seeded(123)));
  assert.throws(() => sampleBeta(NaN, 1), RangeError);
  assert.throws(() => sampleBeta(1, 1, () => NaN), RangeError);
});

test("輪詢無權重，智慧模式僅勾選且目前資源已驗證候選", () => {
  const candidates = [candidate(host), candidate(host2)];
  const options = { candidates, selectedIds: [host, host2], resourceKey: key, now: 0 };
  const evidence = recordOutcome(null, evidenceKey(key, host), true, 0);
  const rr = selectCandidate({ ...options, mode: "round-robin", evidence, rng: () => { throw Error("不應抽樣"); } });
  assert.equal(rr.candidate.id, host);
  assert.equal(selectCandidate({ ...options, mode: "round-robin", cursor: rr.cursor }).candidate.id, host2);
  assert.equal(selectCandidate({ ...options, mode: "smart", evidence, rng: seeded() }).candidate.verified, true);
  for (const change of [{ selectedIds: [] }, { resourceKey: "other" }, { candidates: candidates.map((item) => ({ ...item, verified: false })) }, { candidates: candidates.map((item) => ({ ...item, url: "https://evil.test/media" })) }]) assert.equal(selectCandidate({ ...options, ...change }).candidate, null);
  assert.equal(selectCandidate({ ...options, selectedIds: [host2] }).candidate.id, host2);
  assert.equal(selectCandidate().candidate, null);
});

test("host 級證據不影響別的影片或 codec", () => {
  const otherKey = resourceKey(url.replace("video.m4s", "other.m4s"), "video", "avc1");
  const evidence = recordOutcome(null, evidenceKey(key, host), true, 0);
  const options = { candidates: [candidate(host), candidate(host2)], selectedIds: [host, host2], resourceKey: key, now: 0, rng: seeded() };
  const unrelated = recordOutcome(null, evidenceKey(otherKey, host), true, 0);
  const baseline = selectCandidate(options);
  assert.equal(selectCandidate({ ...options, rng: seeded(), evidence: unrelated }).candidate.id, baseline.candidate.id);
  assert.equal(evidence.arms[evidenceKey(key, host)].success, 1);
});
