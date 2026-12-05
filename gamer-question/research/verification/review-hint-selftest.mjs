// T327 審查者獨立自測：「查閱建議答案」（SPEC r4 §4.8、§6）＋ gmJson→gmRequest 重構回歸。
// 不沿用實作者 hint-selftest.mjs；自寫 GM stub（逐次記錄 details，含 anonymous／nocache／timeout／headers）。
// 安全：
//   - 送答 URL 永不轉發：stub 對 animeAnsQuestion 只回 mock；另以 ctx.route 攔截網路層並計數（必須 0）。
//   - 實站只由 Node 代發「固定列表 URL」與「固定前綴 + 純數字 sn」的 GET，不帶 cookie（Node fetch 無 cookie jar）。
//   - 不代發取題 GET（取題一律 mock）。
// 用法：node review-hint-selftest.mjs [--no-live]
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.resolve(HERE, "../../gamer-question.user.js");
const SCRIPT = fs.readFileSync(SCRIPT_PATH, "utf8");
const OUT = path.join(HERE, "review-hint-selftest-result.json");
const LIVE = !process.argv.includes("--no-live");
const ONLY = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7);
const GET_URL = "https://ani.gamer.com.tw/ajax/animeGetQuestion.php";
const ANS_URL = "https://ani.gamer.com.tw/ajax/animeAnsQuestion.php";
const LIST_URL = "https://api.gamer.com.tw/home/v2/creation_list.php?owner=blackxblue&page=1&row=10";
const ART = "https://home.gamer.com.tw/artwork.php?sn=";
const FAKE = "RVHINTFAKETOKEN_9c3e";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
let ansNet = 0;
const liveCount = { list: 0, article: 0, refused: 0 };
function check(group, name, pass, detail) {
  results.push({ group, name, pass: !!pass, detail: detail ?? null });
  console.log(`${pass ? "PASS" : "FAIL"} [${group}] ${name}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ""}`);
}
function obs(group, name, detail) {
  results.push({ group, name, pass: null, observation: true, detail });
  console.log(`OBS  [${group}] ${name} — ${JSON.stringify(detail)}`);
}
const md = (d, tz = "Asia/Taipei") => {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "2-digit", day: "2-digit" }).formatToParts(d);
  return `${p.find((x) => x.type === "month").value}/${p.find((x) => x.type === "day").value}`;
};
const TODAY = md(new Date());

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
  const all = (k) => tags.filter((t) => t[0] === k).map((t) => t[1]);
  check(G, "@version 2.1.0", JSON.stringify(all("version")) === '["2.1.0"]', all("version"));
  check(G, "@connect 恰為三個", JSON.stringify(all("connect").sort()) === JSON.stringify(["ani.gamer.com.tw", "api.gamer.com.tw", "home.gamer.com.tw"]), all("connect"));
  check(G, "@grant 只有兩個", JSON.stringify(all("grant").sort()) === JSON.stringify(["GM_registerMenuCommand", "GM_xmlhttpRequest"]), all("grant"));
  check(G, "@updateHistory 有 2.1.0 且保留舊紀錄", all("updateHistory").some((v) => v.startsWith("2.1.0")) && all("updateHistory").some((v) => v.startsWith("2.0.0")));
  check(G, "無 @updateURL／@downloadURL", !all("updateURL").length && !all("downloadURL").length);
  const code = SCRIPT.slice(SCRIPT.indexOf("// ==/UserScript=="));
  check(G, "無 innerHTML／outerHTML 寫入／insertAdjacentHTML／document.write", !/innerHTML|outerHTML\s*=|insertAdjacentHTML|document\.write/.test(code));
  const cons = code.match(/console\.[a-z]+\(.*$/gm) || [];
  check(G, "console 只有既有的論壇補回上限 debug（不含回應內容）", cons.length === 1 && cons[0].startsWith('console.debug("[gamer-question] 論壇首頁入口補回次數已達上限'), cons);
  check(G, "無 eval／new Function", !/\beval\(|new Function/.test(code));
  check(G, "DOMParser 只在 parseArticle 呼叫一次", (code.match(/new DOMParser\(\)/g) || []).length === 1);
  check(G, "來源網址為固定常數", code.includes(`"${LIST_URL}"`) && code.includes(`"${ART}"`));
  check(G, "artwork 網址只以 HINT_ARTICLE_PREFIX + sn 組成", [...code.matchAll(/HINT_ARTICLE_PREFIX/g)].length === 3);
  const hintRegion = code.slice(code.indexOf("function renderHint"), code.indexOf("function clearCountdown"));
  check(G, "建議區程式碼不呼叫 focus()／submitAnswer", !/\.focus\(|submitAnswer\(/.test(hintRegion));
  check(G, "建議區程式碼不碰 token／state.phase 賦值", !/\btoken\b|state\.phase\s*=[^=]/.test(hintRegion));
  check(G, "gmText 帶 anonymous: true", /function gmText[\s\S]{0,200}anonymous: true/.test(code));
  check(G, "列表請求帶 anonymous: true", /gmJson\("GET", HINT_LIST_URL, null, \{ anonymous: true/.test(code));
  check(G, "POST 仍無 abort（submitAnswer 不保存 handle）", /gmJson\("POST", ANS_URL, body\)\.promise\.then/.test(code));
}

// ---------- fixture ----------
const aniLi = (t) =>
  `<li class="sidenav-section__item"><a class="sidenav-section__link" href="https://ani.gamer.com.tw"><div class="sidenav__icon service__icon icon-ani"></div><p class="sidenav-section__title">${t}</p></a></li>`;
const MAIN = `<!doctype html><html><head><title>hv-main</title></head><body><a id="first" href="#x">first</a><div class="main-sidebar__left"><ul class="sidenav-section__row">${aniLi("動畫瘋")}</ul></div><div style="height:2000px"></div></body></html>`;
const MAIN_URL = "https://www.gamer.com.tw/__hv_main";

// ---------- GM stub ----------
// routes：[{ prefix, resp?, manual?, live?, once? }]；沒有符合的 route 時一律 pending（manual）
const STUB = `(() => {
  if (window.top !== window) return;
  const hv = window.__hv = { calls: [], pending: {}, routes: [], menu: [] };
  hv.deliver = (id, r) => {
    const d = hv.pending[id];
    if (!d || hv.calls[id].settledByTest) return false;
    hv.calls[id].delivered = (hv.calls[id].delivered || 0) + 1;
    if (r.event) d["on" + r.event] && d["on" + r.event]({});
    else d.onload && d.onload({ status: r.status ?? 200, responseText: r.text ?? JSON.stringify(r.json) });
    return true;
  };
  window.GM_registerMenuCommand = (name, fn) => { hv.menu.push({ name, fn }); return hv.menu.length; };
  window.GM_xmlhttpRequest = (d) => {
    const id = hv.calls.length;
    const keys = Object.keys(d).sort();
    hv.calls.push({ id, method: d.method, url: d.url, data: d.data ?? null, timeout: d.timeout ?? null, nocache: d.nocache ?? null,
      anonymous: d.anonymous ?? null, headers: d.headers ?? null, keys, aborted: false, t: performance.now() });
    hv.pending[id] = d;
    const i = hv.routes.findIndex((r) => d.url.startsWith(r.prefix) && (!r.method || r.method === d.method));
    const route = i >= 0 ? hv.routes[i] : null;
    if (route?.once) hv.routes.splice(i, 1);
    if (route && route.live) window.__hvLive(d.url).then((r) => hv.deliver(id, r));
    else if (route && !route.manual) setTimeout(() => hv.deliver(id, typeof route.resp === "function" ? route.resp(d) : route.resp), route.delay ?? 0);
    return { abort() { hv.calls[id].aborted = true; d.onabort && d.onabort({}); } };
  };
  const run = () => {
${SCRIPT}
    window.__hvReady = true;
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(run, 0));
  else setTimeout(run, 0);
})();`;

const browser = await chromium.launch({
  headless: true,
  executablePath: "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome",
});

async function setup({ timezoneId = "Asia/Taipei", fixedTime = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "zh-TW", timezoneId });
  await ctx.route("**/animeAnsQuestion.php*", (r) => {
    ansNet += 1;
    return r.abort();
  });
  // 任何真實網路請求打到來源站都算違規（stub 之外不應有），一律攔下計數
  let srcNet = 0;
  await ctx.route(/https:\/\/(api|home)\.gamer\.com\.tw\//, (r) => {
    srcNet += 1;
    return r.abort();
  });
  let imgProbe = 0;
  await ctx.route("**/__hv_pwn_img*", (r) => {
    imgProbe += 1;
    return r.abort();
  });
  await ctx.route((u) => u.href.split("?")[0] === MAIN_URL, (r) => r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: MAIN }));
  await ctx.exposeFunction("__hvLive", async (u) => {
    // 白名單：只代發固定列表 URL 與固定前綴 + 純數字
    const ok = u === LIST_URL || (u.startsWith(ART) && /^\d{1,12}$/.test(u.slice(ART.length)));
    if (!ok) {
      liveCount.refused += 1;
      return { event: "error" };
    }
    if (u === LIST_URL) liveCount.list += 1;
    else liveCount.article += 1;
    try {
      const res = await fetch(u, { headers: { "user-agent": "Mozilla/5.0 (T327 review; no-login)" }, redirect: "follow" });
      return { status: res.status, text: await res.text() };
    } catch {
      return { event: "error" };
    }
  });
  await ctx.addInitScript(STUB);
  const page = await ctx.newPage();
  if (fixedTime) await page.clock.setFixedTime(fixedTime);
  const errors = [];
  const logs = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => logs.push(m.text()));
  await page.goto(MAIN_URL, { waitUntil: "load" });
  await page.waitForFunction(() => window.__hvReady === true, null, { timeout: 20000 });
  return { ctx, page, errors, logs, srcNet: () => srcNet, imgProbe: () => imgProbe };
}

