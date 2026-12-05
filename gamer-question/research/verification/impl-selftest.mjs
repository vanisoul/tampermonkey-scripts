// T280 自測：以 Playwright + GM stub 驗證 gamer-question.user.js。
// 安全：送答 URL 永不轉發（stub 只回 mock，另以 route abort 作第二道防線）；不登入、不保存 cookie。
// 用法：node impl-selftest.mjs [--no-live]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = fs.readFileSync(path.resolve(HERE, "../../gamer-question.user.js"), "utf8");
const OUT = path.join(HERE, "impl-selftest-result.json");
const LIVE = !process.argv.includes("--no-live");
const GET_URL = "https://ani.gamer.com.tw/ajax/animeGetQuestion.php";
const ANS_URL = "https://ani.gamer.com.tw/ajax/animeAnsQuestion.php";
const FAKE_TOKEN = "GQFAKETOKEN_9f3c1a7e";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
// 截圖失敗不影響判定（只作人工檢視用）
async function snap(page, opts) {
  await page
    .screenshot({ timeout: 15000, ...opts })
    .catch((e) => console.log(`SNAP-SKIP ${opts.path}: ${String(e).slice(0, 80)}`));
}
let driverDismissed = false;
function check(name, pass, detail) {
  results.push({ name, pass: !!pass, detail: detail ?? null });
  console.log(`${pass ? "PASS" : "FAIL"} ${name}${detail ? ` — ${JSON.stringify(detail)}` : ""}`);
}
function observe(name, detail) {
  results.push({ name, pass: null, observation: true, detail });
  console.log(`OBS  ${name} — ${JSON.stringify(detail)}`);
}

const json = (o) => ({ status: 200, text: JSON.stringify(o) });
const QUESTION = json({
  game: "測試作品",
  question: "測試題目：哪一個是正確答案？這是一段很長很長很長很長很長很長很長很長的題目文字",
  a1: "選項一：非常長的選項文字，用來確認不會被截斷而是自動換行顯示，非常長非常長非常長",
  a2: "選項二",
  a3: "選項三",
  a4: "選項四",
  userid: "fakeuser",
  token: FAKE_TOKEN,
});

// ---------- fixture ----------
const aniLi = (label) =>
  `<li class="sidenav-section__item"><a class="sidenav-section__link" href="https://ani.gamer.com.tw" target="_blank" data-gtm-area="x"><div class="sidenav__icon service__icon icon-ani"></div><p class="sidenav-section__title">${label}</p></a></li>`;
const otherLi = `<li class="sidenav-section__item"><a class="sidenav-section__link" href="https://acg.gamer.com.tw">ACG</a></li>`;
const FIX_MAIN = `<!doctype html><html><head><title>fx-main</title><style>.x{}</style></head><body>
<a id="first" href="#a">first</a>
<div class="main-sidebar__left"><div class="sidenav-section__row sidenav-section__menu-icon">≡</div><ul class="sidenav-section__row">${aniLi("動畫瘋")}${otherLi}</ul></div>
<div class="main-sidebar__brief"><ul class="sidenav-section__row">${aniLi("動畫瘋")}${otherLi}</ul></div>
<div style="height:3000px"></div></body></html>`;
const asideHtml = (compact) =>
  `<aside class="_aside_x${compact ? " _compact_x" : ""}"><ul><li><span data-base-ui-tooltip-trigger=""><a href="https://ani.gamer.com.tw" class="text-base _navBtn_x" tabindex="0"><svg width="24" height="24"></svg><span class="_navText_x">${compact ? "" : "動畫瘋"}</span></a></span></li><li><a href="https://acg.gamer.com.tw" class="_navBtn_x">ACG</a></li></ul></aside>`;
const FIX_FORUM_HOME = `<!doctype html><html><head><title>fx-forum</title></head><body><a id="first" href="#a">first</a>
<div id="rail">${asideHtml(true)}</div><div id="drawer">${asideHtml(false)}</div></body></html>`;
const FIX_FORUM_BC = `<!doctype html><html><head><title>fx-bc</title></head><body><div id="BH-top-data"><div class="TOP-bh"><p class="TOP-btn"><a class="topb1" data-tooltiptext="通知"><span class="text-tooltip">通知</span></a></p><div id="topBar_search"><div class="nav-search-button topb5"></div></div></div></div></body></html>`;
const FIX_FORUM_BC_NOLOGIN = `<!doctype html><html><head><title>fx-bc-nologin</title></head><body><div id="BH-top-data"><div class="TOP-bh"><div class="TOP-my TOP-nologin">登入</div><div id="topBar_search"><div class="nav-search-button topb5"></div></div></div></div></body></html>`;
// M1：先有 p.TOP-btn，1.5 秒後才出現主站側欄
const LATE_SIDEBAR = (ms) =>
  `<script>setTimeout(() => { const t = document.createElement("template"); t.innerHTML = ${JSON.stringify(
    `<div class="main-sidebar__left"><ul class="sidenav-section__row">${aniLi("動畫瘋")}${otherLi}</ul></div><div class="main-sidebar__brief"><ul class="sidenav-section__row">${aniLi("動畫瘋")}${otherLi}</ul></div>`,
  )}; document.body.append(t.content); }, ${ms});</script>`;
const FIX_TOPBTN_FIRST = `<!doctype html><html><head><title>fx-topbtn-first</title></head><body><p class="TOP-btn"><a class="topb1">通知</a></p>${LATE_SIDEBAR(1500)}</body></html>`;
// L3：側欄晚出現且 rAF 被暫停（模擬背景分頁）
const FIX_LATE_MAIN = `<!doctype html><html><head><title>fx-late-main</title></head><body>${LATE_SIDEBAR(2000)}</body></html>`;
const FIXTURES = {
  "https://www.gamer.com.tw/__gq_fixture_main": FIX_MAIN,
  "https://forum.gamer.com.tw/__gq_fixture_home": FIX_FORUM_HOME,
  "https://forum.gamer.com.tw/__gq_fixture_bc": FIX_FORUM_BC,
  "https://forum.gamer.com.tw/__gq_fixture_bc_nologin": FIX_FORUM_BC_NOLOGIN,
  "https://www.gamer.com.tw/__gq_fixture_topbtn_first": FIX_TOPBTN_FIRST,
  "https://www.gamer.com.tw/__gq_fixture_late_main": FIX_LATE_MAIN,
};

// ---------- GM stub ----------
const STUB = `
if (window.top === window) {
  window.__gqMenu = [];
  window.GM_registerMenuCommand = (name, fn) => { window.__gqMenu.push({ name, fn }); };
  window.GM_xmlhttpRequest = (d) => {
    let aborted = false;
    window.__gqBridge({ method: d.method, url: d.url, data: d.data || null, timeout: d.timeout || 0, nocache: !!d.nocache })
      .then((r) => {
        if (aborted) return;
        if (r.event) d["on" + r.event] && d["on" + r.event]({});
        else d.onload && d.onload({ status: r.status, responseText: r.text });
      });
    return { abort() { if (aborted) return; aborted = true; d.onabort && d.onabort({}); } };
  };
  document.addEventListener("DOMContentLoaded", () => setTimeout(() => {
${SCRIPT}
  }, 0));
}`;

