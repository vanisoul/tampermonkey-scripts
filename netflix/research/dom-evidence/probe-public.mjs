// T291：Netflix 未登入公開頁唯讀探查。
// 不登入、不填表單、不點擊同意按鈕；只導覽、讀 DOM 與 script URL、在記憶體中搜尋已下載的 JS。
// 不截圖（避免存下片商圖像）；第三方追蹤器 URL 不寫入輸出。
// 執行：node netflix/research/dom-evidence/probe-public.mjs
// 注意：Playwright module 與 Chromium 路徑寫死本機路徑，換機器需修改。
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";

const OUT = dirname(fileURLToPath(import.meta.url));
const TARGETS = [
  { name: "home-tw", url: "https://www.netflix.com/tw/" },
  { name: "title-page", url: "https://www.netflix.com/tw/title/80057281" },
  { name: "watch-unauth", url: "https://www.netflix.com/watch/80077209" },
];
// 要在已下載 JS 中搜尋的字串（只記錄是否出現與前後 80 字元）
const NEEDLES = [
  "player-skip-intro",
  "player-skip-recap",
  "player-skip-preplay",
  "next-episode-seamless-button",
  "next-episode-seamless-button-draining",
  "watch-credits-seamless-button",
  "interrupt-autoplay-continue",
  "control-speed",
  "playbackRate",
  "setPlaybackRate",
  "getAllPlayerSessionIds",
  "playerApp",
];

const browser = await chromium.launch({ headless: true, executablePath: "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome" });
const context = await browser.newContext({ locale: "zh-TW", viewport: { width: 1366, height: 800 } });
const result = { probedAt: new Date().toISOString(), pages: [] };

for (const t of TARGETS) {
  const page = await context.newPage();
  const scripts = new Set();
  const mainDocs = [];
  page.on("response", (res) => {
    const req = res.request();
    if (req.resourceType() === "script") scripts.add(res.url().split("?")[0]);
    if (req.isNavigationRequest() && req.frame() === page.mainFrame()) mainDocs.push({ url: res.url().split("?")[0], status: res.status() });
  });
  const entry = { name: t.name, requested: t.url };
  try {
    await page.goto(t.url, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForTimeout(6000);
    entry.finalUrl = page.url().split("?")[0];
    entry.mainDocs = mainDocs;
    entry.dom = await page.evaluate(() => {
      const uia = [...new Set([...document.querySelectorAll("[data-uia]")].map((e) => e.getAttribute("data-uia")))];
      const nf = window.netflix;
      let appContext = null;
      try {
        appContext = nf?.appContext
          ? {
              keys: Object.keys(nf.appContext),
              stateKeys: nf.appContext.state ? Object.keys(nf.appContext.state) : null,
              hasPlayerApp: Boolean(nf.appContext.state?.playerApp),
            }
          : null;
      } catch (e) {
        appContext = { error: String(e) };
      }
      return {
        title: document.title,
        htmlLang: document.documentElement.lang,
        videoCount: document.querySelectorAll("video").length,
        dataUia: uia.slice(0, 200),
        dataUiaCount: uia.length,
        hasWindowNetflix: typeof nf !== "undefined",
        netflixKeys: nf ? Object.keys(nf) : null,
        appContext,
      };
    });
    // 只保留 Netflix 自家網域的 script，第三方追蹤器 URL 不寫入證據
    entry.scripts = [...scripts].filter((u) => /^https:\/\/[^/]*(nflxext|netflix)\.com\//.test(u));
    // 在本頁 script 內容中找字串（只用 page 已取得的同源/CDN 腳本）
    const hits = {};
    for (const src of entry.scripts.filter((u) => /nflx|netflix/.test(u)).slice(0, 40)) {
      try {
        const body = await (await context.request.get(src)).text();
        for (const n of NEEDLES) {
          const i = body.indexOf(n);
          if (i >= 0) (hits[n] ??= []).push({ src, context: body.slice(Math.max(0, i - 80), i + n.length + 80) });
        }
      } catch {}
    }
    entry.needleHits = hits;
  } catch (e) {
    entry.error = String(e);
  }
  result.pages.push(entry);
  await page.close();
}
await browser.close();
writeFileSync(join(OUT, "probe-public.json"), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result.pages.map((p) => ({ name: p.name, finalUrl: p.finalUrl, err: p.error, uia: p.dom?.dataUiaCount, hits: Object.keys(p.needleHits ?? {}) })), null, 2));
