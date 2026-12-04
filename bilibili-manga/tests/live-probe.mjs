// 實站驗證（選用，不屬於自動測試）：用 addInitScript 在主世界注入模擬 GM＋正式腳本，等同 @sandbox raw。
// 不登入、不保存 Cookie；輸出的網址 query 一律遮蔽。
// 用法：
//   node bilibili-manga/tests/live-probe.mjs <index|img> <script|plain> [readerUrl]
//   index：GetImageIndex 延後 8 秒；img：漫畫圖片 manga.hdslb.com/bfs/manga/ 延後 20 秒
// 輸出：$OUT_DIR（預設 bilibili-manga/research/evidence/2026-12-05-v2/）下的 live-<case>-<mode>.json／.png
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readUserscript } from "./load-userscript.mjs";

const [caseName = "index", mode = "script", readerUrl = "https://manga.bilibili.com/mc26908/352109"] = process.argv.slice(2);
const CASES = {
  index: { re: /twirp\/comic\.v1\.Comic\/GetImageIndex/, ms: 8000, wait: 25_000 },
  img: { re: /manga\.hdslb\.com\/bfs\/manga\//, ms: 20_000, wait: 50_000 },
};
const spec = CASES[caseName];
if (!spec || !["script", "plain"].includes(mode)) throw new Error("用法：live-probe.mjs <index|img> <script|plain> [readerUrl]");
const PLAYWRIGHT = process.env.PLAYWRIGHT_MODULE || join(homedir(), ".npm/_npx/5c7e3b7cfdc5b0e3/node_modules/playwright");
const CHROMIUM = process.env.CHROMIUM_PATH || join(homedir(), ".cache/ms-playwright/chromium-1243/chrome-linux64/chrome");
const OUT = process.env.OUT_DIR || fileURLToPath(new URL("../research/evidence/2026-12-05-v2/", import.meta.url));
const require = createRequire(import.meta.url);
const { chromium } = require(PLAYWRIGHT);

const redact = (u) => {
  try {
    const url = new URL(u);
    for (const key of [...url.searchParams.keys()]) url.searchParams.set(key, "<redacted>");
    url.hash = "";
    return url.toString().replace(/%3Credacted%3E/g, "<redacted>");
  } catch { return "<invalid-url>"; }
};

// 只記錄、不改行為；先於正式腳本注入，因此正式腳本的 send 包在外層，這裡看到的是延長後的值。
const OBSERVER = `(() => {
  const P = XMLHttpRequest.prototype, open = P.open, send = P.send, t0 = performance.now();
  P.open = function (m, u) { this.__probeUrl = String(u); return open.apply(this, arguments); };
  P.send = function () {
    const x = this, start = performance.now(), atSend = x.timeout;
    const rep = (result) => () => window.__probe(JSON.stringify({ u: x.__probeUrl, timeoutAtSend: atSend, result,
      status: x.status, sentAt: Math.round(start - t0), elapsed: Math.round(performance.now() - start) }));
    x.addEventListener("load", rep("load")); x.addEventListener("timeout", rep("timeout")); x.addEventListener("error", rep("error"));
    return send.apply(this, arguments);
  };
})();`;
const FAKE_GM = `(() => {
  const store = { "bilibili-manga-timeout-fix:v2:settings": { enabled: true, targetMs: 60000, debug: true } };
  window.GM_getValue = (k) => store[k]; window.GM_setValue = (k, v) => { store[k] = v; };
  let id = 0; window.GM_registerMenuCommand = () => ++id; window.GM_unregisterMenuCommand = () => {};
  window.unsafeWindow = window;
})();`;

const browser = await chromium.launch({ executablePath: CHROMIUM, headless: true });
const context = await browser.newContext({ locale: "zh-TW", viewport: { width: 1280, height: 900 } });
const xhrs = [];
const logs = [];
const errors = [];
await context.exposeFunction("__probe", (json) => {
  const item = JSON.parse(json);
  if (/twirp|bfs\/manga|kv-frontend/.test(item.u)) xhrs.push({ ...item, u: redact(new URL(item.u, readerUrl).href) });
});
await context.addInitScript(OBSERVER);
if (mode === "script") {
  await context.addInitScript(FAKE_GM);
  await context.addInitScript(readUserscript());
}
await context.route(spec.re, async (route) => {
  await new Promise((resolve) => setTimeout(resolve, spec.ms));
  await route.continue().catch(() => {});
});
const page = await context.newPage();
page.on("console", (m) => { if (m.text().includes("[BiliManga]")) logs.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 200)));
await page.goto(readerUrl, { waitUntil: "domcontentloaded", timeout: 120_000 });
await page.waitForTimeout(spec.wait);
mkdirSync(OUT, { recursive: true });
const stamp = `live-${caseName}-${mode}`;
await page.screenshot({ path: join(OUT, `${stamp}.png`) });
const reader = await page.evaluate(() => ({
  bodyText: (document.body?.innerText || "").replace(/\s+/g, " ").slice(0, 300),
  mangaImages: [...document.querySelectorAll("img, canvas")].filter((n) => n.clientHeight > 300).length,
}));
const pick = (re) => xhrs.filter((x) => re.test(x.u));
const result = {
  case: caseName, mode, date: new Date().toISOString(), browser: `chromium ${browser.version()}`,
  playwright: require(`${PLAYWRIGHT}/package.json`).version, readerUrl: redact(readerUrl),
  delay: { re: String(spec.re), ms: spec.ms }, reader, pageErrors: errors,
  getImageIndex: pick(/GetImageIndex/), images: pick(/bfs\/manga/), kvFrontend: pick(/kv-frontend/),
  otherTwirp: pick(/twirp/).filter((x) => !/GetImageIndex/.test(x.u)).map(({ u, timeoutAtSend, result: r }) => ({ u, timeoutAtSend, result: r })),
  debugLogSample: logs.slice(0, 8), debugLogCount: logs.length,
  leakedSecrets: [...logs, ...xhrs.map((x) => x.u)].some((s) => /token=(?!<redacted>)|ultra_sign=(?!<redacted>)/.test(s)),
};
writeFileSync(join(OUT, `${stamp}.json`), JSON.stringify(result, null, 1));
console.log(stamp, JSON.stringify({ reader: reader.bodyText.slice(0, 80), images: reader.mangaImages,
  index: result.getImageIndex.map((x) => `${x.timeoutAtSend}:${x.result}:${x.elapsed}`),
  imgs: result.images.map((x) => `${x.timeoutAtSend}:${x.result}:${x.elapsed}`), logs: logs.length }));
await browser.close();