const browser = await chromium.launch({
  headless: true,
  executablePath: "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome",
});

async function openPage(url, { width = 1440, height = 900, gets = [], posts = [], live = false, init = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: "zh-TW" });
  await ctx.route("**/animeAnsQuestion.php*", (r) => r.abort()); // 第二道防線
  if (init) await ctx.addInitScript(init);
  await ctx.addInitScript(STUB);
  for (const [fx, html] of Object.entries(FIXTURES)) {
    await ctx.route(fx, (r) => r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html }));
  }
  const page = await ctx.newPage();
  const calls = [];
  const consoleTexts = [];
  const pageErrors = [];
  page.on("console", (m) => consoleTexts.push(m.text()));
  page.on("pageerror", (e) => pageErrors.push(String(e)));
  await page.exposeFunction("__gqBridge", async (req) => {
    const isAns = req.url.startsWith(ANS_URL);
    const isGet = req.method === "GET" && req.url.startsWith(GET_URL);
    const params = new URLSearchParams(req.data || "");
    calls.push({
      kind: isAns ? "ans" : isGet ? "get" : "other",
      method: req.method,
      ans: isAns ? params.get("ans") : undefined,
      tokenOk: isAns ? params.get("token") === FAKE_TOKEN : undefined,
      nocache: req.nocache,
      timeout: req.timeout,
      at: Date.now(),
    });
    let spec;
    if (isAns) {
      spec = posts.shift() ?? json({ error: 1, msg: "mock：未設定送答回應" }); // 永不轉發
    } else if (isGet) {
      spec = gets.shift();
      if (!spec && live) {
        const res = await fetch(GET_URL, { headers: { Referer: "https://www.gamer.com.tw/" } });
        spec = { status: res.status, text: await res.text() };
      }
      spec ??= QUESTION;
    } else {
      spec = { status: 404, text: "" };
    }
    if (spec.delay) await sleep(spec.delay);
    return { status: spec.status, text: spec.text, event: spec.event };
  });
  await page.goto(url, { waitUntil: "load", timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(live ? 2500 : 300);
  if (live) {
    // 主站首次造訪的 driver.js 導覽遮罩會攔截點擊，先關閉（屬網站行為，非本腳本）
    for (let i = 0; i < 3; i++) {
      if (!(await page.evaluate(() => document.body.classList.contains("driver-active")))) break;
      driverDismissed = true;
      await page
        .locator(".driver-popover-close-btn")
        .first()
        .click({ timeout: 2000 })
        .catch(() => page.keyboard.press("Escape"));
      await page.waitForTimeout(600);
    }
  }
  return { ctx, page, calls, consoleTexts, pageErrors };
}

const dlgState = (page) =>
  page.evaluate(() => {
    const root = document.querySelector("[data-gq-host]")?.shadowRoot;
    const d = root?.querySelector("dialog");
    return {
      open: !!d?.open,
      main: root?.querySelector("main")?.textContent ?? "",
      footer: root?.querySelector("footer")?.textContent ?? "",
      toast: root?.querySelector(".toast")?.textContent ?? "",
      opts: [...(root?.querySelectorAll("button.opt") ?? [])].map((b) => ({
        label: b.getAttribute("aria-label"),
        disabled: b.disabled,
      })),
      active: document.activeElement?.hasAttribute?.("data-gq-entry") ?? false,
    };
  });
const entryInfo = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("[data-gq-entry]")].map((a) => {
      const r = a.getBoundingClientRect();
      const box = a.closest(".main-sidebar__left, .main-sidebar__brief, aside, p.TOP-btn");
      return {
        where: box ? `${box.tagName.toLowerCase()}.${String(box.className).split(" ").slice(0, 5).join(".")}` : null,
        cls: a.className,
        rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
        visible:
          r.width > 0 && r.height > 0 && r.right > 0 && r.x < innerWidth && getComputedStyle(a).visibility !== "hidden",
        role: a.getAttribute("role"),
        tabindex: a.getAttribute("tabindex"),
        aria: a.getAttribute("aria-label"),
        title: a.getAttribute("title"),
        href: a.getAttribute("href"),
        gtm: [...a.attributes].some((x) => x.name.startsWith("data-gtm")),
        target: a.getAttribute("target"),
      };
    }),
  );
const headStyles = (page) => page.evaluate(() => document.head.querySelectorAll("style, link[rel~=stylesheet]").length);
const domDump = (page) =>
  page.evaluate(
    () => document.documentElement.outerHTML + (document.querySelector("[data-gq-host]")?.shadowRoot?.innerHTML ?? ""),
  );
const clickEntry = (page, idx = 0) =>
  page.evaluate((i) => document.querySelectorAll("[data-gq-entry]")[i].click(), idx);
const closeVia = (page, how) =>
  page.evaluate((h) => {
    const root = document.querySelector("[data-gq-host]").shadowRoot;
    if (h === "x") root.querySelector("button.x").click();
    else if (h === "btn") [...root.querySelectorAll("footer button")].find((b) => b.textContent === "關閉").click();
  }, how);
const count = (calls, kind) => calls.filter((c) => c.kind === kind).length;

