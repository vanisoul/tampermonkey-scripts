// 收集播放頁載入的 JS，搜尋播放器鍵盤處理（_keydown / keyCode）片段，輸出 scripts-keydown.json
// 用法：cd /tmp/iqprobe && cp <本檔> . && node probe-scripts.mjs <outdir> <播放頁 URL>
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const [out, url] = process.argv.slice(2);
const exe = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome`;
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ["--disable-dev-shm-usage", "--disable-gpu"] });
const page = await (await browser.newContext({ locale: "zh-TW" })).newPage();
const bodies = [];
page.on("response", async (r) => {
  if (!/javascript|ecmascript/.test(r.headers()["content-type"] ?? "") && !/\.js(\?|$)/.test(r.url())) return;
  try { bodies.push({ url: r.url(), body: await r.text() }); } catch {}
});
await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForTimeout(25000);
const hits = [];
for (const { url: u, body } of bodies) {
  const re = /_keydown\s*[:=(]|_keydown\s*\(\s*\w+\s*\)\s*\{|keyCode/g;
  let m; let n = 0;
  while ((m = re.exec(body)) && n < 40) { n++; hits.push({ url: u.slice(0, 160), idx: m.index, snippet: body.slice(Math.max(0, m.index - 200), m.index + 900) }); }
}
fs.writeFileSync(path.join(out, "scripts-keydown.json"), JSON.stringify({ url, scripts: bodies.map((b) => b.url.slice(0, 160)), hits }, null, 2));
console.log(bodies.length, hits.length, [...new Set(hits.map((h) => h.url))]);
await browser.close();
