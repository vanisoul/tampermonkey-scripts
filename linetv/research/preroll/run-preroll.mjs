// LINE TV preroll 處理方式實測（唯讀實站實驗；T261）
// 不登入（只按「直接觀看」關閉登入提示）、不點擊廣告、不存 cookie/token；每次執行用全新 browser context。
// 情境：
//   A：不處理（對照）
//   B：舊 1.0.0 做法：document-idle 後延遲 3 秒掛載，之後每 1 秒 removeChild
//      .player_ima-ad-container 與 .vjs-overlay-pause-ad-pc（模擬 src/line-tv-tools.tsx 的行為）
//   BL：同 B 的移除動作，但等 IMA 廣告 video 真的開始播放（ad:playing）後才啟動每 1 秒移除，
//       模擬「廣告已在播放時舊碼才生效」的時序（例如登入使用者自動播放、或掛載 3 秒延遲尚未結束）
//   C：只用 CSS 隱藏 .player_ima-ad-container（display:none !important）
// 用法：node linetv/research/preroll/run-preroll.mjs <A|B|BL|C> <runNo> [episodePath]
// 輸出：linetv/research/preroll/runs/<情境>-<runNo>.json（第三方 URL 一律去掉 query）
import { chromium } from "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";
import { mkdirSync, writeFileSync } from "node:fs";

const scenario = (process.argv[2] || "A").toUpperCase();
const runNo = process.argv[3] || "1";
const epPath = process.argv[4] || "/drama/23569/eps/1";
if (!["A", "B", "BL", "C"].includes(scenario)) throw new Error("scenario 必須是 A/B/BL/C");
const OUT = new URL("./runs/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const stripQuery = (s) => String(s).replace(/(https?:\/\/[^\s?#"')]+)[?#][^\s"')]*/g, "$1");