// ---------- 靜態 ----------
{
  const meta = SCRIPT.slice(0, SCRIPT.indexOf("// ==/UserScript=="));
  const grants = [...meta.matchAll(/@grant\s+(\S+)/g)].map((m) => m[1]);
  check(
    "靜態：@grant 只有 GM_xmlhttpRequest 與 GM_registerMenuCommand",
    grants.join(",") === "GM_xmlhttpRequest,GM_registerMenuCommand",
    grants,
  );
  check(
    "靜態：metadata 含 @noframes、@connect、2.0.0、author Vanisoul、無 updateURL",
    /@noframes/.test(meta) &&
      /@connect\s+ani\.gamer\.com\.tw/.test(meta) &&
      /@version\s+2\.0\.0/.test(meta) &&
      /@author\s+Vanisoul/.test(meta) &&
      !/@(update|download)URL/.test(meta),
  );
  check(
    "靜態：保留舊 @updateHistory 並新增 2.0.0",
    ["1.0.1", "1.1.0", "1.2.0", "1.2.1", "1.3.0", "2.0.0 (2026-12-04)"].every((v) =>
      meta.includes(`@updateHistory  ${v}`),
    ),
  );
  check(
    "靜態：全檔無 innerHTML / insertAdjacentHTML / outerHTML 寫入",
    !/innerHTML|insertAdjacentHTML|outerHTML\s*=/.test(SCRIPT),
  );
  check("靜態：無 console.log，console 呼叫只有 debug", !/console\.(log|info|warn|error)\(/.test(SCRIPT));
  check(
    "靜態：未使用 GM storage / document.cookie / topb5 class",
    !/GM_setValue|GM_getValue|localStorage|document\.cookie|"topb5"/.test(SCRIPT),
  );
}

// ---------- Mock：主站 fixture ----------
{
  const { ctx, page, calls, consoleTexts, pageErrors } = await openPage("https://www.gamer.com.tw/__gq_fixture_main");
  const entries = await entryInfo(page);
  check(
    "fixture 主站：兩個側欄各掛 1 個入口",
    entries.length === 2 &&
      entries.some((e) => e.where.includes("left")) &&
      entries.some((e) => e.where.includes("brief")),
    entries.map((e) => e.where),
  );
  check(
    "fixture 主站：入口 role=button、tabindex=0、aria-label/title、無 href/target/data-gtm",
    entries.every(
      (e) =>
        e.role === "button" &&
        e.tabindex === "0" &&
        e.aria === "動畫瘋答題" &&
        e.title === "動畫瘋答題" &&
        e.href === null &&
        e.target === null &&
        !e.gtm,
    ),
  );
  const struct = await page.evaluate(() => {
    const li = document.querySelector("[data-gq-entry]").parentElement;
    return {
      liCls: li.className,
      prev: li.previousElementSibling.querySelector("a").getAttribute("href"),
      inner: [...li.firstElementChild.children].map((c) => `${c.tagName}.${c.className}`),
    };
  });
  check(
    "fixture 主站：插在動畫瘋 li 後，結構 li > a > div.icon-ani + p.title",
    struct.liCls === "sidenav-section__item" &&
      struct.prev === "https://ani.gamer.com.tw" &&
      struct.inner.join("|") === "DIV.sidenav__icon service__icon icon-ani|P.sidenav-section__title",
    struct,
  );
  const cursors = await page.evaluate(() =>
    [...document.querySelectorAll("[data-gq-entry]")].map((a) => getComputedStyle(a).cursor),
  );
  check("L1 主站入口 cursor:pointer", cursors.length === 2 && cursors.every((c) => c === "pointer"), cursors);
  const menus = await page.evaluate(() => window.__gqMenu.map((m) => m.name));
  check("選單：只註冊「開啟動畫瘋答題」一項", menus.length === 1 && menus[0] === "開啟動畫瘋答題", menus);
  check("載入時不自動取題、不送答", count(calls, "get") === 0 && count(calls, "ans") === 0);

  const headBefore = await headStyles(page);
  await clickEntry(page, 1);
  await page.waitForTimeout(300);
  let s = await dlgState(page);
  check("點擊入口：dialog 開啟並顯示題目與 4 個選項", s.open && s.opts.length === 4 && s.main.includes("測試題目"), {
    opts: s.opts.length,
  });
  check("選項 aria-label 格式「選項 A：…」", s.opts[0]?.label?.startsWith("選項 A：選項一"), s.opts[0]?.label);
  check("取題 GET 帶 nocache 與 timeout 10000", calls[0]?.nocache === true && calls[0]?.timeout === 10000, calls[0]);
  check("head 樣式數不變（開啟 dialog 前後）", (await headStyles(page)) === headBefore, { before: headBefore });
  const wrap = await page.evaluate(() => {
    const b = document.querySelector("[data-gq-host]").shadowRoot.querySelector("button.opt");
    const cs = getComputedStyle(b);
    return {
      whiteSpace: cs.whiteSpace,
      h: b.getBoundingClientRect().height,
      cols: getComputedStyle(b.parentElement).gridTemplateColumns.split(" ").length,
    };
  });
  check(
    "選項不截斷（white-space normal、長選項換行）且寬螢幕 2 欄",
    wrap.whiteSpace === "normal" && wrap.h > 48 && wrap.cols === 2,
    wrap,
  );
  let dom = await domDump(page);
  check("假 token 不出現在 DOM（題目顯示中）", !dom.includes(FAKE_TOKEN) && !dom.includes("fakeuser"));
  check("送答前 POST 次數 = 0", count(calls, "ans") === 0);
  await snap(page, { path: path.join(HERE, "impl-dialog-question.png") });
  await closeVia(page, "x");
  await page.waitForTimeout(150);
  s = await dlgState(page);
  check("X 按鈕關閉，焦點回入口", !s.open && s.active);
  // 選單 callback
  await page.evaluate(() => window.__gqMenu[0].fn());
  await page.waitForTimeout(200);
  s = await dlgState(page);
  check("選單 callback 開啟 dialog 並取題", s.open && s.opts.length === 4 && count(calls, "get") === 2);
  // 已開啟時再點入口：不重新取題
  await page.evaluate(() => window.__gqMenu[0].fn());
  await page.waitForTimeout(150);
  check("dialog 已開啟時再次觸發不重新取題", count(calls, "get") === 2);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  check("Esc 關閉", !(await dlgState(page)).open);
  // backdrop
  await clickEntry(page, 0);
  await page.waitForTimeout(200);
  await page.mouse.click(3, 3);
  await page.waitForTimeout(150);
  s = await dlgState(page);
  check("點 backdrop 關閉，焦點回入口", !s.open && s.active);
  await clickEntry(page, 0);
  await page.waitForTimeout(200);
  await page.mouse.click(720, 450); // dialog 內容區
  await page.waitForTimeout(100);
  check("點 dialog 內容區不會關閉", (await dlgState(page)).open);
  await closeVia(page, "btn");
  await page.waitForTimeout(100);
  check("「關閉」按鈕關閉", !(await dlgState(page)).open);

  // 鍵盤：Tab 聚焦入口後 Enter / Space
  await page.evaluate(() => {
    document.activeElement?.blur();
    window.scrollTo(0, 0);
  });
  let tabs = 0;
  for (; tabs < 30; tabs++) {
    await page.keyboard.press("Tab");
    if (await page.evaluate(() => document.activeElement?.hasAttribute("data-gq-entry"))) break;
  }
  const getsBefore = count(calls, "get");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  check(
    "鍵盤 Tab 聚焦入口後 Enter 開啟",
    tabs < 30 && (await dlgState(page)).open && count(calls, "get") === getsBefore + 1,
    { tabs },
  );
  await page.keyboard.press("Escape");
  await page.waitForTimeout(100);
  const y0 = await page.evaluate(() => scrollY);
  await page.keyboard.press(" ");
  await page.waitForTimeout(200);
  const y1 = await page.evaluate(() => scrollY);
  check("Space 開啟且頁面不捲動", (await dlgState(page)).open && y0 === y1, { y0, y1 });
  await page.keyboard.press("Escape");

  // 送答：連點只送一次
  await clickEntry(page, 0);
  await page.waitForTimeout(200);
  const postsBefore = count(calls, "ans");
  await page.evaluate(() => {
    const btns = document.querySelector("[data-gq-host]").shadowRoot.querySelectorAll("button.opt");
    btns[2].click();
    btns[2].click();
    btns[0].click();
  });
  await page.waitForTimeout(300);
  const ansCalls = calls.filter((c) => c.kind === "ans");
  check("送答：點選前 0 次、點選後 1 次、連點仍 1 次", postsBefore === 0 && ansCalls.length === 1, {
    postsBefore,
    after: ansCalls.length,
  });
  check("送答參數 ans=3 且 token 為取題 token", ansCalls[0]?.ans === "3" && ansCalls[0]?.tokenOk === true, {
    ans: ansCalls[0]?.ans,
  });
  s = await dlgState(page);
  check("無回應設定時顯示伺服器 error msg（送答結果）", s.main.includes("送答結果") && s.main.includes("mock"), s.main);
  const live = await page.evaluate(() => {
    const root = document.querySelector("[data-gq-host]").shadowRoot;
    return {
      alerts: root.querySelectorAll("main [role=alert]").length,
      cdLive: root.querySelector("[data-gq-countdown]")?.getAttribute("aria-live"),
      mainLive: root.querySelector("main").getAttribute("aria-live"),
    };
  });
  check(
    "L5 結果區無 role=alert、倒數 aria-live=off（main 維持 polite）",
    live.alerts === 0 && live.cdLive === "off" && live.mainLive === "polite",
    live,
  );
  check("送答後不提供重新取題", !s.footer.includes("重新取題"));
  dom = await domDump(page);
  check("假 token 不出現在 DOM（結果）", !dom.includes(FAKE_TOKEN));
  check(
    "假 token 與 userid 不出現在 console",
    !consoleTexts.some((t) => t.includes(FAKE_TOKEN) || t.includes("fakeuser")),
    consoleTexts.length,
  );
  check("無 pageerror", pageErrors.length === 0, pageErrors);
  await page.keyboard.press("Escape");
  // 主站：掛滿後停止監看（移除後不補回）
  await page.evaluate(() => document.querySelector("[data-gq-entry]").parentElement.remove());
  await page.waitForTimeout(1000);
  check("主站：兩處掛上後停止監看（不要求補回）", (await entryInfo(page)).length === 1);
  await ctx.close();
}

// ---------- Mock：取題情境 ----------
async function getScenario(name, gets, expect) {
  const { ctx, page, calls, pageErrors } = await openPage("https://www.gamer.com.tw/__gq_fixture_main", { gets });
  await clickEntry(page, 0);
  await page.waitForTimeout(400);
  const s = await dlgState(page);
  const ok = expect(s, calls);
  check(`取題 mock：${name}`, ok && pageErrors.length === 0, { main: s.main, footer: s.footer });
  return { ctx, page, calls, s };
}
{
  let r = await getScenario(
    "已答過 → 無法取得題目＋原文 msg、不顯示重新取題（L7）",
    [json({ error: 1, msg: "今日已經答過題目了，一天僅限一次機會" })],
    (s) =>
      s.main.includes("無法取得題目") &&
      s.main.includes("今日已經答過題目了") &&
      !s.footer.includes("重新取題") &&
      !s.main.includes("答題失敗"),
  );
  await r.ctx.close();
  r = await getScenario(
    "network error → 載入問題失敗＋重新取題",
    [{ event: "error" }],
    (s) => s.main.includes("載入問題失敗，請檢查網路連線") && s.footer.includes("重新取題"),
  );
  await r.page.evaluate(() =>
    [...document.querySelector("[data-gq-host]").shadowRoot.querySelectorAll("footer button")]
      .find((b) => b.textContent === "重新取題")
      .click(),
  );
  await r.page.waitForTimeout(300);
  const s2 = await dlgState(r.page);
  check(
    "重新取題只發 GET（第 2 次 GET 成功顯示題目，POST 0）",
    count(r.calls, "get") === 2 && count(r.calls, "ans") === 0 && s2.opts.length === 4,
  );
  await r.ctx.close();
  r = await getScenario(
    "nologin → 請先登入＋登入連結、無重新取題",
    [json({ error: 1, nologin: 1, msg: "請先登入" })],
    (s) => s.main.includes("請先登入巴哈姆特") && s.main.includes("前往登入") && !s.footer.includes("重新取題"),
  );
  check(
    "nologin 登入連結為固定常數",
    (await r.page.evaluate(() => document.querySelector("[data-gq-host]").shadowRoot.querySelector("main a")?.href)) ===
      "https://user.gamer.com.tw/login.php",
  );
  await r.ctx.close();
  r = await getScenario(
    "非 JSON → 伺服器回應異常（格式異常）＋重新取題（L6）",
    [{ status: 200, text: "<html>cloudflare</html>" }],
    (s) =>
      s.main.includes("伺服器回應異常") &&
      !s.main.includes("請檢查網路連線") &&
      s.main.includes("格式異常") &&
      s.footer.includes("重新取題"),
  );
  await r.ctx.close();
  r = await getScenario(
    "timeout → 載入失敗（逾時）",
    [{ event: "timeout" }],
    (s) => s.main.includes("載入問題失敗，請檢查網路連線") && s.main.includes("逾時") && s.footer.includes("重新取題"),
  );
  await r.ctx.close();
  r = await getScenario(
    "HTTP 503 → 伺服器回應異常＋重新取題（L6）",
    [{ status: 503, text: "" }],
    (s) => s.main.includes("伺服器回應異常") && s.main.includes("HTTP 503") && s.footer.includes("重新取題"),
  );
  await r.ctx.close();
  r = await getScenario("network error → 載入失敗", [{ event: "error" }], (s) => s.main.includes("網路錯誤"));
  await r.ctx.close();
  r = await getScenario(
    "缺 token/選項 → 題目格式異常",
    [json({ game: "g", question: "q", a1: "1", a2: "2", a3: "", a4: "4" })],
    (s) => s.main.includes("題目格式異常") && s.opts.length === 0 && s.footer.includes("重新取題"),
  );
  await r.ctx.close();
}
{
  // L2：鍵盤操作後焦點不掉到 BODY
  const focusInfo = (page) =>
    page.evaluate(() => {
      const root = document.querySelector("[data-gq-host]").shadowRoot;
      const a = root.activeElement;
      return {
        doc: document.activeElement?.tagName,
        inDialog: !!a && root.querySelector("dialog").contains(a),
        text: a?.textContent ?? null,
        isOpt: !!a?.classList.contains("opt"),
        isQ: !!a?.classList.contains("q"),
      };
    });
  const { ctx, page, calls } = await openPage("https://www.gamer.com.tw/__gq_fixture_main", {
    gets: [{ event: "error" }, { ...QUESTION, delay: 300 }],
    posts: [{ ...json({ ok: 1, gift: "焦點測試" }), delay: 600 }],
  });
  await clickEntry(page, 0);
  await page.waitForTimeout(300);
  await page.evaluate(() =>
    [...document.querySelector("[data-gq-host]").shadowRoot.querySelectorAll("footer button")]
      .find((b) => b.textContent === "重新取題")
      .focus(),
  );
  await page.keyboard.press("Enter");
  await page.waitForTimeout(80);
  const loading = await focusInfo(page);
  await page.waitForTimeout(500);
  const question = await focusInfo(page);
  check("L2 重新取題後：載入中焦點留在 dialog（關閉鈕）", loading.inDialog && loading.text === "關閉", loading);
  check(
    "R1 題目出現後焦點移到題目文字（非選項）",
    question.inDialog && question.isQ && !question.isOpt && question.doc !== "BODY",
    question,
  );
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  const afterEnters = await dlgState(page);
  check(
    "R1 重新取題後連按 Enter 兩次：送答呼叫仍為 0、題目仍在",
    count(calls, "ans") === 0 && afterEnters.opts.length === 4,
    {
      posts: count(calls, "ans"),
    },
  );
  const groupDesc = await page.evaluate(() => {
    const root = document.querySelector("[data-gq-host]").shadowRoot;
    const g = root.querySelector(".opts");
    return { desc: g.getAttribute("aria-describedby"), q: root.querySelector("#gq-q")?.getAttribute("tabindex") };
  });
  check(
    "R1 題目 tabindex=-1、選項群組 aria-describedby 指向題目",
    groupDesc.desc === "gq-q" && groupDesc.q === "-1",
    groupDesc,
  );
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  // R3：選項上連按 Enter 兩次（送答回應延遲 600ms，第二下落在「送答中…」）
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(80);
  const submitting = await focusInfo(page);
  await page.waitForTimeout(800);
  const result = await focusInfo(page);
  const afterResult = await dlgState(page);
  check("R3 送答中焦點在狀態文字（非關閉鈕）", submitting.inDialog && submitting.text === "送答中…", submitting);
  check("R3 結果出現後焦點在結果區（非關閉鈕）", result.inDialog && result.text?.includes("焦點測試"), result);
  check(
    "R3 選項上連按 Enter 兩次（延遲回應）：送答 1 次、dialog 仍開著並顯示結果與倒數",
    count(calls, "ans") === 1 &&
      afterResult.open &&
      afterResult.main.includes("焦點測試") &&
      afterResult.main.includes("秒後自動關閉"),
    { posts: count(calls, "ans"), open: afterResult.open },
  );
  check(
    "L2 鍵盤送答 POST 恰好 1 次、ans=2",
    count(calls, "ans") === 1 && calls.find((c) => c.kind === "ans").ans === "2",
  );
  await page.keyboard.press("Escape");
  // 焦點仍在未被替換的節點（標題列 ×）時，render 不移動焦點
  await page.evaluate(() => window.__gqMenu[0].fn());
  await page.waitForTimeout(600);
  const kept = await focusInfo(page);
  check("L2 開啟時焦點在 × 鈕，題目載入後不被搶走", kept.inDialog && kept.text === "×", kept);
  await ctx.close();
}
{
  // R3：送答立即回應時，選項上連按 Enter 兩次也不會誤關
  const { ctx, page, calls } = await openPage("https://www.gamer.com.tw/__gq_fixture_main", {
    posts: [json({ ok: 1, gift: "立即回應" })],
  });
  await clickEntry(page, 0);
  await page.waitForTimeout(300);
  await page.evaluate(() => document.querySelector("[data-gq-host]").shadowRoot.querySelector("button.opt").focus());
  await page.keyboard.press("Enter");
  await page.waitForTimeout(50);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  const s = await dlgState(page);
  check(
    "R3 選項上連按 Enter 兩次（立即回應）：送答 1 次、dialog 仍開著並顯示結果與倒數",
    count(calls, "ans") === 1 && s.open && s.main.includes("立即回應") && s.main.includes("秒後自動關閉"),
    { posts: count(calls, "ans"), open: s.open },
  );
  await ctx.close();
}
{
  // seq 過期：第一次 GET 慢回，關閉後重開，第二次回錯誤；舊回應不得覆蓋
  const { ctx, page, calls } = await openPage("https://www.gamer.com.tw/__gq_fixture_main", {
    gets: [{ ...QUESTION, delay: 1200 }, json({ error: 1, msg: "第二輪錯誤" })],
  });
  await clickEntry(page, 0);
  await page.waitForTimeout(150);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(100);
  await clickEntry(page, 0);
  await page.waitForTimeout(1600);
  const s = await dlgState(page);
  check(
    "取題 mock：seq 過期回應被忽略（關閉後才到）",
    s.main.includes("第二輪錯誤") && s.opts.length === 0 && count(calls, "get") === 2,
    s.main,
  );
  await page.keyboard.press("Escape");
  // 關閉後慢回應也不會讓 dialog 自行開啟或寫入
  await ctx.close();
}

// ---------- Mock：送答情境 ----------
async function postScenario(name, post, expect, { waitAfter = 400 } = {}) {
  const { ctx, page, calls, consoleTexts, pageErrors } = await openPage("https://www.gamer.com.tw/__gq_fixture_main", {
    posts: [post],
  });
  await clickEntry(page, 0);
  await page.waitForTimeout(250);
  await page.evaluate(() =>
    document.querySelector("[data-gq-host]").shadowRoot.querySelectorAll("button.opt")[1].click(),
  );
  await page.waitForTimeout(waitAfter);
  const s = await dlgState(page);
  const ok = expect(s);
  check(`送答 mock：${name}`, ok && count(calls, "ans") === 1 && pageErrors.length === 0, { main: s.main });
  return { ctx, page, calls, consoleTexts, s };
}
{
  let r = await postScenario(
    "成功（ok+gift）→ 已送出答案＋gift 原文＋倒數 5 秒",
    json({ ok: 1, gift: "恭喜您得到：300 巴幣" }),
    (s) =>
      s.main.includes("已送出答案") &&
      s.main.includes("恭喜您得到：300 巴幣") &&
      s.main.includes("5 秒後自動關閉") &&
      !s.footer.includes("重新取題"),
  );
  const cdNum = (st) => Number((st.main.match(/(\d) 秒後自動關閉/) || [])[1]);
  await r.page.waitForTimeout(1100);
  const mid = await dlgState(r.page);
  check("倒數每秒更新（約 1 秒後顯示 4 秒）", cdNum(mid) === 4, mid.main.slice(-12));
  await snap(r.page, { path: path.join(HERE, "impl-dialog-result.png") });
  await r.page.waitForTimeout(4200);
  const end = await dlgState(r.page);
  check("倒數到 0 自動關閉，焦點回入口", !end.open && end.active);
  check("假 token 不出現在 console（送答流程）", !r.consoleTexts.some((t) => t.includes(FAKE_TOKEN)));
  await r.ctx.close();
  r = await postScenario(
    "成功（無 ok、有 gift）",
    json({ gift: "獲得 100 巴幣" }),
    (s) => s.main.includes("已送出答案") && s.main.includes("獲得 100 巴幣"),
  );
  await r.ctx.close();
  r = await postScenario(
    "成功（無 ok、無 gift、有 msg）",
    json({ msg: "已完成" }),
    (s) => s.main.includes("已送出答案") && s.main.includes("已完成"),
  );
  await r.ctx.close();
  r = await postScenario("成功（空物件）→ 結果不明提示", json({}), (s) =>
    s.main.includes("已送出，結果不明，請至動畫瘋確認"),
  );
  await r.ctx.close();
  r = await postScenario(
    "error → 送答結果＋msg 原文、仍倒數",
    json({ error: 1, msg: "答題錯誤" }),
    (s) => s.main.includes("送答結果") && s.main.includes("答題錯誤") && s.main.includes("秒後自動關閉"),
  );
  await r.ctx.close();
  for (const [n, spec] of [
    ["timeout", { event: "timeout" }],
    ["HTTP 500", { status: 500, text: "err" }],
    ["非 JSON", { status: 200, text: "<html></html>" }],
    ["network error", { event: "error" }],
  ]) {
    r = await postScenario(
      `${n} → 送答結果不明、請勿重複作答`,
      spec,
      (s) => s.main.includes("請勿重複作答") && s.main.includes("秒後自動關閉") && !s.footer.includes("重新取題"),
    );
    await r.ctx.close();
  }
}
{
  // 送出中關閉 → 結果以 toast 顯示
  const { ctx, page, calls } = await openPage("https://www.gamer.com.tw/__gq_fixture_main", {
    posts: [{ ...json({ ok: 1, gift: "晚到的獎勵" }), delay: 1000 }],
  });
  await clickEntry(page, 0);
  await page.waitForTimeout(250);
  await page.evaluate(() =>
    document.querySelector("[data-gq-host]").shadowRoot.querySelectorAll("button.opt")[0].click(),
  );
  await page.waitForTimeout(100);
  const during = await dlgState(page);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1300);
  const s = await dlgState(page);
  const toastAttr = await page.evaluate(() =>
    document.querySelector("[data-gq-host]").shadowRoot.querySelector(".toast").getAttribute("aria-live"),
  );
  check("送出中顯示「送答中…」且選項不可再點", during.main.includes("送答中") && during.opts.length === 0);
  check(
    "送出中關閉 → 結果以 toast（aria-live=polite）顯示、dialog 不自行開啟",
    !s.open && s.toast.includes("晚到的獎勵") && toastAttr === "polite" && count(calls, "ans") === 1,
    s.toast,
  );
  await page.waitForTimeout(5200);
  check("toast 5 秒後自動消失", (await dlgState(page)).toast === "");
  await clickEntry(page, 0);
  await page.waitForTimeout(250);
  check(
    "toast 後再開啟：狀態已重設為 idle，重新取題",
    (await dlgState(page)).opts.length === 4 && count(calls, "get") === 2,
  );
  await ctx.close();
}
{
  // 送出中關閉後再開啟 → 顯示送答中、不取題；結果回來顯示在 dialog
  const { ctx, page, calls } = await openPage("https://www.gamer.com.tw/__gq_fixture_main", {
    posts: [{ ...json({ ok: 1, gift: "延遲獎勵" }), delay: 1500 }],
  });
  await clickEntry(page, 0);
  await page.waitForTimeout(250);
  await page.evaluate(() =>
    document.querySelector("[data-gq-host]").shadowRoot.querySelectorAll("button.opt")[0].click(),
  );
  await page.waitForTimeout(100);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  await clickEntry(page, 1);
  await page.waitForTimeout(200);
  const reopened = await dlgState(page);
  check(
    "送出中關閉後再開啟：顯示「送答中…」且取題呼叫未增加",
    reopened.open && reopened.main.includes("送答中") && count(calls, "get") === 1,
    reopened.main,
  );
  await page.waitForTimeout(1500);
  const s = await dlgState(page);
  check(
    "再開啟後結果回到 dialog 並倒數",
    s.open && s.main.includes("延遲獎勵") && s.main.includes("秒後自動關閉") && s.toast === "",
  );
  await ctx.close();
}
{
  // 手動提早關閉 → 計時器已清除，下次開啟不受影響
  const { ctx, page } = await openPage("https://www.gamer.com.tw/__gq_fixture_main", {
    posts: [json({ ok: 1, gift: "x" })],
  });
  await clickEntry(page, 0);
  await page.waitForTimeout(250);
  await page.evaluate(() =>
    document.querySelector("[data-gq-host]").shadowRoot.querySelectorAll("button.opt")[0].click(),
  );
  await page.waitForTimeout(1200);
  await closeVia(page, "btn");
  await page.waitForTimeout(200);
  await clickEntry(page, 0);
  await page.waitForTimeout(6000);
  const s = await dlgState(page);
  check(
    "倒數中手動關閉後計時器已清除：下次開啟 6 秒後仍開著且顯示題目",
    s.open && s.opts.length === 4 && !s.main.includes("秒後自動關閉"),
  );
  await ctx.close();
}
{
  // 手機寬度：全螢幕、1 欄
  const { ctx, page } = await openPage("https://www.gamer.com.tw/__gq_fixture_main", { width: 390, height: 800 });
  await clickEntry(page, 0);
  await page.waitForTimeout(250);
  const m = await page.evaluate(() => {
    const root = document.querySelector("[data-gq-host]").shadowRoot;
    const r = root.querySelector("dialog").getBoundingClientRect();
    return {
      w: Math.round(r.width),
      h: Math.round(r.height),
      cols: getComputedStyle(root.querySelector(".opts")).gridTemplateColumns.split(" ").length,
    };
  });
  check("手機寬度 390：dialog 全螢幕、選項 1 欄", m.w === 390 && m.h === 800 && m.cols === 1, m);
  await snap(page, { path: path.join(HERE, "impl-dialog-390.png") });
  await ctx.close();
}