const calls = (page) => page.evaluate(() => window.__hv.calls.map(({ t, ...c }) => c));
const routes = (page, list) =>
  page.evaluate((l) => {
    window.__hv.routes = l;
  }, list);
const deliver = (page, id, r) => page.evaluate(([i, x]) => window.__hv.deliver(i, x), [id, r]);
const snap = (page) =>
  page.evaluate(() => {
    const host = document.querySelector("[data-gq-host]");
    const r = host?.shadowRoot;
    const d = r?.querySelector("dialog");
    const ae = r?.activeElement;
    const btn = r?.querySelector("[data-gq-hint-btn]");
    return {
      open: !!d?.open,
      main: r?.querySelector("main")?.textContent ?? "",
      hint: r?.querySelector("[data-gq-hint]")?.textContent ?? null,
      hintBtn: btn ? btn.textContent : null,
      hintBusy: btn?.getAttribute("aria-busy") ?? null,
      link: r?.querySelector("[data-gq-hint] a") ? { href: r.querySelector("[data-gq-hint] a").getAttribute("href"), target: r.querySelector("[data-gq-hint] a").target, rel: r.querySelector("[data-gq-hint] a").rel } : null,
      tagged: [...(r?.querySelectorAll("button.opt") ?? [])].map((b, i) => (b.classList.contains("hinted") ? i : -1)).filter((i) => i >= 0),
      tagCount: r?.querySelectorAll("button.opt .tag").length ?? 0,
      optLabels: [...(r?.querySelectorAll("button.opt") ?? [])].map((b) => b.getAttribute("aria-label")),
      optDisabled: [...(r?.querySelectorAll("button.opt") ?? [])].map((b) => b.disabled),
      active: document.activeElement === host ? `${ae?.tagName}.${ae?.className}${ae?.hasAttribute?.("data-gq-hint-btn") ? "[hint]" : ""}` : document.activeElement?.tagName,
      posts: window.__hv.calls.filter((c) => c.method === "POST").length,
    };
  });
