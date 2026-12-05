// T281：論壇首頁 React #418 是否由本腳本插入節點造成（對照組：不執行腳本）。只 GET 頁面，不呼叫 API。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = fs.readFileSync(path.resolve(HERE, "../../gamer-question.user.js"), "utf8");
const b = await chromium.launch({ executablePath: "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome" });
const out = [];
for (const mode of ["control", "script-dcl", "script-load", "control", "script-dcl", "script-load"]) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.route("**/animeAnsQuestion.php*", (r) => r.abort());
  await ctx.route("**/animeGetQuestion.php*", (r) => r.abort());
  const run = mode === "control" ? "" : `try{${SCRIPT}}catch(e){console.log('script err '+e)}`;
  const when = mode === "script-load" ? "load" : "DOMContentLoaded";
  await ctx.addInitScript(`window.GM_xmlhttpRequest=()=>({abort(){}});window.GM_registerMenuCommand=()=>{};
    window.__marks=[];
    window.addEventListener(${JSON.stringify(when)},()=>setTimeout(()=>{ ${run}; document.querySelectorAll('aside').forEach((a,i)=>a.setAttribute('data-hp',String(i))); },0));`);
  const p = await ctx.newPage();
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e).slice(0, 80)));
  await p.goto("https://forum.gamer.com.tw/", { waitUntil: "load", timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(6000);
  const r = await p.evaluate(() => ({
    entries: document.querySelectorAll("[data-gq-entry]").length,
    asides: [...document.querySelectorAll("aside")].map((a) => a.getAttribute("data-hp") ?? "NEW"),
  }));
  out.push({ mode, react418: errs.filter((e) => e.includes("#418")).length, errs, ...r });
  console.log(JSON.stringify(out.at(-1)));
  await ctx.close();
}
await b.close();
fs.writeFileSync(path.join(HERE, "review-hydration-probe-result.json"), JSON.stringify(out, null, 2));
