// T287 唯讀實站探測：manga.bilibili.com 請求 timeout 行為
// 用法：
//   PW=~/.npm/_npx/5c7e3b7cfdc5b0e3/node_modules/playwright \
//   CHROME=~/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome \
//   node probe.mjs <mode> [readerUrl]
// mode: observe | oldfix | throttle | throttle-oldfix
// 不登入、不輸入帳密、不保存 Cookie；URL query 值與 token 一律遮蔽。
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const mode = process.argv[2] || "observe";
let readerUrl = process.argv[3] || "";

const KEEP = new Set(["device", "platform", "version", "lang", "mobi_app", "is_teenager", "nov"]);
export function redactUrl(u) {
  try {
    const url = new URL(u, "https://manga.bilibili.com/");
    if (url.hostname === "data.bilibili.com") { url.search = url.search ? "?<redacted-log-payload>" : ""; return url.toString(); }
    for (const k of [...url.searchParams.keys()]) if (!KEEP.has(k)) url.searchParams.set(k, "<redacted>");
    return url.toString();
  } catch {
    return String(u).slice(0, 200);
  }
}

// 觀察用 init script（只記錄，不修改行為）
const OBSERVER = `(() => {
  if (window.__t287) return; window.__t287 = true;
  const t0 = performance.now();
  const frame = (() => { try { return window.top === window ? "top" : "iframe:" + location.href; } catch { return "iframe"; } })();
  const rep = (o) => { o.t = Math.round(performance.now() - t0); o.frame = frame; try { window.__t287report(JSON.stringify(o)); } catch (e) {} };
  const ids = new WeakMap(); let seq = 0;
  const id = (x) => { if (!ids.has(x)) ids.set(x, ++seq); return ids.get(x); };
  const P = XMLHttpRequest.prototype;
  const oOpen = P.open, oSend = P.send;
  const td = Object.getOwnPropertyDescriptor(P, "timeout");
  P.open = function (m, u) { this.__t287 = { m, u: String(u), sent: false }; rep({ k: "xhr.open", id: id(this), m, u: String(u) }); return oOpen.apply(this, arguments); };
  Object.defineProperty(P, "timeout", { configurable: true, enumerable: td.enumerable,
    get() { return td.get.call(this); },
    set(v) { const s = this.__t287 || {}; rep({ k: "xhr.timeout.set", id: id(this), v, phase: s.sent ? "after-send" : "before-send", u: s.u,
      stack: (new Error().stack || "").split("\\n").slice(2, 5).join(" | ") }); return td.set.call(this, v); } });
  P.send = function () { const s = this.__t287 || (this.__t287 = {}); s.sent = true;
    const x = this; rep({ k: "xhr.send", id: id(this), u: s.u, timeoutAtSend: td.get.call(this), hasOnTimeout: typeof this.ontimeout === "function" });
    const st = performance.now();
    x.addEventListener("timeout", () => rep({ k: "xhr.event.timeout", id: id(x), u: s.u, timeout: td.get.call(x), elapsed: Math.round(performance.now() - st) }));
    x.addEventListener("loadend", () => rep({ k: "xhr.loadend", id: id(x), u: s.u, status: x.status, timeoutFinal: td.get.call(x), elapsed: Math.round(performance.now() - st) }));
    x.addEventListener("error", () => rep({ k: "xhr.event.error", id: id(x), u: s.u }));
    x.addEventListener("abort", () => rep({ k: "xhr.event.abort", id: id(x), u: s.u }));
    return oSend.apply(this, arguments); };
  const sigInfo = new WeakMap();
  if (AbortSignal.timeout) { const oT = AbortSignal.timeout; AbortSignal.timeout = function (ms) { const s = oT.call(this, ms); sigInfo.set(s, "AbortSignal.timeout(" + ms + ")"); rep({ k: "AbortSignal.timeout", ms }); return s; }; }
  const oAbort = AbortController.prototype.abort;
  AbortController.prototype.abort = function () { rep({ k: "AbortController.abort", reason: String(arguments[0] ?? ""), stack: (new Error().stack || "").split("\\n").slice(2, 4).join(" | ") }); return oAbort.apply(this, arguments); };
  const oST = window.setTimeout; // 僅標記，不改行為
  const oFetch = window.fetch;
  window.fetch = function (input, init) { const u = typeof input === "string" ? input : (input && input.url) || String(input);
    const sig = (init && init.signal) || (input && input.signal);
    rep({ k: "fetch", u, m: (init && init.method) || (input && input.method) || "GET", hasSignal: !!sig, signalKind: sig ? (sigInfo.get(sig) || "AbortController/other") : null });
    const st = performance.now();
    return oFetch.apply(this, arguments).then((r) => { rep({ k: "fetch.done", u, status: r.status, elapsed: Math.round(performance.now() - st) }); return r; },
      (e) => { rep({ k: "fetch.error", u, err: String(e && e.name) + ":" + String(e && e.message), elapsed: Math.round(performance.now() - st) }); throw e; }); };
  for (const W of ["Worker", "SharedWorker"]) { const O = window[W]; if (!O) continue;
    window[W] = new Proxy(O, { construct(t, a) { rep({ k: W, u: String(a[0]) }); return Reflect.construct(t, a); } }); }
  if (navigator.serviceWorker) { const oR = navigator.serviceWorker.register.bind(navigator.serviceWorker);
    navigator.serviceWorker.register = (u, o) => { rep({ k: "serviceWorker.register", u: String(u) }); return oR(u, o); }; }
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.tagName === "IFRAME") rep({ k: "iframe.added", u: n.src }); })
    .observe(document, { childList: true, subtree: true });
})();`;