// ---------- M1 / L3：停止監看條件 ----------
{
  const { ctx, page } = await openPage("https://www.gamer.com.tw/__gq_fixture_topbtn_first");
  const early = await entryInfo(page);
  await page.waitForTimeout(2200);
  const late = await entryInfo(page);
  check(
    "M1 先有 p.TOP-btn、側欄晚出現：TOP-btn 掛上後仍繼續監看，側欄兩處也掛上",
    early.length === 1 &&
      late.length === 3 &&
      late.filter((e) => e.where.includes("left") || e.where.includes("brief")).length === 2,
    { early: early.map((e) => e.where), late: late.map((e) => e.where) },
  );
  await ctx.close();
}
{
  // 模擬背景分頁：rAF 永不觸發；30 秒逾時前會同步再跑一次 run()
  const { ctx, page } = await openPage("https://www.gamer.com.tw/__gq_fixture_late_main", {
    init: "window.requestAnimationFrame = () => 0;",
  });
  await page.waitForTimeout(3000);
  const before = (await entryInfo(page)).length;
  await page.waitForTimeout(29000);
  const after = (await entryInfo(page)).length;
  check("L3 rAF 暫停時：逾時前同步 run() 補掛側欄（逾時前 0、逾時後 2）", before === 0 && after === 2, {
    before,
    after,
  });
  await ctx.close();
}

