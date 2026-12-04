// YouTube 公開頁唯讀探查腳本（T272）
// 用途：觀察 DOM / 鍵盤事件 / SPA 事件 / video 狀態，不登入、不留言、不保存 cookie。
// 執行：node youtube/research/site-probe/probe.mjs
// 產出：youtube/research/site-probe/results.json 與 *.png 截圖
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";

const OUT = dirname(fileURLToPath(import.meta.url));
const CHROME = "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = { startedAt: new Date().toISOString(), env: {}, pages: {} };

// ---------- 注入到每個 frame 的觀察碼（只加監聽、不改行為） ----------
const INIT = () => {
  const d = (n) => {
    if (!n) return null;
    if (n === window) return "window";
    if (n === document) return "document";
    if (typeof ShadowRoot !== "undefined" && n instanceof ShadowRoot) return `#shadow-root(${d(n.host)})`;
    if (!n.tagName) return String(n.nodeName);
    let s = n.tagName.toLowerCase();
    if (n.id) s += `#${n.id}`;
    if (n.classList && n.classList.length) s += `.${[...n.classList].slice(0, 3).join(".")}`;
    if (n.isContentEditable) s += "[contenteditable]";
    return s;
  };
  window.__probeDesc = d;
  window.__probe = { log: [], nav: [], history: [] };
  const mk = (label) => (e) => {
    const path = e.composedPath();
    window.__probe.log.push({
      label,
      key: e.key,
      code: e.code,
      target: d(e.target),
      active: d(document.activeElement),
      defaultPrevented: e.defaultPrevented,
      eventPhase: e.eventPhase,
      pathLen: path.length,
      path: path.slice(0, 8).map(d),
    });
  };
  window.addEventListener("keydown", mk("window-capture"), true);
  document.addEventListener("keydown", mk("document-capture"), true);
  document.addEventListener("keydown", mk("document-bubble"), false);
  window.addEventListener("keydown", mk("window-bubble"), false);
  const navEvents = [
    "yt-navigate",
    "yt-navigate-start",
    "yt-navigate-redirect",
    "yt-navigate-cache",
    "yt-navigate-finish",
    "yt-page-data-fetched",
    "yt-page-data-will-update",
    "yt-page-data-updated",
    "yt-page-type-changed",
    "yt-player-updated",
    "yt-load-start",
    "popstate",
  ];
  for (const ev of navEvents) {
    window.addEventListener(
      ev,
      (e) => {
        const v = document.querySelector("video");
        window.__probe.nav.push({
          ev,
          target: d(e.target),
          url: location.href,
          t: Math.round(performance.now()),
          detailType: e.detail === null ? "null" : typeof e.detail,
          detailKeys: e.detail && typeof e.detail === "object" ? Object.keys(e.detail).slice(0, 12) : null,
          videoSrcPrefix: v ? String(v.src).slice(0, 30) : null,
        });
      },
      true,
    );
  }
  window.__activeVideo = () => {
    const vs = [...document.querySelectorAll("video")];
    return vs.find((v) => v.readyState > 0 && v.getBoundingClientRect().width > 0) || vs[0] || null;
  };
  for (const fn of ["pushState", "replaceState"]) {
    const orig = History.prototype[fn];
    History.prototype[fn] = function (...args) {
      window.__probe.history.push({ fn, url: String(args[2]), t: Math.round(performance.now()) });
      return orig.apply(this, args);
    };
  }
};

