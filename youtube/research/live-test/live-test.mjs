// T300 YouTube Enhancer 實站驗收（Playwright＋Chromium headless，未登入）
// 執行：node youtube/research/live-test/live-test.mjs [scenario...]
//   scenario 可選：watch spa mini pages search live shorts embed mainmode（不給＝全部）
// 產出：youtube/research/live-test/results.json、*.png
// 規則：不登入、不存 cookie、不繞過 CAPTCHA；遇 .ad-showing 時只按觸發鍵觀察，不 seek／不暫停／不點廣告。
let page_reloads = 0;
import { writeFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CHROME, HERE, OBSERVER, PLAYWRIGHT, buildInjection, readState, scriptSha256, sleep } from "./lib.mjs";

const { chromium } = await import(PLAYWRIGHT);
const RESULTS = join(HERE, "results.json");
const only = new Set(process.argv.slice(2));
const want = (n) => only.size === 0 || only.has(n);
const results = existsSync(RESULTS) && only.size ? JSON.parse(readFileSync(RESULTS, "utf8")) : { scenarios: {} };
results.env = results.env || {};
results.env.scriptSha256 = scriptSha256();
const save = () => writeFileSync(RESULTS, JSON.stringify(results, null, 2));

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required"],
});

/** 建立一個新 context＋page，依 mode 注入腳本。 */
async function openPage(mode = "isolated", opts = {}) {
  const context = await browser.newContext({ locale: "zh-TW", timezoneId: "Asia/Taipei", viewport: { width: 1366, height: 860 } });
  await context.addInitScript(OBSERVER);
  const consoleMsgs = [];
  const pageErrors = [];
  const page = await context.newPage();
  page.on("console", (m) => {
    const text = m.text();
    if (/YouTube Enhancer|tm-|GM_/.test(text) || m.type() === "debug") consoleMsgs.push({ type: m.type(), text: text.slice(0, 300) });
  });
  page.on("pageerror", (e) => pageErrors.push(String(e).slice(0, 300)));
  if (mode === "isolated") {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Page.enable");
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: buildInjection("isolated", opts), worldName: "tampermonkey-sim" });
    page.__cdp = cdp;
  } else {
    await context.addInitScript({ content: buildInjection("main", opts) });
  }
  page.__console = consoleMsgs;
  page.__errors = pageErrors;
  return { context, page };
}

const st = (page) => page.evaluate(readState);
const ad = (page) => page.evaluate(() => !!document.querySelector("#movie_player")?.classList.contains("ad-showing"));
const shot = async (page, name) => {
  try {
    await page.screenshot({ path: join(HERE, name) });
    return name;
  } catch (e) {
    return `screenshot fail: ${e.message}`;
  }
};
const clearLogs = (page) =>
  page.evaluate(() => {
    window.__lt.keys = [];
    window.__lt.toasts = [];
  });
const logs = (page) => page.evaluate(() => ({ keys: window.__lt.keys, toasts: window.__lt.toasts }));

/** 等廣告自然播完、正片就緒（不操作廣告）。回傳是否成功與等待毫秒、期間看到的廣告樣本。 */
async function waitContent(page, timeout = 300000) {
  const t0 = Date.now();
  let sawAd = false;
  let polls = 0;
  while (Date.now() - t0 < timeout) {
    const s = await page.evaluate(() => {
      const p = document.querySelector("#movie_player");
      const v = document.querySelector("#movie_player > div.html5-video-container > video");
      if (!p || !v) return { ready: false };
      const isAd = p.classList.contains("ad-showing");
      const errEl = document.querySelector(".ytp-error");
      if (!isAd && errEl && getComputedStyle(errEl).display !== "none" && errEl.offsetParent !== null) return { ad: false, broken: true, ready: false };
      const api = p.getDuration?.();
      return { ad: isAd, rs: v.readyState, t: v.currentTime, dur: v.duration, api, paused: v.paused, ready: !isAd && v.readyState >= 2 && Number.isFinite(v.duration) && Math.abs(v.duration - api) < 2 };
    });
    if (s.ad) sawAd = true;
    if (++polls % 10 === 0) console.log("  waitContent", JSON.stringify(s));
    if (s.ready) return { ok: true, waitedMs: Date.now() - t0, sawAd };
    if (s.broken) return { ok: false, broken: true, waitedMs: Date.now() - t0, sawAd };
    await sleep(1000);
  }
  return { ok: false, waitedMs: Date.now() - t0, sawAd };
}

