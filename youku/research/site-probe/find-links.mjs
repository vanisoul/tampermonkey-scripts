// 唯讀：開啟優酷首頁並列出 v_show 連結（未登入）
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_CORE);
const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROME });
const page = await browser.newPage({ locale: "zh-CN", viewport: { width: 1366, height: 800 } });
await page.goto("https://www.youku.com/", { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForTimeout(8000);
const links = await page.$$eval("a[href*='v_show']", (as) => [...new Set(as.map((a) => a.href))].slice(0, 30));
console.log(JSON.stringify({ url: page.url(), title: await page.title(), links }, null, 2));
await browser.close();
