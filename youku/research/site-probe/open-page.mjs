// 唯讀：未登入開啟指定網址，記錄最終 URL、標題、是否為驗證頁，並截圖
// 用法：PW_CORE=... PW_CHROME=... node open-page.mjs <url> <name>
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_CORE);
const [url, name] = process.argv.slice(2);
const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME });
const page = await browser.newPage({ locale: "zh-CN", viewport: { width: 1366, height: 800 } });
const resp = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => ({ status: () => String(e) }));
await page.waitForTimeout(10000);
const info = await page.evaluate(() => ({
  url: location.href,
  title: document.title,
  ua: navigator.userAgent,
  hasVideoPlayer: typeof window.videoPlayer,
  links: [...new Set([...document.querySelectorAll("a[href*='v_show']")].map((a) => a.href))].slice(0, 20),
  bodyText: document.body?.innerText?.slice(0, 400),
}));
info.requested = url;
info.status = resp?.status?.();
info.at = new Date().toISOString();
await page.screenshot({ path: `${name}.png` });
console.log(JSON.stringify(info, null, 2));
await browser.close();
