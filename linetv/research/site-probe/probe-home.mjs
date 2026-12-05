// LINE TV 首頁唯讀探查：不登入、不送表單、不存 cookie/token。
// 用法：node linetv/research/site-probe/probe-home.mjs
import { chromium } from "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";
import { writeFileSync, mkdirSync } from "node:fs";

const OUT = new URL("./evidence/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const startedAt = new Date().toISOString();

const browser = await chromium.launch({
  executablePath: "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome",
  headless: true,
});
const context = await browser.newContext({ locale: "zh-TW", viewport: { width: 1366, height: 800 } });
const page = await context.newPage();
const docRequests = [];
page.on("request", (r) => {
  if (r.resourceType() === "document") docRequests.push({ url: r.url(), frame: r.frame() === page.mainFrame() ? "main" : "sub" });
});

const resp = await page.goto("https://www.linetv.tw/", { waitUntil: "domcontentloaded", timeout: 45000 });
await page.waitForTimeout(6000);
await page.screenshot({ path: `${OUT}home.png`, type: "jpeg", quality: 55 });

const info = await page.evaluate(() => {
  const links = [...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href"));
  return {
    url: location.href,
    title: document.title,
    rootIds: [...document.body.children].map((e) => `${e.tagName.toLowerCase()}#${e.id}.${[...e.classList].join(".")}`),
    nextData: !!document.getElementById("__NEXT_DATA__"),
    nuxt: !!window.__NUXT__,
    reactRoot: !!document.querySelector("[data-reactroot]") || !!document.getElementById("root") || !!document.getElementById("__next"),
    scripts: [...document.scripts].map((s) => s.src).filter(Boolean).slice(0, 40),
    dramaLinks: [...new Set(links.filter((h) => h && /drama|play|watch|series/i.test(h)))].slice(0, 40),
    linkCount: links.length,
    bodyTextSample: document.body.innerText.slice(0, 600),
  };
});
writeFileSync(
  `${OUT}home.json`,
  JSON.stringify({ startedAt, status: resp?.status(), finalUrl: page.url(), info, docRequests }, null, 2),
);
console.log(JSON.stringify({ status: resp?.status(), info, docRequests }, null, 2));
await browser.close();