// ---------- page 端輔助 ----------
const snapshot = () => {
  const d = window.__probeDesc;
  const mp = document.querySelectorAll("#movie_player");
  const legacy = document.querySelector("#movie_player > div.html5-video-container > video");
  const vids = [...document.querySelectorAll("video")].map((v) => ({
    desc: d(v),
    parentChain: [v.parentElement, v.parentElement?.parentElement, v.parentElement?.parentElement?.parentElement].map(d),
    closestPlayer: d(v.closest(".html5-video-player")),
    paused: v.paused,
    currentTime: v.currentTime,
    duration: v.duration,
    seekable: [...Array(v.seekable.length).keys()].map((i) => [v.seekable.start(i), v.seekable.end(i)]),
    readyState: v.readyState,
    srcPrefix: String(v.src).slice(0, 30),
    visible: v.getBoundingClientRect().width > 0,
  }));
  const shadowHosts = [...document.querySelectorAll("*")].filter((e) => e.shadowRoot);
  const player = document.querySelector("#movie_player");
  const apiNames = ["getCurrentTime", "getDuration", "seekTo", "seekBy", "getVideoData", "getPlayerState", "getMediaReferenceTime", "getProgressState", "isAtLiveHead", "seekToLiveHead"];
  let videoData = null;
  try {
    const vd = player?.getVideoData?.();
    if (vd) videoData = { keys: Object.keys(vd).slice(0, 40), isLive: vd.isLive, video_id: vd.video_id, isListed: vd.isListed };
  } catch (e) {
    videoData = `ERR ${e}`;
  }
  let progress = null;
  try {
    progress = player?.getProgressState?.() ?? null;
  } catch (e) {
    progress = `ERR ${e}`;
  }
  return {
    url: location.href,
    title: document.title,
    movie_player_count: mp.length,
    movie_player_classes: player ? [...player.classList] : null,
    ad_classes: player ? [...player.classList].filter((c) => /ad/.test(c)) : null,
    shorts_player: !!document.querySelector("#shorts-player"),
    html5_player_ids: [...document.querySelectorAll(".html5-video-player")].map(d),
    legacy_selector_matches: !!legacy,
    legacy_selector_is_first_video: legacy === document.querySelector("video"),
    video_count: vids.length,
    videos: vids,
    player_api: player ? Object.fromEntries(apiNames.map((n) => [n, typeof player[n]])) : null,
    player_api_duration: player?.getDuration?.() ?? null,
    player_api_currentTime: player?.getCurrentTime?.() ?? null,
    videoData,
    progress,
    activeElement: d(document.activeElement),
    shadow_hosts_count: shadowHosts.length,
    shadow_hosts_sample: shadowHosts.slice(0, 10).map(d),
    ytd_app: !!document.querySelector("ytd-app"),
    contenteditable_count: document.querySelectorAll("[contenteditable]").length,
    live_badge: !!document.querySelector(".ytp-live-badge"),
  };
};

const videoState = () => {
  const v = window.__activeVideo();
  if (!v) return null;
  return {
    t: Math.round(v.currentTime * 100) / 100,
    paused: v.paused,
    volume: Math.round(v.volume * 100) / 100,
    muted: v.muted,
    rate: v.playbackRate,
    active: window.__probeDesc(document.activeElement),
    url: location.href,
    readyState: v.readyState,
    api: (() => {
      const p = v.closest(".html5-video-player");
      try {
        return p?.getCurrentTime ? Math.round(p.getCurrentTime() * 100) / 100 : null;
      } catch {
        return null;
      }
    })(),
    apiVolume: v.closest(".html5-video-player")?.getVolume?.() ?? null,
    adShowing: !!v.closest(".html5-video-player")?.classList.contains("ad-showing"),
    player: window.__probeDesc(v.closest(".html5-video-player")),
  };
};

// 等待廣告自然播完（不跳過、不操作廣告），且 video.duration 與 player API duration 一致
async function waitContent(frame, timeout = 240000) {
  try {
    await frame.waitForFunction(
      () => {
        const p = document.querySelector("#movie_player");
        const v = p?.querySelector("video");
        if (!p || !v || p.classList.contains("ad-showing")) return false;
        const api = p.getDuration?.();
        return v.readyState >= 2 && Number.isFinite(v.duration) && Math.abs(v.duration - api) < 2;
      },
      null,
      { timeout, polling: 1000 },
    );
    return true;
  } catch {
    return false;
  }
}

// ---------- node 端輔助 ----------
async function waitVideo(frame, timeout = 30000) {
  try {
    await frame.waitForFunction(
      () => {
        const v = document.querySelector("#movie_player video") || document.querySelector("video");
        return v && v.readyState >= 1 && Number.isFinite(v.duration) ? true : v && v.readyState >= 1;
      },
      null,
      { timeout },
    );
    return true;
  } catch {
    return false;
  }
}