// ---------- Mock：論壇首頁 fixture（補回與上限） ----------
{
  const { ctx, page, consoleTexts, pageErrors } = await openPage("https://forum.gamer.com.tw/__gq_fixture_home");
  const e = await entryInfo(page);
  const svgIds = await page.evaluate(() => [...document.querySelectorAll("[data-gq-entry] [id]")].length);
  const labels = await page.evaluate(() => [...document.querySelectorAll("[data-gq-entry]")].map((a) => a.textContent));
  check(
    "fixture 論壇首頁：兩個 aside 各掛 1 個入口，複製 a className、svg 無 id",
    e.length === 2 && e.every((x) => x.cls === "text-base _navBtn_x" && x.role === "button") && svgIds === 0,
    e.map((x) => x.where),
  );
  check(
    "fixture 論壇首頁：收合列只有圖示（含「答」標記），抽屜有文字",
    labels.includes("答") && labels.includes("答動畫瘋答題"),
    labels,
  );
  const n = () => page.evaluate(() => document.querySelectorAll("[data-gq-entry]").length);
  await page.evaluate(() => document.querySelector("#rail [data-gq-entry]").parentElement.remove());
  await page.waitForTimeout(900);
  check("論壇首頁：手動移除入口後自動補回（第 1 次）", (await n()) === 2);
  await page.evaluate(() => {
    const old = document.querySelector("#drawer aside");
    const fresh = old.cloneNode(true);
    fresh.querySelector("[data-gq-entry]").parentElement.remove();
    old.replaceWith(fresh);
  });
  await page.waitForTimeout(900);
  check("論壇首頁：整個替換 aside 後自動補回（第 2 次）", (await n()) === 2);
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => document.querySelector("#rail [data-gq-entry]").parentElement.remove());
    await page.waitForTimeout(900);
  }
  check("論壇首頁：第 3–5 次補回成功", (await n()) === 2);
  await page.evaluate(() => document.querySelector("#rail [data-gq-entry]").parentElement.remove());
  await page.waitForTimeout(1200);
  const after = await n();
  check(
    "論壇首頁：每分鐘超過 5 次後不再補回並停止監看，留 console debug",
    after === 1 && consoleTexts.some((t) => t.includes("補回次數已達上限")),
    { after },
  );
  check(
    "論壇首頁：選單備援仍可開啟",
    await page.evaluate(() => {
      window.__gqMenu[0].fn();
      return !!document.querySelector("[data-gq-host]").shadowRoot.querySelector("dialog").open;
    }),
  );
  check("論壇首頁 fixture 無 pageerror", pageErrors.length === 0, pageErrors);
  await ctx.close();
}
{
  // 補回節流：持續變動時 callback 至少間隔 500ms（以補回時間差觀察）
  const { ctx, page } = await openPage("https://forum.gamer.com.tw/__gq_fixture_home");
  const t = await page.evaluate(async () => {
    const times = [];
    const mo = new MutationObserver((recs) => {
      for (const r of recs)
        for (const nd of r.addedNodes) if (nd.querySelector?.("[data-gq-entry]")) times.push(performance.now());
    });
    mo.observe(document.body, { childList: true, subtree: true });
    for (let i = 0; i < 2; i++) {
      document.querySelector("#rail [data-gq-entry]").parentElement.remove();
      await new Promise((r) => setTimeout(r, 50));
      // 在節流期間持續產生無關變動
      for (let k = 0; k < 5; k++) {
        document.body.append(document.createElement("i"));
        await new Promise((r) => setTimeout(r, 40));
      }
      await new Promise((r) => setTimeout(r, 700));
    }
    mo.disconnect();
    return times.map((x) => Math.round(x));
  });
  check("論壇首頁：補回節流（兩次補回間隔 ≥ 500ms）", t.length === 2 && t[1] - t[0] >= 500, t);
  await ctx.close();
}
{
  // B/C 已登入模擬：p.TOP-btn 存在時掛 gq-topbtn
  const { ctx, page, calls } = await openPage("https://forum.gamer.com.tw/__gq_fixture_bc");
  const e = await entryInfo(page);
  check(
    "fixture B/C（有 TOP-btn）：掛 1 個 gq-topbtn，不用 topb5",
    e.length === 1 && e[0].cls === "gq-topbtn" && e[0].where.startsWith("p.TOP-btn"),
    e,
  );
  await clickEntry(page, 0);
  await page.waitForTimeout(250);
  check("fixture B/C：點擊開啟 dialog", (await dlgState(page)).open && count(calls, "get") === 1);
  await ctx.close();
}
{
  const { ctx, page, pageErrors } = await openPage("https://forum.gamer.com.tw/__gq_fixture_bc_nologin");
  await page.evaluate(() => document.body.append(document.createElement("div")));
  await page.waitForTimeout(500);
  check("fixture B/C（無 TOP-btn）：不掛入口、無錯誤", (await entryInfo(page)).length === 0 && pageErrors.length === 0);
  await ctx.close();
}