const waitFor = async (page, pred, ms = 4000) => {
  const t0 = Date.now();
  let s;
  while (Date.now() - t0 < ms) {
    s = await snap(page);
    if (pred(s)) return s;
    await sleep(40);
  }
  return s;
};
const openMenu = (page) => page.evaluate(() => window.__hv.menu[0].fn());
const clickHint = (page) => page.evaluate(() => document.querySelector("[data-gq-host]").shadowRoot.querySelector("[data-gq-hint-btn]").click());
const clickOpt = (page, i) => page.evaluate((k) => document.querySelector("[data-gq-host]").shadowRoot.querySelectorAll("button.opt")[k]?.click(), i);
// dialog 的 close 事件是非同步 task；等它跑完（onDialogClosed）再繼續，避免測試自己製造的 race
const closeDialog = async (page) => {
  await page.evaluate(() => document.querySelector("[data-gq-host]").shadowRoot.querySelector("dialog").close());
  await sleep(80);
};
const srcCalls = async (page) => (await calls(page)).filter((c) => c.url.startsWith("https://api.gamer.com.tw/") || c.url.startsWith("https://home.gamer.com.tw/"));

const QJ = (q, opts) => ({ json: { game: "審查作品", question: q, a1: opts[0], a2: opts[1], a3: opts[2], a4: opts[3], token: FAKE, userid: "rv" } });
const listJ = (items) => ({ json: { data: { list: items.map(([csn, title]) => ({ csn, title, userid: "blackxblue" })) } } });
const artHtml = (body) =>
  `<!doctype html><html><head><title>a</title></head><body><div id="article"><div id="article_content" class="text-paragraph">${body}</div></div></body></html>`;
const artStd = (q, opts, ans) =>
  artHtml(`<div>[${TODAY} 動漫通]</div><div>關聯：X</div><div>問題：${q}</div>${opts.map((o, i) => `<div>${i + 1}.${o}</div>`).join("")}<div><br></div><div>A:${ans}</div>`);

const STD_Q = "審查題目，誰是主角?";
const STD_O = ["甲", "乙", "丙", "丁"];

// 開 dialog → 送題 → 停在 question
async function toQuestion(page, q = STD_Q, opts = STD_O) {
  await routes(page, [{ prefix: GET_URL, resp: QJ(q, opts), once: true }]);
  await openMenu(page);
  return waitFor(page, (s) => s.hintBtn != null);
}

// ---------- 測試 ----------
async function testZeroAndRegression() {
  const G = "zero/regression";
  const { ctx, page, errors, srcNet } = await setup();
  const s = await toQuestion(page);
  await sleep(1200);
  const c = await calls(page);
  check(G, "未按按鈕：來源請求 0 次（api／home）", (await srcCalls(page)).length === 0 && srcNet() === 0, c.map((x) => x.url));
  check(G, "按鈕文字「查閱建議答案」、建議區為空", s.hintBtn === "查閱建議答案" && s.hint === "", s);
  const get = c.find((x) => x.url === GET_URL);
  check(G, "取題 GET：nocache、timeout 10000、不帶 anonymous、無 data/headers", get && get.method === "GET" && get.nocache === true && get.timeout === 10000 && get.anonymous == null && get.data == null && get.headers == null, get);
  check(G, "取題 GET details 欄位與 2.0.0 相同（無多餘 key）", JSON.stringify(get.keys) === JSON.stringify(["method", "nocache", "onabort", "onerror", "onload", "ontimeout", "timeout", "url"]), get.keys);
  // 送答
  await clickOpt(page, 1);
  await clickOpt(page, 1);
  await sleep(100);
  let c2 = await calls(page);
  const post = c2.find((x) => x.method === "POST");
  check(G, "送答 POST：恰 1 次、data/headers/timeout 正確、不帶 anonymous/nocache", c2.filter((x) => x.method === "POST").length === 1 && post.url === ANS_URL && post.data === `token=${FAKE}&ans=2` && post.headers?.["Content-Type"]?.startsWith("application/x-www-form-urlencoded") && post.timeout === 10000 && post.anonymous == null && post.nocache == null, post);
  check(G, "送答 POST details 欄位與 2.0.0 相同", JSON.stringify(post.keys) === JSON.stringify(["data", "headers", "method", "onabort", "onerror", "onload", "ontimeout", "timeout", "url"]), post.keys);
  // 送答中關閉 → POST 不 abort，timeout 晚到 → toast 結果不明
  await closeDialog(page);
  await sleep(100);
  c2 = await calls(page);
  check(G, "送答中關閉：POST 未被 abort", c2.find((x) => x.method === "POST").aborted === false);
  await deliver(page, post.id, { event: "timeout" });
  await sleep(150);
  const toast = await page.evaluate(() => document.querySelector("[data-gq-host]").shadowRoot.querySelector(".toast")?.textContent ?? "");
  check(G, "POST timeout（關閉後）→ toast「送答結果不明…」", toast.includes("送答結果不明"), toast);
  check(G, "回歸：無頁面錯誤", errors.length === 0, errors);
  await ctx.close();

  // GET timeout／http／parse 與 POST http／parse
  const b = await setup();
  await routes(b.page, [{ prefix: GET_URL, resp: { event: "timeout" }, once: true }]);
  await openMenu(b.page);
  let s3 = await waitFor(b.page, (x) => x.main.includes("逾時"));
  check(G, "取題 timeout → 連線逾時、無建議按鈕", s3.main.includes("連線逾時") && s3.hintBtn == null, s3.main);
  await closeDialog(b.page);
  await routes(b.page, [{ prefix: GET_URL, resp: { status: 200, text: "<html>" }, once: true }]);
  await openMenu(b.page);
  s3 = await waitFor(b.page, (x) => x.main.includes("格式"));
  check(G, "取題非 JSON → 伺服器回應格式異常", s3.main.includes("伺服器回應格式異常"), s3.main);
  await closeDialog(b.page);
  await routes(b.page, [
    { prefix: GET_URL, resp: QJ(STD_Q, STD_O), once: true },
    { prefix: ANS_URL, resp: { status: 502, text: "x" }, once: true },
  ]);
  await openMenu(b.page);
  await waitFor(b.page, (x) => x.hintBtn != null);
  await clickOpt(b.page, 0);
  s3 = await waitFor(b.page, (x) => x.main.includes("送答結果不明"));
  check(G, "POST 非 2xx → 送答結果不明、結果畫面無建議按鈕", s3.main.includes("送答結果不明") && s3.hintBtn == null, s3.main);
  await closeDialog(b.page);
  await routes(b.page, [
    { prefix: GET_URL, resp: QJ(STD_Q, STD_O), once: true },
    { prefix: ANS_URL, resp: { json: { ok: 1, gift: "禮物RV" } }, once: true },
  ]);
  await openMenu(b.page);
  await waitFor(b.page, (x) => x.hintBtn != null);
  await clickOpt(b.page, 0);
  s3 = await waitFor(b.page, (x) => x.main.includes("禮物RV"));
  check(G, "POST 成功 → 顯示 gift", s3.main.includes("禮物RV"), s3.main);
  check(G, "回歸 b：無頁面錯誤", b.errors.length === 0, b.errors);
  await b.ctx.close();
}