async function cdpListeners(page) {
  const cdp = await page.context().newCDPSession(page);
  const scripts = new Map();
  cdp.on("Debugger.scriptParsed", (e) => scripts.set(e.scriptId, e.url));
  await cdp.send("Debugger.enable");
  await sleep(500);
  const targets = {
    window: "window",
    document: "document",
    html: "document.documentElement",
    body: "document.body",
    "ytd-app": "document.querySelector('ytd-app')",
    "#movie_player": "document.querySelector('#movie_player')",
    video: "document.querySelector('#movie_player video') || document.querySelector('video')",
  };
  const out = {};
  for (const [name, expr] of Object.entries(targets)) {
    const r = await cdp.send("Runtime.evaluate", { expression: expr });
    if (!r.result.objectId) {
      out[name] = "not found";
      continue;
    }
    const { listeners } = await cdp.send("DOMDebugger.getEventListeners", { objectId: r.result.objectId, depth: 0 });
    out[name] = listeners
      .filter((l) => /^key/.test(l.type))
      .map((l) => ({
        type: l.type,
        useCapture: l.useCapture,
        passive: l.passive,
        script: (scripts.get(l.scriptId) || l.scriptId || "").replace(/^https:\/\/www\.youtube\.com/, ""),
        line: l.lineNumber,
        col: l.columnNumber,
      }));
  }
  await cdp.send("Debugger.disable");
  await cdp.detach();
  return out;
}

async function keyTest(page, frame, keys, { focus = "body", resetTime = 60 } = {}) {
  const rows = [];
  for (const key of keys) {
    const ad = await frame.evaluate(() => !!window.__activeVideo()?.closest(".html5-video-player")?.classList.contains("ad-showing"));
    if (ad) {
      rows.push({ key, focus, skipped: "ad-showing，未操作" });
      continue;
    }
    // 用 YouTube player API 重設位置（直接寫 video.currentTime 會讓播放器內部時間暫時不同步，見 run2）
    await frame.evaluate(
      async ({ focus, resetTime }) => {
        const v = window.__activeVideo();
        const p = v?.closest(".html5-video-player");
        if (p?.pauseVideo) p.pauseVideo();
        else v?.pause();
        if (p?.seekTo && resetTime != null) {
          const dur = p.getDuration();
          p.seekTo(Math.min(resetTime, dur > 0 ? dur / 2 : resetTime), true);
        }
        const t0 = Date.now();
        while (Date.now() - t0 < 6000) {
          const vv = window.__activeVideo();
          if (vv && vv.readyState >= 2 && !vv.seeking) break;
          await new Promise((r) => setTimeout(r, 200));
        }
        if (focus === "body") document.activeElement?.blur?.();
        if (focus === "player") (p || document.querySelector("#movie_player"))?.focus();
        window.__probe.log = [];
      },
      { focus, resetTime },
    );
    await sleep(800);
    const before = await frame.evaluate(videoState);
    await page.keyboard.press(key);
    await sleep(1000);
    const after = await frame.evaluate(videoState);
    const log = await frame.evaluate(() => window.__probe.log.filter((l) => l.key !== "Shift"));
    rows.push({
      key,
      focus,
      before,
      after,
      dt: before && after ? Math.round((after.t - before.t) * 100) / 100 : null,
      dtApi: before?.api != null && after?.api != null ? Math.round((after.api - before.api) * 100) / 100 : null,
      reached: log.map((l) => `${l.label}${l.defaultPrevented ? "(dp)" : ""}`),
      target: log[0]?.target ?? null,
      path: log[0]?.path ?? null,
    });
  }
  return rows;
}

async function sampleAds(frame, ms = 8000) {
  const samples = [];
  for (let i = 0; i < ms / 500; i++) {
    samples.push(
      await frame.evaluate(() => {
        const p = document.querySelector("#movie_player");
        const v = document.querySelector("#movie_player video");
        return {
          i: Math.round(performance.now()),
          adClasses: p ? [...p.classList].filter((c) => /ad-/.test(c)) : null,
          videoAdsChildren: document.querySelector("#movie_player .video-ads")?.childElementCount ?? null,
          adModuleChildren: document.querySelector("#movie_player .ytp-ad-module")?.childElementCount ?? null,
          playerOverlayAd: !!document.querySelector(".ytp-ad-player-overlay, .ytp-ad-player-overlay-layout"),
          skipButton: !!document.querySelector(".ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button"),
          duration: v?.duration ?? null,
          currentTime: v ? Math.round(v.currentTime * 10) / 10 : null,
          apiDuration: p?.getDuration?.() ?? null,
          videoId: p?.getVideoData?.()?.video_id ?? null,
        };
      }),
    );
    await sleep(500);
  }
  const adSamples = samples.filter((s) => s.adClasses && s.adClasses.length);
  return { sawAd: adSamples.length > 0, adSamples: adSamples.slice(0, 6), first: samples[0], last: samples.at(-1) };
}

async function shot(page, name) {
  try {
    await page.screenshot({ path: join(OUT, name) });
  } catch (e) {
    console.error("screenshot fail", name, e.message);
  }
}

