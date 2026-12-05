// T281 審查者獨立實測：Playwright + 自寫 GM stub 驗證 gamer-question.user.js。
// 與實作者 impl-selftest.mjs 無共用程式碼；stub 可手動控制回應時機（晚到、abort 後仍到達）。
// 安全：送答 URL 永不轉發（stub 只回 mock；另以 route abort 攔截並計數網路層嘗試）；
//       實站只在未登入狀態以 Node fetch 代發 GET（不帶 cookie）。
// 用法：node review-selftest.mjs [--no-live] [--only=<tag>]
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.resolve(HERE, "../../gamer-question.user.js");
const SCRIPT = fs.readFileSync(SCRIPT_PATH, "utf8");
const OUT = path.join(HERE, "review-selftest-result.json");
const LIVE = !process.argv.includes("--no-live");
const ONLY = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7);
const GET_URL = "https://ani.gamer.com.tw/ajax/animeGetQuestion.php";
const ANS_URL = "https://ani.gamer.com.tw/ajax/animeAnsQuestion.php";
const FAKE = "RVFAKETOKEN_7c2e91d4";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
let liveGetCount = 0;
let ansNetworkAttempts = 0;
function check(group, name, pass, detail) {
  results.push({ group, name, pass: !!pass, detail: detail ?? null });
  console.log(`${pass ? "PASS" : "FAIL"} [${group}] ${name}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ""}`);
}
function obs(group, name, detail) {
  results.push({ group, name, pass: null, observation: true, detail });
  console.log(`OBS  [${group}] ${name} — ${JSON.stringify(detail)}`);
}

// ---------- 靜態 ----------
function staticChecks() {
  const G = "static";
  try {
    execFileSync(process.execPath, ["--check", SCRIPT_PATH]);
    check(G, "node --check", true);
  } catch (e) {
    check(G, "node --check", false, String(e));
  }
  const meta = SCRIPT.match(/\/\/ ==UserScript==([\s\S]*?)\/\/ ==\/UserScript==/)[1];
  const tags = [...meta.matchAll(/^\/\/[ \t]+@(\S+)[ \t]*(.*)$/gm)].map((m) => [m[1], m[2].trim()]);
  const all = (k) => tags.filter(([t]) => t === k).map(([, v]) => v);
  check(G, "@grant 只有 GM_xmlhttpRequest、GM_registerMenuCommand", JSON.stringify(all("grant").sort()) === JSON.stringify(["GM_registerMenuCommand", "GM_xmlhttpRequest"]), all("grant"));
  check(G, "@connect 只有 ani.gamer.com.tw", JSON.stringify(all("connect")) === JSON.stringify(["ani.gamer.com.tw"]));
  check(G, "@noframes 存在", all("noframes").length === 1);
  check(G, "@author Vanisoul", all("author")[0] === "Vanisoul");
  check(G, "@version 2.0.0", all("version")[0] === "2.0.0");
  check(G, "@name/@namespace 沿用", all("name")[0] === "ani-gamer-question" && all("namespace")[0] === "https://greasyfork.org/users/429936");
  check(G, "無 @updateURL/@downloadURL", all("updateURL").length + all("downloadURL").length === 0);
  check(G, "@match 只有 www/forum", JSON.stringify(all("match")) === JSON.stringify(["https://www.gamer.com.tw/*", "https://forum.gamer.com.tw/*"]));
  check(G, "@run-at document-idle、@license MIT", all("run-at")[0] === "document-idle" && all("license")[0] === "MIT");
  check(G, "保留舊 updateHistory 1.0.1–1.3.0 並新增 2.0.0", ["1.0.1", "1.1.0", "1.2.0", "1.2.1", "1.3.0", "2.0.0"].every((v) => all("updateHistory").some((h) => h.startsWith(v))));
  const code = SCRIPT.replace(/\/\/.*$/gm, "");
  check(G, "無 innerHTML/outerHTML/insertAdjacentHTML/document.write", !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(code));
  check(G, "無 console.log/info/warn/error（只允許 console.debug）", !/console\.(log|info|warn|error|dir|table)/.test(code), (code.match(/console\.\w+/g) || []));
  check(G, "不讀 cookie、不用 storage", !/document\.cookie|localStorage|sessionStorage|GM_setValue|GM_getValue/.test(code));
  check(G, "程式碼不引用 userid", !/userid/.test(code));
  check(G, "ANS_URL 只在定義與 submitAnswer 各出現一次", (code.match(/ANS_URL/g) || []).length === 2);
  check(G, "無 head 樣式注入（document.head 未出現）", !/document\.head/.test(code));
}

// ---------- fixture ----------
const aniLi = (t) =>
  `<li class="sidenav-section__item"><a class="sidenav-section__link" href="https://ani.gamer.com.tw" target="_blank" data-gtm-area="side"><div class="sidenav__icon service__icon icon-ani"></div><p class="sidenav-section__title">${t}</p></a></li>`;
const acgLi = `<li class="sidenav-section__item"><a class="sidenav-section__link" href="https://acg.gamer.com.tw"><p class="sidenav-section__title">ACG</p></a></li>`;
const SIDEBARS = `<div class="main-sidebar__left"><div class="sidenav-section__row" id="burger">≡</div><ul class="sidenav-section__row">${aniLi("動畫瘋")}${acgLi}</ul></div><div class="main-sidebar__brief"><ul class="sidenav-section__row">${aniLi("")}${acgLi}</ul></div>`;
const MAIN = `<!doctype html><html><head><title>rv-main</title><style>body{margin:0}</style></head><body><a id="first" href="#x">first</a>${SIDEBARS}<div style="height:4000px"></div></body></html>`;
const MAIN_LATE = `<!doctype html><html><head><title>rv-main-late</title></head><body><h1>late fixture</h1><div id="slot"></div><script>
setTimeout(()=>{document.getElementById('slot').innerHTML=${JSON.stringify(SIDEBARS)}}, Number(new URL(location.href).searchParams.get('d')||2000));
</script></body></html>`;
// 假想：www 已登入時若也有舊頂列 p.TOP-btn，且早於側欄出現
const MAIN_TOPBTN_FIRST = `<!doctype html><html><head><title>rv-main-topbtn</title></head><body><h1>topbtn fixture</h1><p class="TOP-btn"><a class="topb1">通知</a></p><div id="slot"></div><script>
setTimeout(()=>{document.getElementById('slot').innerHTML=${JSON.stringify(SIDEBARS)}}, 1500);
</script></body></html>`;
const aside = (compact, gen) =>
  `<aside class="_aside_rv${compact ? " _compact_rv" : ""}" data-gen="${gen}"><ul><li><span data-base-ui-tooltip-trigger=""><a href="https://ani.gamer.com.tw" class="_navBtn_rv text-base"><svg width="24" height="24"><clipPath id="clip-r1"></clipPath></svg>${compact ? "" : '<span class="_navText_rv">動畫瘋</span>'}</a></span></li><li><a href="https://acg.gamer.com.tw" class="_navBtn_rv">ACG</a></li></ul></aside>`;
const FORUM_HOME = `<!doctype html><html><head><title>rv-forum-home</title></head><body><div id="rail">${aside(true, 0)}</div><div id="drawer">${aside(false, 0)}</div><script>
let gen=0;
const asideFn = (${aside.toString().replace(/\n/g, "")});
window.__rerender=(which)=>{gen++; for (const id of which) document.getElementById(id).innerHTML = asideFn(id==='rail', gen);};
</script></body></html>`;
const BC_LOGIN = `<!doctype html><html><head><title>rv-bc</title></head><body><div id="BH-top-data"><div class="TOP-bh"></div></div><div id="topBar_search"><div class="nav-search-button topb5"></div></div><script>
setTimeout(()=>{document.querySelector('.TOP-bh').insertAdjacentHTML('afterbegin','<p class="TOP-btn"><a class="topb1" data-tooltiptext="通知"><span class="text-tooltip">通知</span></a><a class="topb2" data-tooltiptext="訂閱"><span class="text-tooltip">訂閱</span></a></p>')}, 1500);
</script></body></html>`;
const BC_NOLOGIN = `<!doctype html><html><head><title>rv-bc-nologin</title></head><body><div id="BH-top-data"><div class="TOP-bh"><div class="TOP-my TOP-nologin">登入</div></div></div><div id="topBar_search"><div class="nav-search-button topb5"></div></div></body></html>`;
const IFRAME_HOST = `<!doctype html><html><head><title>rv-iframe</title></head><body><iframe id="f" src="https://www.gamer.com.tw/__rv_main" width="800" height="400"></iframe></body></html>`;
const FIX = {
  "https://www.gamer.com.tw/__rv_main": MAIN,
  "https://www.gamer.com.tw/__rv_main_late": MAIN_LATE,
  "https://www.gamer.com.tw/__rv_main_topbtn": MAIN_TOPBTN_FIRST,
  "https://www.gamer.com.tw/__rv_iframe": IFRAME_HOST,
  "https://forum.gamer.com.tw/__rv_home": FORUM_HOME,
  "https://forum.gamer.com.tw/__rv_bc": BC_LOGIN,
  "https://forum.gamer.com.tw/__rv_bc_nologin": BC_NOLOGIN,
};