// ---------- 實站（未登入，GET 由 Node 代發） ----------
async function liveSite(label, url, width, clickWhere) {
  const { ctx, page, calls, consoleTexts, pageErrors } = await openPage(url, { width, live: true });
  const e = await entryInfo(page);
  const vis = e.filter((x) => x.visible);
  const ownErrors = pageErrors.filter((x) => /gq|gamer-question|__gqBridge/.test(x));
  check(`實站 ${label} ${width}：至少 1 個可見入口`, vis.length >= 1, {
    total: e.length,
    visible: vis.map((x) => `${x.where} ${x.rect}`),
  });
  let opened = null;
  const idx = e.findIndex((x) => x.visible && (!clickWhere || x.where.includes(clickWhere)));
  if (idx >= 0) {
    const headBefore = await headStyles(page);
    await page
      .locator("[data-gq-entry]")
      .nth(idx)
      .click({ timeout: 5000 })
      .catch((err) => observe(`實站 ${label} ${width} 實際點擊失敗，改用 element.click()`, String(err).slice(0, 200)));
    await page.waitForTimeout(1500);
    let s = await dlgState(page);
    if (!s.open) {
      await clickEntry(page, idx);
      await page.waitForTimeout(1500);
      s = await dlgState(page);
    }
    opened = s;
    check(
      `實站 ${label} ${width}：點擊 ${e[idx].where} 開 dialog 並顯示「請先登入」`,
      s.open && s.main.includes("請先登入巴哈姆特"),
      s.main,
    );
    check(`實站 ${label} ${width}：head 樣式數不變`, (await headStyles(page)) === headBefore);
    if (width === 1440)
      await snap(page, {
        path: path.join(HERE, `impl-live-${label}-${width}-dialog.jpg`),
        quality: 60,
        scale: "css",
        clip: { x: 0, y: 0, width: 1440, height: 900 },
      });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    const back = await dlgState(page);
    check(`實站 ${label} ${width}：Esc 關閉後焦點回入口`, !back.open && back.active);
  }
  check(
    `實站 ${label} ${width}：送答呼叫 0 次、無本腳本 pageerror`,
    count(calls, "ans") === 0 && ownErrors.length === 0,
    { gets: count(calls, "get"), ownErrors },
  );
  check(`實站 ${label} ${width}：console 無回應內容`, !consoleTexts.some((t) => t.includes("nologin")));
  return { ctx, page, calls, e, opened };
}
if (LIVE) {
  for (const w of [1920, 1440, 1024]) {
    let r = await liveSite("www", "https://www.gamer.com.tw/", w, w === 1920 ? "left" : "brief");
    if (w === 1440) {
      await snap(r.page, {
        path: path.join(HERE, "impl-live-www-1440-rail.png"),
        clip: { x: 0, y: 0, width: 320, height: 520 },
      });
      // 鍵盤：Tab 聚焦實站入口
      await r.page.evaluate(() => document.activeElement?.blur());
      let tabs = 0;
      for (; tabs < 400; tabs++) {
        await r.page.keyboard.press("Tab");
        if (await r.page.evaluate(() => document.activeElement?.hasAttribute("data-gq-entry"))) break;
      }
      if (tabs < 400) {
        await r.page.keyboard.press("Enter");
        await r.page.waitForTimeout(1500);
        const s = await dlgState(r.page);
        check("實站 www 1440：Tab 聚焦入口後 Enter 開啟", s.open, { tabs });
        await r.page.keyboard.press("Escape");
        await r.page.waitForTimeout(200);
        await r.page.keyboard.press(" ");
        await r.page.waitForTimeout(1500);
        check("實站 www 1440：Space 開啟", (await dlgState(r.page)).open);
        await r.page.keyboard.press("Escape");
      } else observe("實站 www 1440：400 次 Tab 內未聚焦到入口", { tabs });
      const tippy = await r.page.evaluate(() =>
        [...document.querySelectorAll("[data-gq-entry]")].map((a) => a.hasAttribute("aria-expanded") || !!a._tippy),
      );
      observe("實站 www：官方 tippy 是否綁定到入口（觀察）", tippy);
    }
    await r.ctx.close();
    r = await liveSite("forum-home", "https://forum.gamer.com.tw/", w, w === 1920 ? "aside._aside" : "_compact");
    if (w === 1920)
      await snap(r.page, {
        path: path.join(HERE, "impl-live-forum-1920-drawer.png"),
        clip: { x: 0, y: 0, width: 320, height: 520 },
      });
    if (w === 1440)
      await snap(r.page, {
        path: path.join(HERE, "impl-live-forum-1440-rail.png"),
        clip: { x: 0, y: 0, width: 200, height: 520 },
      });
    // 持續觀察 6 秒是否仍在
    await r.page.waitForTimeout(6000);
    check(`實站 forum-home ${w}：6 秒後入口仍在`, (await entryInfo(r.page)).length === r.e.length);
    await r.ctx.close();
  }
  // 390：打開抽屜後可見
  for (const [label, url] of [
    ["www", "https://www.gamer.com.tw/"],
    ["forum-home", "https://forum.gamer.com.tw/"],
  ]) {
    const { ctx, page, calls } = await openPage(url, { width: 390, height: 844, live: true });
    const before = await entryInfo(page);
    const opener = await page.evaluate(() => {
      // 主站：a.main-sidebar__control；論壇首頁：左上角第一個可見 button
      const cands = [...document.querySelectorAll(".main-sidebar__control, button")].filter((n) => {
        const r = n.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.x >= 0 && r.x < 24 && r.y >= 0 && r.y < 60;
      });
      const n = cands[0];
      if (!n) return null;
      n.setAttribute("data-gq-test-opener", "");
      return `${n.tagName}.${String(n.className).slice(0, 80)} aria=${n.getAttribute("aria-label")}`;
    });
    if (opener) {
      await page
        .locator("[data-gq-test-opener]")
        .first()
        .click({ timeout: 5000 })
        .catch(() => {});
      await page.waitForTimeout(1500);
    }
    const after = await entryInfo(page);
    const res = {
      opener,
      before: before.map((x) => `${x.where} vis=${x.visible}`),
      after: after.map((x) => `${x.where} vis=${x.visible} ${x.rect}`),
    };
    if (after.some((x) => x.visible)) {
      check(`實站 ${label} 390：開啟選單/抽屜後入口可見`, true, res);
      await snap(page, { path: path.join(HERE, `impl-live-${label}-390-drawer.png`) });
      const i = after.findIndex((x) => x.visible);
      await page
        .locator("[data-gq-entry]")
        .nth(i)
        .click({ timeout: 5000 })
        .catch(() => clickEntry(page, i));
      await page.waitForTimeout(1500);
      const s = await dlgState(page);
      check(`實站 ${label} 390：抽屜內點入口開 dialog（Base UI 焦點觀察）`, s.open && s.main.includes("請先登入"), {
        main: s.main,
      });
      if (s.open) {
        const focusIn = await page.evaluate(() => document.activeElement === document.querySelector("[data-gq-host]"));
        observe(`實站 ${label} 390：dialog 開啟後焦點在 dialog host 內`, focusIn);
      }
    } else {
      observe(`實站 ${label} 390：自動化找不到/打不開抽屜，入口可見性需人工確認`, res);
    }
    check(`實站 ${label} 390：送答 0 次`, count(calls, "ans") === 0);
    await ctx.close();
  }
  // B/C 未登入
  for (const url of [
    "https://forum.gamer.com.tw/B.php?bsn=7650",
    "https://forum.gamer.com.tw/C.php?bsn=60030&snA=518915&tnum=46",
  ]) {
    const { ctx, page, calls, consoleTexts, pageErrors } = await openPage(url, { width: 1440, live: true });
    await page.waitForTimeout(3000);
    const e = await entryInfo(page);
    const top = await page.evaluate(() => document.querySelectorAll("p.TOP-btn").length);
    const gqLogs = consoleTexts.filter((t) => t.includes("gamer-question"));
    check(
      `實站 B/C 未登入 ${url}：無 TOP-btn 時不掛入口、無錯誤迴圈`,
      top === 0 && e.length === 0 && gqLogs.length === 0 && !pageErrors.some((x) => /gq/.test(x)),
      { top, entries: e.length, gqLogs },
    );
    await page.evaluate(() => window.__gqMenu[0].fn());
    await page.waitForTimeout(1500);
    const s = await dlgState(page);
    check(
      "實站 B/C 未登入：選單 callback 開 dialog 顯示「請先登入」",
      s.open && s.main.includes("請先登入巴哈姆特"),
      s.main,
    );
    check(
      `實站 B/C 未登入：送答 0 次，GET ${count(calls, "get")} 次`,
      count(calls, "ans") === 0 && count(calls, "get") === 1,
    );
    await ctx.close();
  }
}

await browser.close();
const summary = {
  task: "T280",
  ranAt: new Date().toISOString(),
  live: LIVE,
  liveDriverOverlayDismissed: driverDismissed,
  total: results.filter((r) => !r.observation).length,
  passed: results.filter((r) => r.pass === true).length,
  failed: results.filter((r) => r.pass === false).map((r) => r.name),
  results,
};
fs.writeFileSync(OUT, `${JSON.stringify(summary, null, 2)}\n`);
console.log(`\n${summary.passed}/${summary.total} passed; failed=${summary.failed.length}`);
process.exitCode = summary.failed.length ? 1 : 0;