async function guard(name, fn) {
  results.pages[name] = {};
  try {
    Object.assign(results.pages[name], await fn(results.pages[name]));
  } catch (e) {
    results.pages[name].error = String(e?.stack || e);
  }
  writeFileSync(join(OUT, "results.json"), JSON.stringify(results, null, 2));
  console.log("done", name);
}

const KEYS = ["h", "Shift+H", "j", "l", "k", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "5", "0"];

// ---------- main ----------
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const context = await browser.newContext({ locale: "zh-TW", timezoneId: "Asia/Taipei", viewport: { width: 1366, height: 860 } });
await context.addInitScript(INIT);
const page = await context.newPage();
results.env = { browser: browser.version(), ua: await page.evaluate(() => navigator.userAgent), headless: true };

// 0. 從搜尋結果挑選公開影片（觀察得到，而非猜 ID）
let watchHref = null;
let liveHref = null;
await guard("discover", async () => {
  await page.goto("https://www.youtube.com/results?search_query=lofi+music", { waitUntil: "domcontentloaded" });
  await page.waitForSelector('a[href^="/watch?v="]', { timeout: 30000 });
  await sleep(2000);
  const info = await page.evaluate(() => {
    const items = [...document.querySelectorAll("ytd-video-renderer")].map((r) => ({
      href: r.querySelector('a#thumbnail[href^="/watch?v="], a[href^="/watch?v="]')?.getAttribute("href"),
      badges: r.innerText.match(/直播|LIVE|觀看人數/g),
      title: r.querySelector("#video-title")?.textContent?.trim(),
    }));
    return { url: location.href, items: items.slice(0, 12) };
  });
  liveHref = info.items.find((i) => i.badges && i.href)?.href ?? null;
  watchHref = info.items.find((i) => !i.badges && i.href)?.href ?? null;
  return { ...info, watchHref, liveHref };
});

