// 瀏覽器模擬測試：本機測試頁＋模擬 GM API，不是 Tampermonkey 安裝或實站驗證。
// 需要本機既有的 Playwright 與 Chromium（不會下載瀏覽器），可用環境變數覆寫：
//   PLAYWRIGHT_MODULE（Playwright 套件目錄，預設 ~/.npm/_npx/5c7e3b7cfdc5b0e3/node_modules/playwright）
//   CHROMIUM_PATH（預設 ~/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome）
// 找不到時測試失敗；只有設定 SKIP_BROWSER=1 時才跳過。
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { readUserscript } from "./load-userscript.mjs";

const PLAYWRIGHT = process.env.PLAYWRIGHT_MODULE || join(homedir(), ".npm/_npx/5c7e3b7cfdc5b0e3/node_modules/playwright");
const CHROMIUM = process.env.CHROMIUM_PATH || join(homedir(), ".cache/ms-playwright/chromium-1243/chrome-linux64/chrome");
const skip = process.env.SKIP_BROWSER === "1" ? "SKIP_BROWSER=1，跳過瀏覽器模擬測試" : false;
const SETTINGS_KEY = "bilibili-manga-timeout-fix:v2:settings";

// head 內的 script 讓解析器在 body 建立前先跑一次 microtask（MutationObserver 回呼）。
const PAGE = `<!doctype html><meta charset=utf-8><title>manga timeout test</title><script>window.headScript = true</script>
<input id=input>
<button id=under style="position:fixed;top:0;right:0;width:480px;height:120px">under</button>`;

let server;
let origin;
let browser;

before(async () => {
  if (skip) return;
  const missing = [["PLAYWRIGHT_MODULE", PLAYWRIGHT], ["CHROMIUM_PATH", CHROMIUM]].filter(([, path]) => !existsSync(path));
  if (missing.length) {
    throw new Error(`找不到瀏覽器測試需要的本機檔案：${missing.map(([name, path]) => `${name}=${path}`).join("、")}。`
      + "請用環境變數指定正確路徑，或設定 SKIP_BROWSER=1 明確跳過。");
  }
  server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/delay") {
      const timer = setTimeout(() => res.end("ok"), Number(url.searchParams.get("ms")));
      res.on("close", () => clearTimeout(timer));
      return;
    }
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(PAGE);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  const { chromium } = createRequire(import.meta.url)(PLAYWRIGHT);
  browser = await chromium.launch({ executablePath: CHROMIUM, headless: true, args: ["--no-sandbox"] });
});

after(async () => {
  await browser?.close();
  server?.close();
});

// 在頁面環境模擬 Tampermonkey 的 GM API 與 unsafeWindow（@sandbox raw 時腳本也在頁面環境執行）。
function fakeGm(stored) {
  window.gmStore = stored === undefined ? {} : { [stored.key]: stored.value };
  window.gmMenus = new Map();
  let seq = 0;
  window.GM_getValue = (key) => window.gmStore[key];
  window.GM_setValue = (key, value) => { window.gmStore[key] = structuredClone(value); };
  window.GM_registerMenuCommand = (label, callback) => { const id = ++seq; window.gmMenus.set(id, { label, callback }); return id; };
  window.GM_unregisterMenuCommand = (id) => window.gmMenus.delete(id);
  window.unsafeWindow = window;
  window.menuLabels = () => [...window.gmMenus.values()].map((m) => m.label);
  window.clickMenu = (prefix) => [...window.gmMenus.values()].find((m) => m.label.startsWith(prefix)).callback();
  window.runXhr = (timeout, ms, query = "") => new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    const start = performance.now();
    const done = (result) => () => resolve({ result, status: xhr.status, timeout: xhr.timeout, elapsed: Math.round(performance.now() - start) });
    xhr.open("GET", `/delay?ms=${ms}${query}`);
    xhr.timeout = timeout;
    xhr.onload = done("load");
    xhr.ontimeout = done("timeout");
    xhr.onerror = done("error");
    xhr.send();
  });
}