/** 準備：只在非廣告時用 player API seek 到指定位置並播放，等到不在 seeking；設定焦點。 */
// headless 限制（見 seek-diag.json）：任何跳出已緩衝範圍的 seek（含 YouTube 原生 5 鍵、player API seekTo）
// 都會讓播放器進入「發生錯誤，請重新整理」狀態。所以每次測試前若播放器壞了就重新載入頁面，
// 並且只把起點設在已緩衝範圍內（預設 10 秒）。
async function prepare(page, { at = 10, focus = "body", play = true } = {}) {
  let w = await waitContent(page, 120000);
  const bad = await page.evaluate(() => {
    const v = document.querySelector("#movie_player > div.html5-video-container > video");
    return !v || v.readyState < 2 || !Number.isFinite(v.duration);
  });
  if (!w.ok || bad) {
    page_reloads++;
    const u = new URL(page.url());
    u.searchParams.delete("t");
    console.log("  reload (player broken/not ready)", u.href);
    await page.goto(u.href, { waitUntil: "domcontentloaded" });
    w = await waitContent(page);
    if (!w.ok) throw new Error("重新載入後正片仍未就緒");
    await page.waitForFunction(() => {
      const v = document.querySelector("#movie_player > div.html5-video-container > video");
      return v && v.currentTime > 3 && !document.querySelector("#movie_player").classList.contains("ad-showing");
    }, null, { timeout: 60000, polling: 500 }).catch(() => {});
  }
  const r = await page.evaluate(
    async ({ at, focus, play }) => {
      const p = document.querySelector("#movie_player");
      const v = document.querySelector("#movie_player > div.html5-video-container > video");
      if (p.classList.contains("ad-showing")) return "ad";
      if (at != null) p.seekTo(at, true);
      if (play) p.playVideo();
      const t0 = Date.now();
      while (Date.now() - t0 < 8000) {
        if (v.readyState >= 3 && !v.seeking) break;
        await new Promise((r) => setTimeout(r, 200));
      }
      if (focus === "body") document.activeElement?.blur?.();
      if (focus === "player") p.focus();
      return "ok";
    },
    { at, focus, play },
  );
  if (r === "ad") return prepare(page, { at, focus, play });
  await sleep(700);
  await clearLogs(page);
}

/** 按鍵並觀察：before／after（300ms）／after3s（續播），keys 到達紀錄與吐司紀錄。 */
async function pressObserve(page, key, { settle = 400, late = 3000 } = {}) {
  const before = await st(page);
  console.log("  press", key, JSON.stringify({ t: before.t, rs: before.readyState, ad: before.ad, active: before.active }));
  await page.keyboard.press(key);
  await sleep(settle);
  const after = await st(page);
  const lg = await logs(page);
  await sleep(late);
  const later = await st(page);
  return {
    key,
    before: pick(before),
    after: pick(after),
    later: pick(later),
    dt: round(after.t - before.t),
    elapsed: after.now - before.now,
    dtLater: round(later.t - after.t),
    laterElapsed: later.now - after.now,
    toasts: lg.toasts,
    reached: [...new Set(lg.keys.filter((k) => k.key.toLowerCase() === key.split("+").at(-1).toLowerCase()).map((k) => `${k.label}${k.dp ? "(dp)" : ""}`))],
    activeSame: before.active === after.active,
  };
}
const round = (x) => (typeof x === "number" ? Math.round(x * 100) / 100 : x);
const pick = (s) => ({
  t: s.t,
  api: s.api,
  paused: s.paused,
  seeking: s.seeking,
  readyState: s.readyState,
  muted: s.muted,
  volume: s.volume,
  ad: s.ad,
  adCreated: s.adCreated,
  active: s.active,
  fullscreen: s.fullscreen,
  toastNow: s.toastNow,
  url: s.url,
  store: s.tm?.store,
  scrollY: s.scrollY,
});

async function guard(name, fn) {
  if (!want(name)) return;
  console.log("start", name, new Date().toISOString());
  const R = (results.scenarios[name] = { startedAt: new Date().toISOString(), scriptSha256: scriptSha256() });
  try {
    await fn(R);
  } catch (e) {
    R.error = String(e?.stack || e);
  }
  R.finishedAt = new Date().toISOString();
  save();
  console.log("done", name, R.error ? `ERROR ${R.error.split("\n")[0]}` : "");
}

/** 選單操作：觸發第 idx 個選單，回應 prompt 為 answer（null = 取消）。 */
async function menu(page, idx, answer) {
  await clearLogs(page);
  const handler = async (dlg) => {
    if (answer === null) await dlg.dismiss();
    else await dlg.accept(answer);
  };
  page.once("dialog", handler);
  const dialogInfo = page.waitForEvent("dialog", { timeout: 5000 }).then((d) => ({ type: d.type(), message: d.message(), def: d.defaultValue() })).catch(() => null);
  await page.evaluate((i) => {
    document.documentElement.setAttribute("data-tm-invoke", String(i));
    document.dispatchEvent(new CustomEvent("tm-invoke-menu"));
  }, idx);
  const info = await dialogInfo;
  await sleep(300);
  const s = await st(page);
  const lg = await logs(page);
  return { answer, dialog: info, toasts: lg.toasts.map((t) => t.text), store: s.tm?.store, menu: s.tm?.menu, registerCalls: s.tm?.registerCalls };
}

