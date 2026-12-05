// T300 診斷：腳本以 video.currentTime = cur + 90 跳出緩衝範圍後，播放器在 headless 下的狀態。
// 對照組：YouTube player API seekTo(cur+90)、原生鍵（l×1）、腳本設定秒數 5（緩衝範圍內）。
// 每組都用全新 context；只在非 .ad-showing 時操作。
// 執行：node youtube/research/live-test/seek-diag.mjs [method...]
import { writeFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CHROME, HERE, OBSERVER, PLAYWRIGHT, buildInjection, scriptSha256, sleep } from "./lib.mjs";

const { chromium } = await import(PLAYWRIGHT);
const OUT = join(HERE, "seek-diag.json");
const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : {};
const results = { ...prev, startedAt: new Date().toISOString(), runs: prev.runs || {} };
const live = JSON.parse(readFileSync(join(HERE, "results.json"), "utf8"));
const WATCH = `https://www.youtube.com${live.discover.watchHref}`;
const methods = process.argv.slice(2).length ? process.argv.slice(2) : ["script-h-90", "api-seekTo-90", "native-5-key", "script-h-5s-in-buffer"];
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });

const sample = () => {
  const p = document.querySelector("#movie_player");
  const v = document.querySelector("#movie_player > div.html5-video-container > video");
  const b = [];
  if (v) for (let i = 0; i < v.buffered.length; i++) b.push([Math.round(v.buffered.start(i) * 10) / 10, Math.round(v.buffered.end(i) * 10) / 10]);
  let ps = null;
  let api = null;
  try {
    ps = p.getPlayerState();
    api = Math.round(p.getCurrentTime() * 10) / 10;
  } catch {}
  return {
    ms: Math.round(performance.now()),
    t: v ? Math.round(v.currentTime * 10) / 10 : null,
    api,
    rs: v?.readyState,
    ns: v?.networkState,
    paused: v?.paused,
    seeking: v?.seeking,
    dur: v?.duration,
    buffered: b,
    err: v?.error ? { code: v.error.code, msg: v.error.message } : null,
    srcPrefix: v ? String(v.src).slice(0, 20) : null,
    playerState: ps,
    ad: p?.classList.contains("ad-showing"),
    errorOverlay: document.querySelector(".ytp-error")?.innerText?.slice(0, 120) || null,
    spinner: !!document.querySelector(".ytp-spinner") && getComputedStyle(document.querySelector(".ytp-spinner")).display !== "none",
    toast: document.querySelector("[data-youtube-enhancer-toast]")?.textContent ?? null,
  };
};

for (const method of methods) {
  const context = await browser.newContext({ locale: "zh-TW", timezoneId: "Asia/Taipei", viewport: { width: 1366, height: 860 } });
  await context.addInitScript(OBSERVER);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Page.enable");
  const preset = method === "script-h-5s-in-buffer" ? { "youtubeEnhancer.skipSeconds": 5 } : {};
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: buildInjection("isolated", { preset }), worldName: "tampermonkey-sim" });
  const R = (results.runs[method] = { at: new Date().toISOString(), scriptSha256: scriptSha256() });
  try {
    await page.goto(WATCH, { waitUntil: "domcontentloaded" });
    // 等正片穩定播放 8 秒以上（廣告自然播完，不操作）
    const t0 = Date.now();
    let s;
    while (Date.now() - t0 < 300000) {
      s = await page.evaluate(sample);
      if (!s.ad && s.rs >= 3 && !s.paused && s.t >= 8 && s.dur > 300) break;
      await sleep(1000);
    }
    R.waitMs = Date.now() - t0;
    R.ready = s;
    if (s.ad) throw new Error("仍在廣告");
    await page.evaluate(() => document.activeElement?.blur?.());
    if (method.startsWith("script-h")) await page.keyboard.press("h");
    else if (method === "api-seekTo-90") await page.evaluate(() => {
      const p = document.querySelector("#movie_player");
      if (!p.classList.contains("ad-showing")) p.seekTo(p.getCurrentTime() + 90, true);
    });
    else if (method === "native-5-key") await page.keyboard.press("5"); // YouTube 自己跳到 50%（遠離緩衝）
    R.samples = [];
    for (let i = 0; i < 25; i++) {
      R.samples.push(await page.evaluate(sample));
      await sleep(i < 5 ? 300 : 1000);
    }
    await page.screenshot({ path: join(HERE, `seek-diag-${method}.png`) });
  } catch (e) {
    R.error = String(e?.stack || e);
  }
  writeFileSync(OUT, JSON.stringify(results, null, 2));
  console.log("done", method, R.error ?? "", JSON.stringify(R.samples?.at(-1)));
  await context.close();
}
await browser.close();