async function testSuccessAndSafety() {
  const G = "match";
  const { ctx, page, errors, logs, srcNet, imgProbe } = await setup();
  // 題目選項順序與文章不同；文章答案 2（乙）→ 目前題目中 乙 在 index 3（D）
  const opts = ["丁", "甲", "丙", "乙"];
  await toQuestion(page, "審查題目，誰是主角？", opts); // 全形問號
  await routes(page, [
    { prefix: LIST_URL, resp: listJ([["900001", "[動畫瘋]01/01 動漫通"], ["900002", `[動畫瘋]${TODAY} 動漫通`]]) },
    { prefix: `${ART}900002`, resp: { status: 200, text: artStd(STD_Q, STD_O, 2) } },
    { prefix: `${ART}900001`, resp: { status: 200, text: artStd("別題", STD_O, 1) } },
  ]);
  // 從鍵盤聚焦按鈕後按 Enter
  await page.evaluate(() => document.querySelector("[data-gq-host]").shadowRoot.querySelector("[data-gq-hint-btn]").focus());
  await page.keyboard.press("Enter");
  const s = await waitFor(page, (x) => x.hintBtn === "重新查閱建議答案");
  check(G, "選項順序不同仍依文字對應（乙→D）", s.hint.startsWith(`建議答案：D. 乙（來源：X洨妹 ${TODAY}）`), s.hint);
  check(G, "只有 D 被標示、恰 1 個「建議」tag、aria-label 加註", JSON.stringify(s.tagged) === "[3]" && s.tagCount === 1 && s.optLabels[3].includes("建議答案") && !s.optLabels[0].includes("建議"), s);
  check(G, "連結 = 固定前綴 + 今天 sn、_blank、noopener noreferrer", s.link?.href === `${ART}900002` && s.link.target === "_blank" && /noopener/.test(s.link.rel) && /noreferrer/.test(s.link.rel), s.link);
  check(G, "焦點仍在建議按鈕（未移到選項）", s.active.endsWith("[hint]"), s.active);
  check(G, "送答 0 次、選項未停用", s.posts === 0 && s.optDisabled.every((d) => !d), s);
  const sc = await srcCalls(page);
  check(G, "今天文章優先：只抓 列表 + 今天文章（不抓 01/01）", JSON.stringify(sc.map((x) => x.url)) === JSON.stringify([LIST_URL, `${ART}900002`]), sc.map((x) => x.url));
  check(G, "列表與文章都 anonymous:true、GET、timeout 10000；列表 nocache", sc.every((x) => x.anonymous === true && x.method === "GET" && x.timeout === 10000 && x.data == null) && sc[0].nocache === true, sc.map(({ url, anonymous, nocache, timeout }) => ({ url, anonymous, nocache, timeout })));
  check(G, "按鈕改為「重新查閱建議答案」、aria-busy=false", s.hintBtn === "重新查閱建議答案" && s.hintBusy === "false", s.hintBtn);
  // 快取：再按一次 → 列表重抓、文章不重抓
  await clickHint(page);
  await waitFor(page, (x) => x.hintBtn === "重新查閱建議答案" && x.hint.startsWith("建議答案："));
  const sc2 = await srcCalls(page);
  check(G, "快取：第二次查詢不重抓文章（只多一次列表）", sc2.length === 3 && sc2[2].url === LIST_URL, sc2.map((x) => x.url));
  // 最後送答仍需手動
  await clickOpt(page, 3);
  await sleep(100);
  const posts = (await calls(page)).filter((c) => c.method === "POST");
  check(G, "使用者點選後才送 1 次（ans=4）", posts.length === 1 && posts[0].data.endsWith("ans=4"), posts.map((p) => p.data));
  check(G, "token 未出現在 console", !logs.some((l) => l.includes(FAKE)));
  check(G, "真實網路對來源站 0 次（全走 stub）", srcNet() === 0 && imgProbe() === 0);
  check(G, "無頁面錯誤", errors.length === 0, errors);
  await ctx.close();
}

