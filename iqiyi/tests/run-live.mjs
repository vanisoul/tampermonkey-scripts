// 實站驗證：把正式腳本（未轉換）載入 www.iq.com 免費集，GM 以替身提供。唯讀、不登入、不略過或關閉廣告。
// 用法：LITE=1 node iqiyi/tests/run-live.mjs [輸出目錄] [第 1 集 URL]
// 環境變數：LITE=1 擋圖片／字型；MAXWAIT 等待片頭廣告結束上限秒數（預設 480）；PW_MODULE、PW_CHROME 同 run-fixture.mjs。
// 流程：廣告中按 J → 廣告後搜尋框打 j → 廣告後按 J → 片尾（設定 600 秒）→ SPA 換到第 2 集 → 廣告中按 J → 廣告後按 J。
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PW = process.env.PW_MODULE ?? "/tmp/iqprobe/node_modules/playwright-core/index.mjs";
const CHROME = process.env.PW_CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome`;
const { chromium } = await import(PW);

const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] ?? join(here, "evidence");
const url = process.argv[3] ?? "https://www.iq.com/play/%E9%9B%B2%E4%B9%8B%E7%BE%BD-%E7%AC%AC1%E9%9B%86-2d9r925j7po";
const MAXWAIT = Number(process.env.MAXWAIT ?? 480) * 1000;
const SETTINGS_KEY = "iqiyi-skip:v1:settings";
const userscript = `${readFileSync(join(here, "..", "iqiyi-skip.user.js"), "utf8")}\n//# sourceURL=iqiyi-skip.user.js`;
const gmMock = readFileSync(join(here, "fixture", "gm-mock.js"), "utf8");
mkdirSync(out, { recursive: true });