// ---------- GM stub（可手動控制回應） ----------
const STUB = `(() => {
  const init = window.__rvInit || { queue: {}, live: false, frames: false };
  if (window.top !== window && !init.frames) return;
  if (init.holdRaf) {
    // 模擬背景分頁：rAF 暫停，直到 __rvFlushRaf()（分頁切到前景）
    const held = [];
    const realRaf = window.requestAnimationFrame.bind(window);
    let holding = true;
    window.requestAnimationFrame = (f) => (holding ? (held.push(f), held.length) : realRaf(f));
    window.__rvFlushRaf = () => { holding = false; for (const f of held.splice(0)) realRaf(f); };
  }
  const rv = window.__rv = { calls: [], pending: {}, queue: { GET: [...(init.queue.GET || [])], POST: [...(init.queue.POST || [])] }, live: !!init.live, menu: [] };
  rv.deliver = (id, r) => {
    const d = rv.pending[id];
    if (!d) return false;
    rv.calls[id].delivered = (rv.calls[id].delivered || 0) + 1;
    if (r.event) d["on" + r.event] && d["on" + r.event]({});
    else d.onload && d.onload({ status: r.status ?? 200, responseText: r.text ?? JSON.stringify(r.json) });
    return true;
  };
  window.GM_registerMenuCommand = (name, fn) => { rv.menu.push({ name, fn }); return rv.menu.length; };
  window.GM_xmlhttpRequest = (d) => {
    const id = rv.calls.length;
    rv.calls.push({ id, method: d.method, url: d.url, data: d.data ?? null, timeout: d.timeout ?? null, nocache: !!d.nocache, headers: d.headers ?? null, aborted: false });
    rv.pending[id] = d;
    const q = rv.queue[d.method] && rv.queue[d.method].shift();
    if (q && !q.manual) setTimeout(() => rv.deliver(id, q), q.delay ?? 0);
    else if (!q && rv.live && d.method === "GET" && d.url === ${JSON.stringify(GET_URL)}) window.__rvFetch(d.url).then((r) => rv.deliver(id, r));
    return { abort() { rv.calls[id].aborted = true; d.onabort && d.onabort({}); } };
  };
  const runUserScript = () => {
${SCRIPT}
    window.__rvReady = true;
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(runUserScript, 0));
  else setTimeout(runUserScript, 0);
})();`;

const browser = await chromium.launch({
  headless: true,
  executablePath: "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome",
});

async function setup(url, { width = 1440, height = 900, queue = {}, live = false, frames = false, colorScheme = "light", holdRaf = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: "zh-TW", colorScheme });
  await ctx.route("**/animeAnsQuestion.php*", (r) => {
    ansNetworkAttempts += 1;
    return r.abort();
  });
  for (const [u, html] of Object.entries(FIX)) {
    await ctx.route((x) => x.href.split("?")[0] === u, (r) => r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html }));
  }
  await ctx.exposeFunction("__rvFetch", async (u) => {
    if (u !== GET_URL) return { event: "error" }; // 只代發取題 GET
    liveGetCount += 1;
    try {
      const res = await fetch(GET_URL, { headers: { "user-agent": "Mozilla/5.0 (review-selftest; no-login)" } });
      return { status: res.status, text: await res.text() };
    } catch {
      return { event: "error" };
    }
  });
  await ctx.addInitScript((init) => {
    window.__rvInit = init;
  }, { queue, live, frames, holdRaf });
  await ctx.addInitScript(STUB);
  const page = await ctx.newPage();
  await page.bringToFront();
  const logs = [];
  const errors = [];
  page.on("console", (m) => logs.push(`${m.type()}: ${m.text()}`));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(url, { waitUntil: "load", timeout: 60000 }).catch((e) => errors.push(`goto: ${e}`));
  await page.waitForFunction(() => window.__rvReady === true, null, { timeout: 30000 }).catch(() => errors.push("script not ready"));
  return { ctx, page, logs, errors };
}

const snapshot = (page) =>
  page.evaluate(() => {
    const host = document.querySelector("[data-gq-host]");
    const r = host?.shadowRoot;
    const d = r?.querySelector("dialog");
    const ae = document.activeElement;
    return {
      open: !!d?.open,
      main: r?.querySelector("main")?.textContent ?? "",
      footer: [...(r?.querySelectorAll("footer button") ?? [])].map((b) => b.textContent),
      toast: r?.querySelector(".toast")?.textContent ?? "",
      countdown: r?.querySelector("[data-gq-countdown]")?.textContent ?? null,
      gets: window.__rv.calls.filter((c) => c.method === "GET").length,
      posts: window.__rv.calls.filter((c) => c.method === "POST").length,
      active: ae === host ? `shadow:${r.activeElement?.tagName}.${r.activeElement?.className}` : `${ae?.tagName}${ae?.hasAttribute?.("data-gq-entry") ? "[entry]" : ""}`,
    };
  });
const calls = (page) => page.evaluate(() => window.__rv.calls.map(({ id, method, url, data, timeout, nocache, headers, aborted, delivered }) => ({ id, method, url, data, timeout, nocache, headers, aborted, delivered })));
const deliver = (page, id, r) => page.evaluate(([i, x]) => window.__rv.deliver(i, x), [id, r]);
const pushQ = (page, method, r) => page.evaluate(([m, x]) => window.__rv.queue[m].push(x), [method, r]);
const lastId = async (page, method) => (await calls(page)).filter((c) => c.method === method).at(-1)?.id;
const waitFor = async (page, pred, ms = 3000) => {
  const t0 = Date.now();
  let s;
  while (Date.now() - t0 < ms) {
    s = await snapshot(page);
    if (pred(s)) return s;
    await sleep(50);
  }
  return s;
};
const domHasToken = (page) =>
  page.evaluate((tok) => {
    let all = document.documentElement.outerHTML;
    for (const h of document.querySelectorAll("*")) if (h.shadowRoot) all += h.shadowRoot.innerHTML;
    return all.includes(tok);
  }, FAKE);
const headStyles = (page) => page.evaluate(() => document.head.querySelectorAll("style,link[rel=stylesheet]").length);

const json = (o) => ({ json: o });
const Q = (extra = {}) =>
  json({
    game: "審查作品",
    question: "審查題目：哪一個正確？這是一段很長很長很長很長很長很長很長很長很長很長很長很長的題目",
    a1: "選項一：非常長的選項文字用來確認不會被截斷而會自動換行，非常長非常長非常長非常長非常長非常長",
    a2: "選項二",
    a3: "選項三",
    a4: "選項四",
    userid: "rvuser",
    token: FAKE,
    ...extra,
  });
const firstEntry = (page) => page.locator("[data-gq-entry]").first();
const close = (page, how) =>
  how === "esc"
    ? page.keyboard.press("Escape")
    : how === "x"
      ? page.locator("button.x").click()
      : how === "backdrop"
        ? page.mouse.click(4, 4)
        : page.locator("footer button", { hasText: "關閉" }).click();

const scenarios = [];
const scenario = (tag, fn) => scenarios.push({ tag, fn });