// ---------------------------------------------------------------------------
// 0. 探索公開影片（由搜尋結果取得，不猜 ID）
// ---------------------------------------------------------------------------
async function discover() {
  if (results.discover?.watchHref && only.size) return results.discover;
  const { context, page } = await openPage("isolated");
  results.env.browser = browser.version();
  results.env.ua = await page.evaluate(() => navigator.userAgent);
  const pick2 = async (q) => {
    await page.goto(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('a[href^="/watch?v="]', { timeout: 30000 });
    await sleep(2500);
    return page.evaluate(() =>
      [...document.querySelectorAll("ytd-video-renderer")].map((r) => ({
        href: r.querySelector('a[href^="/watch?v="]')?.getAttribute("href"),
        live: !!(r.innerText.match(/直播|LIVE|正在觀看/) && r.querySelector(".badge-style-type-live-now-alternate, [aria-label*='直播'], .yt-badge-shape--thumbnail-live, badge-shape")),
        badges: r.innerText.match(/直播|LIVE|正在觀看/g),
        title: r.querySelector("#video-title")?.textContent?.trim(),
      })),
    );
  };
  const vod = await pick2("lofi music");
  const live = await pick2("lofi hip hop radio live");
  await context.close();
  const watchHref = vod.find((i) => !i.badges && i.href)?.href?.split("&")[0];
  const liveHref = live.find((i) => i.badges && i.href)?.href?.split("&")[0];
  results.discover = { watchHref, liveHref, vod: vod.slice(0, 8), live: live.slice(0, 8) };
  save();
  return results.discover;
}

const D = await discover();
console.log("discover", D.watchHref, D.liveHref);
const WATCH = `https://www.youtube.com${D.watchHref}`;

// ---------------------------------------------------------------------------
// watch 頁主要情境：#5 #12/#13 #1 #2 #3 #4 #19 #21 #22 #20 #6 #43 #23-#37 #11
// ---------------------------------------------------------------------------
await guard("watch", async (R) => {
  const { context, page } = await openPage("isolated");
  // #5：DOMContentLoaded 後立即按 h（若此時是廣告則記錄為 #12 觀察）
  await page.goto(WATCH, { waitUntil: "domcontentloaded" });
  const early = [];
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    const s = await st(page);
    if (s.tm?.injectedAt != null && Number.isFinite(s.dur) && s.readyState >= 2) break;
    await sleep(100);
  }
  R.injection = (await st(page)).tm;
  {
    const s0 = await st(page);
    R.early = { msSinceGoto: Date.now() - t0, state: pick(s0) };
    // 只按 h，不做其他操作（廣告中也只按 h）
    const r = await pressObserve(page, "h", { late: 2000 });
    early.push(r);
    R.early.press = r;
  }
  await shot(page, "watch-early.png");
  // 若看到廣告，持續觀察；每次廣告中只按 h（#12），不 seek
  R.adPresses = [];
  for (let i = 0; i < 3 && (await ad(page)); i++) {
    await clearLogs(page);
    const r = await pressObserve(page, "h", { late: 1500 });
    R.adPresses.push(r);
    if (i === 0) await shot(page, "watch-ad-toast.png");
  }
  R.waitContent = await waitContent(page);
  R.afterAdState = pick(await st(page));
  // 隔離世界看不到頁面掛在元素上的方法（SPEC §4 第 10 步的推論）
  await page.evaluate(() => document.dispatchEvent(new CustomEvent("tm-isolated-probe")));
  R.isolatedProbe = (await st(page)).tm?.isolatedProbe;

  // #1 body 焦點按 h
  await prepare(page, { at: 10, focus: "body" });
  R.s1_h = await pressObserve(page, "h");
  await shot(page, "watch-h-toast.png");
  // #2 Shift+H
  await prepare(page, { at: 10, focus: "body" });
  R.s2_shiftH = await pressObserve(page, "Shift+H");
  // #3 Ctrl/Alt/Meta+H
  R.s3 = [];
  for (const k of ["Control+h", "Alt+h", "Meta+h"]) {
    await prepare(page, { at: 10, focus: "body" });
    R.s3.push(await pressObserve(page, k, { late: 500 }));
  }
  // #4 長按 1 秒（Playwright：已按下的鍵再 down 會帶 repeat=true）
  await prepare(page, { at: 10, focus: "body" });
  {
    const before = await st(page);
    await page.keyboard.down("h");
    for (let i = 0; i < 10; i++) {
      await sleep(100);
      await page.keyboard.down("h");
    }
    await page.keyboard.up("h");
    await sleep(400);
    const after = await st(page);
    const lg = await logs(page);
    R.s4_longpress = {
      before: pick(before),
      after: pick(after),
      dt: round(after.t - before.t),
      elapsed: after.now - before.now,
      keydowns: lg.keys.filter((k) => k.label.startsWith("window-capture") && k.key === "h").map((k) => k.repeat),
      toasts: lg.toasts,
    };
  }
  // #19 焦點在 #movie_player
  await prepare(page, { at: 10, focus: "player" });
  R.s19_player = await pressObserve(page, "h");
  // #21 焦點不變＋Tab 不停在吐司
  R.s21 = {};
  for (const focus of ["body", "player"]) {
    await prepare(page, { at: 10, focus });
    const r = await pressObserve(page, "h", { late: 0 });
    await page.keyboard.press("Tab");
    await sleep(150);
    const tab = await page.evaluate(() => ({
      active: window.__lt.d(document.activeElement),
      activeIsToast: !!document.activeElement?.hasAttribute?.("data-youtube-enhancer-toast"),
      toastStillThere: !!document.querySelector("[data-youtube-enhancer-toast]"),
    }));
    R.s21[focus] = { before: r.before.active, after: r.after.active, same: r.activeSame, toast: r.toasts, afterTab: tab };
  }
  // #20 原生快捷鍵回歸（body 與 #movie_player 焦點）；每鍵前確認不在廣告
  R.s20 = {};
  for (const focus of ["body", "player"]) {
    R.s20[focus] = [];
    for (const k of ["j", "l", "k", "ArrowLeft", "ArrowRight", "5", "0", "m"]) {
      await prepare(page, { at: 10, focus });
      const r = await pressObserve(page, k, { late: 300 });
      R.s20[focus].push({
        key: k,
        dt: r.dt,
        pausedBefore: r.before.paused,
        pausedAfter: r.after.paused,
        mutedBefore: r.before.muted,
        mutedAfter: r.after.muted,
        tBefore: r.before.t,
        tAfter: r.after.t,
        reached: r.reached,
        toasts: r.toasts,
        activeSame: r.activeSame,
      });
      if (k === "m" && r.after.muted !== r.before.muted) await page.keyboard.press("m"); // 還原靜音狀態（非廣告時）
    }
  }
  // #22 焦點 #movie_player：先 baseline（不按 h）k、←、↑；再按 h 後同序列
  R.s22 = {};
  for (const withH of [false, true]) {
    await prepare(page, { at: 10, focus: "player" });
    const seq = [];
    if (withH) seq.push(await pressObserve(page, "h", { late: 300 }));
    for (const k of ["k", "ArrowLeft", "ArrowUp"]) {
      if (await ad(page)) break;
      const r = await pressObserve(page, k, { late: 300 });
      seq.push({ key: k, dt: r.dt, paused: [r.before.paused, r.after.paused], volume: [r.before.volume, r.after.volume], active: [r.before.active, r.after.active], reached: r.reached });
    }
    R.s22[withH ? "withH" : "baseline"] = seq.map((x) => (x.before ? { key: x.key, dt: x.dt, toasts: x.toasts.map((t) => t.text), active: [x.before.active, x.after.active] } : x));
    // 還原音量（↑ 會 +5%）
    await page.evaluate(() => document.querySelector("#movie_player")?.setVolume?.(100));
  }
  // #6 搜尋框輸入 h
  {
    await prepare(page, { at: 10, focus: "body" });
    const sel = 'input[name="search_query"]';
    await page.locator(sel).first().click();
    await clearLogs(page);
    const r = await pressObserve(page, "h", { late: 500 });
    R.s6_search = { dt: r.dt, toasts: r.toasts, value: await page.locator(sel).first().inputValue(), active: r.after.active, reached: r.reached };
    await shot(page, "watch-search-h.png");
    await page.locator(sel).first().fill("");
    await page.keyboard.press("Escape");
  }
  // #43 全螢幕：按 f 進入（非廣告時），按 h，檢查吐司掛在 fullscreenElement、仍為全螢幕
  {
    await prepare(page, { at: 10, focus: "body" });
    await page.keyboard.press("f");
    await sleep(1500);
    const fs = await st(page);
    R.s43 = { fullscreenAfterF: fs.fullscreen };
    if (fs.fullscreen) {
      await clearLogs(page);
      const r = await pressObserve(page, "h", { late: 0 });
      R.s43.press = { dt: r.dt, toasts: r.toasts, fullscreenAfter: r.after.fullscreen, toastNow: r.after.toastNow };
      R.s43.toastBox = await page.evaluate(() => {
        const el = document.querySelector("[data-youtube-enhancer-toast]");
        if (!el) return null;
        const b = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return { x: b.x, y: b.y, w: b.width, h: b.height, vw: innerWidth, vh: innerHeight, display: cs.display, visibility: cs.visibility, opacity: cs.opacity, inFullscreen: document.fullscreenElement?.contains(el) };
      });
      R.s43.screenshot = await shot(page, "watch-fullscreen-toast.png");
      await sleep(2500);
      await page.keyboard.press("f");
      await sleep(1000);
      R.s43.exitFullscreen = (await st(page)).fullscreen;
    }
  }
  R.pageReloads = page_reloads;
  R.console = page.__console;
  R.pageErrors = page.__errors.filter((e) => /Enhancer|tampermonkey-sim|GM_/.test(e));
  R.pageErrorsAll = page.__errors.length;
  await context.close();
});


