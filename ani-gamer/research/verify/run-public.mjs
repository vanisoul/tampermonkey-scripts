// A3：公開頁注入驗證（未登入、autoAgreeAgeGate 維持關閉、不點 #adult/#not-adult）
// 用法：node ani-gamer/research/verify/run-public.mjs [sn]
// 唯一互動：點集數清單的另一集（一般 SPA 導覽）。不登入、不同意分級、不播放、不繞過廣告／地區／付費。
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PW = process.env.PW_MODULE ?? "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";
const CHROME = process.env.PW_CHROME ?? "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome";
const { chromium } = await import(PW);

const here = dirname(fileURLToPath(import.meta.url));
const SCRIPT_URL = "ani-gamer-player.user.js";
const userscript = `${readFileSync(join(here, "..", "..", SCRIPT_URL), "utf8")}\n//# sourceURL=${SCRIPT_URL}`;
const sn = process.argv[2] ?? "52977";
const pageUrl = `https://ani.gamer.com.tw/animeVideo.php?sn=${sn}`;

const results = [];
const check = (name, pass, detail) => {
  results.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail === undefined ? "" : `  ${JSON.stringify(detail)}`}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const context = await browser.newContext({ locale: "zh-TW", viewport: { width: 1366, height: 900 }, bypassCSP: true });
const page = await context.newPage();
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push({ at: Date.now(), message: String(e), stack: e.stack ?? "" }));
const consoleFromScript = [];
page.on("console", (m) => {
  const loc = m.location();
  if (loc?.url?.includes(SCRIPT_URL)) consoleFromScript.push(m.text());
});

// GM 模擬（不預設任何設定 → autoAgreeAgeGate 為預設 false）
await page.addInitScript("window.__gmPreset = {};");
await page.addInitScript({ path: join(here, "gm-mock.js") });
// 監測：#adult/#not-adult 是否被點、腳本是否建立 MutationObserver
await page.addInitScript(() => {
  window.__probe = { adultClicks: 0, notAdultClicks: 0, observersFromScript: 0 };
  document.addEventListener(
    "click",
    (e) => {
      const id = e.target?.id;
      if (id === "adult") window.__probe.adultClicks++;
      if (id === "not-adult") window.__probe.notAdultClicks++;
    },
    true,
  );
  const RealMO = window.MutationObserver;
  window.MutationObserver = class extends RealMO {
    constructor(cb) {
      super(cb);
      if (String(new Error().stack).includes("ani-gamer-player.user.js")) window.__probe.observersFromScript++;
    }
  };
});

const cdp = await context.newCDPSession(page);
const scriptUrls = new Map();
cdp.on("Debugger.scriptParsed", (e) => scriptUrls.set(e.scriptId, e.url));
await cdp.send("Debugger.enable");

async function scriptListeners(expression) {
  const { result } = await cdp.send("Runtime.evaluate", { expression });
  const { listeners } = await cdp.send("DOMDebugger.getEventListeners", { objectId: result.objectId });
  return listeners
    .filter((l) => scriptUrls.get(l.scriptId) === SCRIPT_URL)
    .map((l) => `${l.type}${l.useCapture ? "(capture)" : ""}`)
    .sort();
}

