// T281：實站（未登入、只載入頁面）在 DOMContentLoaded / load 時，掛載目標是否已存在。
// 用來評估「背景分頁 rAF 暫停 + 30 秒停止監看」的實際風險。不執行 userscript、不呼叫 API。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const b = await chromium.launch({ executablePath: "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome" });
const out = [];
for (const url of ["https://www.gamer.com.tw/", "https://forum.gamer.com.tw/"]) {
  for (let i = 0; i < 2; i++) {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.route("**/ani.gamer.com.tw/ajax/**", (r) => r.abort());
    await ctx.addInitScript(() => {
      const snap = (tag) => {
        const main = [...document.querySelectorAll(".main-sidebar__left, .main-sidebar__brief")].map((c) => `${c.className.split(" ")[0]}:${!!c.querySelector('a.sidenav-section__link[href="https://ani.gamer.com.tw"]')}`);
        const aside = document.querySelectorAll('aside a[href="https://ani.gamer.com.tw"]').length;
        (window.__tp ||= []).push({ tag, t: Math.round(performance.now()), main, aside });
      };
      document.addEventListener("DOMContentLoaded", () => { snap("DCL"); setTimeout(() => snap("DCL+0"), 0); });
      window.addEventListener("load", () => snap("load"));
    });
    const p = await ctx.newPage();
    await p.goto(url, { waitUntil: "load", timeout: 60000 }).catch(() => {});
    await p.waitForTimeout(3000);
    const tp = await p.evaluate(() => { window.__tp.push({ tag: "load+3s", t: Math.round(performance.now()), main: [...document.querySelectorAll(".main-sidebar__left, .main-sidebar__brief")].map((c) => `${c.className.split(" ")[0]}:${!!c.querySelector('a.sidenav-section__link[href="https://ani.gamer.com.tw"]')}`), aside: document.querySelectorAll('aside a[href="https://ani.gamer.com.tw"]').length }); return window.__tp; });
    out.push({ url, run: i, tp });
    console.log(url, JSON.stringify(tp));
    await ctx.close();
  }
}
await b.close();
fs.writeFileSync(path.join(HERE, "review-timing-probe-result.json"), JSON.stringify(out, null, 2));