// ---------------------------------------------------------------------------
// 選單 #23～#37（GM_info 為 shim 假設值；GM 儲存以 sessionStorage 跨重新載入保留）
// ---------------------------------------------------------------------------
await guard("menu", async (R) => {
  const { context, page } = await openPage("isolated");
  await page.goto(WATCH, { waitUntil: "domcontentloaded" });
  R.wait = await waitContent(page);
  page_reloads = 0;
  // 選單 #23～#37、#42（shim 的 GM_info 是假設值，只驗腳本端邏輯）
  {
    await prepare(page, { at: 10, focus: "body", play: true });
    const M = (R.menu = { initial: (await st(page)).tm?.menu });
    M.s23 = await menu(page, 0, "k");
    // #24 按 k：+90 且不暫停
    await prepare(page, { at: 10, focus: "body" });
    M.s24 = await pressObserve(page, "k");
    // #25 按住 k 1 秒
    await prepare(page, { at: 10, focus: "body" });
    {
      const before = await st(page);
      await page.keyboard.down("k");
      const pausedDuring = [];
      for (let i = 0; i < 10; i++) {
        await sleep(100);
        await page.keyboard.down("k");
        pausedDuring.push((await st(page)).paused);
      }
      await page.keyboard.up("k");
      await sleep(400);
      const after = await st(page);
      const lg = await logs(page);
      M.s25 = { dt: round(after.t - before.t), elapsed: after.now - before.now, pausedDuring, pausedAfter: after.paused, toasts: lg.toasts.map((t) => t.text) };
    }
    // #27 Ctrl+K：腳本不動作（事件到 YouTube）
    await prepare(page, { at: 10, focus: "body" });
    M.s27 = await pressObserve(page, "Control+k", { late: 300 });
    M.s28 = await menu(page, 0, "H");
    await prepare(page, { at: 10, focus: "body" });
    M.s28_press = await pressObserve(page, "h", { late: 300 });
    M.s29 = await menu(page, 0, " h ");
    M.s30 = await menu(page, 0, " ");
    M.s31a = await menu(page, 0, "hh");
    M.s31b = await menu(page, 0, "👍🏽");
    M.s32 = await menu(page, 0, "😀");
    M.s32_restore = await menu(page, 0, "h");
    M.s34 = await menu(page, 1, " 15 ");
    await prepare(page, { at: 10, focus: "body" });
    M.s34_press = await pressObserve(page, "h", { late: 300 });
    M.s35 = await menu(page, 1, "９０");
    M.s36 = [];
    for (const a of ["90abc", "-30", "0", "1.5", "1e3", "3601"]) M.s36.push(await menu(page, 1, a));
    M.s37a = await menu(page, 1, null);
    M.s37b = await menu(page, 1, "");
    M.final = (await st(page)).tm;
  }
  // #11 片尾前 30 秒按 h（非廣告時）：夾到片尾、吐司 +90
  R.pageReloads = page_reloads;
  await context.close();
});