scenario("zz-raf-probe", async () => {
  for (const u of ["https://forum.gamer.com.tw/__rv_home", "https://www.gamer.com.tw/__rv_main", "https://www.gamer.com.tw/__rv_main_late?d=2000", "https://www.gamer.com.tw/__rv_main"]) {
    const { ctx, page } = await setup(u);
    const r = await page.evaluate(() => new Promise((res) => { let done = false; requestAnimationFrame(() => { done = true; res("raf-ok"); }); setTimeout(() => !done && res("raf-timeout"), 1000); }));
    obs("zz-raf-probe", u, r);
    await ctx.close();
  }
});
// ---------- 掛載：主站 ----------
scenario("mount-main", async () => {
  const G = "mount-main";
  const { ctx, page, errors } = await setup("https://www.gamer.com.tw/__rv_main");
  await sleep(500);
  const info = await page.evaluate(() =>
    [...document.querySelectorAll("[data-gq-entry]")].map((a) => ({
      container: a.closest(".main-sidebar__left") ? "left" : a.closest(".main-sidebar__brief") ? "brief" : "?",
      prevIsAni: a.closest("li").previousElementSibling?.querySelector("a")?.getAttribute("href"),
      tag: a.tagName,
      cls: a.className,
      href: a.getAttribute("href"),
      target: a.getAttribute("target"),
      gtm: [...a.attributes].some((x) => x.name.startsWith("data-gtm")),
      role: a.getAttribute("role"),
      tabindex: a.getAttribute("tabindex"),
      aria: a.getAttribute("aria-label"),
      title: a.getAttribute("title"),
      icon: !!a.querySelector(".sidenav__icon.service__icon.icon-ani"),
      liCls: a.parentElement.className,
      cursor: getComputedStyle(a).cursor,
    })),
  );
  check(G, "兩個側欄各 1 個入口，插在動畫瘋 li 後", info.length === 2 && info.map((x) => x.container).sort().join() === "brief,left" && info.every((x) => x.prevIsAni === "https://ani.gamer.com.tw"), info);
  check(G, "入口無 href/target/data-gtm，role=button tabindex=0 aria-label/title", info.every((x) => !x.href && !x.target && !x.gtm && x.role === "button" && x.tabindex === "0" && x.aria === "動畫瘋答題" && x.title === "動畫瘋答題" && x.icon && x.liCls === "sidenav-section__item"));
  check(G, "未掛在漢堡列 #burger", await page.evaluate(() => !document.querySelector("#burger [data-gq-entry]")));
  obs(G, "入口 cursor（fixture 無官方 CSS，僅供參考）", info.map((x) => x.cursor));
  // 冪等：大量 DOM 變動後仍只有 2 個
  await page.evaluate(() => {
    for (let i = 0; i < 20; i++) document.body.append(document.createElement("div"));
  });
  await sleep(400);
  check(G, "DOM 變動後不重複掛載", (await page.locator("[data-gq-entry]").count()) === 2);
  check(G, "無 pageerror", errors.length === 0, errors);
  await ctx.close();
});

scenario("mount-main-late", async () => {
  const G = "mount-main-late";
  const { ctx, page } = await setup("https://www.gamer.com.tw/__rv_main_late?d=2000");
  await sleep(3000);
  const env = await page.evaluate(() => ({ entries: document.querySelectorAll("[data-gq-entry]").length, containers: document.querySelectorAll(".main-sidebar__left, .main-sidebar__brief").length, ani: document.querySelectorAll('a[href="https://ani.gamer.com.tw"]').length }));
  check(G, "側欄 2 秒後才出現仍會掛上 2 個", env.entries === 2, env);
  if (env.entries !== 2) {
    const raf = await page.evaluate(() => new Promise((res) => { let done = false; requestAnimationFrame(() => { done = true; res("raf-ok"); }); setTimeout(() => !done && res("raf-timeout-1s"), 1000); }));
    await sleep(3000);
    obs(G, "診斷：未掛上時 rAF 狀態與再等 3 秒後入口數", { raf, entries: await page.locator("[data-gq-entry]").count(), vis: await page.evaluate(() => document.visibilityState) });
  }
  await ctx.close();
  const b = await setup("https://www.gamer.com.tw/__rv_main_late?d=31500");
  await sleep(33000);
  check(G, "超過 30 秒才出現則不掛（監看已停止）", (await b.page.locator("[data-gq-entry]").count()) === 0);
  await b.ctx.close();
});

scenario("mount-main-hidden-tab", async () => {
  const G = "mount-main-hidden-tab";
  // 背景分頁開啟、側欄於 document-idle 後 1 秒才補齊、使用者 31 秒後才切到該分頁
  const { ctx, page } = await setup("https://www.gamer.com.tw/__rv_main_late?d=1000", { holdRaf: true });
  await sleep(31500);
  await page.evaluate(() => window.__rvFlushRaf());
  await sleep(800);
  const n = await page.locator("[data-gq-entry]").count();
  obs(G, "（模擬）rAF 暫停超過 30 秒後切回前景的入口數", n);
  check(G, "背景分頁晚於 30 秒切回仍應掛上側欄入口", n === 2, n);
  await ctx.close();
});

scenario("mount-main-topbtn-first", async () => {
  const G = "mount-main-topbtn-first";
  const { ctx, page } = await setup("https://www.gamer.com.tw/__rv_main_topbtn");
  await sleep(3000);
  const r = await page.evaluate(() => ({
    top: document.querySelectorAll("p.TOP-btn [data-gq-entry]").length,
    side: document.querySelectorAll(".main-sidebar__left [data-gq-entry], .main-sidebar__brief [data-gq-entry]").length,
  }));
  obs(G, "（假想）同頁先有 p.TOP-btn、側欄稍後出現時的掛載結果", r);
  check(G, "側欄晚到時仍應掛上側欄入口", r.side === 2, r);
  await ctx.close();
});

scenario("iframe-guard", async () => {
  const G = "iframe-guard";
  const { ctx, page } = await setup("https://www.gamer.com.tw/__rv_iframe", { frames: true });
  await sleep(1500);
  const frame = page.frames().find((f) => f.url().includes("__rv_main"));
  const n = frame ? await frame.evaluate(() => document.querySelectorAll("[data-gq-entry]").length) : -1;
  const menu = frame ? await frame.evaluate(() => window.__rv?.menu.length ?? -1) : -1;
  check(G, "iframe 內不掛入口、不註冊選單（程式內 top 檢查）", n === 0 && menu === 0, { n, menu });
  await ctx.close();
});

// ---------- 取題 ----------
scenario("get-success", async () => {
  const G = "get-success";
  const { ctx, page, logs } = await setup("https://www.gamer.com.tw/__rv_main", { queue: { GET: [Q()] } });
  const styles0 = await headStyles(page);
  await firstEntry(page).click();
  const s = await waitFor(page, (x) => x.main.includes("審查題目"));
  check(G, "顯示作品名、題目", s.main.includes("審查作品") && s.main.includes("審查題目"), s.main.slice(0, 60));
  const opts = await page.evaluate(() =>
    [...document.querySelector("[data-gq-host]").shadowRoot.querySelectorAll("button.opt")].map((b) => ({
      aria: b.getAttribute("aria-label"),
      overflow: b.scrollWidth - b.clientWidth,
      h: b.clientHeight,
    })),
  );
  check(G, "4 個選項 aria-label「選項 X：…」", opts.length === 4 && opts.every((o, i) => o.aria.startsWith(`選項 ${"ABCD"[i]}：`)), opts.map((o) => o.aria.slice(0, 12)));
  const spanH = await page.evaluate(() => [...document.querySelector("[data-gq-host]").shadowRoot.querySelectorAll("button.opt span")].map((x) => x.getBoundingClientRect().height));
  check(G, "長選項不截斷（無水平溢出、文字換成多行）", opts.every((o) => o.overflow <= 1) && spanH[0] > spanH[1] * 1.5, { opts, spanH });
  const cols = await page.evaluate(() => getComputedStyle(document.querySelector("[data-gq-host]").shadowRoot.querySelector(".opts")).gridTemplateColumns.split(" ").length);
  check(G, "1440 寬選項 2 欄", cols === 2, cols);
  const c = await calls(page);
  check(G, "GET 帶 nocache、timeout=10000；POST 0 次", c.length === 1 && c[0].method === "GET" && c[0].url === GET_URL && c[0].nocache && c[0].timeout === 10000, c);
  check(G, "token 不在 DOM（含 shadow）", !(await domHasToken(page)));
  check(G, "document.head 樣式數不變", (await headStyles(page)) === styles0);
  check(G, "dialog 有 aria-labelledby 指向標題", await page.evaluate(() => {
    const r = document.querySelector("[data-gq-host]").shadowRoot;
    const id = r.querySelector("dialog").getAttribute("aria-labelledby");
    return r.getElementById(id)?.textContent === "動畫瘋答題";
  }));
  check(G, "console 無 token", !logs.some((l) => l.includes(FAKE)), logs);
  await sleep(6000);
  check(G, "取題完成後不倒數、不自動關閉", (await snapshot(page)).open);
  await ctx.close();
});

