// LINE TV 播放行為唯讀探查：不登入（只按「直接觀看」關閉登入提示）、不點擊廣告、不存 cookie/token。
// 流程：直接開啟公開第 1 集 → 關閉登入提示 → 點擊播放 → 每秒取樣約 75 秒（觀察 preroll）
//       → 暫停（觀察暫停廣告）→ 測試站方是否處理方向鍵/空白鍵/j → 對應 keydown 監聽器的 script URL。
// 用法：node linetv/research/site-probe/probe-playback.mjs [episodePath]
import { chromium } from "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";
import { writeFileSync, mkdirSync } from "node:fs";

const OUT = new URL("./evidence/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const epPath = process.argv[2] || "/drama/23569/eps/1";
const log = { startedAt: new Date().toISOString(), epPath, events: [] };
const ev = (name, data = {}) => {
  log.events.push({ at: new Date().toISOString(), name, ...data });
  console.log(name, JSON.stringify(data).slice(0, 1200));
};

const browser = await chromium.launch({
  executablePath: "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const context = await browser.newContext({ locale: "zh-TW", viewport: { width: 1366, height: 800 } });
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
const scripts = new Map();
cdp.on("Debugger.scriptParsed", (p) => scripts.set(p.scriptId, p.url));
await cdp.send("Debugger.enable");

await page.goto(`https://www.linetv.tw${epPath}`, { waitUntil: "domcontentloaded", timeout: 45000 });
await page.waitForTimeout(6000);

const state = () =>
  page.evaluate(() => {
    const vis = (el) => {
      if (!el) return null;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { display: cs.display, visibility: cs.visibility, w: Math.round(r.width), h: Math.round(r.height), cls: el.className.toString().slice(0, 160) };
    };
    const main = document.getElementById("player_html5_api");
    const vjs = document.querySelector(".video-js");
    const ima = document.querySelector(".player_ima-ad-container");
    const imaVideo = ima?.querySelector("video");
    return {
      url: location.pathname,
      vjsClass: vjs?.className,
      main: main && { paused: main.paused, t: Math.round(main.currentTime * 10) / 10, dur: Math.round(main.duration), muted: main.muted },
      imaContainer: vis(ima),
      imaVideo: imaVideo && { paused: imaVideo.paused, t: Math.round(imaVideo.currentTime * 10) / 10, dur: imaVideo.duration, src: !!imaVideo.currentSrc },
      pauseAdPc: [...document.querySelectorAll(".vjs-overlay-pause-ad-pc")].map(vis),
      pauseAd: [...document.querySelectorAll(".vjs-overlay-pause-ad")].map(vis),
      qualityCover: [...document.querySelectorAll(".vjs-overlay-quality-cover")].map(vis),
      overlays: [...document.querySelectorAll(".vjs-overlay")].map((e) => e.className.toString()),
      modalOpen: !!document.querySelector(".ReactModal__Overlay--after-open"),
      snack: document.querySelector(".vjs-snack-bar")?.innerText?.slice(0, 120),
      toast: document.querySelector(".vjs-player-toast")?.innerText?.slice(0, 120),
    };
  });

ev("initial", await state());
// 關閉登入提示：只按「直接觀看」
const watch = page.getByText("直接觀看", { exact: true });
if (await watch.count()) {
  await watch.first().click({ timeout: 10000 }).catch((e) => ev("watch-click-failed", { err: String(e).slice(0, 200) }));
  await page.waitForTimeout(1500);
  ev("after-direct-watch", await state());
}
await page.screenshot({ path: `${OUT}pb-0-before-play.jpg`, type: "jpeg", quality: 50 });

// 記錄主影片事件與播放器錯誤訊息
await page.evaluate(() => {
  window.__probeVideoEvents = [];
  const v = document.getElementById("player_html5_api");
  for (const type of ["play", "playing", "pause", "waiting", "stalled", "error", "seeking", "ended", "encrypted"]) {
    v?.addEventListener(type, () =>
      window.__probeVideoEvents.push({ type, t: Math.round(v.currentTime * 10) / 10, at: Date.now(), err: v.error?.code }),
    );
  }
});
// 若「直接觀看」後尚未開始播放才點大播放鈕（避免被廣告層攔截而逾時）
const started = await page.evaluate(() => document.querySelector(".video-js")?.classList.contains("vjs-has-started"));
if (!started) {
  await page.locator(".vjs-big-play-button").first().click({ timeout: 3000 }).catch((e) => ev("bigplay-click-failed", { err: String(e).slice(0, 120) }));
}
const timeline = [];
const t0 = Date.now();
for (let i = 0; i < 90; i++) {
  const s = await state().catch((e) => ({ err: String(e) }));
  const extra = await page.evaluate(() => ({
    errorDisplay: document.querySelector(".vjs-error-display")?.innerText?.slice(0, 160),
    videoEvents: window.__probeVideoEvents?.length,
  }));
  timeline.push({ i, ms: Date.now() - t0, ...s, ...extra });
  if ([2, 10, 30, 60].includes(i)) await page.screenshot({ path: `${OUT}pb-${i}-playing.jpg`, type: "jpeg", quality: 50 });
  await page.waitForTimeout(500);
}
log.videoEvents = await page.evaluate(() => window.__probeVideoEvents);
log.timeline = timeline;
ev("after-75s", await state());

// 暫停主影片（透過畫面上的播放鈕），觀察暫停廣告
const playing = await page.evaluate(() => {
  const v = document.getElementById("player_html5_api");
  return v && !v.paused;
});
if (playing) {
  await page.hover(".video-js").catch(() => {});
  await page.locator(".vjs-play-control").first().click({ timeout: 5000 }).catch((e) => ev("pause-click-failed", { err: String(e).slice(0, 200) }));
  for (const d of [500, 2000, 4000]) {
    await page.waitForTimeout(d);
    ev(`paused+${d}`, await state());
  }
  await page.screenshot({ path: `${OUT}pb-paused.jpg`, type: "jpeg", quality: 50 });
  // 恢復播放
  await page.locator(".vjs-play-control").first().click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(2000);
}

// 鍵盤：測站方是否已處理這些按鍵（焦點放在播放器上；比較 currentTime / paused）
const keyResults = [];
await page.locator(".video-js").first().focus().catch(() => {});
for (const key of ["ArrowRight", "ArrowLeft", "j", "l", "k", " "]) {
  const before = await page.evaluate(() => {
    const v = document.getElementById("player_html5_api");
    return v && { t: v.currentTime, paused: v.paused };
  });
  await page.keyboard.press(key);
  await page.waitForTimeout(1200);
  const after = await page.evaluate(() => {
    const v = document.getElementById("player_html5_api");
    return v && { t: v.currentTime, paused: v.paused };
  });
  keyResults.push({ key, focusTarget: "video-js", before, after, deltaT: after && before ? Math.round((after.t - before.t) * 10) / 10 : null });
  if (before && after && before.paused !== after.paused) {
    await page.keyboard.press(key); // 還原播放狀態
    await page.waitForTimeout(800);
  }
}
// 焦點在 body 時
await page.evaluate(() => document.activeElement?.blur());
for (const key of ["ArrowRight", " "]) {
  const before = await page.evaluate(() => ({ t: document.getElementById("player_html5_api")?.currentTime, paused: document.getElementById("player_html5_api")?.paused }));
  await page.keyboard.press(key);
  await page.waitForTimeout(1200);
  const after = await page.evaluate(() => ({ t: document.getElementById("player_html5_api")?.currentTime, paused: document.getElementById("player_html5_api")?.paused }));
  keyResults.push({ key, focusTarget: "body", before, after, deltaT: Math.round((after.t - before.t) * 10) / 10 });
  if (before.paused !== after.paused) {
    await page.keyboard.press(key);
    await page.waitForTimeout(800);
  }
}
log.keyResults = keyResults;
ev("keys", { keyResults });

// keydown 監聽器 → script URL
const listeners = {};
for (const expr of ["window", "document", "document.querySelector('.video-js')"]) {
  const { result } = await cdp.send("Runtime.evaluate", { expression: expr });
  if (!result.objectId) continue;
  const { listeners: ls } = await cdp.send("DOMDebugger.getEventListeners", { objectId: result.objectId });
  listeners[expr] = ls
    .filter((l) => /^key(down|up|press)$/.test(l.type))
    .map((l) => ({ type: l.type, capture: l.useCapture, script: (scripts.get(l.scriptId) || l.scriptId).split("?")[0], line: l.lineNumber }));
}
log.keyListeners = listeners;
ev("key-listeners", listeners);
await page.screenshot({ path: `${OUT}pb-end.jpg`, type: "jpeg", quality: 50 });
writeFileSync(`${OUT}playback.json`, JSON.stringify(log, null, 2));
await browser.close();
