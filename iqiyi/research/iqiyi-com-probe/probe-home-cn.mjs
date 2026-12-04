// 探查 www.iqiyi.com（大陸站）首頁：是否導向 www.iq.com、最終 URL、播放連結候選、播放器容器。唯讀，不登入。
// 用法：cd /tmp/iqprobe && cp <本檔> . && LITE=1 node probe-home-cn.mjs <outdir> [URL]
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const out = process.argv[2] ?? ".";
const url = process.argv[3] ?? "https://www.iqiyi.com/";
const exe = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome`;
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ["--disable-dev-shm-usage", "--disable-gpu", "--js-flags=--max-old-space-size=768"] });
const ctx = await browser.newContext({ locale: "zh-TW", viewport: { width: 1366, height: 900 } });
if (process.env.LITE === "1") await ctx.route("**/*", (r) => (["image", "font", "media"].includes(r.request().resourceType()) ? r.abort() : r.continue()));
const page = await ctx.newPage();
const navs = [];
const redirects = [];
page.on("framenavigated", (f) => { if (f === page.mainFrame()) navs.push({ t: Date.now(), url: f.url() }); });
page.on("response", (r) => { if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) redirects.push({ status: r.status(), url: r.url().slice(0, 200), location: r.headers().location ?? null }); });
await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForTimeout(Number(process.env.WAIT ?? 10000));
const data = await page.evaluate(() => {
  const q = (s) => document.querySelectorAll(s).length;
  const links = [...new Set([...document.querySelectorAll("a[href]")].map((a) => a.href).filter((h) => /\/v_[^/]+\.html|\/play\//.test(h)))].slice(0, 80);
  const inputs = [...document.querySelectorAll("input, textarea, [contenteditable='true'], [contenteditable='']")].map((e) => ({ tag: e.tagName, type: e.type ?? null, id: e.id, cls: e.className?.toString?.().slice(0, 120), placeholder: e.placeholder ?? null, visible: e.offsetParent !== null }));
  return {
    url: location.href, title: document.title, lang: document.documentElement.lang,
    blockHeader: q("#block-header"), iqpPlayer: q(".iqp-player-g.iqp-player.iqp-player-pc"), videos: q("video"),
    ids: [...document.querySelectorAll("[id]")].map((e) => e.id).filter((x) => /block|player|header|video|nav/i.test(x)).slice(0, 40),
    bodyText: document.body?.innerText.replace(/\s+/g, " ").slice(0, 600),
    inputs, links,
  };
});
data.input = url;
data.navigations = navs;
data.redirects = redirects;
data.cookies = (await ctx.cookies()).map((c) => c.domain + ":" + c.name);
fs.writeFileSync(path.join(out, process.env.OUTNAME ?? "home-cn.json"), JSON.stringify(data, null, 2));
await page.screenshot({ path: path.join(out, process.env.SHOT ?? "home-cn.jpg"), type: "jpeg", quality: 40 }).catch(() => {});
console.log(JSON.stringify({ url: data.url, title: data.title, links: data.links.length, iqpPlayer: data.iqpPlayer, navs: navs.length }));
await browser.close();