scenario("get-variants", async () => {
  const G = "get-variants";
  const cases = [
    ["nologin", json({ error: 1, nologin: 1, msg: "請先登入" }), (s) => s.main.includes("請先登入巴哈姆特") && !s.footer.includes("重新取題")],
    ["已答過 error+msg", json({ error: 1, msg: "今日已經答過題目了，一天僅限一次機會" }), (s) => s.main.includes("無法取得題目") && s.main.includes("今日已經答過") && !s.footer.includes("重新取題")],
    ["非 JSON（HTML）", { status: 200, text: "<html>maintenance</html>" }, (s) => s.main.includes("伺服器回應異常") && !s.main.includes("請檢查網路連線") && s.footer.includes("重新取題")],
    ["JSON 陣列", { status: 200, text: "[1,2]" }, (s) => s.main.includes("格式異常") && s.footer.includes("重新取題")],
    ["HTTP 500", { status: 500, text: "{}" }, (s) => s.main.includes("伺服器回應異常") && s.main.includes("HTTP 500") && !s.main.includes("請檢查網路連線") && s.footer.includes("重新取題")],
    ["timeout", { event: "timeout" }, (s) => s.main.includes("逾時") && s.footer.includes("重新取題")],
    ["network error", { event: "error" }, (s) => s.main.includes("網路錯誤") && s.footer.includes("重新取題")],
    ["缺 token", Q({ token: "" }), (s) => s.main.includes("題目格式異常") && s.footer.includes("重新取題")],
    ["a3 空白", Q({ a3: "   " }), (s) => s.main.includes("題目格式異常")],
    ["a2 為數字", Q({ a2: 2 }), (s) => s.main.includes("題目格式異常")],
  ];
  const { ctx, page } = await setup("https://www.gamer.com.tw/__rv_main");
  for (const [name, resp, pred] of cases) {
    await pushQ(page, "GET", resp);
    await firstEntry(page).click();
    const s = await waitFor(page, (x) => !x.main.includes("載入題目中"));
    check(G, `${name}：顯示正確訊息與按鈕`, pred(s) && s.countdown === null && s.posts === 0, { main: s.main, footer: s.footer });
    if (name === "nologin") {
      const link = await page.evaluate(() => {
        const a = document.querySelector("[data-gq-host]").shadowRoot.querySelector("main a");
        return a && { href: a.href, target: a.target, rel: a.rel };
      });
      check(G, "nologin 登入連結為固定常數、新分頁、noopener", link?.href === "https://user.gamer.com.tw/login.php" && link.target === "_blank" && link.rel.includes("noopener"), link);
    }
    await close(page, "esc");
    await waitFor(page, (x) => !x.open);
  }
  // 重新取題只 GET
  await pushQ(page, "GET", { event: "timeout" });
  await pushQ(page, "GET", Q());
  await firstEntry(page).click();
  await waitFor(page, (x) => x.footer.includes("重新取題"));
  const before = await snapshot(page);
  await page.locator("footer button", { hasText: "重新取題" }).click();
  const after = await waitFor(page, (x) => x.main.includes("審查題目"));
  check(G, "重新取題：GET +1、POST 0、顯示題目", after.gets === before.gets + 1 && after.posts === 0 && after.main.includes("審查題目"), { before: before.gets, after: after.gets });
  obs(G, "重新取題後焦點位置（按鈕被移除）", after.active);
  await ctx.close();
});

scenario("xss", async () => {
  const G = "xss";
  const evil = '<img src=x onerror="window.__xss=1">';
  const { ctx, page } = await setup("https://www.gamer.com.tw/__rv_main", {
    queue: { GET: [Q({ game: evil, question: evil, a1: evil, a2: "<b>bold</b>" })], POST: [json({ gift: evil, msg: evil })] },
  });
  await firstEntry(page).click();
  await waitFor(page, (x) => x.main.includes("<img"));
  await page.locator("button.opt").nth(1).click();
  const s = await waitFor(page, (x) => x.countdown !== null);
  await sleep(300);
  const r = await page.evaluate(() => ({ xss: window.__xss ?? null, img: document.querySelector("[data-gq-host]").shadowRoot.querySelectorAll("img,b:not(.opt b)").length }));
  check(G, "伺服器字串以純文字輸出，未產生元素或執行", r.xss === null && r.img === 0 && s.main.includes("<img"), r);
  await ctx.close();
});

scenario("stale-get", async () => {
  const G = "stale-get";
  const { ctx, page } = await setup("https://www.gamer.com.tw/__rv_main", { queue: { GET: [{ manual: true }, { manual: true }] } });
  await firstEntry(page).click();
  await waitFor(page, (x) => x.main.includes("載入題目中"));
  await close(page, "esc");
  await waitFor(page, (x) => !x.open);
  await firstEntry(page).click();
  await waitFor(page, (x) => x.open && x.gets === 2);
  const c = await calls(page);
  check(G, "取題中關閉：舊 GET 被 abort；再開發出新 GET", c[0].aborted && c.length === 2, c.map((x) => ({ id: x.id, aborted: x.aborted })));
  // 模擬 abort 後回應仍到達（真實 TM 可能發生）
  await deliver(page, 0, Q({ question: "OLD-舊題目" }));
  await sleep(200);
  let s = await snapshot(page);
  check(G, "舊回應晚到被忽略（仍在載入中）", s.main.includes("載入題目中") && !s.main.includes("OLD"), s.main);
  await deliver(page, 1, Q({ question: "NEW-新題目" }));
  s = await waitFor(page, (x) => x.main.includes("NEW"));
  check(G, "新回應正常顯示", s.main.includes("NEW"));
  await deliver(page, 0, Q({ question: "OLD-舊題目" }));
  await sleep(200);
  s = await snapshot(page);
  check(G, "題目顯示後舊回應再到也不覆蓋", s.main.includes("NEW") && !s.main.includes("OLD"));
  // 關閉後才到的回應：dialog 不得被打開或改寫
  await close(page, "esc");
  await pushQ(page, "GET", { manual: true });
  await firstEntry(page).click();
  await waitFor(page, (x) => x.gets === 3);
  await close(page, "esc");
  await deliver(page, 2, Q({ question: "LATE" }));
  await sleep(300);
  s = await snapshot(page);
  check(G, "關閉後才到的取題回應不會重新開啟 dialog", !s.open);
  // 重新取題連點
  await pushQ(page, "GET", { event: "error" });
  await pushQ(page, "GET", { manual: true });
  await pushQ(page, "GET", { manual: true });
  await firstEntry(page).click();
  await waitFor(page, (x) => x.footer.includes("重新取題"));
  await page.evaluate(() => {
    const b = [...document.querySelector("[data-gq-host]").shadowRoot.querySelectorAll("footer button")].find((x) => x.textContent === "重新取題");
    b.click();
    b.click();
  });
  const c2 = await calls(page);
  obs(G, "重新取題按鈕同一節點連點兩下的 GET 呼叫", c2.slice(3).map((x) => ({ id: x.id, aborted: x.aborted })));
  await ctx.close();
});

// ---------- 送答 ----------
scenario("submit-once", async () => {
  const G = "submit-once";
  const { ctx, page, logs } = await setup("https://www.gamer.com.tw/__rv_main", { queue: { GET: [Q()], POST: [{ manual: true }] } });
  await firstEntry(page).click();
  await waitFor(page, (x) => x.main.includes("審查題目"));
  check(G, "點選前 POST 0 次", (await snapshot(page)).posts === 0);
  await page.locator("button.opt").nth(1).dblclick();
  // 連點同一節點的 click（若元素仍在）
  await page.evaluate(() => {
    for (const b of document.querySelector("[data-gq-host]").shadowRoot.querySelectorAll("button.opt")) b.click();
  });
  const s = await waitFor(page, (x) => x.main.includes("送答中"));
  const c = (await calls(page)).filter((x) => x.method === "POST");
  check(G, "雙擊後 POST 恰 1 次、ans=2、token 正確、form content-type", c.length === 1 && c[0].url === ANS_URL && c[0].data === `token=${FAKE}&ans=2` && /x-www-form-urlencoded/.test(c[0].headers?.["Content-Type"] ?? ""), c);
  check(G, "送答中顯示「送答中…」且無重新取題", s.main.includes("送答中") && !s.footer.includes("重新取題"));
  check(G, "送答後 token 不在 DOM、console", !(await domHasToken(page)) && !logs.some((l) => l.includes(FAKE)));
  await deliver(page, c[0].id, json({ ok: 1, gift: "恭喜獲得 巴幣 x10" }));
  const r = await waitFor(page, (x) => x.countdown !== null);
  check(G, "成功顯示 gift 與「5 秒後自動關閉」", r.main.includes("恭喜獲得 巴幣 x10") && r.countdown === "5 秒後自動關閉" && JSON.stringify(r.footer) === '["關閉"]', r);
  await sleep(2100);
  const mid = await snapshot(page);
  check(G, "倒數每秒更新", /^[23] 秒後自動關閉$/.test(mid.countdown ?? ""), mid.countdown);
  const done = await waitFor(page, (x) => !x.open, 4500);
  check(G, "倒數到 0 自動關閉，焦點回入口", !done.open && done.active === "A[entry]", done);
  check(G, "POST 全程 1 次", done.posts === 1);
  await ctx.close();
});