const result = {
  input: url,
  lite: process.env.LITE === "1",
  startedAt: new Date().toISOString(),
  steps: [],
  checks: [],
  console: [],
};
const save = (phase) => {
  result.phase = phase;
  writeFileSync(join(out, "live-results.json"), `${JSON.stringify(result, null, 2)}\n`);
  console.log(`[${new Date().toISOString()}] phase ${phase}`);
};
const check = (name, pass, detail) => {
  result.checks.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}  ${JSON.stringify(detail)}`);
  save(name);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: process.env.HEADED !== "1",
  args: [
    "--autoplay-policy=no-user-gesture-required",
    "--disable-dev-shm-usage",
    "--disable-gpu",
    "--js-flags=--max-old-space-size=1024",
  ],
});
const context = await browser.newContext({ locale: "zh-TW", viewport: { width: 1280, height: 800 }, bypassCSP: true });
if (result.lite) {
  await context.route("**/*", (route) =>
    ["image", "font"].includes(route.request().resourceType()) ? route.abort() : route.continue(),
  );
}
const page = await context.newPage();
page.on("crash", () => {
  result.crashed = true;
  save("crash");
});
page.on("console", (message) => {
  if (message.type() === "error" && result.console.length < 20) result.console.push(message.text().slice(0, 200));
});
page.on("pageerror", (error) => {
  if (/iqiyi-skip/.test(String(error.stack))) result.console.push(`[userscript] ${String(error).slice(0, 300)}`);
});
await page.addInitScript(`globalThis.__gmPreset = {};\n${gmMock}`);

const snap = () =>
  page.evaluate(() => {
    const main = document.querySelector(".iqp-player-g.iqp-player.iqp-player-pc > video");
    const ads = [...document.querySelectorAll("#adcontainer video")];
    const toast = document.querySelector("[data-iqiyi-skip=toast]")?.shadowRoot?.querySelector(".toast");
    return {
      t: Date.now(),
      url: location.href,
      main: main
        ? {
            ct: Math.round(main.currentTime * 100) / 100,
            duration: main.duration,
            paused: main.paused,
            readyState: main.readyState,
            src: (main.currentSrc || "").slice(0, 40),
          }
        : null,
      adPlaying: ads.some((v) => !v.paused && !v.ended && v.offsetWidth > 0 && v.offsetHeight > 0),
      adVideos: ads.length,
      skipBtnVisible: [...document.querySelectorAll(".skipad-btn")].some((n) => n.offsetParent !== null),
      toast: toast?.textContent ?? null,
      active: `${document.activeElement?.tagName}.${String(document.activeElement?.className ?? "").slice(0, 40)}`,
      guard: Boolean(window[Symbol.for("iqiyi-skip:v1:instance")]),
      sameInstance: window.__instanceRef === window[Symbol.for("iqiyi-skip:v1:instance")],
      menus: window.__gm.menuTitles(),
      lastKey: window.__lastKeyLog ?? null,
    };
  });

const clearToast = () =>
  page.evaluate(() => {
    const toast = document.querySelector("[data-iqiyi-skip=toast]")?.shadowRoot?.querySelector(".toast");
    if (toast) toast.textContent = "";
    window.__lastKeyLog = null;
  });

async function pressOnBody(label, key = "j") {
  await clearToast();
  await page.evaluate(() => document.activeElement?.blur?.());
  const before = await snap();
  await page.keyboard.press(key);
  await sleep(600);
  const after = await snap();
  const step = { label, key, before, after, delta: Math.round((after.main.ct - before.main.ct) * 100) / 100 };
  result.steps.push(step);
  return step;
}

async function waitFor(label, predicate, timeout) {
  const started = Date.now();
  const samples = [];
  while (Date.now() - started < timeout) {
    const s = await snap();
    if (samples.length < 40) samples.push({ t: s.t, ct: s.main?.ct, paused: s.main?.paused, ad: s.adPlaying });
    if (predicate(s)) {
      result.steps.push({ label, waitedSec: Math.round((Date.now() - started) / 1000), samples });
      return s;
    }
    await sleep(3000);
  }
  result.steps.push({ label, timeout: true, samples });
  return null;
}

const shot = (name) =>
  page
    .screenshot({ path: join(out, name), type: "jpeg", quality: 40, timeout: 15000, animations: "disabled" })
    .catch((error) => result.console.push(`screenshot ${name}: ${String(error).slice(0, 120)}`));

try {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector(".iqp-player-g.iqp-player.iqp-player-pc > video", { state: "attached", timeout: 60000 });
  // Tampermonkey 在 document-idle 注入；此處以 bypassCSP 的 script 標籤載入正式腳本
  await page.addScriptTag({ content: userscript });
  await page.evaluate(() => {
    window.__instanceRef = window[Symbol.for("iqiyi-skip:v1:instance")];
    window.addEventListener("keydown", (event) => {
      window.__lastKeyLog = { key: event.key, defaultPrevented: event.defaultPrevented };
    });
  });
  let s = await snap();
  check("腳本啟動：guard 存在、選單 1 項", s.guard && s.menus.length === 1, { menus: s.menus });
  save("injected");

  // 1. 廣告中按 J
  s = await waitFor("等待片頭廣告開始", (x) => x.adPlaying, 60000);
  if (s) {
    const step = await pressOnBody("廣告中按 J");
    check("ep1 廣告中按 J：主片不動作且吐司", step.delta === 0 && step.after.toast === "廣告播放中，無法快轉", {
      delta: step.delta,
      toast: step.after.toast,
      adPlaying: step.before.adPlaying,
      main: step.after.main,
      lastKey: step.after.lastKey,
    });
    await shot("live-ep1-ad-toast.jpg");
  } else {
    check("ep1 廣告中按 J：60 秒內未偵測到廣告", false, await snap());
  }

  // 2. 等廣告結束、主片開始播放
  s = await waitFor(
    "等待 ep1 廣告結束",
    (x) => !x.adPlaying && x.main && !x.main.paused && x.main.ct > 3 && Number.isFinite(x.main.duration),
    MAXWAIT,
  );
  if (!s) throw new Error("ep1 廣告未在時限內結束");
  save("ep1-postad");

  // 3. 搜尋框打 j
  const search = page.locator("#block-header input[type=text]:not(.fix-auto-complete)").first();
  await clearToast();
  const beforeSearch = await snap();
  await search.click({ timeout: 10000 });
  await page.keyboard.press("j");
  await sleep(800);
  const afterSearch = await snap();
  const searchValue = await search.inputValue().catch(() => null);
  const searchDelta = Math.round((afterSearch.main.ct - beforeSearch.main.ct) * 100) / 100;
  result.steps.push({ label: "搜尋框打 j", before: beforeSearch, after: afterSearch, searchValue, delta: searchDelta });
  check(
    "聚焦搜尋框打 j：不觸發（只有自然播放）",
    searchDelta < 5 && afterSearch.toast === "" && /j/.test(searchValue),
    {
      delta: searchDelta,
      searchValue,
      toast: afterSearch.toast,
      active: afterSearch.active,
    },
  );
  await search.fill("").catch(() => {});
  await page.keyboard.press("Escape").catch(() => {});

  // 4. 廣告後按 J
  let step = await pressOnBody("ep1 廣告後按 J");
  check("ep1 廣告後按 J：currentTime 約 +90 秒", step.delta >= 88 && step.delta <= 93, {
    delta: step.delta,
    toast: step.after.toast,
    main: step.after.main,
    lastKey: step.after.lastKey,
  });
  check("ep1 吐司「快轉 90 秒」", step.after.toast === "快轉 90 秒", step.after.toast);
  await shot("live-ep1-skip-toast.jpg");

  // 5. 片尾：設定 600 秒（以 GM 替身模擬其他分頁修改設定），先跳到片尾前約 300 秒並暫停，避免自動連播
  await page.evaluate((key) => window.__gm.remoteSet(key, { skipKey: "j", skipSeconds: 600 }), SETTINGS_KEY);
  await page.evaluate(() => {
    const main = document.querySelector(".iqp-player-g.iqp-player.iqp-player-pc > video");
    main.currentTime = main.duration - 300;
    main.pause();
  });
  await sleep(3000);
  step = await pressOnBody("ep1 片尾按 J（600 秒）");
  const endTarget = step.after.main.duration - 1;
  check(
    "片尾：跳到 duration-1 並吐司",
    Math.abs(step.after.main.ct - endTarget) < 1.5 && step.after.toast === "已跳到片尾前 1 秒",
    { ct: step.after.main.ct, duration: step.after.main.duration, toast: step.after.toast },
  );
  await page.evaluate((key) => window.__gm.remoteSet(key, { skipKey: "j", skipSeconds: 90 }), SETTINGS_KEY);
  await page.evaluate(() => {
    const main = document.querySelector(".iqp-player-g.iqp-player.iqp-player-pc > video");
    main.currentTime = 60;
  });
  await sleep(1500);

  // 6. SPA 換到第 2 集
  const ep1Url = page.url();
  const target = await page.evaluate(() => {
    const links = [...document.querySelectorAll("a[href*='/play/']")].filter((a) => !a.href.includes("best-episode"));
    const here = location.href.split("?")[0];
    const pick =
      links.find((a) => a.href.split("?")[0] !== here && /%E7%AC%AC2%E9%9B%86|第2集/.test(a.href) && a.offsetParent) ??
      links.find((a) => a.href.split("?")[0] !== here && /%E7%AC%AC2%E9%9B%86|第2集/.test(a.href));
    if (!pick) return null;
    pick.scrollIntoView();
    pick.click();
    return pick.href;
  });
  await page.waitForURL((u) => u.href.split("?")[0] !== ep1Url.split("?")[0], { timeout: 30000 });
  await sleep(5000);
  s = await snap();
  check("SPA 換集：URL 改變、同一個腳本實例、選單仍 1 項", s.sameInstance && s.guard && s.menus.length === 1, {
    target,
    url: s.url,
    sameInstance: s.sameInstance,
    menus: s.menus,
  });

  s = await waitFor("等待 ep2 片頭廣告", (x) => x.adPlaying, 60000);
  if (s) {
    step = await pressOnBody("ep2 廣告中按 J");
    check("ep2 廣告中按 J：主片不動作且吐司", step.delta === 0 && step.after.toast === "廣告播放中，無法快轉", {
      delta: step.delta,
      toast: step.after.toast,
      main: step.after.main,
    });
  } else {
    result.steps.push({ label: "ep2 60 秒內未偵測到片頭廣告（可能沒有廣告）" });
  }
  s = await waitFor(
    "等待 ep2 廣告結束",
    (x) => !x.adPlaying && x.main && !x.main.paused && x.main.ct > 3 && Number.isFinite(x.main.duration),
    MAXWAIT,
  );
  if (!s) throw new Error("ep2 廣告未在時限內結束");
  step = await pressOnBody("ep2 廣告後按 J");
  check("SPA 換集後 ep2 按 J：currentTime 約 +90 秒", step.delta >= 88 && step.delta <= 93, {
    delta: step.delta,
    toast: step.after.toast,
    main: step.after.main,
    url: step.after.url,
  });
  await shot("live-ep2-skip-toast.jpg");
  save("finished");
} catch (error) {
  result.error = String(error?.stack ?? error).slice(0, 1000);
  save("error");
} finally {
  result.endedAt = new Date().toISOString();
  save(result.phase);
  await browser.close().catch(() => {});
}
const failed = result.checks.filter((c) => !c.pass).length;
console.log(
  `\n${result.checks.length - failed}/${result.checks.length} 通過${result.error ? `；錯誤：${result.error}` : ""}`,
);
process.exit(failed || result.error ? 1 : 0);