async function testOrderingLimitCsn() {
  const G = "order/limit/csn";
  const { ctx, page, errors } = await setup();
  await toQuestion(page);
  // 12 項：含非法 csn、非動漫通標題、全形括號標題、數字型 csn；全部比對失敗
  const items = [
    ["../../evil", `[動畫瘋]${TODAY} 動漫通`],
    ["123abc", `[動畫瘋]${TODAY} 動漫通`],
    ["javascript:alert(1)", "[動畫瘋]12/31 動漫通"],
    [800001, "[動畫瘋]11/30 動漫通"],
    ["800002", "隨便的日誌"],
    ["800003", "［動畫瘋］11/29 動漫通"],
    ["800004", "[動畫瘋]11/28 動漫通 (修正)"],
    ["800005", "[動畫瘋]11/27 動漫通"],
    ["800006", "[動畫瘋]11/26 動漫通"],
    ["800007", "[動畫瘋]11/25 動漫通"],
    ["800008", "[動畫瘋]11/24 動漫通"],
    ["800009", "[動畫瘋]11/23 動漫通"],
  ];
  await routes(page, [
    { prefix: LIST_URL, resp: listJ(items) },
    { prefix: ART, resp: { status: 200, text: artStd("完全不同的題目", STD_O, 1) } },
  ]);
  await clickHint(page);
  const s = await waitFor(page, (x) => x.hintBtn === "重新查閱建議答案", 6000);
  const arts = (await srcCalls(page)).filter((c) => c.url.startsWith(ART)).map((c) => c.url.slice(ART.length));
  check(G, "非數字 csn 一律不請求", arts.every((sn) => /^\d+$/.test(sn)), arts);
  check(G, "只看列表前 10 項（800009 等第 11、12 項不抓）", !arts.includes("800008") && !arts.includes("800009"), arts);
  check(G, "非動漫通標題不抓（800002）", !arts.includes("800002"), arts);
  obs(G, "全形括號標題 800003 經 NFKC 後接受；標題帶後綴 800004 被排除", { "800003": arts.includes("800003"), "800004": arts.includes("800004") });
  check(G, "數字型 csn（800001）可接受", arts.includes("800001"), arts);
  check(G, "全部比對失敗 → 找不到相符題目", s.hint === "找不到相符題目", s.hint);
  check(G, "每篇最多抓一次", new Set(arts).size === arts.length, arts);
  await closeDialog(page);

  // 順序：今天不符 → 依列表順序往下，第三篇命中即停
  await toQuestion(page, "順序題", STD_O);
  await routes(page, [
    { prefix: LIST_URL, resp: listJ([["700001", "[動畫瘋]11/01 動漫通"], ["700002", "[動畫瘋]11/02 動漫通"], ["700003", `[動畫瘋]${TODAY} 動漫通`], ["700004", "[動畫瘋]11/03 動漫通"], ["700005", "[動畫瘋]11/04 動漫通"]]) },
    { prefix: `${ART}700002`, resp: { status: 200, text: artStd("順序題", STD_O, 3) } },
    { prefix: ART, resp: { status: 200, text: artStd("別題", STD_O, 1) } },
  ]);
  const before = (await srcCalls(page)).length;
  await clickHint(page);
  const s2 = await waitFor(page, (x) => x.hintBtn === "重新查閱建議答案");
  const seq = (await srcCalls(page)).slice(before).map((c) => c.url.replace(ART, "art:"));
  check(G, "順序：今天(700003) → 700001 → 700002 命中即停", JSON.stringify(seq) === JSON.stringify([LIST_URL, "art:700003", "art:700001", "art:700002"]), seq);
  check(G, "命中舊文章時日期顯示舊日期 11/02", s2.hint.startsWith("建議答案：C. 丙（來源：X洨妹 11/02）"), s2.hint);
  check(G, "無頁面錯誤", errors.length === 0, errors);
  await ctx.close();

  // 時區：瀏覽器 UTC、實際 Taipei 已跨日
  const z = await setup({ timezoneId: "UTC", fixedTime: new Date("2026-12-05T16:30:00Z") });
  await toQuestion(z.page, "時區題", STD_O);
  await routes(z.page, [
    { prefix: LIST_URL, resp: listJ([["600005", "[動畫瘋]12/05 動漫通"], ["600006", "[動畫瘋]12/06 動漫通"]]) },
    { prefix: ART, resp: { status: 200, text: artStd("別題", STD_O, 1) } },
  ]);
  await clickHint(z.page);
  await waitFor(z.page, (x) => x.hintBtn === "重新查閱建議答案");
  const zs = (await srcCalls(z.page)).filter((c) => c.url.startsWith(ART)).map((c) => c.url.slice(ART.length));
  check(G, "瀏覽器時區 UTC 12/05 16:30 → 以台灣 12/06 為今天，先抓 600006", zs[0] === "600006", zs);
  await z.ctx.close();
}

async function testParsingAndNormalization() {
  const G = "parse/normalize";
  const { ctx, page, errors } = await setup();
  const cases = [
    {
      name: "全形冒號/點/答案、全形英數與大小寫、空白差異",
      q: "Ｒｅ：ZERO 第3話， 誰 是主角?",
      opts: ["Emilia", "ＲＥＭ", "Ram", "Subaru"],
      body: `<div>問題：re:zero第３話,誰是主角?</div><div>１．Subaru</div><div>２． rem</div><div>3、Ram</div><div>4.Emilia</div><div>Ａ：２</div>`,
      expect: "建議答案：B. ＲＥＭ",
    },
    {
      name: "以 <br> 分行、inline 標籤切斷文字",
      q: "BR題",
      opts: STD_O,
      body: `問題：<b>BR</b>題<br>1.甲<br>2.<span>乙</span><br>3.丙<br>4.丁<br>A: 4`,
      expect: "建議答案：D. 丁",
    },
    {
      name: "script/style/template/noscript 內的假答案被排除",
      q: "排除題",
      opts: STD_O,
      body: `<style>A:1</style><div>問題：排除題</div><div>1.甲</div><div>2.乙</div><div>3.丙</div><div>4.丁</div><script>/*\nA:1\n*/</script><template>A:1</template><noscript>A:1</noscript><div>A:3</div>`,
      expect: "建議答案：C. 丙",
    },
    {
      name: "答案選項文字在目前題目中重複（正規化後）→ 不建議",
      q: "重複題",
      opts: ["甲", "乙", "ｘ", "X"],
      body: `<div>問題：重複題</div><div>1.甲</div><div>2.乙</div><div>3.x</div><div>4.丁</div><div>A:3</div>`,
      expect: "找不到相符題目",
    },
    {
      name: "答案文字不在目前選項中 → 找不到相符題目",
      q: "改選項題",
      opts: STD_O,
      body: `<div>問題：改選項題</div><div>1.甲</div><div>2.乙</div><div>3.丙</div><div>4.戊</div><div>A:4</div>`,
      expect: "找不到相符題目",
    },
    {
      name: "題目只差一字 → 找不到相符題目",
      q: "近似題目甲",
      opts: STD_O,
      body: `<div>問題：近似題目乙</div><div>1.甲</div><div>2.乙</div><div>3.丙</div><div>4.丁</div><div>A:1</div>`,
      expect: "找不到相符題目",
    },
    {
      name: "缺選項 1（稀疏陣列）→ 應視為格式無法解析",
      q: "缺選項題",
      opts: STD_O,
      body: `<div>問題：缺選項題</div><div>2.乙</div><div>3.丙</div><div>4.丁</div><div>A:1</div>`,
      expect: "來源格式無法解析",
      obsOnly: true,
    },
    {
      name: "題目跨兩行（第二行為題目延續）",
      q: "跨行題目上半 下半",
      opts: STD_O,
      body: `<div>問題：跨行題目上半</div><div>下半</div><div>1.甲</div><div>2.乙</div><div>3.丙</div><div>4.丁</div><div>A:1</div>`,
      expect: null,
      obsOnly: true,
    },
  ];
  let n = 0;
  for (const c of cases) {
    n += 1;
    const sn = String(500000 + n);
    await toQuestion(page, c.q, c.opts);
    await routes(page, [
      { prefix: LIST_URL, resp: listJ([[sn, `[動畫瘋]${TODAY} 動漫通`]]) },
      { prefix: `${ART}${sn}`, resp: { status: 200, text: artHtml(c.body) } },
    ]);
    await clickHint(page);
    const s = await waitFor(page, (x) => x.hintBtn === "重新查閱建議答案");
    if (c.obsOnly) obs(G, c.name, { got: s.hint, expectedBySpec: c.expect });
    else check(G, c.name, s.hint.startsWith(c.expect), s.hint);
    await closeDialog(page);
  }
  check(G, "無頁面錯誤", errors.length === 0, errors);
  await ctx.close();
}