// ---------------------------------------------------------------------------
// #11 片尾（短片以 /watch?v= 開啟）
// ---------------------------------------------------------------------------
await guard("end", async (R) => {
  const { context, page } = await openPage("isolated");
  // headless 無法 seek 到緩衝外的片尾附近，改用「片長 < 90 秒的短片以 /watch?v= 開啟」：整片在緩衝內，
  // 從約 3 秒處按 h，目標 = 3+90 > 片長 → 應夾到片尾。短片 ID 由 /shorts 站方隨機導向取得。
  {
    const short = await browser.newContext({ locale: "zh-TW" });
    const sp = await short.newPage();
    let shortId = null;
    for (let i = 0; i < 4 && !shortId; i++) {
      await sp.goto("https://www.youtube.com/shorts", { waitUntil: "domcontentloaded" });
      await sp.waitForFunction(() => location.pathname.startsWith("/shorts/"), null, { timeout: 30000 }).catch(() => {});
      await sleep(4000);
      const info = await sp.evaluate(() => ({ id: location.pathname.split("/")[2], dur: document.querySelector("#shorts-player video")?.duration }));
      if (info.id && Number.isFinite(info.dur) && info.dur < 180 && info.dur > 40) shortId = info.id;
      R.s11Candidates = [...(R.s11Candidates || []), info];
    }
    await short.close();
    if (shortId) {
      await page.goto(`https://www.youtube.com/watch?v=${shortId}`, { waitUntil: "domcontentloaded" });
      await prepare(page, { at: 3, focus: "body" });
      // 等整片緩衝完成，再 seek 到片尾前 30 秒（仍在緩衝內，避免 headless 緩衝外 seek 失敗）
      await page.waitForFunction(() => {
        const v = document.querySelector("#movie_player > div.html5-video-container > video");
        return v.buffered.length && v.buffered.end(v.buffered.length - 1) >= v.duration - 0.5;
      }, null, { timeout: 60000, polling: 500 }).catch(() => {});
      const dur = await page.evaluate(() => document.querySelector("#movie_player > div.html5-video-container > video").duration);
      R.bufferedBefore = await page.evaluate(() => { const v = document.querySelector("#movie_player > div.html5-video-container > video"); return [...Array(v.buffered.length).keys()].map((i) => [v.buffered.start(i), v.buffered.end(i)]); });
      await prepare(page, { at: Math.max(0, dur - 30), focus: "body" });
      const r = await pressObserve(page, "h", { late: 2500 });
      R.s11 = { shortId, duration: dur, ...r, endedAfter: r.later };
      await shot(page, "watch-s11-end.png");
    } else R.s11 = "找不到片長 40～180 秒的短片";
  }
  await context.close();
});

