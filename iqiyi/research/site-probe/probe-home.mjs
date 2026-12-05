// 探查 www.iq.com 首頁：最終 URL、#block-header、輸入框、播放連結候選
// 用法：cd /tmp/iqprobe && node <repo>/iqiyi/research/site-probe/probe-home.mjs <outdir>
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const out = process.argv[2] ?? ".";
const exe = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome`;
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ locale: "zh-TW", viewport: { width: 1366, height: 900 } });
const page = await ctx.newPage();
await page.goto("https://www.iq.com/", { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForTimeout(8000);
const data = await page.evaluate(() => {
  const q = (s) => document.querySelectorAll(s).length;
  const links = [...document.querySelectorAll("a[href*='/play/']")].slice(0, 60).map((a) => ({ href: a.href, text: (a.innerText || a.title || "").trim().slice(0, 60) }));
  const inputs = [...document.querySelectorAll("input, textarea, [contenteditable='true']")].map((e) => ({
    tag: e.tagName, type: e.type ?? null, id: e.id, cls: e.className?.toString?.().slice(0, 120), placeholder: e.placeholder ?? null,
  }));
  return {
    url: location.href, title: document.title, lang: document.documentElement.lang,
    blockHeader: q("#block-header"), iqpPlayer: q(".iqp-player-g.iqp-player.iqp-player-pc"), videos: q("video"),
    iframes: [...document.querySelectorAll("iframe")].map((f) => f.src.slice(0, 150)),
    bodyIds: [...document.querySelectorAll("[id^='block-']")].map((e) => e.id),
    inputs, links,
  };
});
data.cookies = (await ctx.cookies()).map((c) => c.name);
fs.writeFileSync(path.join(out, "home.json"), JSON.stringify(data, null, 2));
await page.screenshot({ path: path.join(out, "home.jpg"), type: "jpeg", quality: 50 });
console.log(JSON.stringify({ url: data.url, title: data.title, blockHeader: data.blockHeader, links: data.links.length, inputs: data.inputs.length }));
await browser.close();