async function testXss() {
  const G = "xss";
  const { ctx, page, errors, imgProbe } = await setup();
  const evil = "<img src=/__hv_pwn_img onerror=window.__pwn=1>";
  // 目前題目的選項本身含 HTML 字串（伺服器資料），文章也含惡意節點
  const opts = [evil, "乙", "丙", "丁"];
  await toQuestion(page, "XSS題", opts);
  const body = `<script>window.parent.__pwn=2;window.__pwn=2</script><img src="/__hv_pwn_img2" onerror="window.__pwn=3"><iframe src="javascript:parent.__pwn=4"></iframe><svg onload="window.__pwn=5"></svg><div>問題：XSS題</div><div>1.${evil.replace(/</g, "&lt;")}</div><div>2.乙</div><div>3.丙</div><div>4.丁</div><div>A:1</div><style>body{background:url(/__hv_pwn_img3)}</style>`;
  await routes(page, [
    { prefix: LIST_URL, resp: listJ([["400001", `[動畫瘋]${TODAY} 動漫通`]]) },
    { prefix: `${ART}400001`, resp: { status: 200, text: artHtml(body) } },
  ]);
  const before = await page.evaluate(() => ({ img: document.images.length, ifr: document.querySelectorAll("iframe").length, all: document.getElementsByTagName("*").length }));
  await clickHint(page);
  const s = await waitFor(page, (x) => x.hintBtn === "重新查閱建議答案");
  await sleep(500);
  const after = await page.evaluate(() => ({ img: document.images.length, ifr: document.querySelectorAll("iframe").length, all: document.getElementsByTagName("*").length, pwn: window.__pwn ?? null, shadowImg: document.querySelector("[data-gq-host]").shadowRoot.querySelectorAll("img,iframe,svg script,script").length }));
  check(G, "比對成功且以純文字顯示含 <img …> 的選項", s.hint.startsWith(`建議答案：A. ${evil}`), s.hint);
  check(G, "來源 script/onerror/iframe/svg onload 均未執行（__pwn 未設）", after.pwn === null, after);
  check(G, "來源節點未插入頁面或 shadow root", before.img === after.img && before.ifr === after.ifr && after.shadowImg === 0, { before, after });
  check(G, "DOMParser 文件未載入來源圖片／樣式資源", imgProbe() === 0, imgProbe());
  check(G, "無頁面錯誤", errors.length === 0, errors);
  await ctx.close();
}

async function testErrors() {
  const G = "errors";
  const { ctx, page, errors } = await setup();
  const scen = [
    ["列表 HTTP 500", [{ prefix: LIST_URL, resp: { status: 500, text: "" } }], "查閱建議答案失敗：伺服器回應異常（HTTP 500）"],
    ["列表非 JSON", [{ prefix: LIST_URL, resp: { status: 200, text: "<html>" } }], "來源格式無法解析"],
    ["列表 JSON 結構不符", [{ prefix: LIST_URL, resp: { json: { error: { code: 1 } } } }], "來源格式無法解析"],
    ["列表 timeout", [{ prefix: LIST_URL, resp: { event: "timeout" } }], "查閱建議答案失敗：連線逾時"],
    ["列表網路錯誤", [{ prefix: LIST_URL, resp: { event: "error" } }], "查閱建議答案失敗：網路錯誤"],
    ["文章 404", [{ prefix: LIST_URL, resp: listJ([["300001", `[動畫瘋]${TODAY} 動漫通`]]) }, { prefix: ART, resp: { status: 404, text: "" } }], "查閱建議答案失敗：伺服器回應異常（HTTP 404）"],
    ["文章 timeout", [{ prefix: LIST_URL, resp: listJ([["300002", `[動畫瘋]${TODAY} 動漫通`]]) }, { prefix: ART, resp: { event: "timeout" } }], "查閱建議答案失敗：連線逾時"],
    ["文章非預期 HTML", [{ prefix: LIST_URL, resp: listJ([["300003", `[動畫瘋]${TODAY} 動漫通`]]) }, { prefix: ART, resp: { status: 200, text: "<html><body>login</body></html>" } }], "來源格式無法解析"],
  ];
  for (const [name, rs, expect] of scen) {
    const q = await toQuestion(page);
    await routes(page, rs);
    await clickHint(page);
    const s = await waitFor(page, (x) => x.hintBtn === "重新查閱建議答案");
    check(G, `${name} → 「${expect}」，題目與選項不變`, s.hint === expect && s.main.includes(STD_Q) && s.optDisabled.every((d) => !d) && s.posts === 0, s.hint);
    await closeDialog(page);
  }
  // 錯誤後仍能作答
  await toQuestion(page);
  await routes(page, [
    { prefix: LIST_URL, resp: { status: 503, text: "" } },
    { prefix: ANS_URL, resp: { json: { gift: "G" } } },
  ]);
  await clickHint(page);
  await waitFor(page, (x) => x.hintBtn === "重新查閱建議答案");
  await clickOpt(page, 0);
  const s = await waitFor(page, (x) => x.main.includes("G"));
  check(G, "建議失敗後仍可正常作答", s.posts === 1 && s.main.includes("已送出"), s.main);
  await closeDialog(page);

  // 文章解析失敗後重試：快取的 null 是否會阻擋重試？
  await toQuestion(page, "重試題", STD_O);
  await routes(page, [
    { prefix: LIST_URL, resp: listJ([["310001", `[動畫瘋]${TODAY} 動漫通`]]) },
    { prefix: `${ART}310001`, resp: { status: 200, text: artHtml("<div>問題：重試題</div><div>（作者編輯中）</div>") }, once: true },
    { prefix: `${ART}310001`, resp: { status: 200, text: artStd("重試題", STD_O, 1) } },
  ]);
  await clickHint(page);
  const r1 = await waitFor(page, (x) => x.hintBtn === "重新查閱建議答案");
  await clickHint(page);
  await sleep(300);
  const r2 = await waitFor(page, (x) => x.hintBtn === "重新查閱建議答案" && x.hintBusy === "false");
  const artN = (await srcCalls(page)).filter((c) => c.url === `${ART}310001`).length;
  obs(G, "文章當下無法解析（null 被快取）後再按重試", { first: r1.hint, retry: r2.hint, articleFetches: artN });
  check(G, "無頁面錯誤", errors.length === 0, errors);
  await ctx.close();
}