// ---------------------------------------------------------------------------
// SPA 換片 #10（點相關影片）
// ---------------------------------------------------------------------------
await guard("spa", async (R) => {
  const { context, page } = await openPage("isolated");
  await page.goto(WATCH, { waitUntil: "domcontentloaded" });
  R.wait1 = await waitContent(page);
  await page.evaluate(() => {
    window.__oldVideo = document.querySelector("#movie_player video");
  });
  const href = await page.evaluate(() => {
    const cur = new URL(location.href).searchParams.get("v");
    const a = [...document.querySelectorAll('#secondary a[href^="/watch?v="], #related a[href^="/watch?v="]')].find(
      (x) => new URL(x.href).searchParams.get("v") !== cur && x.getBoundingClientRect().width > 0,
    );
    return a ? a.getAttribute("href") : null;
  });
  R.clickedHref = href;
  if (!href) throw new Error("找不到相關影片連結");
  await page.locator(`#secondary a[href="${href}"], #related a[href="${href}"]`).first().click();
  await page.waitForFunction((h) => location.href.includes(new URL(h, location.href).searchParams.get("v")), href, { timeout: 30000 });
  R.wait2 = await waitContent(page);
  R.sameVideoElement = await page.evaluate(() => document.querySelector("#movie_player video") === window.__oldVideo);
  R.tmAfterSpa = (await st(page)).tm;
  await prepare(page, { at: 10, focus: "body" });
  R.s10 = await pressObserve(page, "h");
  await shot(page, "spa-h-toast.png");
  await context.close();
});

// ---------------------------------------------------------------------------
// 迷你播放器 #16：watch 播放中點 YouTube logo 回首頁
// ---------------------------------------------------------------------------
await guard("mini", async (R) => {
  const { context, page } = await openPage("isolated");
  await page.goto(WATCH, { waitUntil: "domcontentloaded" });
  R.wait = await waitContent(page);
  await prepare(page, { at: 10, focus: "body" });
  await page.locator("ytd-topbar-logo-renderer a, a#logo").first().click();
  await sleep(4000);
  R.afterHome = await page.evaluate(() => ({
    url: location.href,
    miniplayerActive: !!document.querySelector("ytd-miniplayer[active], ytd-miniplayer[enabled][active]"),
    miniplayerExists: !!document.querySelector("ytd-miniplayer"),
    playerInMini: !!document.querySelector("ytd-miniplayer #movie_player"),
    playerRect: (() => {
      const r = document.querySelector("#movie_player")?.getBoundingClientRect();
      return r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null;
    })(),
    videos: document.querySelectorAll("video").length,
  }));
  if (!(await ad(page))) {
    await page.evaluate(() => document.activeElement?.blur?.());
    await clearLogs(page);
    R.s16 = await pressObserve(page, "h");
  } else R.s16 = "ad-showing：只觀察";
  await shot(page, "mini-h.png");
  await context.close();
});

// ---------------------------------------------------------------------------
// #9 首頁／搜尋結果／頻道頁按 h
// ---------------------------------------------------------------------------
await guard("pages", async (R) => {
  const { context, page } = await openPage("isolated");
  R.rows = [];
  for (const url of ["https://www.youtube.com/", "https://www.youtube.com/results?search_query=lofi+music", "https://www.youtube.com/@LofiGirl"]) {
    page.__console.length = 0;
    page.__errors.length = 0;
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await sleep(5000);
    await page.evaluate(() => document.activeElement?.blur?.());
    await clearLogs(page);
    const before = await st(page);
    await page.keyboard.press("h");
    await sleep(800);
    const after = await st(page);
    const lg = await logs(page);
    R.rows.push({
      url,
      injected: before.tm?.injectedAt != null,
      videoBefore: { t: before.t, dur: before.dur },
      videoAfter: { t: after.t, dur: after.dur },
      toasts: lg.toasts,
      reached: [...new Set(lg.keys.map((k) => k.label))],
      scriptConsole: page.__console.filter((m) => /Enhancer/.test(m.text)),
      tmErrors: after.tm?.errors,
      pageErrorsTotal: page.__errors.length,
    });
  }
  await context.close();
});