scenario("submit-enter", async () => {
  const G = "submit-enter";
  const { ctx, page } = await setup("https://www.gamer.com.tw/__rv_main", { queue: { GET: [Q()], POST: [{ manual: true }] } });
  await firstEntry(page).focus();
  await page.keyboard.press("Enter");
  await waitFor(page, (x) => x.main.includes("審查題目"));
  await page.locator("button.opt").first().focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press("Enter");
  await page.keyboard.press(" ");
  await sleep(200);
  const s = await snapshot(page);
  check(G, "Enter 連按 4 次＋Space：POST 恰 1 次、ans=1", s.posts === 1 && (await calls(page)).find((x) => x.method === "POST").data.endsWith("ans=1"), s);
  obs(G, "送出後焦點位置（選項被移除）", s.active);
  await page.keyboard.press("Escape");
  const closed = await waitFor(page, (x) => !x.open);
  check(G, "送出後焦點遺失時 Esc 仍可關閉", !closed.open);
  await ctx.close();
});

scenario("submit-variants", async () => {
  const G = "submit-variants";
  const cases = [
    ["成功有 gift 無 ok", json({ gift: "巴幣 x5" }), "已送出答案", "巴幣 x5"],
    ["成功無 gift 有 msg", json({ ok: 1, msg: "答對了" }), "已送出答案", "答對了"],
    ["成功空物件", json({}), "已送出答案", "已送出，結果不明，請至動畫瘋確認"],
    ["error 有 msg", json({ error: 1, msg: "答錯囉" }), "送答結果", "答錯囉"],
    ["error 無 msg", json({ error: 1 }), "送答結果", "伺服器未提供訊息"],
    ["nologin", json({ error: 1, nologin: 1, msg: "請先登入" }), "送答結果", "請先登入"],
    ["timeout", { event: "timeout" }, "送答結果不明", "請勿重複作答"],
    ["network error", { event: "error" }, "送答結果不明", "請勿重複作答"],
    ["abort 事件", { event: "abort" }, "送答結果不明", "請勿重複作答"],
    ["HTTP 500", { status: 500, text: '{"ok":1}' }, "送答結果不明", "請勿重複作答"],
    ["HTTP 302→0", { status: 0, text: "" }, "送答結果不明", "請勿重複作答"],
    ["非 JSON", { status: 200, text: "<html>err</html>" }, "送答結果不明", "請勿重複作答"],
    ["JSON null", { status: 200, text: "null" }, "送答結果不明", "請勿重複作答"],
  ];
  const { ctx, page } = await setup("https://www.gamer.com.tw/__rv_main");
  let total = 0;
  for (const [name, resp, title, text] of cases) {
    await pushQ(page, "GET", Q());
    await pushQ(page, "POST", resp);
    await firstEntry(page).click();
    await waitFor(page, (x) => x.main.includes("審查題目"));
    await page.locator("button.opt").nth(2).click();
    total += 1;
    const s = await waitFor(page, (x) => x.countdown !== null);
    check(G, `${name}：標題「${title}」、內容含「${text}」、有倒數、無重新取題`, s.main.includes(title) && s.main.includes(text) && s.countdown && !s.footer.includes("重新取題") && s.posts === total, { main: s.main, footer: s.footer });
    await close(page, "button");
    await waitFor(page, (x) => !x.open);
  }
  await ctx.close();
});

scenario("submit-close-toast", async () => {
  const G = "submit-close-toast";
  const { ctx, page } = await setup("https://www.gamer.com.tw/__rv_main", { queue: { GET: [Q(), { manual: true }], POST: [{ manual: true }] } });
  await firstEntry(page).click();
  await waitFor(page, (x) => x.main.includes("審查題目"));
  await page.locator("button.opt").first().click();
  await waitFor(page, (x) => x.main.includes("送答中"));
  await close(page, "x");
  let s = await waitFor(page, (x) => !x.open);
  check(G, "送答中可關閉", !s.open && s.posts === 1);
  const postId = await lastId(page, "POST");
  check(G, "關閉後 POST 未被 abort", !(await calls(page))[postId].aborted);
  // 送答中重開
  await firstEntry(page).click();
  s = await waitFor(page, (x) => x.open);
  check(G, "送答中重開：顯示「送答中…」、GET 仍 1 次", s.main.includes("送答中") && s.gets === 1, s);
  // 送答中再點入口（dialog 已開）、選單
  await page.evaluate(() => {
    document.querySelector("[data-gq-entry]").click();
    window.__rv.menu[0].fn();
  });
  s = await snapshot(page);
  check(G, "dialog 開啟中再點入口/選單：不重新取題", s.open && s.gets === 1 && s.main.includes("送答中"), s);
  await close(page, "esc");
  await waitFor(page, (x) => !x.open);
  await deliver(page, postId, json({ gift: "晚到的禮物" }));
  s = await waitFor(page, (x) => x.toast.includes("晚到的禮物"));
  check(G, "dialog 關閉時結果以 toast 顯示且不重開 dialog", !s.open && s.toast.includes("晚到的禮物"), s.toast);
  const toastAttr = await page.evaluate(() => {
    const t = document.querySelector("[data-gq-host]").shadowRoot.querySelector(".toast");
    return { live: t.getAttribute("aria-live"), role: t.getAttribute("role") };
  });
  check(G, "toast aria-live=polite", toastAttr.live === "polite", toastAttr);
  await sleep(5300);
  s = await snapshot(page);
  check(G, "toast 約 5 秒後消失", s.toast === "", s.toast);
  await firstEntry(page).click();
  s = await waitFor(page, (x) => x.gets === 2);
  check(G, "結果處理後狀態回 idle：再開會重新取題", s.open && s.gets === 2 && s.main.includes("載入題目中"));
  await ctx.close();
});

scenario("submit-reopen-result", async () => {
  const G = "submit-reopen-result";
  const { ctx, page } = await setup("https://www.gamer.com.tw/__rv_main", { queue: { GET: [Q()], POST: [{ manual: true }] } });
  await firstEntry(page).click();
  await waitFor(page, (x) => x.main.includes("審查題目"));
  await page.locator("button.opt").first().click();
  await close(page, "backdrop");
  await waitFor(page, (x) => !x.open);
  await page.locator("[data-gq-entry]").nth(1).click();
  await waitFor(page, (x) => x.open);
  await deliver(page, await lastId(page, "POST"), json({ error: 1, msg: "已作答" }));
  const s = await waitFor(page, (x) => x.countdown !== null);
  check(G, "重開後結果寫回 dialog 並倒數、無 toast", s.main.includes("已作答") && s.toast === "" && s.gets === 1, s);
  const done = await waitFor(page, (x) => !x.open, 6000);
  check(G, "倒數結束關閉，焦點回第二個入口", !done.open && done.active === "A[entry]" && (await page.evaluate(() => document.activeElement === document.querySelectorAll("[data-gq-entry]")[1])));
  await ctx.close();
});

scenario("countdown-leak", async () => {
  const G = "countdown-leak";
  const { ctx, page } = await setup("https://www.gamer.com.tw/__rv_main", { queue: { GET: [Q(), Q()], POST: [json({ gift: "x" })] } });
  await firstEntry(page).click();
  await waitFor(page, (x) => x.main.includes("審查題目"));
  await page.locator("button.opt").first().click();
  await waitFor(page, (x) => x.countdown !== null);
  await sleep(1500);
  // 倒數中再點入口／選單
  await page.evaluate(() => {
    document.querySelector("[data-gq-entry]").click();
    window.__rv.menu[0].fn();
  });
  let s = await snapshot(page);
  check(G, "倒數中再點入口/選單：不重新取題、不重置結果", s.open && s.gets === 1 && s.countdown !== null, s);
  await close(page, "button");
  await waitFor(page, (x) => !x.open);
  await firstEntry(page).click();
  await waitFor(page, (x) => x.main.includes("審查題目"));
  await sleep(5000);
  s = await snapshot(page);
  check(G, "提早關閉後再開：舊倒數已清除，5 秒後仍開著題目", s.open && s.main.includes("審查題目") && s.countdown === null, s);
  await ctx.close();
});