// 舊腳本邏輯（dist/src/bilibili-manga-timeout-fix.js 原樣），在觀察腳本之後注入
const OLDFIX = `(function () {
  const originalSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...args) {
    if (this.timeout > 0 && this.timeout <= 5000) { console.log('[BiliManga] Timeout:', this.timeout, '→ 60000'); this.timeout = 60000; }
    return originalSend.apply(this, args);
  };
})();`;

const events = [];
const netlog = [];
const consoleLog = [];
const outDir = HERE;
const stamp = mode + (process.env.TAG ? "-" + process.env.TAG : "");

const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true });
const version = browser.version();
const context = await browser.newContext({ locale: "zh-TW", viewport: { width: 1280, height: 900 },
  userAgent: undefined });
await context.exposeBinding("__t287report", (src, s) => {
  const o = JSON.parse(s);
  for (const k of ["u"]) if (o[k]) o[k] = redactUrl(o[k]);
  if (o.stack) o.stack = o.stack.replace(/https?:\/\/[^\s)]+/g, (m) => redactUrl(m));
  o.page = redactUrl(src.frame.url());
  events.push(o);
});
await context.addInitScript(OBSERVER);
if (mode.includes("oldfix")) await context.addInitScript(OLDFIX);

const page = await context.newPage();
page.on("console", (m) => { const t = m.text(); if (/BiliManga|timeout|超時|逾時|失败|失敗|error/i.test(t)) consoleLog.push({ type: m.type(), text: t.slice(0, 300) }); });
context.on("request", (r) => netlog.push({ k: "req", u: redactUrl(r.url()), type: r.resourceType(), m: r.method(), worker: !r.frame?.() }));
context.on("requestfailed", (r) => netlog.push({ k: "failed", u: redactUrl(r.url()), type: r.resourceType(), err: r.failure()?.errorText }));
context.on("response", async (r) => { const u = r.url(); if (!/twirp|manga\.hdslb|bfs\/manga|ImageToken|ImageIndex|GetEpisode/i.test(u)) return;
  const o = { k: "resp", u: redactUrl(u), status: r.status() }; netlog.push(o);
  if (/ImageToken|GetImageIndex/.test(u)) { try { const j = await r.json(); const d = j.data;
    o.code = j.code; o.msg = j.msg; o.topKeys = Object.keys(j); o.dataType = Array.isArray(d) ? "array" : typeof d; o.shape = Array.isArray(d) ? { n: d.length, keys: d[0] ? Object.keys(d[0]) : [] } : d ? { keys: Object.keys(d), images: d.images?.length } : null;
    if (/ImageToken/.test(u)) { const req = r.request().postData() || ""; try { const b = JSON.parse(req); o.reqUrls = JSON.parse(b.urls || "[]").length; } catch { o.reqLen = req.length; } }
  } catch (e) { o.parseErr = String(e).slice(0, 80); } } });
