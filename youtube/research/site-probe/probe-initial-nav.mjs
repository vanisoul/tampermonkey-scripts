// T272 補充：首次整頁載入（非 SPA）時會觸發哪些 yt-* 事件；以及 window.navigation 是否存在
// 執行：node youtube/research/site-probe/probe-initial-nav.mjs → initial-nav-results.json
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";

const OUT = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({
  executablePath: "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome",
  headless: true,
});
const context = await browser.newContext({ locale: "zh-TW", timezoneId: "Asia/Taipei" });
await context.addInitScript(() => {
  window.__nav = [];
  const evs = ["yt-navigate-start", "yt-navigate-finish", "yt-page-data-fetched", "yt-page-data-updated", "yt-player-updated", "yt-page-type-changed", "DOMContentLoaded", "load"];
  for (const ev of evs)
    window.addEventListener(ev, (e) => window.__nav.push({ ev, t: Math.round(performance.now()), hasPlayer: !!document.querySelector("#movie_player video") }), true);
  if (window.navigation) {
    navigation.addEventListener("navigate", (e) => window.__nav.push({ ev: "navigation.navigate", url: e.destination.url, t: Math.round(performance.now()) }));
  }
});
const page = await context.newPage();
const out = {};
for (const [name, url] of [
  ["watch", "https://www.youtube.com/watch?v=n61ULEU7CO0"],
  ["home", "https://www.youtube.com/"],
]) {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await sleep(8000);
  out[name] = await page.evaluate(() => ({ url: location.href, nav: window.__nav, hasNavigationApi: !!window.navigation }));
}
// 從首頁以 SPA 點進影片，觀察 navigation API 的 navigate 事件
await page.evaluate(() => (window.__nav = []));
const href = await page.evaluate(() => [...document.querySelectorAll('a[href^="/watch?v="]')].find((a) => a.getBoundingClientRect().width > 0)?.getAttribute("href"));
if (href) {
  await page.locator(`a[href="${href}"]`).first().click();
  await sleep(6000);
  out.homeToWatch = await page.evaluate(() => ({ url: location.href, nav: window.__nav }));
}
writeFileSync(join(OUT, "initial-nav-results.json"), JSON.stringify(out, null, 2));
await context.close();
await browser.close();
console.log(JSON.stringify(out, null, 1));