// ---------- 可及性與關閉方式 ----------
scenario("a11y-close", async () => {
  const G = "a11y-close";
  const { ctx, page } = await setup("https://www.gamer.com.tw/__rv_main");
  // Tab 聚焦入口
  let tabs = 0;
  let found = false;
  await page.locator("#first").focus();
  for (; tabs < 30; tabs++) {
    await page.keyboard.press("Tab");
    if (await page.evaluate(() => document.activeElement?.hasAttribute("data-gq-entry"))) {
      found = true;
      break;
    }
  }
  check(G, "Tab 可聚焦入口", found, { tabs });
  for (const key of ["Enter", " "]) {
    await pushQ(page, "GET", json({ error: 1, nologin: 1, msg: "x" }));
    const y0 = await page.evaluate(() => scrollY);
    await page.keyboard.press(key);
    await sleep(400);
    const s = await snapshot(page);
    check(G, `${key === " " ? "Space" : "Enter"} 開啟且保持開啟、不捲動頁面`, s.open && (await page.evaluate(() => scrollY)) === y0, s);
    await page.keyboard.press("Escape");
    const c = await waitFor(page, (x) => !x.open);
    check(G, `${key === " " ? "Space" : "Enter"} 開啟後 Esc 關閉、焦點回入口`, !c.open && c.active === "A[entry]", c.active);
  }
  for (const how of ["x", "backdrop", "button"]) {
    await pushQ(page, "GET", json({ error: 1, nologin: 1, msg: "x" }));
    await page.locator("[data-gq-entry]").nth(1).click();
    await waitFor(page, (x) => x.main.includes("請先登入"));
    await close(page, how);
    const c = await waitFor(page, (x) => !x.open);
    const back = await page.evaluate(() => document.activeElement === document.querySelectorAll("[data-gq-entry]")[1]);
    check(G, `${how} 關閉、焦點回被點的入口`, !c.open && back, c.active);
  }
  // 點 dialog 內部空白不應關閉
  await pushQ(page, "GET", json({ error: 1, nologin: 1, msg: "x" }));
  await firstEntry(page).click();
  await waitFor(page, (x) => x.main.includes("請先登入"));
  const box = await page.locator("dialog main").boundingBox();
  await page.mouse.click(box.x + box.width - 5, box.y + box.height - 5);
  check(G, "點 dialog 內部不關閉", (await snapshot(page)).open);
  // dialog 外的頁面 inert
  const initialFocus = await snapshot(page);
  obs(G, "開啟 dialog 時初始焦點", initialFocus.active);
  await ctx.close();
});

scenario("menu", async () => {
  const G = "menu";
  const { ctx, page } = await setup("https://forum.gamer.com.tw/__rv_bc_nologin", { queue: { GET: [json({ error: 1, nologin: 1, msg: "x" })] } });
  const m = await page.evaluate(() => window.__rv.menu.map((x) => x.name));
  check(G, "只註冊 1 個選單「開啟動畫瘋答題」", JSON.stringify(m) === '["開啟動畫瘋答題"]', m);
  await page.evaluate(() => window.__rv.menu[0].fn());
  const s = await waitFor(page, (x) => x.main.includes("請先登入"));
  check(G, "選單 callback 開啟 dialog 並取題", s.open && s.gets === 1);
  await close(page, "esc");
  const c = await waitFor(page, (x) => !x.open);
  obs(G, "選單開啟後關閉的焦點位置", c.active);
  await ctx.close();
});

scenario("layout", async () => {
  const G = "layout";
  const { ctx, page } = await setup("https://www.gamer.com.tw/__rv_main", { width: 390, height: 844, queue: { GET: [Q()] }, colorScheme: "dark" });
  await page.evaluate(() => document.querySelector("[data-gq-entry]").click());
  await waitFor(page, (x) => x.main.includes("審查題目"));
  const r = await page.evaluate(() => {
    const root = document.querySelector("[data-gq-host]").shadowRoot;
    const d = root.querySelector("dialog").getBoundingClientRect();
    return {
      w: d.width,
      h: d.height,
      cols: getComputedStyle(root.querySelector(".opts")).gridTemplateColumns.split(" ").length,
      bg: getComputedStyle(root.querySelector("dialog")).backgroundColor,
      overflow: [...root.querySelectorAll("button.opt")].map((b) => b.scrollWidth - b.clientWidth),
    };
  });
  check(G, "390 寬全螢幕、選項 1 欄、不溢出", Math.round(r.w) === 390 && Math.round(r.h) === 844 && r.cols === 1 && r.overflow.every((x) => x <= 1), r);
  check(G, "prefers-color-scheme: dark 時 dialog 為暗色", r.bg === "rgb(28, 33, 40)", r.bg);
  await page.screenshot({ path: path.join(HERE, "review-dialog-390-dark.png") }).catch(() => {});
  await ctx.close();
});

// ---------- 第 2 輪：修正核對與回歸 ----------
scenario("r2-focus", async () => {
  const G = "r2-focus";
  const { ctx, page } = await setup("https://www.gamer.com.tw/__rv_main", { queue: { GET: [Q()], POST: [{ manual: true }] } });
  // 滑鼠開啟：題目到達時不應把焦點移到選項
  await firstEntry(page).click();
  let s = await waitFor(page, (x) => x.main.includes("審查題目"));
  check(G, "滑鼠開啟、題目到達時焦點不被移到選項", !s.active.includes("opt"), s.active);
  await page.locator("button.opt").nth(3).click();
  s = await waitFor(page, (x) => x.main.includes("送答中"));
  check(G, "L2（第 3 輪預期）：點選項送出後焦點在 dialog 內的狀態文字", s.active === "shadow:P.status", s.active);
  // 送答中關閉、焦點移到頁面其他元素後結果到達：不搶焦點
  await close(page, "esc");
  await waitFor(page, (x) => !x.open);
  await sleep(300); // 等 close 事件把焦點還給入口後，再把焦點移到頁面其他元素
  await page.locator("#first").focus();
  await deliver(page, await lastId(page, "POST"), json({ gift: "g" }));
  s = await waitFor(page, (x) => x.toast.includes("g"));
  const ae = await page.evaluate(() => document.activeElement?.id || `${document.activeElement?.tagName}${document.activeElement?.hasAttribute?.("data-gq-entry") ? "[entry]" : ""}`);
  check(G, "L2：dialog 關閉時結果到達不搶焦點", !s.open && ae === "first", { ae, open: s.open });
  // L5
  await pushQ(page, "GET", Q());
  await pushQ(page, "POST", json({ gift: "x" }));
  await firstEntry(page).click();
  await waitFor(page, (x) => x.main.includes("審查題目"));
  await page.locator("button.opt").first().click();
  const rs = await waitFor(page, (x) => x.countdown !== null);
  check(G, "第 3 輪：結果畫面焦點在結果區（非「關閉」）", rs.active.startsWith("shadow:DIV.box"), rs.active);
  const a = await page.evaluate(() => {
    const r = document.querySelector("[data-gq-host]").shadowRoot;
    return { alerts: r.querySelectorAll("[role=alert]").length, cdLive: r.querySelector("[data-gq-countdown]").getAttribute("aria-live") };
  });
  check(G, "L5：結果無 role=alert、倒數 aria-live=off", a.alerts === 0 && a.cdLive === "off", a);
  await ctx.close();
});

scenario("r2-retry-focus", async () => {
  const G = "r2-retry-focus";
  // 鍵盤使用者按「重新取題」→ 題目到達後焦點落在哪裡？再按一次 Enter 會不會直接送出選項 A？
  const { ctx, page } = await setup("https://www.gamer.com.tw/__rv_main", { queue: { GET: [{ event: "timeout" }, Q()], POST: [{ manual: true }] } });
  await firstEntry(page).focus();
  await page.keyboard.press("Enter");
  let s = await waitFor(page, (x) => x.footer.includes("重新取題"));
  obs(G, "取題失敗後焦點", s.active);
  await page.locator("footer button", { hasText: "重新取題" }).focus();
  await page.keyboard.press("Enter");
  s = await waitFor(page, (x) => x.main.includes("審查題目"));
  check(G, "R1：重新取題、題目到達後焦點在題目文字（非選項）", s.active === "shadow:P.q", s.active);
  await page.keyboard.press("Enter");
  await sleep(200);
  s = await snapshot(page);
  check(G, "重新取題後再按一次 Enter 不應直接送出答案", s.posts === 0, { posts: s.posts, main: s.main.slice(0, 20) });
  await ctx.close();
  // 送出後焦點在「關閉」，Enter 連按會關閉 dialog（送答仍在背景）
  const b = await setup("https://www.gamer.com.tw/__rv_main", { queue: { GET: [Q()], POST: [{ manual: true }] } });
  await firstEntry(b.page).focus();
  await b.page.keyboard.press("Enter");
  await waitFor(b.page, (x) => x.main.includes("審查題目"));
  await b.page.locator("button.opt").first().focus();
  await b.page.keyboard.press("Enter");
  await b.page.keyboard.press("Enter");
  await sleep(200);
  s = await snapshot(b.page);
  check(G, "第 3 輪：選項上 Enter 連按 2 次不會誤關 dialog", s.open && s.main.includes("送答中"), { posts: s.posts, open: s.open, active: s.active });
  check(G, "Enter 連按仍只送 1 次", s.posts === 1);
  await b.ctx.close();
});