async function testRace() {
  const G = "race";
  const { ctx, page, errors } = await setup();
  // 1) 列表進行中關閉：abort、晚到不抓文章
  await toQuestion(page);
  await routes(page, [{ prefix: LIST_URL, manual: true }]);
  await clickHint(page);
  let s = await snap(page);
  check(G, "查詢中：按鈕「查詢中…」、aria-busy=true、顯示正在查詢", s.hintBtn === "查詢中…" && s.hintBusy === "true" && s.hint.includes("正在查詢"), s);
  await clickHint(page);
  await clickHint(page);
  let lc = (await srcCalls(page)).filter((c) => c.url === LIST_URL);
  check(G, "查詢中連按不重複請求", lc.length === 1, lc.length);
  check(G, "查詢中仍可看到選項且未停用、焦點不在選項", s.optDisabled.every((d) => !d) && !s.active.startsWith("BUTTON.opt"), s.active);
  await closeDialog(page);
  lc = (await srcCalls(page)).filter((c) => c.url === LIST_URL);
  check(G, "關閉 dialog → 列表請求被 abort", lc[0].aborted === true);
  const late = await deliver(page, lc[0].id, listJ([["200001", `[動畫瘋]${TODAY} 動漫通`]]));
  await sleep(200);
  check(G, "abort 後晚到的 onload 無作用、未抓文章", (await srcCalls(page)).filter((c) => c.url.startsWith(ART)).length === 0, { late });

  // 2) 文章進行中關閉再開（換題）→ 舊文章晚到不寫入新題
  await toQuestion(page, "舊題", STD_O);
  await routes(page, [
    { prefix: LIST_URL, resp: listJ([["200002", `[動畫瘋]${TODAY} 動漫通`]]) },
    { prefix: ART, manual: true },
  ]);
  await clickHint(page);
  await page.waitForFunction(() => window.__hv.calls.some((c) => c.url.includes("sn=200002")));
  const artCall = (await srcCalls(page)).find((c) => c.url === `${ART}200002`);
  await closeDialog(page);
  s = await toQuestion(page, "新題", STD_O);
  // 不論 abort 與否，強制投遞（模擬 GM 實作在 abort 後仍呼叫 onload）
  await page.evaluate((id) => {
    const d = window.__hv.pending[id];
    d.onload({ status: 200, responseText: "<html><body><div id=article_content><div>問題：新題</div><div>1.甲</div><div>2.乙</div><div>3.丙</div><div>4.丁</div><div>A:1</div></div></body></html>" });
  }, artCall.id);
  await sleep(200);
  s = await snap(page);
  check(G, "換題後舊文章晚到（即使內容符合新題）：不寫入建議、不標示", s.hint === "" && s.tagged.length === 0 && s.hintBtn === "查閱建議答案", s);
  check(G, "舊文章請求已被 abort", (await srcCalls(page)).find((c) => c.id === artCall.id).aborted === true);
  // 晚到結果不得進快取 → 新題查詢應重新抓 200002
  await routes(page, [
    { prefix: LIST_URL, resp: listJ([["200002", `[動畫瘋]${TODAY} 動漫通`]]) },
    { prefix: ART, resp: { status: 200, text: artStd("新題", STD_O, 2) } },
  ]);
  await clickHint(page);
  s = await waitFor(page, (x) => x.hintBtn === "重新查閱建議答案");
  check(G, "晚到結果未污染快取：新題可正確比對（B）", s.hint.startsWith("建議答案：B. 乙"), s.hint);
  await closeDialog(page);

  // 3) 查詢中送答：hint abort、POST 1 次、結果畫面不受影響
  await toQuestion(page);
  await routes(page, [
    { prefix: LIST_URL, manual: true },
    { prefix: ANS_URL, manual: true },
  ]);
  await clickHint(page);
  await clickOpt(page, 2);
  await sleep(100);
  const lst = (await srcCalls(page)).filter((c) => c.url === LIST_URL).at(-1);
  check(G, "送答時 abort 進行中的建議請求", lst.aborted === true);
  s = await snap(page);
  check(G, "送答中畫面無建議按鈕、POST 1 次", s.hintBtn == null && s.posts === 1, s);
  const post = (await calls(page)).find((c) => c.method === "POST");
  await deliver(page, post.id, { json: { gift: "RACEGIFT" } });
  s = await waitFor(page, (x) => x.main.includes("RACEGIFT"));
  check(G, "結果正常顯示", s.main.includes("RACEGIFT"), s.main);
  await closeDialog(page);

  // 4) 查詢中取題 GET 尚未回來時（loading），按鈕不存在 → 無從觸發
  await routes(page, [{ prefix: GET_URL, manual: true }]);
  await openMenu(page);
  s = await snap(page);
  check(G, "loading 畫面沒有建議按鈕", s.hintBtn == null);
  await closeDialog(page);
  check(G, "無頁面錯誤", errors.length === 0, errors);
  await ctx.close();
}