async function openPage({ script = true, stored, beforeScript } = {}) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const logs = [];
  const errors = [];
  page.on("console", (message) => logs.push(message.text()));
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(fakeGm, stored && { key: SETTINGS_KEY, value: stored });
  if (script) await page.addInitScript({ content: readUserscript() });
  if (beforeScript) await page.addInitScript(beforeScript);
  await page.goto(`${origin}/`);
  return { context, page, logs, errors };
}

test("XHR timeout=5000、延遲 8 秒／timeout=15000、延遲 20 秒：沒有腳本會逾時，有腳本會成功", { skip, timeout: 60_000 }, async () => {
  const run = async (options, timeout, ms) => {
    const env = await openPage(options);
    try {
      return { ...(await env.page.evaluate(([t, m]) => window.runXhr(t, m), [timeout, ms])), errors: env.errors, logs: env.logs };
    } finally { await env.context.close(); }
  };
  const [plain5, fixed5, plain15, fixed15] = await Promise.all([
    run({ script: false }, 5000, 8000),
    run({}, 5000, 8000),
    run({ script: false }, 15_000, 20_000),
    // 目標設 30 秒：漫畫圖片的 15000 也要延長。
    run({ stored: { enabled: true, targetMs: 30_000, debug: false } }, 15_000, 20_000),
  ]);
  assert.equal(plain5.result, "timeout");
  assert.ok(plain5.elapsed >= 4900 && plain5.elapsed < 7500, `無腳本約 5 秒逾時：${plain5.elapsed}`);
  assert.equal(fixed5.result, "load");
  assert.equal(fixed5.status, 200);
  assert.equal(fixed5.timeout, 60_000);
  assert.ok(fixed5.elapsed >= 7900, `有腳本等到 8 秒回應：${fixed5.elapsed}`);
  assert.equal(plain15.result, "timeout");
  assert.ok(plain15.elapsed >= 14_900 && plain15.elapsed < 19_000, `無腳本約 15 秒逾時：${plain15.elapsed}`);
  assert.equal(fixed15.result, "load");
  assert.equal(fixed15.timeout, 30_000);
  for (const r of [fixed5, fixed15]) {
    assert.deepEqual(r.errors, []);
    assert.deepEqual(r.logs.filter((l) => l.includes("[BiliManga]")), [], "預設不輸出除錯紀錄");
  }
});