scenario("r2-bc-30s", async () => {
  const G = "r2-bc-30s";
  const { ctx, page } = await setup("https://forum.gamer.com.tw/__rv_bc");
  await sleep(2500);
  const rerender = () =>
    page.evaluate(() => {
      document.querySelector("p.TOP-btn").remove();
      document.querySelector(".TOP-bh").insertAdjacentHTML("afterbegin", '<p class="TOP-btn"><a class="topb1">通知</a></p>');
    });
  const n0 = await page.locator("p.TOP-btn [data-gq-entry]").count();
  await rerender();
  await sleep(1500);
  const n1 = await page.locator("p.TOP-btn [data-gq-entry]").count();
  await sleep(30000);
  await rerender();
  await sleep(1500);
  const n2 = await page.locator("p.TOP-btn [data-gq-entry]").count();
  check(G, "M1：B/C 頁 30 秒內 TOP-btn 重繪會補回、30 秒後停止監看", n0 === 1 && n1 === 1 && n2 === 0, { n0, n1, n2 });
  await ctx.close();
});

// ---------- 論壇首頁：補回 ----------
scenario("forum-home", async () => {
  const G = "forum-home";
  const { ctx, page, logs, errors } = await setup("https://forum.gamer.com.tw/__rv_home");
  await sleep(800);
  const info = await page.evaluate(() =>
    [...document.querySelectorAll("[data-gq-entry]")].map((a) => ({
      where: a.closest("#rail") ? "rail" : "drawer",
      cls: a.className,
      text: a.textContent,
      svgRect: !!a.querySelector("svg rect"),
      clip: !!a.querySelector("clipPath"),
      prevAni: a.closest("li").previousElementSibling?.querySelector("a")?.getAttribute("href"),
    })),
  );
  check(G, "收合列與抽屜各 1 個、沿用 class、自有圖示、不複製 clipPath", info.length === 2 && info.every((x) => x.cls === "_navBtn_rv text-base" && x.svgRect && !x.clip && x.prevAni === "https://ani.gamer.com.tw"), info);
  check(G, "收合列無文字、抽屜有文字", info.find((x) => x.where === "rail")?.text === "答" && info.find((x) => x.where === "drawer")?.text.includes("動畫瘋答題"), info.map((x) => x.text));
  const count = () => page.locator("[data-gq-entry]").count();
  // 移除入口節點
  await page.evaluate(() => document.querySelector("#rail [data-gq-entry]").closest("li").remove());
  await sleep(1200);
  check(G, "移除入口 li 後補回（第 1 次）", (await count()) === 2);
  // 只移除 a（保留 li）
  await page.evaluate(() => document.querySelector("#drawer [data-gq-entry]").remove());
  await sleep(1200);
  const n2 = await count();
  const emptyLi = await page.evaluate(() => [...document.querySelectorAll("#drawer li")].filter((li) => !li.children.length).length);
  check(G, "只移除 a 時仍補回（第 2 次）", n2 === 2, { n2, emptyLi });
  // 整個 aside 被替換
  await page.evaluate(() => window.__rerender(["rail"]));
  await sleep(1200);
  check(G, "aside 被整個替換後補回（第 3 次）", (await count()) === 2);
  // 繼續移除直到上限
  const history = [];
  for (let i = 0; i < 4; i++) {
    await page.evaluate(() => window.__rerender(["rail"]));
    await sleep(1200);
    history.push(await count());
  }
  const dbg = logs.filter((l) => l.includes("補回次數已達上限"));
  obs(G, "第 4–7 次替換後入口數", history);
  check(G, "每分鐘補回上限 5 次後停止，且 debug 只印 1 次", JSON.stringify(history) === "[2,2,1,1]" && dbg.length === 1, { history, dbg });
  check(G, "debug 訊息類型為 console.debug", dbg.every((l) => l.startsWith("debug:")));
  await page.evaluate(() => window.__rv.menu[0].fn());
  check(G, "停止監看後選單仍可開啟", (await waitFor(page, (x) => x.open)).open);
  check(G, "無 pageerror", errors.length === 0, errors);
  await ctx.close();
});

scenario("forum-home-toggle", async () => {
  const G = "forum-home-toggle";
  // 若 React 在展開/收合時同時重繪兩個 aside，每次切換消耗 2 次額度
  const { ctx, page } = await setup("https://forum.gamer.com.tw/__rv_home");
  await sleep(800);
  const hist = [];
  for (let i = 0; i < 4; i++) {
    await page.evaluate(() => window.__rerender(["rail", "drawer"]));
    await sleep(1200);
    hist.push(await page.locator("[data-gq-entry]").count());
  }
  obs(G, "兩個 aside 同時重繪 4 次後的入口數（每次耗 2 額度）", hist);
  await ctx.close();
});

// ---------- 論壇 B/C ----------
scenario("forum-bc", async () => {
  const G = "forum-bc";
  const { ctx, page, errors } = await setup("https://forum.gamer.com.tw/__rv_bc", { queue: { GET: [json({ error: 1, nologin: 1, msg: "x" })] } });
  await sleep(2500);
  const r = await page.evaluate(() => {
    const a = document.querySelector("p.TOP-btn [data-gq-entry]");
    return a && { cls: a.className, last: a === a.parentElement.lastElementChild, topb5: document.querySelectorAll(".topb5").length, role: a.getAttribute("role"), tabindex: a.getAttribute("tabindex"), aria: a.getAttribute("aria-label"), official: document.querySelectorAll("p.TOP-btn a.topb1, p.TOP-btn a.topb2").length };
  });
  check(G, "TOP-btn 延遲出現後 append gq-topbtn（非 topb5）", r && r.cls === "gq-topbtn" && r.last && r.topb5 === 1 && r.role === "button" && r.tabindex === "0" && r.aria === "動畫瘋答題" && r.official === 2, r);
  await page.locator("p.TOP-btn [data-gq-entry]").click();
  check(G, "點 TOP-btn 入口開 dialog", (await waitFor(page, (x) => x.main.includes("請先登入"))).open);
  check(G, "無 pageerror", errors.length === 0, errors);
  await ctx.close();
  const b = await setup("https://forum.gamer.com.tw/__rv_bc_nologin");
  await sleep(1500);
  check("forum-bc", "未登入（無 TOP-btn）不掛、無 log/錯誤", (await b.page.locator("[data-gq-entry]").count()) === 0 && b.errors.length === 0 && !b.logs.some((l) => l.includes("gamer-question")), { logs: b.logs, errors: b.errors });
  await b.ctx.close();
});

// ---------- 實站（未登入、只 GET） ----------
async function liveVisible(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("[data-gq-entry]")].map((a, i) => {
      const r = a.getBoundingClientRect();
      const cx = r.x + r.width / 2;
      const cy = r.y + r.height / 2;
      const top = r.width > 0 && cx >= 0 && cx < innerWidth && cy >= 0 && cy < innerHeight ? document.elementFromPoint(cx, cy) : null;
      const where = a.closest(".main-sidebar__left") ? "left" : a.closest(".main-sidebar__brief") ? "brief" : a.closest("aside")?.className.includes("compact") ? "aside-compact" : a.closest("aside") ? "aside" : "?";
      return {
        i,
        where,
        rect: [r.x, r.y, r.width, r.height].map(Math.round),
        visible: r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth && getComputedStyle(a).visibility !== "hidden",
        hit: top ? (a.contains(top) ? "self" : `${top.tagName}.${String(top.className).slice(0, 60)}`) : null,
        cursor: getComputedStyle(a).cursor,
      };
    }),
  );
}

// 主站首次造訪會出現 driver.js 導覽遮罩（網站行為），會攔截點擊與 Tab；關閉後再測
async function dismissDriver(page) {
  let was = false;
  for (let i = 0; i < 6; i++) {
    const active = await page.evaluate(() => document.body.classList.contains("driver-active")).catch(() => false);
    if (!active) break;
    was = true;
    await page.locator(".driver-popover-close-btn").click({ timeout: 2000 }).catch(() => page.keyboard.press("Escape"));
    await sleep(500);
  }
  return was;
}