// 在每個 frame 的 document-start 注入：取樣器 + 情境處理
const initScript = (scenario) => {
  if (window.top !== window) return; // 只在主 frame 做（同舊碼關心的範圍；IMA bridge iframe 為跨網域）
  const now = () => Math.round(performance.now());
  const R = (window.__pr = { scenario, t0: null, events: [], samples: [], removals: { ima: 0, pauseAd: 0 }, adVideos: [] });
  const ev = (type, data) => R.events.push({ ms: now(), type, ...data });

  if (scenario === "C") {
    // document-start 時 documentElement 可能還不存在，等它出現再插入
    const add = () => {
      const st = document.createElement("style");
      st.textContent = ".player_ima-ad-container{display:none !important}";
      (document.head || document.documentElement).appendChild(st);
      ev("css-hide-installed", {});
    };
    if (document.documentElement) add();
    else {
      const mo = new MutationObserver(() => {
        if (document.documentElement) {
          mo.disconnect();
          add();
        }
      });
      mo.observe(document, { childList: true });
    }
  }
  if (scenario === "B" || scenario === "BL") {
    const removeByClass = (cls, key) => {
      const els = document.getElementsByClassName(cls);
      while (els.length > 0) {
        els[0].parentNode.removeChild(els[0]);
        R.removals[key]++;
        ev("legacy-remove", { cls });
      }
    };
    const startInterval = () => {
      ev("legacy-mounted", {});
      setInterval(() => {
        removeByClass("player_ima-ad-container", "ima");
        removeByClass("vjs-overlay-pause-ad-pc", "pauseAd");
      }, 1000);
    };
    if (scenario === "B") {
      const mount = () => setTimeout(startInterval, 3000);
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
      else mount();
    } else {
      R.onAdPlaying = () => {
        if (R.blStarted) return;
        R.blStarted = true;
        startInterval();
      };
    }
  }

  // 追蹤廣告 video（即使被移出 DOM 也保留參照，才能看出是否仍在背景播放）
  const hookVideo = (v, role) => {
    if (v.__prHooked) return;
    v.__prHooked = role;
    if (role === "ad") R.adVideos.push(v);
    for (const type of ["play", "playing", "pause", "ended", "waiting", "stalled", "error", "volumechange", "loadedmetadata", "emptied"]) {
      v.addEventListener(type, () => {
        ev(`${role}:${type}`, {
          t: Math.round(v.currentTime * 10) / 10,
          dur: Number.isFinite(v.duration) ? Math.round(v.duration * 10) / 10 : null,
          muted: v.muted,
          vol: v.volume,
          connected: v.isConnected,
          err: v.error?.code,
        });
        if (type === "playing" && role === "ad") R.onAdPlaying?.();
      });
    }
  };
  const scan = () => {
    const main = document.getElementById("player_html5_api");
    if (main) hookVideo(main, "main");
    for (const v of document.querySelectorAll(".player_ima-ad-container video, .ima-ad-container video")) hookVideo(v, "ad");
  };
  const vjsAdTokens = () => {
    const vjs = document.querySelector(".video-js");
    if (!vjs) return null;
    return [...vjs.classList].filter((c) => /^vjs-(ad-|has-started|playing|paused|waiting|ended|seeking|error)/.test(c)).sort().join(" ");
  };
  let lastCls = null;
  let tick = 0;
  const sample = () => {
    scan();
    const cls = vjsAdTokens();
    if (cls !== lastCls) {
      ev("vjs-class", { cls });
      lastCls = cls;
    }
    tick++;
    if (tick % 4 !== 0) return; // 約每 1 秒一筆完整樣本
    const main = document.getElementById("player_html5_api");
    const ima = document.querySelector(".player_ima-ad-container");
    const imaCs = ima && getComputedStyle(ima);
    const pa = document.querySelector(".vjs-overlay-pause-ad-pc");
    R.samples.push({
      ms: now(),
      main: main && { paused: main.paused, t: Math.round(main.currentTime * 10) / 10, muted: main.muted, vol: main.volume, rs: main.readyState },
      ima: ima ? { display: imaCs.display, w: Math.round(ima.getBoundingClientRect().width) } : "absent",
      ads: R.adVideos.map((v) => ({
        paused: v.paused,
        t: Math.round(v.currentTime * 10) / 10,
        dur: Number.isFinite(v.duration) ? Math.round(v.duration * 10) / 10 : null,
        muted: v.muted,
        vol: v.volume,
        connected: v.isConnected,
        hasSrc: !!v.currentSrc,
      })),
      pauseAd: pa ? (pa.classList.contains("vjs-hidden") ? "hidden" : getComputedStyle(pa).display) : "absent",
      errorDisplay: document.querySelector(".vjs-error-display:not(.vjs-hidden)")?.innerText?.slice(0, 120) || null,
    });
  };
  setInterval(sample, 250);
};