test("選單切換：立即生效、重新註冊、除錯紀錄遮蔽網址；吐司不搶焦點、不擋點擊並自動消失", { skip, timeout: 30_000 }, async () => {
  const { context, page, logs, errors } = await openPage();
  try {
    assert.equal(await page.evaluate(() => window.gmMenus.size), 4);
    assert.equal(await page.locator("[data-bili-manga-timeout-toast]").count(), 0, "平常不建立吐司");
    await page.evaluate(() => {
      window.underClicks = 0;
      document.getElementById("under").addEventListener("click", () => window.underClicks++);
    });
    await page.locator("#input").focus();
    await page.keyboard.type("ab");

    await page.evaluate(() => window.clickMenu("逾時延長"));
    const toast = page.locator("[data-bili-manga-timeout-toast] .toast");
    assert.equal(await toast.textContent(), "逾時延長已關閉");
    assert.equal(await toast.getAttribute("role"), "status");
    assert.ok(await toast.isVisible());
    assert.equal(await page.evaluate(() => document.activeElement.id), "input", "焦點仍在輸入框");
    await page.keyboard.type("c");
    assert.equal(await page.locator("#input").inputValue(), "abc");
    assert.equal(await toast.evaluate((node) => getComputedStyle(node).pointerEvents), "none");
    const box = await toast.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    assert.equal(await page.evaluate(() => window.underClicks), 1, "吐司下方的元素仍可點擊");
    assert.equal(await page.evaluate(() => document.activeElement.id), "under");

    assert.equal((await page.evaluate(() => window.menuLabels()))[0], "逾時延長：關閉（點選切換）");
    assert.equal(await page.evaluate(() => window.gmMenus.size), 4, "舊選單已解除註冊");
    const xhr = (timeout, query) => page.evaluate(([t, q]) => window.runXhr(t, 10, q), [timeout, query]);
    assert.equal((await xhr(5000)).timeout, 5000, "停用後不需重新整理就不再延長");

    await page.evaluate(() => window.clickMenu("逾時延長"));
    assert.equal(await toast.textContent(), "逾時延長已開啟");
    await page.evaluate(() => window.clickMenu("目標逾時"));
    assert.equal(await toast.textContent(), "目標逾時已改為 120 秒");
    assert.equal((await xhr(60_000)).timeout, 120_000);
    assert.deepEqual(await page.evaluate((key) => window.gmStore[key], SETTINGS_KEY), { enabled: true, targetMs: 120_000, debug: false });
    assert.equal(await page.locator("[data-bili-manga-timeout-toast]").count(), 1, "吐司宿主重複使用");

    await page.evaluate(() => window.clickMenu("除錯紀錄"));
    assert.deepEqual(await page.evaluate(() => window.menuLabels()), [
      "逾時延長：開啟（點選切換）",
      "目標逾時：120 秒（點選切換 30／60／120 秒）",
      "除錯紀錄：開啟（點選切換）",
      "贊助",
    ]);
    await xhr(5000, "&token=SECRET");
    const debugLogs = logs.filter((line) => line.includes("[BiliManga]"));
    assert.deepEqual(debugLogs, [`[BiliManga] timeout 5000 → 120000 ${origin}/delay?<redacted>`]);
    assert.ok(logs.every((line) => !line.includes("SECRET")));

    await page.waitForFunction(() => {
      const node = document.querySelector("[data-bili-manga-timeout-toast]").shadowRoot.querySelector(".toast");
      return node.textContent === "" && getComputedStyle(node).display === "none";
    }, null, { timeout: 5000 });
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test("document-start 時還沒有 documentElement／body 也能顯示吐司；網站之後覆寫 console.log 仍能輸出除錯紀錄", { skip, timeout: 30_000 }, async () => {
  const { context, page, logs, errors } = await openPage({
    beforeScript: () => {
      window.bodyAtStart = document.body === null;
      window.documentElementAtStart = document.documentElement !== null;
      window.clickMenu("除錯紀錄"); // 連 documentElement 都沒有：等 DOMContentLoaded
      // documentElement 已建立、body 還沒有時再點一次：應掛在 documentElement。
      const observer = new MutationObserver(() => {
        if (!document.documentElement || document.body) return;
        observer.disconnect();
        window.clickMenu("目標逾時");
        const host = document.querySelector("[data-bili-manga-timeout-toast]");
        window.beforeBody = { parentIsRoot: host?.parentNode === document.documentElement,
          text: host?.shadowRoot.querySelector(".toast").textContent };
      });
      observer.observe(document, { childList: true, subtree: true });
      console.log = () => {}; // 實站（manga.bilibili.com）會覆寫 console.log
    },
  });
  try {
    assert.equal(await page.evaluate(() => window.bodyAtStart), true);
    assert.equal(await page.evaluate(() => window.documentElementAtStart), false);
    assert.deepEqual(await page.evaluate(() => window.beforeBody), { parentIsRoot: true, text: "目標逾時已改為 120 秒" });
    const toast = page.locator("[data-bili-manga-timeout-toast] .toast");
    // 延後到 DOMContentLoaded 的第一則吐司會後顯示，覆蓋內容。
    assert.equal(await toast.textContent(), "除錯紀錄已開啟");
    // 之後再變更時會搬到 body。
    await page.evaluate(() => window.clickMenu("除錯紀錄"));
    assert.equal(await page.evaluate(() => document.querySelector("[data-bili-manga-timeout-toast]").parentNode === document.body), true);
    await page.evaluate(() => window.clickMenu("除錯紀錄"));
    await page.evaluate(() => window.runXhr(5000, 10, "&token=SECRET"));
    assert.deepEqual(logs.filter((line) => line.includes("[BiliManga]")), [`[BiliManga] timeout 5000 → 120000 ${origin}/delay?<redacted>`]);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