scenario("live", async () => {
  if (!LIVE) return;
  const G = "live";
  for (const [site, url] of [["www", "https://www.gamer.com.tw/"], ["forum-home", "https://forum.gamer.com.tw/"]]) {
    for (const width of [1920, 1440, 1024]) {
      const { ctx, page, errors, logs } = await setup(url, { width, height: 900, live: true });
      await page.waitForSelector("[data-gq-entry]", { timeout: 15000 }).catch(() => {});
      await sleep(1500);
      const driver = await dismissDriver(page);
      if (driver) obs(G, `${site} ${width}：已關閉網站 driver.js 導覽遮罩`, true);
      const vis = await liveVisible(page);
      const visible = vis.filter((v) => v.visible);
      check(G, `${site} ${width}：至少 1 個可見入口`, visible.length >= 1, vis);
      const env = await page.evaluate(() => ({
        topBtn: document.querySelectorAll("p.TOP-btn").length,
        asideAni: document.querySelectorAll('aside a[href="https://ani.gamer.com.tw"]').length,
        mainSidebar: document.querySelectorAll(".main-sidebar__left, .main-sidebar__brief").length,
      }));
      obs(G, `${site} ${width}：頁型特徵`, env);
      for (const v of visible) {
        let how = "mouse";
        try {
          await page.locator("[data-gq-entry]").nth(v.i).click({ timeout: 4000 });
        } catch (e) {
          how = `mouse 失敗：${String(e).split("\n").find((l) => /intercepts|not stable|outside|visible/.test(l)) || String(e).slice(0, 120)}`;
          await page.evaluate((i) => document.querySelectorAll("[data-gq-entry]")[i].click(), v.i);
        }
        const s = await waitFor(page, (x) => x.main.includes("請先登入"), 15000);
        check(G, `${site} ${width} ${v.where}：點擊開 dialog 顯示「請先登入」`, s.open && s.main.includes("請先登入"), { how, hit: v.hit, main: s.main.slice(0, 30) });
        if (how !== "mouse") obs(G, `${site} ${width} ${v.where}：真實滑鼠點擊失敗`, { how, hit: v.hit });
        await page.keyboard.press("Escape");
        await waitFor(page, (x) => !x.open);
      }
      const own = errors.filter((e) => /gq|gamer-question|__rv/.test(e));
      const p = await snapshot(page);
      check(G, `${site} ${width}：POST 0 次、無本腳本錯誤、console 無回應內容`, p.posts === 0 && own.length === 0 && !logs.some((l) => /nologin|"msg"/.test(l)), { gets: p.gets, own });
      if (site === "forum-home" && width === 1440) {
        // 觀察：切換側欄展開/收合時 React 是否替換 aside（影響補回額度）
        await page.evaluate(() => document.querySelectorAll("aside").forEach((a, i) => a.setAttribute("data-rv-mark", String(i))));
        const toggles = await page.evaluate(() =>
          [...document.querySelectorAll("button")]
            .filter((b) => {
              const r = b.getBoundingClientRect();
              return r.width > 0 && r.x < 80 && r.y < 80;
            })
            .map((b) => ({ label: b.getAttribute("aria-label"), cls: String(b.className).slice(0, 50) })),
        );
        obs(G, "forum-home 1440 左上按鈕", toggles);
        const hist = [];
        for (let i = 0; i < 6; i++) {
          const ok = await page
            .evaluate(() => {
              const b = [...document.querySelectorAll("button")].find((x) => {
                const r = x.getBoundingClientRect();
                return r.width > 0 && r.x < 80 && r.y < 80;
              });
              b?.click();
              return !!b;
            })
            .catch(() => false);
          await sleep(1300);
          hist.push({
            ok,
            entries: await page.locator("[data-gq-entry]").count(),
            asides: await page.evaluate(() => [...document.querySelectorAll("aside")].map((a) => a.getAttribute("data-rv-mark") ?? "NEW")),
            visible: (await liveVisible(page)).filter((v) => v.visible).map((v) => v.where),
          });
        }
        obs(G, "forum-home 1440 連續切換側欄 6 次（aside 是否被替換、入口數）", hist);
        obs(G, "forum-home 1440 切換後 debug 訊息", logs.filter((l) => l.includes("gamer-question")));
      }
      await ctx.close();
    }
  }
  // 390：抽屜內入口 + mock 題目，檢查 Base UI 焦點限制
  for (const [site, url] of [["www", "https://www.gamer.com.tw/"], ["forum-home", "https://forum.gamer.com.tw/"]]) {
    const { ctx, page, errors } = await setup(url, { width: 390, height: 844, queue: { GET: [Q()], POST: [json({ gift: "mock" })] } });
    await page.waitForSelector("[data-gq-entry]", { state: "attached", timeout: 15000 }).catch(() => {});
    await sleep(1500);
    const driver = await dismissDriver(page);
    obs(G, `${site} 390：driver.js 導覽遮罩是否出現並已關閉`, driver);
    const opener = await page.evaluate(() => {
      const c = [...document.querySelectorAll("a,button")].filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.x < 70 && r.y < 70 && r.y >= 0;
      });
      const b = c[0];
      b?.click();
      return b ? `${b.tagName}.${String(b.className).slice(0, 40)}` : null;
    });
    await sleep(1200);
    const vis = (await liveVisible(page)).filter((v) => v.visible);
    check(G, `${site} 390：開抽屜後入口可見`, vis.length >= 1, { opener, vis });
    if (vis.length) {
      await page.locator("[data-gq-entry]").nth(vis[0].i).click({ timeout: 4000 }).catch(() => page.evaluate((i) => document.querySelectorAll("[data-gq-entry]")[i].click(), vis[0].i));
      await waitFor(page, (x) => x.main.includes("審查題目"), 8000);
      const seq = [];
      for (let i = 0; i < 4; i++) {
        await page.keyboard.press("Tab");
        await sleep(100);
        seq.push((await snapshot(page)).active);
      }
      check(G, `${site} 390：dialog 內 Tab 焦點留在 dialog（未被抽屜 focus trap 搶走）`, seq.every((x) => x.startsWith("shadow:")), seq);
      await page.locator("button.opt").first().click({ timeout: 5000 }).catch(async (e) => {
        obs(G, `${site} 390：選項真實點擊失敗，改用 element.click()`, String(e).split("\n").slice(-2).join(" ").slice(0, 200));
        await page.evaluate(() => document.querySelector("[data-gq-host]").shadowRoot.querySelector("button.opt").click());
      });
      const s = await waitFor(page, (x) => x.countdown !== null, 5000);
      check(G, `${site} 390：mock 送答（不轉發）顯示結果`, s.main.includes("mock") && s.posts === 1, s.main);
      await page.screenshot({ path: path.join(HERE, `review-live-${site}-390-result.png`) }).catch(() => {});
    }
    check(G, `${site} 390：無本腳本錯誤`, !errors.some((e) => /gq|__rv/.test(e)), errors.slice(0, 3));
    await ctx.close();
  }
  // B/C 未登入
  for (const url of ["https://forum.gamer.com.tw/B.php?bsn=60030", "https://forum.gamer.com.tw/C.php?bsn=60030&snA=518915"]) {
    const { ctx, page, errors, logs } = await setup(url, { width: 1440, live: true });
    await sleep(4000);
    const n = await page.locator("[data-gq-entry]").count();
    const env = await page.evaluate(() => ({ topBtn: document.querySelectorAll("p.TOP-btn").length, asideAni: document.querySelectorAll('aside a[href="https://ani.gamer.com.tw"]').length }));
    check(G, `B/C 未登入 ${url}：不掛、無錯誤迴圈`, n === 0 && !logs.some((l) => l.includes("gamer-question")) && !errors.some((e) => /gq|__rv/.test(e)), { n, env });
    await page.evaluate(() => window.__rv.menu[0].fn());
    const s = await waitFor(page, (x) => x.main.includes("請先登入"), 15000);
    check(G, "B/C 未登入：選單開啟顯示「請先登入」、POST 0", s.open && s.posts === 0, s.main.slice(0, 20));
    await ctx.close();
  }
});

// ---------- 執行 ----------
staticChecks();
// 環境註記：此 headless Chromium 中，第一個以 setup() 開的 page 其 requestAnimationFrame 不會觸發
// （與腳本無關；zz-raf-probe 交換頁面順序後仍是「第一個」逾時）。先暖機一次避免誤判。
{
  const w = await setup("https://www.gamer.com.tw/__rv_main");
  const t0 = Date.now();
  let ok = false;
  while (!ok && Date.now() - t0 < 20000) {
    ok = await w.page.evaluate(() => new Promise((res) => { requestAnimationFrame(() => res(true)); setTimeout(() => res(false), 500); }));
  }
  obs("env", "暖機：rAF 開始觸發所需時間（ms）", { ok, ms: Date.now() - t0 });
  await w.ctx.close();
}
for (const { tag, fn } of scenarios) {
  if (ONLY && !tag.startsWith(ONLY)) continue;
  try {
    await fn();
  } catch (e) {
    check(tag, "情境未拋例外", false, String(e?.stack || e).slice(0, 400));
  }
}
await browser.close();
check("safety", "送答 URL 網路層嘗試 0 次（route 攔截計數）", ansNetworkAttempts === 0, ansNetworkAttempts);
obs("safety", "實站代發 GET 次數（未登入、不帶 cookie）", liveGetCount);
const fail = results.filter((r) => r.pass === false).length;
const pass = results.filter((r) => r.pass === true).length;
console.log(`\n${pass}/${pass + fail} passed; failed=${fail}; observations=${results.filter((r) => r.observation).length}`);
fs.writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), live: LIVE, pass, fail, results }, null, 2));