const browser = await chromium.launch({
  executablePath: "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const context = await browser.newContext({ locale: "zh-TW", viewport: { width: 1366, height: 800 } });
await context.addInitScript(initScript, scenario);
const page = await context.newPage();
const consoleMsgs = [];
page.on("console", (m) => {
  if (["error", "warning"].includes(m.type())) consoleMsgs.push({ at: Date.now(), type: m.type(), text: stripQuery(m.text()).slice(0, 300) });
});
page.on("pageerror", (e) => consoleMsgs.push({ at: Date.now(), type: "pageerror", text: stripQuery(e.message).slice(0, 300) }));

// 廣告相關請求與失敗請求（只記 host+path，不記 query）
const net = { adRequests: [], failed: [] };
const AD_RE = /imasdk\.googleapis\.com|pubads\.g\.doubleclick\.net\/gampad\/ads|googlevideo|gcdn\.2mdn\.net|pagead|doubleclick\.net\/pcs\/view|\/api\/ads/;
const t0Wall = { v: null };
page.on("request", (r) => {
  const u = r.url().split(/[?#]/)[0];
  if (AD_RE.test(u)) net.adRequests.push({ at: Date.now(), type: r.resourceType(), url: u.slice(0, 160) });
});
page.on("requestfailed", (r) => net.failed.push({ at: Date.now(), url: r.url().split(/[?#]/)[0].slice(0, 160), err: r.failure()?.errorText }));

const log = { scenario, runNo, epPath, startedAt: new Date().toISOString() };
await page.goto(`https://www.linetv.tw${epPath}`, { waitUntil: "domcontentloaded", timeout: 45000 });
await page.waitForTimeout(6000);

// t0：按「直接觀看」的時間點（之前的探查顯示按下後就會自動開始 preroll）
const t0 = await page.evaluate(() => (window.__pr.t0 = Math.round(performance.now())));
t0Wall.v = Date.now();
const watch = page.getByText("直接觀看", { exact: true });
log.directWatch = (await watch.count()) > 0;
if (log.directWatch) await watch.first().click({ timeout: 10000 }).catch((e) => (log.directWatchErr = String(e).slice(0, 200)));
await page.waitForTimeout(2500);
const started = await page.evaluate(() => document.querySelector(".video-js")?.classList.contains("vjs-has-started"));
if (!started) {
  log.bigPlayClicked = true;
  await page.locator(".vjs-big-play-button").first().click({ timeout: 3000 }).catch((e) => (log.bigPlayErr = String(e).slice(0, 160)));
}

// 觀察到主片開始播放後再多 12 秒，最長 OBSERVE_MS（預設 60 秒）
const deadline = Date.now() + Number(process.env.OBSERVE_MS || 60000);
let mainStartWall = null;
let adShot = false;
while (Date.now() < deadline) {
  if (!adShot) {
    const adPlaying = await page.evaluate(() =>
      window.__pr.adVideos.some((v) => !v.paused && v.currentTime > 1),
    );
    if (adPlaying) {
      adShot = true;
      await page.screenshot({ path: `${OUT}${scenario}-${runNo}-during-ad.jpg`, type: "jpeg", quality: 40 });
    }
  }
  const m = await page.evaluate(() => {
    const v = document.getElementById("player_html5_api");
    return v && { paused: v.paused, t: v.currentTime };
  });
  if (m && !m.paused && m.t > 0.5 && !mainStartWall) mainStartWall = Date.now();
  if (mainStartWall && Date.now() - mainStartWall > 12000) break;
  await page.waitForTimeout(500);
}
await page.screenshot({ path: `${OUT}${scenario}-${runNo}-playing.jpg`, type: "jpeg", quality: 40 });

// 暫停 → 3 秒 → 再播放 → 4 秒，檢查主片是否正常前進
const pr = {};
const mainState = () =>
  page.evaluate(() => {
    const v = document.getElementById("player_html5_api");
    const pa = document.querySelector(".vjs-overlay-pause-ad-pc");
    return {
      ms: Math.round(performance.now()),
      paused: v?.paused,
      t: v && Math.round(v.currentTime * 10) / 10,
      pauseAd: pa ? (pa.classList.contains("vjs-hidden") ? "hidden" : getComputedStyle(pa).display) : "absent",
    };
  });
if (mainStartWall) {
  await page.hover(".video-js").catch(() => {});
  pr.beforePause = await mainState();
  await page.locator(".vjs-play-control").first().click({ timeout: 5000 }).catch((e) => (pr.pauseErr = String(e).slice(0, 160)));
  await page.waitForTimeout(800);
  pr.paused800 = await mainState();
  await page.waitForTimeout(2500);
  pr.paused3300 = await mainState();
  await page.screenshot({ path: `${OUT}${scenario}-${runNo}-paused.jpg`, type: "jpeg", quality: 40 });
  await page.hover(".video-js").catch(() => {});
  await page.locator(".vjs-play-control").first().click({ timeout: 5000 }).catch((e) => (pr.resumeErr = String(e).slice(0, 160)));
  await page.waitForTimeout(1000);
  pr.resumed1000 = await mainState();
  await page.waitForTimeout(3000);
  pr.resumed4000 = await mainState();
  pr.resumeAdvanced = pr.resumed4000.paused === false && pr.resumed4000.t > pr.paused3300.t + 2;
} else {
  // 主片始終沒開始：模擬使用者點一次控制列播放鈕，看能否自行恢復（只點播放器控制，不點廣告）
  const rec = {};
  rec.before = await mainState();
  await page.hover(".video-js").catch(() => {});
  rec.controlBar = await page.evaluate(() => {
    const el = document.querySelector(".vjs-control-bar");
    const pc = document.querySelector(".vjs-play-control");
    const cs = (x) => x && { display: getComputedStyle(x).display, visibility: getComputedStyle(x).visibility, opacity: getComputedStyle(x).opacity };
    return { bar: cs(el), playControl: cs(pc) };
  });
  await page.locator(".vjs-play-control").first().click({ timeout: 5000 }).catch((e) => (rec.clickErr = String(e).replace(/\x1b\[[0-9;]*m/g, "").slice(0, 700)));
  await page.waitForTimeout(5000);
  rec.after5000 = await mainState();
  if (!(rec.after5000.paused === false && rec.after5000.t > 1)) {
    // 第二招：焦點放在播放器上按空白鍵（站方 videojs-hotkeys 會處理播放/暫停）
    await page.locator(".video-js").first().focus().catch(() => {});
    await page.keyboard.press(" ");
    await page.waitForTimeout(5000);
    rec.afterSpace5000 = await mainState();
  }
  rec.vjsClass = await page.evaluate(() => document.querySelector(".video-js")?.className);
  const fin = rec.afterSpace5000 || rec.after5000;
  rec.recovered = fin.paused === false && fin.t > 1;
  await page.screenshot({ path: `${OUT}${scenario}-${runNo}-recovery.jpg`, type: "jpeg", quality: 40 });
  log.recoveryAttempt = rec;
}
log.pauseResume = pr;

const R = await page.evaluate(() => {
  const { adVideos, ...rest } = window.__pr;
  return rest;
});
// 轉成相對 t0（按「直接觀看」）的毫秒
const rel = (x) => ({ ...x, ms: x.ms - t0 });
log.t0PerfMs = t0;
log.removals = R.removals;
log.events = R.events.map(rel);
log.samples = R.samples.map(rel);
log.pauseResume = Object.fromEntries(Object.entries(pr).map(([k, v]) => [k, v && typeof v === "object" ? rel(v) : v]));
if (log.recoveryAttempt) {
  for (const k of ["before", "after5000", "afterSpace5000"]) if (log.recoveryAttempt[k]) log.recoveryAttempt[k] = rel(log.recoveryAttempt[k]);
}
log.console = consoleMsgs.map((m) => ({ ...m, ms: m.at - t0Wall.v }));
log.network = {
  adRequests: net.adRequests.map((x) => ({ ...x, ms: x.at - t0Wall.v })),
  failed: net.failed.map((x) => ({ ...x, ms: x.at - t0Wall.v })),
};

// 摘要
const first = (pred) => log.events.find(pred)?.ms ?? null;
log.summary = {
  mainFirstPlayingMs: first((e) => e.type === "main:playing" && e.ms > 0),
  firstAdPlayingMs: first((e) => e.type === "ad:playing"),
  lastAdEndedOrPauseMs: [...log.events].reverse().find((e) => /^ad:(ended|pause)$/.test(e.type))?.ms ?? null,
  adDurations: [...new Set(log.events.filter((e) => e.type === "ad:loadedmetadata").map((e) => e.dur))],
  adPlayedWhileDisconnected: log.events.some((e) => e.type === "ad:playing" && e.connected === false) ||
    log.samples.some((s) => s.ads?.some((a) => !a.paused && !a.connected)),
  adMutedEver: log.samples.some((s) => s.ads?.some((a) => !a.paused && (a.muted || a.vol === 0))),
  vjsClassTimeline: log.events.filter((e) => e.type === "vjs-class").map((e) => `${e.ms}ms ${e.cls}`),
  finalMain: log.samples.at(-1)?.main,
  removals: log.removals,
  pauseAdVisibleWhenPaused: pr.paused800?.pauseAd,
  resumeAdvanced: pr.resumeAdvanced ?? null,
  recoveredByPlayClick: log.recoveryAttempt ? log.recoveryAttempt.recovered : null,
  consoleErrorCount: consoleMsgs.filter((m) => m.type !== "warning").length,
  pageErrors: consoleMsgs.filter((m) => m.type === "pageerror").map((m) => m.text),
  failedRequests: Object.entries(
    log.network.failed.reduce((acc, x) => ((acc[`${x.url} ${x.err}`] = (acc[`${x.url} ${x.err}`] || 0) + 1), acc), {}),
  ).map(([k, n]) => `${n}× ${k}`),
  adRequestCount: log.network.adRequests.length,
};
console.log(JSON.stringify(log.summary, null, 2));
writeFileSync(`${OUT}${scenario}-${runNo}.json`, JSON.stringify(log, null, 2));
await browser.close();
