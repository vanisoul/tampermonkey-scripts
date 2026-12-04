// 從專輯頁找第 1 集播放頁並檢查是否能播放（video readyState、播放器覆蓋層文字）
// 用法：cd /tmp/iqprobe && cp <本檔> . && node probe-candidates.mjs <outdir> <album URL>...
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const [out, ...albums] = process.argv.slice(2);
const exe = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome`;
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ locale: "zh-TW", viewport: { width: 1366, height: 900 } });
const results = [];
for (const album of albums) {
  const page = await ctx.newPage();
  try {
    await page.goto(album, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForTimeout(6000);
    const eps = await page.evaluate(() => [...new Set([...document.querySelectorAll("a[href*='/play/']")].map((a) => a.href.split("?")[0]).filter((h) => !h.includes("best-episode")))].slice(0, 5));
    const ep = eps[0];
    if (!ep) { results.push({ album, error: "no play link" }); continue; }
    await page.goto(ep, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForTimeout(20000);
    const r = await page.evaluate(() => ({
      url: location.href,
      videos: [...document.querySelectorAll("video")].map((v) => ({ src: (v.currentSrc || "").slice(0, 40), ct: v.currentTime, dur: v.duration, paused: v.paused, rs: v.readyState, w: v.offsetWidth })),
      playerText: (document.querySelector(".iqp-player")?.innerText ?? "").replace(/\s+/g, " ").slice(0, 400),
      vipBadges: document.querySelectorAll("[class*='vip']").length,
    }));
    results.push({ album, ep, ...r });
  } catch (e) { results.push({ album, error: String(e).slice(0, 200) }); }
  await page.close();
}
fs.writeFileSync(path.join(out, "candidates.json"), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 1));
await browser.close();