// 1. 一般 watch
await guard("watch", async (W) => {
  await page.goto(`https://www.youtube.com${watchHref}`, { waitUntil: "domcontentloaded" });
  const ok = await waitVideo(page);
  await page.evaluate(() => {
    window.__firstVideo = document.querySelector("#movie_player video");
  });
  const ads = await sampleAds(page, 8000);
  // 等廣告自然播完（不主動跳過）
  const t0 = Date.now();
  const contentReady = await waitContent(page);
  ads.waitedMs = Date.now() - t0;
  ads.contentReady = contentReady;
  ads.sameVideoElementAfterAd = await page.evaluate(() => document.querySelector("#movie_player video") === window.__firstVideo);
  if (!contentReady) throw new Error("廣告後正片未就緒，中止 watch 測試");
  await sleep(1500);
  W.ads = ads;
  const snap = (W.snap = await page.evaluate(snapshot));
  await shot(page, "watch.png");
  const listeners = (W.listeners = await cdpListeners(page));
  const keysBody = (W.keysBody = await keyTest(page, page, KEYS, { focus: "body" }));
  const keysPlayer = (W.keysPlayer = await keyTest(page, page, ["h", "j", "l", "ArrowRight", "5"], { focus: "player" }));
  // 攔截實驗：window capture 對 l 呼叫 stopPropagation，觀察 YouTube 是否仍處理
  await page.evaluate(() => {
    window.__blockL = (e) => {
      if (e.key === "l") e.stopPropagation();
    };
    window.addEventListener("keydown", window.__blockL, true);
  });
  const interceptL = (W.interceptL = await keyTest(page, page, ["l"], { focus: "body" }));
  await page.evaluate(() => {
    window.removeEventListener("keydown", window.__blockL, true);
    window.__blockL2 = (e) => {
      if (e.key === "l") e.preventDefault();
    };
    window.addEventListener("keydown", window.__blockL2, true);
  });
  const preventL = (W.preventL = await keyTest(page, page, ["l"], { focus: "body" }));
  await page.evaluate(() => window.removeEventListener("keydown", window.__blockL2, true));
  // 舊版作法：video.currentTime += 90（僅在非廣告狀態執行）
  const legacySkip = await page.evaluate(async () => {
    const p = document.querySelector("#movie_player");
    const v = document.querySelector("#movie_player > div.html5-video-container > video");
    const st = (label) => ({
      label,
      t: v.currentTime,
      duration: v.duration,
      readyState: v.readyState,
      ended: v.ended,
      api: p.getCurrentTime(),
      apiDuration: p.getDuration(),
      ad: p.classList.contains("ad-showing"),
      sameVideo: document.querySelector("#movie_player video") === v,
    });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const steps = [];
    try {
      if (p.classList.contains("ad-showing")) return "skipped: ad-showing";
      v.pause();
      v.currentTime = 10;
      await wait(800);
      steps.push(st("set currentTime=10"));
      v.currentTime += 90;
      await wait(800);
      steps.push(st("currentTime += 90"));
      p.seekTo(10, true);
      await wait(800);
      steps.push(st("seekTo(10)"));
      p.seekTo(p.getCurrentTime() + 90, true);
      await wait(800);
      steps.push(st("seekTo(cur+90)"));
      if (Number.isFinite(v.duration)) {
        v.currentTime = v.duration + 100;
        await wait(1200);
        steps.push(st("currentTime = duration+100"));
      } else steps.push({ label: "duration not finite, skip overflow test", duration: String(v.duration) });
      await wait(1500);
      steps.push(st("after overflow +1.5s"));
    } catch (e) {
      steps.push({ error: String(e), ...st("error") });
    }
    return steps;
  });
  // 搜尋框焦點
  const searchSel = await page.evaluate(() => {
    const c = ["input#search", 'input[name="search_query"]', "yt-searchbox input", "ytd-searchbox input"];
    return c.map((s) => ({ s, found: !!document.querySelector(s) }));
  });
  const sel = searchSel.find((x) => x.found)?.s;
  let searchKeys = null;
  if (sel) {
    await page.evaluate(() => document.querySelector("#movie_player video").pause());
    await page.locator(sel).first().click();
    const rows = await keyTest(page, page, ["h", "k", "j", "5"], { focus: "keep", resetTime: 60 });
    searchKeys = { rows, inputValue: await page.locator(sel).first().inputValue() };
    await page.locator(sel).first().fill("");
    await page.keyboard.press("Escape");
  }
  // 留言區（只觀察，不點擊）
  await page.evaluate(() => window.scrollTo(0, 900));
  await sleep(4000);
  const comments = await page.evaluate(() => ({
    comments: !!document.querySelector("ytd-comments, #comments"),
    simplebox: !!document.querySelector("#simplebox-placeholder"),
    contenteditable: [...document.querySelectorAll("[contenteditable]")].map(window.__probeDesc).slice(0, 5),
  }));
  await page.evaluate(() => window.scrollTo(0, 0));
  // SPA 換片
  const spa = await page.evaluate(() => {
    window.__probe.nav = [];
    window.__probe.history = [];
    window.__oldVideo = document.querySelector("#movie_player video");
    window.__oldPlayer = document.querySelector("#movie_player");
    const cur = new URL(location.href).searchParams.get("v");
    const a = [...document.querySelectorAll('#secondary a[href^="/watch?v="], #related a[href^="/watch?v="]')].find(
      (x) => new URL(x.href).searchParams.get("v") !== cur && x.getBoundingClientRect().width > 0,
    );
    return { href: a?.getAttribute("href") ?? null };
  });
  if (spa.href) {
    await page.locator(`a[href="${spa.href}"]`).first().click();
    await page.waitForFunction((h) => location.href.includes(new URL(h, location.href).searchParams.get("v")), spa.href, { timeout: 20000 });
    await sleep(4000);
    spa.contentReady = await waitContent(page);
    Object.assign(
      spa,
      await page.evaluate(() => ({
        url: location.href,
        sameVideoElement: document.querySelector("#movie_player video") === window.__oldVideo,
        samePlayerElement: document.querySelector("#movie_player") === window.__oldPlayer,
        oldVideoStillConnected: window.__oldVideo?.isConnected,
        nav: window.__probe.nav,
        history: window.__probe.history,
        video_count: document.querySelectorAll("video").length,
      })),
    );
  }
  return { loaded: ok, ads, snap, listeners, keysBody, keysPlayer, interceptL, preventL, legacySkip, searchSel, searchKeys, comments, spa };
});

