import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { browserSource } from "./load-userscript.mjs";
import { chromium } from "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";

test("延後A片背景探測不得回填B片設定介面（模擬頁面）", async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome",
    headless: true, args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage();
    await page.goto("data:text/html,<!doctype html><button>Focus</button>");
    await page.evaluate(browserSource({ autoStart: false, exports: ["createUI", "createNetworkController"] }));
    await page.evaluate(() => {
      const { createUI, createNetworkController } = window.BILIBILI_TEST_EXPORTS;
      const host = "upos-sz-mirrorcosov.bilivideo.com";
      const settings = { cdnEnabled: true, cdnPool: [host], selectedCdns: [host] };
      let currentKey = null;
      window.releases = [];
      window.ui = createUI({ document, getSettings: () => settings, getResourceKey: () => currentKey });
      window.network = createNetworkController({
        window, getSettings: () => settings,
        fetch: () => new Promise((resolve) => window.releases.push(resolve)),
        onResourceChange: (key) => { currentKey = key; window.ui.clearProbeResults(); },
        onProbeResults: (items) => window.ui.updateProbeResults(items),
      });
      window.network.observeMedia("https://origin.bilivideo.com/upgcxcode/1/a.m4s?token=a", { mediaType: "video", codec: "avc1" });
      window.ui.open();
      window.network.observeMedia("https://origin.bilivideo.com/upgcxcode/1/b.m4s?token=b", { mediaType: "audio", codec: "mp4a" });
      window.release = (index) => {
        const bytes = new Uint8Array(1024); bytes.set([102, 116, 121, 112], 4);
        window.releases[index](new Response(bytes, { status: 206, headers: { "content-range": "bytes 0-1023/4096", "content-type": "video/mp4" } }));
      };
      window.release(0);
    });
    await page.waitForFunction(() => window.network.diagnostics.cacheSize === 1);
    const host = page.locator("[data-bilibili-native-ui]");
    assert.match(await host.locator(".result").textContent(), /未知/);
    assert.doesNotMatch(await host.locator(".result").textContent(), /可用（僅限本次資源）/);
    await page.evaluate(() => { window.ui.close(); window.ui.open(); });
    assert.match(await host.locator(".result").textContent(), /未知/);
    await page.evaluate(() => window.release(1));
    await page.waitForFunction(() => document.querySelector("[data-bilibili-native-ui]").shadowRoot.textContent.includes("可用（僅限本次資源）"));
    await page.evaluate(() => { window.network.destroy(); window.ui.destroy(); });
  } finally { await browser.close(); }
});