page.on("worker", (w) => events.push({ k: "playwright.worker", u: redactUrl(w.url()) }));

const shot = async (name) => { await page.screenshot({ path: path.join(outDir, `${stamp}-${name}.png`) }).catch(() => {}); };

// 1) 首頁
await page.goto("https://manga.bilibili.com/", { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForTimeout(6000);
await shot("home");
const homeInfo = { title: await page.title(), url: redactUrl(page.url()) };
if (!readerUrl) {
  const links = await page.$$eval("a[href]", (as) => as.map((a) => a.href).filter((h) => /\/detail\/mc\d+|\/mc\d+/.test(h)));
  homeInfo.sampleLinks = [...new Set(links)].slice(0, 10);
}
console.error("home", JSON.stringify(homeInfo));
if (!readerUrl) { console.error("no readerUrl given; stop after home"); }

// 2) 閱讀器
let readerInfo = null;
if (readerUrl) {
  if (mode.startsWith("throttle")) {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    const latency = Number(process.env.LATENCY || 2000), kbps = Number(process.env.KBPS || 50);
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency, downloadThroughput: kbps * 1024 / 8, uploadThroughput: kbps * 1024 / 8 });
    events.push({ k: "cdp.throttle", latency, kbps });
  }
  if (mode.startsWith("delay")) {
    // 只延後放行（不改內容）：模擬特定端點回應慢
    const ms = Number(process.env.DELAY_MS || 7000), re = new RegExp(process.env.DELAY_RE || "twirp/comic\\.v1\\.Comic/(GetImageIndex|ImageToken)");
    await context.route(re, async (route) => { events.push({ k: "route.delay", u: redactUrl(route.request().url()), ms }); await new Promise((r) => setTimeout(r, ms)); await route.continue().catch(() => {}); });
    events.push({ k: "delay.rule", re: String(re), ms });
  }
  events.push({ k: "nav.reader", u: redactUrl(readerUrl) });
  await page.goto(readerUrl, { waitUntil: "domcontentloaded", timeout: 120000 }).catch((e) => events.push({ k: "nav.error", err: String(e).slice(0, 200) }));
  await page.waitForTimeout(Number(process.env.READER_WAIT || (mode.startsWith("throttle") ? 70000 : 12000)));
  await shot("reader");
  // 捲動觸發後續圖片載入
  const steps = Number(process.env.SCROLL_STEPS || 6), stepPx = Number(process.env.SCROLL_PX || 1500), stepWait = Number(process.env.SCROLL_WAIT || 1500);
  for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, stepPx); await page.waitForTimeout(stepWait); }
  await page.waitForTimeout(Number(process.env.TAIL_WAIT || 0));
  await shot("reader-scrolled");
  readerInfo = await page.evaluate(() => ({
    title: document.title,
    bodyText: (document.body?.innerText || "").replace(/\s+/g, " ").slice(0, 600),
    imgs: document.querySelectorAll("img").length,
    canvases: document.querySelectorAll("canvas").length,
    iframes: [...document.querySelectorAll("iframe")].map((f) => f.src.split("?")[0]),
  })).catch((e) => ({ err: String(e) }));
  readerInfo.frames = page.frames().map((f) => redactUrl(f.url()));
}

const out = { task: "T287", mode, date: new Date().toISOString(), browser: `chromium ${version}`, playwright: require(process.env.PW + "/package.json").version,
  readerUrl: readerUrl ? redactUrl(readerUrl) : null, homeInfo, readerInfo, events, console: consoleLog,
  net: netlog.filter((n) => n.k !== "req" || /twirp|bfs|hdslb|ImageToken|ImageIndex/i.test(n.u) || n.worker) };
fs.writeFileSync(path.join(outDir, `${stamp}.json`), JSON.stringify(out, null, 1));
console.error("wrote", `${stamp}.json`, "events", events.length);
await browser.close();