// ---------- 實站（未登入、只 GET、不帶 cookie） ----------
function extractNode(html) {
  const m = html.match(/<div id="article_content"[^>]*>([\s\S]*?)<script/);
  if (!m) return null;
  const lines = m[1]
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/div>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const q = lines.find((l) => /^問題[:：]/.test(l))?.replace(/^問題[:：]\s*/, "");
  const opts = [1, 2, 3, 4].map((n) => lines.find((l) => l.startsWith(`${n}.`))?.slice(2).trim());
  const a = Number(lines.find((l) => /^A\s*[:：]/i.test(l))?.replace(/^A\s*[:：]\s*/i, ""));
  return q && opts.every(Boolean) && a ? { q, opts, a } : null;
}

async function testLive() {
  const G = "live";
  const res = await fetch(LIST_URL, { headers: { "user-agent": "Mozilla/5.0 (T327 review; no-login)" } });
  liveCount.list += 1;
  const data = await res.json();
  const list = data?.data?.list ?? [];
  obs(G, "實站列表（Node 端，未登入）", { status: res.status, items: list.map((x) => `${x.csn} ${x.title}`) });
  const arts = [];
  for (const it of list.slice(0, 10)) {
    if (!/^\d+$/.test(String(it.csn)) || !/動漫通/.test(it.title)) continue;
    const r = await fetch(ART + it.csn, { headers: { "user-agent": "Mozilla/5.0 (T327 review; no-login)" } });
    liveCount.article += 1;
    const ex = extractNode(await r.text());
    arts.push({ sn: String(it.csn), date: it.title.match(/(\d{2}\/\d{2})/)?.[1], ex });
  }
  obs(G, "Node 端獨立擷取各篇", arts.map((a) => ({ sn: a.sn, date: a.date, ok: !!a.ex, q: a.ex?.q?.slice(0, 30) })));
  const todays = arts.find((a) => a.date === TODAY);
  check(G, `列表含今天（${TODAY}）文章`, !!todays, todays?.sn);

  // 每篇（Node 擷取成功者）都用打亂選項的 mock 題目跑腳本比對
  const { ctx, page, errors, srcNet } = await setup();
  await routes(page, [{ prefix: GET_URL, resp: QJ("x", STD_O), once: true }]);
  let okN = 0;
  let total = 0;
  for (const a of arts.filter((x) => x.ex)) {
    total += 1;
    const perm = [2, 0, 3, 1];
    const opts = perm.map((i) => a.ex.opts[i]);
    await toQuestion(page, a.ex.q, opts);
    if (total === 1) {
      await sleep(500);
      check(G, "未按按鈕：實站代發 0 次", liveCount.list === 1 && (await srcCalls(page)).length === 0, liveCount);
    }
    await routes(page, [{ prefix: LIST_URL, live: true }, { prefix: ART, live: true }]);
    await clickHint(page);
    const s = await waitFor(page, (x) => x.hintBtn === "重新查閱建議答案", 60000);
    const wantIdx = perm.indexOf(a.ex.a - 1);
    const L = "ABCD"[wantIdx];
    const pass = s.hint.startsWith(`建議答案：${L}. ${opts[wantIdx]}（來源：X洨妹 ${a.date}）`) && s.link?.href === ART + a.sn && s.posts === 0 && !s.active.startsWith("BUTTON.opt");
    if (pass) okN += 1;
    check(G, `實站 ${a.date}（sn ${a.sn}）打亂選項後比對正確`, pass, s.hint.slice(0, 80));
    await closeDialog(page);
  }
  // 題目不同
  await toQuestion(page, "這題不存在於任何文章裡", STD_O);
  await routes(page, [{ prefix: LIST_URL, live: true }, { prefix: ART, live: true }]);
  await clickHint(page);
  const s = await waitFor(page, (x) => x.hintBtn === "重新查閱建議答案", 60000);
  check(G, "實站：題目不同 →「找不到相符題目」", s.hint === "找不到相符題目", s.hint);
  const sc = await srcCalls(page);
  const artUrls = sc.filter((c) => c.url.startsWith(ART)).map((c) => c.url);
  check(G, "實站：每篇文章只抓一次（快取）、總數 ≤ 10", artUrls.length === new Set(artUrls).size && artUrls.length <= 10, artUrls.length);
  check(G, "實站：所有來源請求都 anonymous:true、GET", sc.every((c) => c.anonymous === true && c.method === "GET"), sc.length);
  check(G, "實站：stub 白名單拒絕 0 次、真實網路直連 0 次", liveCount.refused === 0 && srcNet() === 0, liveCount);
  check(G, "實站：送答 0 次", (await calls(page)).filter((c) => c.method === "POST").length === 0);
  check(G, "無頁面錯誤", errors.length === 0, errors);
  obs(G, "實站比對成功篇數", { ok: okN, total });
  await ctx.close();
}

if (!ONLY) staticChecks();
for (const t of [testZeroAndRegression, testSuccessAndSafety, testOrderingLimitCsn, testParsingAndNormalization, testXss, testErrors, testRace, ...(LIVE ? [testLive] : [])]) {
  if (ONLY && !t.name.toLowerCase().includes(ONLY.toLowerCase())) continue;
  try {
    await t();
  } catch (e) {
    check(t.name, "未預期例外", false, String(e?.stack || e));
  }
}
check("safety", "送答 URL 網路層嘗試 0 次", ansNet === 0, ansNet);
obs("safety", "實站代發次數（未登入、不帶 cookie）", liveCount);
await browser.close();
const pass = results.filter((r) => r.pass === true).length;
const fail = results.filter((r) => r.pass === false).length;
fs.writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), live: LIVE, pass, fail, liveCount, results }, null, 2));
console.log(`\n${pass} PASS / ${fail} FAIL；observations=${results.filter((r) => r.observation).length}；實站代發 ${JSON.stringify(liveCount)}；送答網路嘗試 ${ansNet}`);