// Fake page + fake privileged GM APIs, not a Tampermonkey installation or real Bilibili test.
test("單一 userscript：GM 選單、儲存、快捷鍵、SPA、bfcache 與清理（模擬頁面）", async () => {
  const source = await readFile(new URL("../../bilibili/bilibili-enhancer.user.js", import.meta.url), "utf8");
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome",
    headless: true,
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(() => {
      window.store = {};
      window.menus = new Map();
      window.menuSequence = 0;
      window.GM_getValue = (key) => window.store[key];
      window.GM_setValue = (key, value) => { window.store[key] = structuredClone(value); };
      window.GM_registerMenuCommand = (label, callback) => { const id = ++window.menuSequence; window.menus.set(id, callback); return id; };
      window.GM_unregisterMenuCommand = (id) => window.menus.delete(id);
      window.unsafeWindow = window;
      window.fetch = async () => {
        const bytes = new Uint8Array(1024);
        bytes.set([0, 0, 4, 0, 102, 116, 121, 112]);
        return new Response(bytes, { status: 206, headers: {
          "content-range": "bytes 0-1023/4096", "content-length": "1024", "content-type": "video/mp4",
        } });
      };
      window.originalOpen = XMLHttpRequest.prototype.open;
      window.originalSend = XMLHttpRequest.prototype.send;
      window.originalHeader = XMLHttpRequest.prototype.setRequestHeader;
      window.fixture = (id) => {
        const source = { video: [{ baseUrl: `https://origin.bilivideo.com/upgcxcode/1/${id}.m4s?fixture=1`, codecs: "avc1.640028", mimeType: "video/mp4" }] };
        const state = { time: 10, buffer: 20, top: 20, long: 20, quality: 0, defaultQuality: 0 };
        const inner = {
          getSource: () => source,
          setBufferAheadToKeep: (value) => { state.ahead = value; },
          getBufferLength: () => 12.5,
          getStableBufferTime: () => state.buffer,
          setStableBufferTime: (value) => { state.buffer = value; },
          getBufferTimeAtTopQuality: () => state.top,
          setBufferTimeAtTopQuality: (value) => { state.top = value; },
          getBufferTimeAtTopQualityLongForm: () => state.long,
          setBufferTimeAtTopQualityLongForm: (value) => { state.long = value; },
          getBitrateInfoListFor: () => [{ height: 360, bitrate: 100 }, { height: 1080, bitrate: 800 }],
          getQualityFor: () => state.quality,
          setQualityFor: (type, value) => { state.quality = value; },
          getDefaultQualityFor: () => state.defaultQuality,
          setDefaultQualityFor: (type, value) => { state.defaultQuality = value; },
          on() {}, off() {},
        };
        const outer = new window.DashPlayer();
        outer.player = inner;
        outer.getCurrentTime = () => state.time;
        outer.seek = (value) => { state.time = value; };
        outer.getBufferLength = () => 12.5;
        outer.initialize(source);
        return { outer, state };
      };
      window.DashPlayer = class {
        initialize() { return "initialized"; }
        on() {}
      };
    });
    await page.addInitScript({ content: source });
    await page.goto("data:text/html,<!doctype html><button id=focus>Focus</button><input id=input><div contenteditable=true id=editable></div>");
    await page.waitForSelector("[data-bilibili-native-ui]", { state: "attached" });
    await page.evaluate(() => { window.first = window.fixture("one"); });
    const host = page.locator("[data-bilibili-native-ui]");
    const menu = () => page.evaluate(() => [...window.menus.values()][0]());
    const save = async () => {
      await host.getByRole("button", { name: "儲存設定", exact: true }).click();
      await page.waitForFunction(() => !document.querySelector("[data-bilibili-native-ui]").shadowRoot.querySelector("dialog"));
    };
    assert.equal(await host.locator("dialog").count(), 0);
    await page.locator("#focus").focus();
    await page.keyboard.press("j");
    assert.equal(await page.evaluate(() => window.first.state.time), 10);
    await menu();
    for (const toggle of await host.getByRole("switch").all()) assert.equal(await toggle.getAttribute("aria-checked"), "false");
    assert.equal(await host.locator("input[data-host]").count(), 2);
    assert.equal(await host.locator("input[data-host]:checked").count(), 0);
    await host.getByLabel("選取 upos-sz-mirrorcosov.bilivideo.com", { exact: true }).check();
    assert.equal(await host.getByRole("switch", { name: "CDN", exact: true }).getAttribute("aria-checked"), "false");
    for (const name of ["快轉", "緩衝", "畫質"]) await host.getByRole("switch", { name, exact: true }).click();
    await save();
    const settings = await page.evaluate(() => window.store["bilibili-native-enhancer:v1:settings"]);
    assert.equal(settings.skipSeconds, 90);
    assert.equal(settings.cdnEnabled, false);
    assert.equal(settings.selectedCdns.length, 1);
    assert.equal(await page.evaluate(() => window.first.state.buffer), 250);
    assert.equal(await page.evaluate(() => window.first.state.ahead), 260);
    await page.evaluate(() => {
      for (const value of [40, 70]) {
        const inner = window.first.outer.player;
        inner.setStableBufferTime(value);
        inner.setBufferTimeAtTopQuality(value);
        inner.setBufferTimeAtTopQualityLongForm(value);
        inner.setBufferAheadToKeep(value + 10);
      }
    });
    assert.equal(await page.evaluate(() => window.first.state.buffer), 250, "原站動態40→70仍維持目標");
    assert.equal(await page.evaluate(() => window.first.state.ahead), 260);
    assert.equal(await page.evaluate(() => window.first.state.quality), 1);
    await page.locator("#focus").focus();
    await page.keyboard.press("j");
    assert.equal(await page.evaluate(() => window.first.state.time), 100);
    await page.keyboard.press("Control+v");
    assert.equal(await page.evaluate(() => window.first.state.time), 100);
    assert.equal(await page.evaluate(() => document.activeElement.id), "focus");
    await page.keyboard.press("v");
    assert.match(await host.locator(".toast").textContent(), /12\.5/);
    assert.equal(await page.evaluate(() => document.activeElement.id), "focus");
    await page.locator("#input").focus();
    await page.keyboard.press("j");
    await page.locator("#editable").focus();
    await page.keyboard.press("j");
    assert.equal(await page.evaluate(() => window.first.state.time), 100);
    await page.evaluate(() => {
      for (const init of [{ repeat: true }, { isComposing: true }, { ctrlKey: true }, { altKey: true }, { metaKey: true }, { shiftKey: true }]) {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "j", bubbles: true, cancelable: true, ...init }));
      }
    });
    assert.equal(await page.evaluate(() => window.first.state.time), 100);
    await page.evaluate(() => {
      const xhr = new XMLHttpRequest();
      xhr.open("GET", window.first.outer.player.getSource().video[0].baseUrl, true);
      // Open only: the controller observes the resource, but no page media GET is sent.
    });
    await menu();
    await host.getByRole("button", { name: "測試候選", exact: true }).click();
    await page.waitForFunction(() => document.querySelector("[data-bilibili-native-ui]").shadowRoot.textContent.includes("可用（僅限本次資源）"));
    assert.match(await host.locator(".result").first().textContent(), /可用（僅限本次資源）/);
    await host.getByRole("button", { name: "關閉", exact: true }).click();
    await page.evaluate(source);
    assert.equal(await host.count(), 1);
    assert.equal(await page.evaluate(() => window.menus.size), 1);
    await page.evaluate(() => { window.second = window.fixture("two"); });
    assert.equal(await page.evaluate(() => window.first.state.buffer), 70, "SPA 舊播放器還原原站最後要求值");
    assert.equal(await page.evaluate(() => window.first.state.ahead), 80);
    assert.equal(await page.evaluate(() => window.second.state.buffer), 250);
    await menu();
    for (const row of await host.locator(".result").all()) assert.match(await row.textContent(), /未知/, "A片成功不能沿用為B片可用");
    assert.doesNotMatch(await host.locator("[data-candidates]").textContent(), /可用（僅限本次資源）/);
    await host.getByRole("button", { name: "關閉", exact: true }).click();
    await page.locator("#focus").focus();
    await page.keyboard.press("j");
    assert.equal(await page.evaluate(() => window.first.state.time), 100);
    assert.equal(await page.evaluate(() => window.second.state.time), 100);
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    await page.keyboard.press("j");
    assert.equal(await page.evaluate(() => window.second.state.time), 190, "模擬 bfcache 生命週期後仍有功能");
    await menu();
    for (const name of ["快轉", "緩衝", "畫質"]) await host.getByRole("switch", { name, exact: true }).click();
    await save();
    assert.equal(await page.evaluate(() => window.second.state.buffer), 20);
    assert.equal(await page.evaluate(() => window.second.state.quality), 0);
    await page.locator("#focus").focus();
    await page.keyboard.press("j");
    assert.equal(await page.evaluate(() => window.second.state.time), 190);
    await page.evaluate(() => window[Symbol.for("bilibili-native-enhancer:v1:instance")].destroy());
    assert.equal(await host.count(), 0);
    assert.equal(await page.evaluate(() => window.menus.size), 0);
    assert.equal(await page.evaluate(() => XMLHttpRequest.prototype.open === window.originalOpen && XMLHttpRequest.prototype.send === window.originalSend && XMLHttpRequest.prototype.setRequestHeader === window.originalHeader), true);
    assert.equal(await page.evaluate(() => window[Symbol.for("bilibili-native-enhancer:v1:instance")]), undefined);
    await page.evaluate(source);
    assert.equal(await host.count(), 1, "destroy 後可重新安裝");
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false })));
    assert.equal(await host.count(), 0);
    assert.equal(await page.evaluate(() => window.menus.size), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
