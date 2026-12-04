// 探查 www.iqiyi.com（大陸站）播放頁：播放器 DOM、video 元素、廣告、地區限制、站方快捷鍵、換集行為。唯讀，不登入。
// 由 T288 的 iqiyi/research/site-probe/probe-play.mjs 改寫：加上地區限制文字偵測、v_*.html 換集、KEYS=none／SWITCH=0 可略過。
// 用法：cd /tmp/iqprobe && cp <本檔> . && node probe-play.mjs <outdir> <播放頁 URL>
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const out = process.argv[2] ?? ".";
const url = process.argv[3];
const exe = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome`;
const headless = process.env.HEADED !== "1";
const browser = await chromium.launch({ executablePath: exe, headless, args: ["--autoplay-policy=no-user-gesture-required", "--disable-dev-shm-usage", "--disable-gpu", "--js-flags=--max-old-space-size=1024"] });
const ctx = await browser.newContext({ locale: "zh-TW", viewport: { width: 1366, height: 900 } });
// LITE=1：擋圖片與字型以降低記憶體（不擋廣告與腳本）
if (process.env.LITE === "1") await ctx.route("**/*", (r) => (["image", "font"].includes(r.request().resourceType()) ? r.abort() : r.continue()));
const page = await ctx.newPage();
const result = { input: url, headless, startedAt: new Date().toISOString(), navigations: [], console: [] };
page.on("framenavigated", (f) => { if (f === page.mainFrame()) result.navigations.push({ t: Date.now(), url: f.url() }); });
page.on("console", (m) => { if (m.type() === "error" && result.console.length < 30) result.console.push(m.text().slice(0, 200)); });

await page.addInitScript(() => {
  window.__probe = { seq: 0, videoEvents: [], keyLog: [], shadowRoots: 0 };
  const origAttach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (...a) { window.__probe.shadowRoots++; return origAttach.apply(this, a); };
  window.__probe.listeners = [];
  const origAdd = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, fn, opts) {
    if (/^key/.test(type)) {
      const d = this === window ? "window" : this === document ? "document" : (this.tagName ?? "?") + "." + (this.className?.toString?.() ?? "").slice(0, 60);
      window.__probe.listeners.push({ type, target: d, capture: typeof opts === "boolean" ? opts : !!opts?.capture, src: String(fn?.handleEvent ?? fn).slice(0, 600) });
    }
    return origAdd.call(this, type, fn, opts);
  };
  const tag = (v) => { if (!v.dataset.probeId) v.dataset.probeId = String(++window.__probe.seq); return v.dataset.probeId; };
  new MutationObserver((ms) => {
    for (const m of ms) {
      for (const n of m.addedNodes) if (n.nodeType === 1) for (const v of [n, ...n.querySelectorAll("video")].filter((x) => x.tagName === "VIDEO")) window.__probe.videoEvents.push({ t: Date.now(), ev: "added", id: tag(v) });
      for (const n of m.removedNodes) if (n.nodeType === 1) for (const v of [n, ...n.querySelectorAll("video")].filter((x) => x.tagName === "VIDEO")) window.__probe.videoEvents.push({ t: Date.now(), ev: "removed", id: v.dataset.probeId });
    }
  }).observe(document, { childList: true, subtree: true });
  // 冒泡末端（window）觀察站方是否 preventDefault／stopPropagation
  window.addEventListener("keydown", (e) => window.__probe.keyLog.push({ phase: "window-capture", key: e.key, t: Date.now(), target: e.target?.tagName + "." + (e.target?.className?.toString?.() ?? "").slice(0, 60) }), true);
  window.addEventListener("keydown", (e) => window.__probe.keyLog.push({ phase: "window-bubble", key: e.key, t: Date.now(), defaultPrevented: e.defaultPrevented }));
});

const snap = () => page.evaluate(() => {
  const vs = [...document.querySelectorAll("video")].map((v) => {
    if (!v.dataset.probeId) v.dataset.probeId = String(++window.__probe.seq);
    const r = v.getBoundingClientRect();
    const chain = []; let p = v.parentElement; for (let i = 0; p && i < 6; i++, p = p.parentElement) chain.push(p.tagName + (p.id ? "#" + p.id : "") + (p.className ? "." + p.className.toString().trim().split(/\s+/).slice(0, 5).join(".") : ""));
    return { id: v.dataset.probeId, src: (v.currentSrc || v.src || "").slice(0, 80), srcObject: !!v.srcObject, currentTime: +v.currentTime.toFixed(2), duration: v.duration, paused: v.paused, muted: v.muted, volume: v.volume, readyState: v.readyState, rect: [Math.round(r.width), Math.round(r.height)], cls: v.className.toString(), chain };
  });
  const visibleText = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null).map((e) => ({ cls: String(e.className?.baseVal ?? e.className).slice(0, 100), text: (e.innerText ?? e.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 80) })).slice(0, 15);
  return {
    t: Date.now(), url: location.href, title: document.title,
    blockHeader: document.querySelectorAll("#block-header").length,
    iqpPlayer: document.querySelectorAll(".iqp-player-g.iqp-player.iqp-player-pc").length,
    iqpPlayerVideo: !!document.querySelector(".iqp-player-g.iqp-player.iqp-player-pc video"),
    iqpPlayerCls: document.querySelector(".iqp-player")?.className.toString() ?? null,
    fullscreen: !!document.fullscreenElement,
    activeElement: document.activeElement?.tagName + "." + (document.activeElement?.className?.toString?.() ?? "").slice(0, 80),
    iframes: [...document.querySelectorAll("iframe")].map((f) => ({ src: f.src.slice(0, 120), w: f.offsetWidth, h: f.offsetHeight })),
    shadowRoots: window.__probe.shadowRoots,
    videos: vs,
    adHints: visibleText("[class*='-ad'], [class*='ad-'], [class*='Ad'], [class*='advert'], [class*='skip']"),
    limitHints: (document.body?.innerText.match(/.{0,30}(地区|地區|版权|版權|区域|區域|无法播放|無法播放|不支持|暂不|会员专享|VIP|付费|試看|试看).{0,30}/g) ?? []).slice(0, 15),
    playerText: (document.querySelector(".iqp-player") ?? document.querySelector("video")?.parentElement)?.innerText?.replace(/\s+/g, " ").slice(0, 400) ?? null,
  };
});

const save = (phase) => { result.phase = phase; fs.writeFileSync(path.join(out, process.env.OUTNAME ?? "play.json"), JSON.stringify(result, null, 2)); console.error("phase", phase, new Date().toISOString()); };
page.on("crash", () => { result.crashed = true; save("crash"); });
page.on("close", () => { result.closedAt = Date.now(); });
const shot = async (name) => {
  try { await page.screenshot({ path: path.join(out, (process.env.PREFIX ?? "") + name), type: "jpeg", quality: 45, timeout: 15000, animations: "disabled" }); }
  catch {
    const s = await ctx.newCDPSession(page);
    const { data } = await s.send("Page.captureScreenshot", { format: "jpeg", quality: 45 });
    fs.writeFileSync(path.join(out, (process.env.PREFIX ?? "") + name), Buffer.from(data, "base64"));
  }
};

// 記錄主框架導覽請求的狀態碼與 Location（觀察 302 導向 tw.iqiyi.com）
result.navResponses = []; result.requestFailed = [];
page.on("response", (r) => { if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) result.navResponses.push({ status: r.status(), url: r.url().slice(0, 200), location: r.headers().location ?? null }); });
page.on("requestfailed", (r) => { if (r.isNavigationRequest()) result.requestFailed.push({ url: r.url().slice(0, 200), error: r.failure()?.errorText }); });
try { await page.goto(url, { waitUntil: "domcontentloaded", timeout: Number(process.env.GOTO_TIMEOUT ?? 60000) }); }
catch (e) {
  result.gotoError = String(e.message).split("\n")[0];
  await page.waitForTimeout(3000);
  result.finalUrl = page.url();
  result.errorPageText = await page.evaluate(() => document.body?.innerText.slice(0, 500)).catch(() => null);
  await shot("goto-error.jpg").catch(() => {});
  save("goto-error"); console.log("goto-error", result.finalUrl, result.navResponses, result.requestFailed); await browser.close(); process.exit(0);
}
await page.evaluate(() => { window.__marker = "same-document"; });
// cookie 同意（若有）
for (const sel of ["text=同意", "text=接受", "text=Accept", "text=我知道了"]) { const b = page.locator(sel).first(); if (await b.isVisible().catch(() => false)) { await b.click().catch(() => {}); result.cookieClicked = sel; break; } }

result.timeline = [];
const TL = Number(process.env.TL ?? 25);
for (let i = 0; i < TL; i++) { await page.waitForTimeout(2000); result.timeline.push(await snap()); if (i === 2) await shot("play-early.jpg"); }
await shot("play-after-timeline.jpg");
save("timeline");
const MAXWAIT = Number(process.env.MAXWAIT ?? 360);
const adState = () => page.evaluate(() => {
  // 大陸站：主片取 .iqp-player-g.iqp-player.iqp-player-pc > video，否則取最大的 blob video；其餘 video 視為廣告候選
  const all = [...document.querySelectorAll("video")];
  const main = document.querySelector(".iqp-player-g.iqp-player.iqp-player-pc > video") ?? all.filter((v) => (v.currentSrc || v.src).startsWith("blob:")).sort((a, b) => b.offsetWidth - a.offsetWidth)[0] ?? null;
  const ads = all.filter((v) => v !== main);
  return { mainId: main?.dataset.probeId ?? null, videoCount: all.length, adIds: ads.map((v) => v.dataset.probeId + ":" + (v.closest("[id]")?.id ?? "") + ":" + (v.currentSrc || v.src).slice(0, 50)), mainCt: main?.currentTime ?? null, mainPaused: main?.paused ?? null, mainIsInAd: !!main?.closest("#adcontainer"), adPlaying: ads.some((v) => !v.paused), adVisibleVideos: ads.filter((v) => v.offsetWidth > 0).length, skipBtnVisible: [...document.querySelectorAll(".skipad-btn")].some((e) => e.offsetParent !== null), adBarCls: document.querySelector(".ad-bar")?.className ?? null, t: Date.now() };
});
result.listenersEarly = await page.evaluate(() => window.__probe.listeners);
result.adWait = [];
const w0 = Date.now();
while ((Date.now() - w0) / 1000 < MAXWAIT) {
  const st = await adState(); result.adWait.push(st);
  if (!st.adPlaying && st.mainCt > 0 && !st.mainPaused) { result.adEndedAfterSec = (Date.now() - w0) / 1000; break; }
  if (st.videoCount === 0 && (Date.now() - w0) / 1000 > 30) { result.adWaitAborted = "no video element after 30s"; break; }
  await page.waitForTimeout(3000);
}
result.timelineAfterAds = [await snap()];
await shot("play-after-ads.jpg");
save("ads");

result.dom = await page.evaluate(() => {
  const el = document.querySelector(".iqp-player") ?? document.querySelector("video")?.closest("div");
  const tree = (e, d) => d > 3 || !e ? null : { tag: e.tagName, id: e.id || undefined, cls: e.className?.toString().slice(0, 120) || undefined, kids: [...e.children].slice(0, 25).map((c) => tree(c, d + 1)).filter(Boolean) };
  const inputs = [...document.querySelectorAll("input, textarea, [contenteditable='true'], [contenteditable='']")].map((e) => ({ tag: e.tagName, type: e.type ?? null, id: e.id, name: e.name ?? null, cls: e.className?.toString?.().slice(0, 120), placeholder: e.placeholder ?? null, visible: e.offsetParent !== null, closest: e.parentElement?.className?.toString?.().slice(0, 80) }));
  const ids = [...document.querySelectorAll("[id]")].map((e) => e.id).filter((x) => /block|player|header|video/i.test(x));
  const nextBtn = [...document.querySelectorAll("[class*='next']")].map((e) => e.className.toString().slice(0, 100)).slice(0, 15);
  return { listeners: window.__probe.listeners, playerTree: tree(el, 0), inputs, ids, nextBtn, keyLogBefore: window.__probe.keyLog.length, videoEvents: window.__probe.videoEvents };
});

// 快捷鍵測試
const state = () => page.evaluate(() => {
  const v = document.querySelector(".iqp-player-g.iqp-player.iqp-player-pc > video") ?? document.querySelector(".iqp-player video") ?? [...document.querySelectorAll("video")].sort((a, b) => b.offsetWidth - a.offsetWidth)[0];
  return v ? { id: v.dataset.probeId, ct: +v.currentTime.toFixed(2), paused: v.paused, vol: +v.volume.toFixed(2), muted: v.muted, fs: !!document.fullscreenElement, rate: v.playbackRate, url: location.href } : null;
});
const restore = () => page.evaluate(async () => {
  const v = document.querySelector(".iqp-player-g.iqp-player.iqp-player-pc > video") ?? document.querySelector(".iqp-player video") ?? document.querySelector("video");
  if ([...document.querySelectorAll("video")].some((x) => x !== v && !x.paused)) return; // 廣告中不對主片 play()
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  if (v && v.paused) await v.play().catch(() => {});
});
result.keys = [];
const player = page.locator(".iqp-player, video").first();
if (await player.count()) {
  const box = await player.boundingBox();
  result.playerBox = box;
  // 以 hover 讓播放器聚焦（避免點擊切換播放），再嘗試 focus 容器
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  result.focusAttempt = await page.evaluate(() => { const p = document.querySelector(".iqp-player"); if (p) { if (!p.hasAttribute("tabindex")) p.tabIndex = -1; p.focus(); } return document.activeElement?.tagName + "." + (document.activeElement?.className?.toString?.() ?? "").slice(0, 80); });
  for (const key of (process.env.KEYS ?? "j,J,l,k,ArrowRight,ArrowLeft,ArrowUp,ArrowDown,Space,f,m,n,p,Escape").split(",").filter((k) => k && k !== "none")) {
    const before = await state();
    const t0 = Date.now();
    await page.keyboard.press(key === "J" ? "Shift+J" : key);
    await page.waitForTimeout(1200);
    const after = await state();
    const log = await page.evaluate((t) => window.__probe.keyLog.filter((x) => x.t >= t), t0);
    result.keys.push({ key, before, after, elapsedMs: Date.now() - t0, log });
    save("key-" + key);
    await restore();
    if (after && before && after.url !== before.url) { await page.goBack().catch(() => {}); await page.waitForTimeout(4000); }
    await page.waitForTimeout(500);
  }
}
await shot("play-after-keys.jpg");
save("keys");

// 換集：找第 2 集連結並點擊
result.episodeSwitch = {};
const beforeSwitch = await snap();
const hrefs = process.env.SWITCH === "0" ? [] : process.env.EP2 ? [process.env.EP2] : await page.evaluate(() => [...document.querySelectorAll("a[href*='/play/'], a[href*='/v_']")].map((a) => a.href).filter((h) => !h.includes("best-episode")));
const target = hrefs.find((h) => h.split("?")[0] !== page.url().split("?")[0] && /%E7%AC%AC2%E9%9B%86|第2集/.test(h)) ?? hrefs.find((h) => !h.startsWith(page.url().split("?")[0]));
result.episodeSwitch.target = target;
if (target) {
  const navBefore = result.navigations.length;
  result.episodeSwitch.candidates = hrefs.slice(0, 40);
  await page.evaluate((h) => { const all = [...document.querySelectorAll("a[href*='/play/'], a[href*='/v_']")]; const a = all.find((x) => x.href === h && x.offsetParent !== null) ?? all.find((x) => x.href === h); if (a) { a.removeAttribute("target"); a.scrollIntoView(); a.click(); } }, target);
  await page.waitForTimeout(12000);
  const after = await snap();
  result.episodeSwitch.before = { url: beforeSwitch.url, videoIds: beforeSwitch.videos.map((v) => v.id) };
  result.episodeSwitch.after = { url: after.url, videoIds: after.videos.map((v) => v.id), videos: after.videos, iqpPlayer: after.iqpPlayer, blockHeader: after.blockHeader };
  result.episodeSwitch.markerSurvived = await page.evaluate(() => window.__marker === "same-document");
  result.episodeSwitch.newNavigations = result.navigations.slice(navBefore);
  result.episodeSwitch.videoEvents = await page.evaluate(() => window.__probe?.videoEvents ?? null);
  await shot("play-ep2.jpg");
}
result.finishedAt = new Date().toISOString();
save("finished");
console.log("done", result.timeline.at(-1)?.videos);
await browser.close();