// ---------------------------------------------------------------------------
// 直播 #14（isolated＋橋接）
// ---------------------------------------------------------------------------
async function liveCase(mode, R) {
  const { context, page } = await openPage(mode);
  const url = D.liveHref ? `https://www.youtube.com${D.liveHref}` : "https://www.youtube.com/@LofiGirl/live";
  R.url = url;
  await page.goto(url, { waitUntil: "domcontentloaded" });
  R.wait = await waitContent(page);
  await sleep(2000);
  await page.evaluate(() => document.dispatchEvent(new CustomEvent("tm-isolated-probe")));
  if (await ad(page)) {
    R.s14 = "ad-showing：只觀察";
  } else {
    await page.evaluate(() => document.activeElement?.blur?.());
    await clearLogs(page);
    const bridgeBefore = (await st(page)).tm?.bridgeCalls;
    const r = await pressObserve(page, "h", { late: 1000 });
    R.s14 = r;
    R.bridgeCallsDelta = (await st(page)).tm?.bridgeCalls - bridgeBefore;
    R.videoData = (await st(page)).videoData;
  }
  R.tm = (await st(page)).tm;
  R.scriptConsole = page.__console.filter((m) => /Enhancer/.test(m.text));
  await shot(page, `live-${mode}.png`);
  await context.close();
}
await guard("live", async (R) => liveCase("isolated", R));
await guard("mainmode", async (R) => {
  R.live = {};
  await liveCase("main", R.live);
  // 主世界模式下 watch #1 也跑一次對照
  const { context, page } = await openPage("main");
  await page.goto(WATCH, { waitUntil: "domcontentloaded" });
  R.watchWait = await waitContent(page);
  await prepare(page, { at: 10, focus: "body" });
  R.watch_h = await pressObserve(page, "h");
  await context.close();
});


// ---------------------------------------------------------------------------
// 廣告 #12／#13：重複載入 watch 頁，遇 .ad-showing 時只按 h 觀察；廣告結束後（ad-created 殘留）再按 h
// ---------------------------------------------------------------------------
await guard("ads", async (R) => {
  const { context, page } = await openPage("isolated");
  R.tries = [];
  for (let i = 0; i < 6 && !R.s12; i++) {
    await page.goto(WATCH, { waitUntil: "domcontentloaded" });
    const t0 = Date.now();
    let seen = false;
    while (Date.now() - t0 < 15000) {
      const s = await st(page);
      if (s.ad && s.readyState >= 2) {
        seen = true;
        break;
      }
      if (!s.ad && s.readyState >= 3 && s.t > 2) break;
      await sleep(250);
    }
    R.tries.push({ i, adSeen: seen });
    if (!seen) continue;
    await page.evaluate(() => document.activeElement?.blur?.());
    await clearLogs(page);
    // 只按 h；不 seek、不暫停、不點廣告
    const r = await pressObserve(page, "h", { late: 1500 });
    R.s12 = r;
    R.s12_adVideo = await page.evaluate(() => {
      const p = document.querySelector("#movie_player");
      const v = document.querySelector("#movie_player > div.html5-video-container > video");
      return { classes: [...p.classList].filter((c) => /ad-/.test(c)), videoDuration: v.duration, apiDuration: p.getDuration() };
    });
    await shot(page, "ads-h-toast.png");
  }
  if (R.s12) {
    R.waitAfterAd = await waitContent(page);
    await sleep(1500);
    const s = await st(page);
    R.s13_state = pick(s);
    R.s13_adCreated = s.adCreated;
    if (!s.ad) {
      await page.evaluate(() => document.activeElement?.blur?.());
      await clearLogs(page);
      R.s13 = await pressObserve(page, "h"); // 正片（不先 seek，維持原播放位置）
    }
  }
  await context.close();
});

// ---------------------------------------------------------------------------
// 直播 #14 重試：逐一嘗試搜尋到的直播，等 video 可播放
// ---------------------------------------------------------------------------
async function liveTry(mode, R) {
  const cands = (D.live || []).filter((x) => x.badges && x.href).map((x) => x.href.split("&")[0]);
  R.tries = [];
  for (const href of cands.slice(0, 4)) {
    const { context, page } = await openPage(mode);
    const url = `https://www.youtube.com${href}`;
    await page.goto(url, { waitUntil: "domcontentloaded" });
    let ok = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      const s = await st(page);
      if (!s.ad && s.readyState >= 2 && Number.isFinite(s.dur) && !s.paused) {
        ok = true;
        break;
      }
      await sleep(1000);
    }
    const s0 = await st(page);
    R.tries.push({ url, playable: ok, state: pick(s0), videoData: s0.videoData });
    if (ok) {
      await page.evaluate(() => document.dispatchEvent(new CustomEvent("tm-isolated-probe")));
      await page.evaluate(() => document.activeElement?.blur?.());
      await clearLogs(page);
      const b0 = (await st(page)).tm?.bridgeCalls ?? 0;
      R.url = url;
      R.s14 = await pressObserve(page, "h", { late: 1500 });
      const s1 = await st(page);
      R.bridgeCallsDelta = (s1.tm?.bridgeCalls ?? 0) - b0;
      R.videoData = s1.videoData;
      R.isolatedProbe = s1.tm?.isolatedProbe;
      R.scriptConsole = page.__console.filter((m) => /Enhancer/.test(m.text));
      R.tmErrors = s1.tm?.errors;
      await shot(page, `live-${mode}.png`);
      await context.close();
      return;
    }
    await context.close();
  }
}
await guard("live2", async (R) => liveTry("isolated", R));
await guard("live2main", async (R) => liveTry("main", R));