try {
  const resp = await page.goto(pageUrl, { waitUntil: "load", timeout: 90000 });
  check("公開頁載入", resp?.status() === 200, { status: resp?.status(), title: await page.title() });
  await page.waitForSelector("#ani_video_html5_api", { state: "attached", timeout: 90000 });
  await sleep(3000); // 對應 document-idle 之後
  const loggedIn = await page.evaluate(() => !!document.querySelector('a[href*="user.gamer.com.tw/login"]'));
  check("未登入（頁面有登入連結）", loggedIn);

  const errorsBefore = pageErrors.length;
  const injectedAt = Date.now();
  await page.addScriptTag({ content: userscript });
  await sleep(2000);

  const scriptErrors = () => pageErrors.filter((e) => e.stack.includes(SCRIPT_URL) || e.message.includes(SCRIPT_URL));
  check("注入後沒有腳本錯誤", scriptErrors().length === 0, {
    scriptErrors: scriptErrors(),
    siteErrorsAfterInject: pageErrors
      .slice(errorsBefore)
      .filter((e) => e.at >= injectedAt)
      .map((e) => e.message),
  });
  const gm1 = await page.evaluate(() => ({
    titles: window.__gm.menuTitles(),
    log: window.__gm.log,
    store: [...window.__gm.store.keys()],
  }));
  check("選單只註冊一次（3 項、registerCalls=3）", gm1.titles.length === 3 && gm1.log.registerCalls === 3, gm1.titles);
  check(
    "autoAgreeAgeGate 維持關閉（未寫入設定、選單顯示關）",
    gm1.store.length === 0 && gm1.titles[1] === "自動同意分級提示：關",
  );
  const intervals1 = gm1.log.intervals.filter((s) => s.includes(SCRIPT_URL));
  check("腳本沒有 setInterval", intervals1.length === 0, {
    fromScript: intervals1.length,
    siteTotal: gm1.log.intervals.length,
  });
  check(
    "autoAgreeAgeGate 關閉時沒有建立 MutationObserver",
    (await page.evaluate(() => window.__probe.observersFromScript)) === 0,
  );

  const win1 = await scriptListeners("window");
  const doc1 = await scriptListeners("document");
  console.log("腳本監聽器（換集前）", { window: win1, document: doc1 });
  check("window 只有 1 個 keydown(capture)", JSON.stringify(win1) === JSON.stringify(["keydown(capture)"]), win1);
  check(
    "document 監聽器為媒體事件 5 個 + click(capture) + fullscreenchange",
    doc1.length === 7 && doc1.includes("click(capture)"),
    doc1,
  );

  const gate1 = await page.evaluate(() => ({
    adult: !!document.getElementById("adult"),
    r18: !!document.querySelector(".R18"),
  }));
  check("分級遮罩仍在（未自動同意）", gate1.adult && gate1.r18, gate1);

  // 彈幕輸入框內按 j：不 preventDefault（不攔截）
  const danmu = await page.evaluate(() => {
    const el = document.getElementById("danmutxt");
    if (!el) return null;
    const ev = new KeyboardEvent("keydown", { key: "j", bubbles: true, cancelable: true, composed: true });
    el.dispatchEvent(ev);
    return { prevented: ev.defaultPrevented, tag: el.tagName };
  });
  check("#danmutxt 內 J 不被攔截", danmu === null || danmu.prevented === false, danmu);

  // SPA 換集：點集數清單的另一集
  const target = await page.evaluate(() => {
    const links = [...document.querySelectorAll(".season ul li a[data-ani-video-sn]")];
    const cur = new URLSearchParams(location.search).get("sn");
    const other = links.find((a) => a.dataset.aniVideoSn !== cur);
    return other ? other.dataset.aniVideoSn : null;
  });
  check("找到另一集可換", target !== null, { target });
  if (target) {
    await page.evaluate(() => {
      window.__noReloadMarker = true;
    });
    await page.click(`.season ul li a[data-ani-video-sn="${target}"]`);
    await page.waitForFunction((t) => new URLSearchParams(location.search).get("sn") === t, target, { timeout: 15000 });
    await sleep(4000);
    check("換集為 SPA（未重新載入）", await page.evaluate(() => window.__noReloadMarker === true), { url: page.url() });

    const gm2 = await page.evaluate(() => ({ titles: window.__gm.menuTitles(), log: window.__gm.log }));
    check("換集後選單仍只註冊一次", gm2.titles.length === 3 && gm2.log.registerCalls === 3, {
      titles: gm2.titles,
      registerCalls: gm2.log.registerCalls,
    });
    const win2 = await scriptListeners("window");
    const doc2 = await scriptListeners("document");
    console.log("腳本監聽器（換集後）", { window: win2, document: doc2 });
    check(
      "換集後監聽器沒有重複",
      JSON.stringify(win2) === JSON.stringify(win1) && JSON.stringify(doc2) === JSON.stringify(doc1),
    );
    check("換集後仍沒有 setInterval", gm2.log.intervals.filter((s) => s.includes(SCRIPT_URL)).length === 0);
    const gate2 = await page.evaluate(() => ({ adult: !!document.getElementById("adult") }));
    check("換集後分級遮罩重新出現且未被點", gate2.adult, gate2);
  }

  const probe = await page.evaluate(() => window.__probe);
  check("全程未點 #adult / #not-adult", probe.adultClicks === 0 && probe.notAdultClicks === 0, probe);
  check("全程沒有腳本錯誤", scriptErrors().length === 0, scriptErrors());
  check("腳本沒有輸出 console log", consoleFromScript.length === 0, consoleFromScript);
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.pass);
console.log(`\n總計 ${results.length} 項，通過 ${results.length - failed.length}，失敗 ${failed.length}`);
process.exit(failed.length ? 1 : 0);