// 2. Shorts
await guard("shorts", async () => {
  await page.goto("https://www.youtube.com/shorts", { waitUntil: "domcontentloaded" });
  const ok = await waitVideo(page);
  await sleep(3000);
  const snap = await page.evaluate(snapshot);
  await shot(page, "shorts.png");
  const listeners = await cdpListeners(page);
  const keys = await keyTest(page, page, ["h", "j", "l", "k", "ArrowLeft", "ArrowRight", "5"], { focus: "body", resetTime: 3 });
  const nav = await page.evaluate(() => {
    window.__probe.nav = [];
    window.__probe.history = [];
    window.__oldVideo = window.__activeVideo();
    return location.href;
  });
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.keyboard.press("ArrowDown");
  await sleep(5000);
  const after = await page.evaluate(() => ({
    url: location.href,
    sameVideoElement: window.__activeVideo() === window.__oldVideo,
    activePlayer: window.__probeDesc(window.__activeVideo()?.closest(".html5-video-player")),
    nav: window.__probe.nav,
    history: window.__probe.history,
    video_count: document.querySelectorAll("video").length,
    shorts_player_count: document.querySelectorAll("#shorts-player").length,
  }));
  return { loaded: ok, snap, listeners, keys, nextShort: { from: nav, ...after } };
});

// 3. 直播
await guard("live", async () => {
  const target = liveHref ? `https://www.youtube.com${liveHref}` : "https://www.youtube.com/@LofiGirl/live";
  await page.goto(target, { waitUntil: "domcontentloaded" });
  const ok = await waitVideo(page);
  try {
    await page.waitForFunction(() => !document.querySelector("#movie_player")?.classList.contains("ad-showing"), null, { timeout: 240000, polling: 1000 });
  } catch {}
  await sleep(4000);
  const snap = await page.evaluate(snapshot);
  await shot(page, "live.png");
  const skip = await page.evaluate(async () => {
    if (document.querySelector("#movie_player").classList.contains("ad-showing")) return "skipped: ad-showing";
    const v = document.querySelector("#movie_player video");
    const range = (x) => [...Array(x.length).keys()].map((i) => [x.start(i), x.end(i)]);
    const b = { t: v.currentTime, seekable: range(v.seekable), duration: v.duration };
    v.currentTime += 90;
    await new Promise((r) => setTimeout(r, 800));
    const a = { t: v.currentTime, seekable: range(v.seekable) };
    v.currentTime -= 90;
    await new Promise((r) => setTimeout(r, 800));
    const back = { t: v.currentTime };
    return { before: b, afterPlus90: a, afterMinus90: back };
  });
  const keys = await keyTest(page, page, ["h", "j", "l"], { focus: "body", resetTime: null });
  return { target, loaded: ok, snap, skip, keys };
});

// 4. embed：直接開與 iframe 內
await guard("embed", async () => {
  const id = new URL(`https://www.youtube.com${watchHref}`).searchParams.get("v");
  const out = { id };
  await page.goto(`https://www.youtube.com/embed/${id}`, { waitUntil: "domcontentloaded", referer: "https://example.com/" });
  await page.waitForSelector("#movie_player", { timeout: 20000 }).catch(() => {});
  await sleep(3000);
  out.direct = await page.evaluate(snapshot);
  await shot(page, "embed-direct.png");
  // iframe：用 route 偽造宿主頁（不連 example.com）
  const host = await context.newPage();
  await host.route("https://example.com/host", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html><body><h1>host</h1><iframe id="f" width="800" height="450" src="https://www.youtube.com/embed/${id}?autoplay=1&mute=1" allow="autoplay; encrypted-media; fullscreen" referrerpolicy="strict-origin-when-cross-origin"></iframe></body></html>`,
    }),
  );
  await host.goto("https://example.com/host");
  await sleep(2000);
  const frame = host.frames().find((f) => f.url().includes("/embed/"));
  out.iframeFrameUrl = frame?.url() ?? null;
  if (frame) {
    out.iframeLoaded = await waitVideo(frame, 25000);
    out.iframeContentReady = await waitContent(frame, 120000);
    await sleep(2000);
    out.iframe = await frame.evaluate(snapshot);
    await host.locator("#f").click({ position: { x: 400, y: 200 } });
    await sleep(1500);
    out.iframeKeys = await keyTest(host, frame, ["h", "j", "l", "k"], { focus: "player" });
    out.topLevelKeyWhileIframeFocused = await host.evaluate(() => ({ activeElement: document.activeElement?.tagName }));
  }
  await shot(host, "embed-iframe.png");
  await host.close();
  return out;
});

results.finishedAt = new Date().toISOString();
writeFileSync(join(OUT, "results.json"), JSON.stringify(results, null, 2));
await context.close(); // 不保存 storageState / cookie
await browser.close();
console.log("all done");