// ---------------------------------------------------------------------------
// 迷你播放器 #16 重試：logo 回首頁等較久；不行再用原生 i 鍵開迷你播放器
// ---------------------------------------------------------------------------
await guard("mini2", async (R) => {
  const { context, page } = await openPage("isolated");
  await page.goto(WATCH, { waitUntil: "domcontentloaded" });
  R.wait = await waitContent(page);
  await prepare(page, { at: 10, focus: "body" });
  const miniInfo = () =>
    page.evaluate(() => ({
      url: location.href,
      miniplayerActive: !!document.querySelector("ytd-miniplayer[active]"),
      miniAttrs: document.querySelector("ytd-miniplayer") ? [...document.querySelector("ytd-miniplayer").attributes].map((a) => a.name) : null,
      playerInMini: !!document.querySelector("ytd-miniplayer #movie_player"),
      playerRect: (() => {
        const r = document.querySelector("#movie_player")?.getBoundingClientRect();
        return r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null;
      })(),
    }));
  await page.keyboard.press("i"); // YouTube 原生：開啟迷你播放器
  await sleep(4000);
  R.afterI = await miniInfo();
  R.stateAfterI = pick(await st(page));
  if (!(await ad(page))) {
    await page.evaluate(() => document.activeElement?.blur?.());
    await clearLogs(page);
    R.s16 = await pressObserve(page, "h");
    await shot(page, "mini-h.png");
  }
  await context.close();
});

// ---------------------------------------------------------------------------
// Shorts #15
// ---------------------------------------------------------------------------
await guard("shorts", async (R) => {
  const { context, page } = await openPage("isolated");
  await page.goto("https://www.youtube.com/shorts", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => location.pathname.startsWith("/shorts/"), null, { timeout: 30000 });
  await sleep(6000);
  const sv = () =>
    page.evaluate(() => {
      const v = document.querySelector("#shorts-player video");
      return v ? { t: Math.round(v.currentTime * 100) / 100, dur: v.duration, paused: v.paused } : null;
    });
  await page.evaluate(() => document.activeElement?.blur?.());
  await clearLogs(page);
  const adShorts = await page.evaluate(() => !!document.querySelector("#shorts-player")?.classList.contains("ad-showing"));
  const b = await sv();
  const s0 = await st(page);
  const tn = Date.now();
  await page.keyboard.press("h");
  await sleep(500);
  const a = await sv();
  const lg = await logs(page);
  R.s15 = { url: s0.url, adShorts, before: b, after: a, elapsedMs: Date.now() - tn, toasts: lg.toasts, reached: [...new Set(lg.keys.map((k) => k.label))], movieVideo: { t: s0.t, dur: s0.dur }, tmErrors: s0.tm?.errors };
  R.scriptConsole = page.__console.filter((m) => /Enhancer/.test(m.text));
  await shot(page, "shorts-h.png");
  await context.close();
});

// ---------------------------------------------------------------------------
// /embed/ 直接開啟 #18
// ---------------------------------------------------------------------------
await guard("embed", async (R) => {
  const { context, page } = await openPage("isolated");
  const id = new URL(WATCH).searchParams.get("v");
  await page.goto(`https://www.youtube.com/embed/${id}`, { waitUntil: "domcontentloaded", referer: "https://example.com/" });
  await sleep(3000);
  R.beforeClick = pick(await st(page));
  R.injected = (await st(page)).tm?.injectedAt != null;
  // 未播放時 duration 為 NaN：先按 h 觀察（應無動作）
  await clearLogs(page);
  await page.keyboard.press("h");
  await sleep(500);
  R.prePlay = { toasts: (await logs(page)).toasts, state: pick(await st(page)) };
  // 點播放器開始播放
  // 播放器上層有 #player-controls 會攔截 locator.click，改點播放器中心座標
  const box = await page.locator("#movie_player").boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await sleep(3000);
  R.afterClick = pick(await st(page));
  R.wait = await waitContent(page, 300000);
  await prepare(page, { at: 10, focus: "player" });
  R.s18 = await pressObserve(page, "h");
  await shot(page, "embed-h-toast.png");
  await context.close();
});

results.finishedAt = new Date().toISOString();
save();
await browser.close();
console.log("all done");
