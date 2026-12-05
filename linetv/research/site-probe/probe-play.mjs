// LINE TV 劇集/播放頁唯讀探查：不登入、不送表單、不存 cookie/token、不點擊廣告。
// 流程：首頁 → 以站內連結（SPA 點擊）進入劇集頁 → 點擊第 1 集進入播放頁 → 每 2 秒取樣 DOM 共約 60 秒。
// 用法：node linetv/research/site-probe/probe-play.mjs [dramaId]
import { chromium } from "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";
import { writeFileSync, mkdirSync } from "node:fs";

const OUT = new URL("./evidence/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const dramaId = process.argv[2] || "23569";
const log = { startedAt: new Date().toISOString(), dramaId, steps: [] };
const step = (name, data) => {
  log.steps.push({ at: new Date().toISOString(), name, ...data });
  console.log(name, JSON.stringify(data).slice(0, 1500));
};

const browser = await chromium.launch({
  executablePath: "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const context = await browser.newContext({ locale: "zh-TW", viewport: { width: 1366, height: 800 } });
const page = await context.newPage();

// 主框架 document 請求：用來判斷站內路由是否整頁重載
const mainDocs = [];
const notable = [];
page.on("request", (r) => {
  const u = r.url();
  if (r.resourceType() === "document" && r.frame() === page.mainFrame()) mainDocs.push({ at: Date.now(), url: u });
  if (/ima3|imasdk|\/gampad\/ads|pubads|\.m3u8|\.mpd|video\.js|videojs|shaka|hls|widevine|license/i.test(u))
    notable.push({ type: r.resourceType(), url: u.split("?")[0] });
});
// 在頁面腳本執行前掛 history hook，記錄 pushState / replaceState / popstate
await context.addInitScript(() => {
  window.__probeHistory = [];
  for (const k of ["pushState", "replaceState"]) {
    const orig = history[k];
    history[k] = function (...a) {
      window.__probeHistory.push({ k, url: String(a[2] ?? ""), t: Date.now() });
      return orig.apply(this, a);
    };
  }
  window.addEventListener("popstate", () => window.__probeHistory.push({ k: "popstate", url: location.href, t: Date.now() }));
  window.__probeNavMarker = Math.random();
});

await page.goto("https://www.linetv.tw/", { waitUntil: "domcontentloaded", timeout: 45000 });
await page.waitForTimeout(5000);
const marker0 = await page.evaluate(() => window.__probeNavMarker);
const docsBefore = mainDocs.length;

// SPA 點擊進入劇集頁
const dramaLink = page.locator(`a[href^="/drama/${dramaId}"]`).first();
await dramaLink.scrollIntoViewIfNeeded().catch(() => {});
await dramaLink.click({ timeout: 15000 }).catch(async (e) => {
  step("drama-click-failed", { err: String(e).slice(0, 300) });
  await page.goto(`https://www.linetv.tw/drama/${dramaId}`, { waitUntil: "domcontentloaded" });
});
await page.waitForTimeout(5000);
step("drama-page", {
  url: page.url(),
  sameDocument: (await page.evaluate(() => window.__probeNavMarker)) === marker0,
  newMainDocRequests: mainDocs.slice(docsBefore),
  history: await page.evaluate(() => window.__probeHistory),
});
await page.screenshot({ path: `${OUT}drama.jpg`, type: "jpeg", quality: 50 });
const dramaInfo = await page.evaluate(() => ({
  title: document.title,
  epLinks: [...new Set([...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")))]
    .filter((h) => /eps|episode|play/i.test(h))
    .slice(0, 15),
  buttons: [...document.querySelectorAll("button, [role=button]")].map((b) => b.innerText.trim()).filter(Boolean).slice(0, 30),
  textSample: document.body.innerText.slice(0, 800),
}));
step("drama-info", dramaInfo);

// 進入第一個集數連結（SPA 點擊）
const docsBefore2 = mainDocs.length;
const epHref = dramaInfo.epLinks[0];
if (epHref) {
  await page.locator(`a[href="${epHref}"]`).first().click({ timeout: 15000 }).catch(async (e) => {
    step("ep-click-failed", { err: String(e).slice(0, 300) });
    await page.goto(new URL(epHref, "https://www.linetv.tw").href, { waitUntil: "domcontentloaded" });
  });
}
await page.waitForTimeout(3000);
step("play-page", {
  url: page.url(),
  sameDocument: (await page.evaluate(() => window.__probeNavMarker)) === marker0,
  newMainDocRequests: mainDocs.slice(docsBefore2),
  history: await page.evaluate(() => window.__probeHistory),
});

const sample = () =>
  page.evaluate(() => {
    const cls = (sel) => document.querySelectorAll(sel).length;
    const v = document.getElementById("player_html5_api");
    const videos = [...document.querySelectorAll("video")].map((x) => ({
      id: x.id,
      cls: x.className,
      src: (x.currentSrc || x.src || "").slice(0, 80),
      paused: x.paused,
      t: Math.round(x.currentTime * 10) / 10,
      dur: x.duration,
      parentCls: x.parentElement?.className?.toString().slice(0, 200),
    }));
    const vjsClasses = new Set();
    const adClasses = new Set();
    for (const el of document.querySelectorAll("[class]")) {
      for (const c of el.classList) {
        if (/^vjs-/.test(c)) vjsClasses.add(c);
        if (/ad|ima|preroll|quality|overlay/i.test(c)) adClasses.add(c);
      }
    }
    return {
      url: location.href,
      hasPlayerHtml5Api: !!v,
      playerHtml5ApiTag: v?.tagName,
      imaAdContainer: cls(".player_ima-ad-container"),
      pauseAdPc: cls(".vjs-overlay-pause-ad-pc"),
      qualityCover: cls(".vjs-overlay-quality-cover"),
      videoJsGlobal: typeof window.videojs,
      imaGlobal: typeof window.google?.ima,
      videos,
      vjsClasses: [...vjsClasses].sort(),
      adLikeClasses: [...adClasses].sort().slice(0, 120),
      iframes: [...document.querySelectorAll("iframe")].map((f) => (f.src || "").split("?")[0]).filter(Boolean).slice(0, 20),
      textSample: document.body.innerText.slice(0, 400),
    };
  });

const samples = [];
for (let i = 0; i < 30; i++) {
  const s = await sample().catch((e) => ({ err: String(e) }));
  samples.push({ i, at: new Date().toISOString(), ...s });
  if (i === 2) await page.screenshot({ path: `${OUT}play-early.jpg`, type: "jpeg", quality: 50 });
  if (i === 15) await page.screenshot({ path: `${OUT}play-mid.jpg`, type: "jpeg", quality: 50 });
  await page.waitForTimeout(2000);
}
await page.screenshot({ path: `${OUT}play-late.jpg`, type: "jpeg", quality: 50 });

// 鍵盤監聽器（CDP DOMDebugger.getEventListeners），僅讀取
const cdp = await context.newCDPSession(page);
const listeners = {};
for (const expr of ["window", "document", "document.getElementById('player_html5_api')", "document.querySelector('.video-js')"]) {
  try {
    const { result } = await cdp.send("Runtime.evaluate", { expression: expr });
    if (!result.objectId) {
      listeners[expr] = null;
      continue;
    }
    const { listeners: ls } = await cdp.send("DOMDebugger.getEventListeners", { objectId: result.objectId });
    listeners[expr] = ls
      .filter((l) => /key/.test(l.type))
      .map((l) => ({ type: l.type, useCapture: l.useCapture, scriptId: l.scriptId, line: l.lineNumber }));
  } catch (e) {
    listeners[expr] = String(e).slice(0, 200);
  }
}
step("key-listeners", listeners);

// 播放器容器 DOM 摘錄（去除 src 參數）
const domExcerpt = await page.evaluate(() => {
  const root = document.querySelector(".video-js") || document.getElementById("player_html5_api")?.parentElement || document.querySelector("video")?.parentElement;
  if (!root) return null;
  const clone = root.cloneNode(true);
  for (const el of clone.querySelectorAll("[src]")) el.setAttribute("src", el.getAttribute("src").split("?")[0]);
  return clone.outerHTML.slice(0, 20000);
});
if (domExcerpt) writeFileSync(`${OUT}player-dom-excerpt.html`, domExcerpt);

log.samples = samples;
log.notableRequests = [...new Map(notable.map((n) => [n.url, n])).values()].slice(0, 80);
log.mainDocs = mainDocs;
writeFileSync(`${OUT}play.json`, JSON.stringify(log, null, 2));
console.log("samples summary", samples.map((s) => [s.i, s.hasPlayerHtml5Api, s.imaAdContainer, s.pauseAdPc, s.qualityCover, s.videos?.length].join(",")).join(" | "));
await browser.close();
