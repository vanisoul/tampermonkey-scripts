// T326 實作者自測：「查閱建議答案」（SPEC r4 §4.8、§6 查閱建議答案各項）。
// Playwright + 自寫 GM stub，依 URL 回 mock、手動控制回應時機，或由 Node 端代發未登入 GET。
// 安全：送答 URL 永不轉發（stub 只回 mock；另以 route abort 攔截並計數網路層嘗試）；
//       實站只以 Node fetch 代發「建議答案來源」GET（不帶 cookie，未登入），不代發取題與送答。
// 用法：node hint-selftest.mjs [--no-live] [--only=<tag>]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.resolve(HERE, "../../gamer-question.user.js");
const SCRIPT = fs.readFileSync(SCRIPT_PATH, "utf8");
const OUT = path.join(HERE, "hint-selftest-result.json");
const LIVE = !process.argv.includes("--no-live");
const ONLY = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7);
const GET_URL = "https://ani.gamer.com.tw/ajax/animeGetQuestion.php";
const ANS_URL = "https://ani.gamer.com.tw/ajax/animeAnsQuestion.php";
const LIST_URL = "https://api.gamer.com.tw/home/v2/creation_list.php?owner=blackxblue&page=1&row=10";
const ART = "https://home.gamer.com.tw/artwork.php?sn=";
const FAKE = "HINTFAKETOKEN_51d0a7";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const live = { list: 0, article: 0, other: 0 };
let ansNetworkAttempts = 0;
function check(group, name, pass, detail) {
  results.push({ group, name, pass: !!pass, detail: detail ?? null });
  console.log(
    `${pass ? "PASS" : "FAIL"} [${group}] ${name}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ""}`,
  );
}
function obs(group, name, detail) {
  results.push({ group, name, pass: null, observation: true, detail });
  console.log(`OBS  [${group}] ${name} — ${JSON.stringify(detail)}`);
}

const taipeiMD = (d = new Date()) => {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Taipei",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  return `${p.find((x) => x.type === "month").value}/${p.find((x) => x.type === "day").value}`;
};
const TODAY = taipeiMD();
const YDAY = taipeiMD(new Date(Date.now() - 86400000));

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
  check(G, "@version 2.1.0", all("version")[0] === "2.1.0");
  check(
    G,
    "@connect 含 home.gamer.com.tw（與 ani、api）",
    ["ani.gamer.com.tw", "home.gamer.com.tw"].every((h) => all("connect").includes(h)),
    all("connect"),
  );
  check(
    G,
    "@grant 仍只有 GM_xmlhttpRequest、GM_registerMenuCommand",
    JSON.stringify(all("grant").sort()) === JSON.stringify(["GM_registerMenuCommand", "GM_xmlhttpRequest"]),
  );
  check(
    G,
    "@updateHistory 2.1.0 (2026-12-05) 且保留舊紀錄",
    all("updateHistory").some((h) => h.startsWith("2.1.0 (2026-12-05)")) &&
      ["1.0.1", "1.3.0", "2.0.0"].every((v) => all("updateHistory").some((h) => h.startsWith(v))),
  );
  const code = SCRIPT.replace(/\/\/.*$/gm, "");
  check(
    G,
    "無 innerHTML/outerHTML/insertAdjacentHTML/document.write",
    !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(code),
  );
  check(G, "以 DOMParser 解析來源", /new DOMParser\(\)\.parseFromString\(html, "text\/html"\)/.test(code));
  check(
    G,
    "文章連結只用固定前綴 + 數字 sn",
    SCRIPT.includes('const HINT_ARTICLE_PREFIX = "https://home.gamer.com.tw/artwork.php?sn=";') &&
      /\^\\d\{1,12\}\$/.test(code),
  );
  check(G, 'POST 只在 submitAnswer（全檔 "POST" 一處）', (code.match(/"POST"/g) || []).length === 1);
  check(
    G,
    "建議答案流程不呼叫 submitAnswer/focus",
    (() => {
      const s = code.slice(code.indexOf("function renderHint"), code.indexOf("function clearCountdown"));
      return s.length > 0 && !/submitAnswer|\.focus\(|click\(\)/.test(s);
    })(),
  );
  check(G, "無 console.log 等輸出", !/console\.(log|info|warn|error|dir|table)/.test(code));
}

// ---------- fixture ----------
const aniLi = (t) =>
  `<li class="sidenav-section__item"><a class="sidenav-section__link" href="https://ani.gamer.com.tw"><div class="sidenav__icon service__icon icon-ani"></div><p class="sidenav-section__title">${t}</p></a></li>`;
const SIDEBARS = `<div class="main-sidebar__left"><ul class="sidenav-section__row">${aniLi("動畫瘋")}</ul></div><div class="main-sidebar__brief"><ul class="sidenav-section__row">${aniLi("")}</ul></div>`;
const MAIN = `<!doctype html><html><head><title>hint-main</title></head><body>${SIDEBARS}</body></html>`;
const FIX_URL = "https://www.gamer.com.tw/__hint_main";

// ---------- GM stub ----------
// routes：[{ match: "exact url" | "prefix*", resp: {status,text}|{json}|{event}|{manual:true}|{live:true}, delay }]
const STUB = `(() => {
  if (window.top !== window) return;
  const init = window.__hInit || { routes: [] };
  const h = window.__h = { calls: [], pending: {}, routes: init.routes, menu: [] };
  const find = (url) => h.routes.find((r) => r.match.endsWith("*") ? url.startsWith(r.match.slice(0, -1)) : url === r.match);
  h.deliver = (id, r) => {
    const d = h.pending[id];
    if (!d || h.calls[id].settled) return false;
    h.calls[id].settled = true;
    if (r.event) d["on" + r.event] && d["on" + r.event]({});
    else d.onload && d.onload({ status: r.status ?? 200, responseText: r.text ?? JSON.stringify(r.json) });
    return true;
  };
  window.GM_registerMenuCommand = (name, fn) => { h.menu.push({ name, fn }); };
  window.GM_xmlhttpRequest = (d) => {
    const id = h.calls.length;
    h.calls.push({ id, method: d.method, url: d.url, anonymous: !!d.anonymous, nocache: !!d.nocache, aborted: false });
    h.pending[id] = d;
    const route = find(d.url);
    const resp = route && (Array.isArray(route.resp) ? (route.resp.length > 1 ? route.resp.shift() : route.resp[0]) : route.resp);
    if (!resp) setTimeout(() => h.deliver(id, { event: "error" }), 0);
    else if (resp.manual) {}
    else if (resp.live && d.method === "GET") window.__hFetch(d.url).then((r) => h.deliver(id, r));
    else setTimeout(() => h.deliver(id, resp), resp.delay ?? 0);
    return { abort() { h.calls[id].aborted = true; if (!h.calls[id].settled) { h.calls[id].settled = true; d.onabort && d.onabort({}); } } };
  };
  const run = () => {
${SCRIPT}
    window.__hReady = true;
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(run, 0));
  else setTimeout(run, 0);
})();`;

const browser = await chromium.launch({
  headless: true,
  executablePath: "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome",
});
// headless Chromium 啟動初期 rAF 可能不觸發（review-report 環境註記）：先暖機
{
  const p = await browser.newPage();
  await p.setContent("<p>warm</p>");
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
  await p.close();
}

async function liveFetch(u) {
  const isList = u === LIST_URL;
  const isArt = /^https:\/\/home\.gamer\.com\.tw\/artwork\.php\?sn=\d+$/.test(u);
  if (!isList && !isArt) {
    live.other += 1;
    return { event: "error" }; // 只代發建議答案來源 GET
  }
  if (isList) live.list += 1;
  else live.article += 1;
  try {
    const res = await fetch(u, { headers: { "user-agent": "Mozilla/5.0 (hint-selftest; no-login)" } });
    return { status: res.status, text: await res.text() };
  } catch {
    return { event: "error" };
  }
}

async function setup(routes, { width = 1440, height = 900 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: "zh-TW" });
  await ctx.route("**/animeAnsQuestion.php*", (r) => {
    ansNetworkAttempts += 1;
    return r.abort();
  });
  await ctx.route(
    (x) => x.href.split("?")[0] === FIX_URL,
    (r) => r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: MAIN }),
  );
  await ctx.exposeFunction("__hFetch", liveFetch);
  await ctx.addInitScript(
    (init) => {
      window.__hInit = init;
    },
    { routes },
  );
  await ctx.addInitScript(STUB);
  const page = await ctx.newPage();
  const logs = [];
  const errors = [];
  page.on("console", (m) => logs.push(`${m.type()}: ${m.text()}`));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(FIX_URL, { waitUntil: "load" });
  await page.waitForFunction(() => window.__hReady === true, null, { timeout: 15000 });
  return { ctx, page, logs, errors };
}

const snap = (page) =>
  page.evaluate(() => {
    const host = document.querySelector("[data-gq-host]");
    const r = host?.shadowRoot;
    const d = r?.querySelector("dialog");
    const ae = r?.activeElement;
    const opts = [...(r?.querySelectorAll("button.opt") ?? [])];
    return {
      open: !!d?.open,
      main: r?.querySelector("main")?.textContent ?? "",
      hint: r?.querySelector("[data-gq-hint]")?.textContent ?? null,
      hintBtn: r?.querySelector("[data-gq-hint-btn]")?.textContent ?? null,
      hintLink: r?.querySelector("[data-gq-hint] a")?.getAttribute("href") ?? null,
      hinted: opts.map((o, i) => (o.classList.contains("hinted") ? i : -1)).filter((i) => i >= 0),
      optsDisabled: opts.some((o) => o.disabled),
      optCount: opts.length,
      calls: window.__h.calls.map(({ method, url, anonymous, aborted }) => ({ method, url, anonymous, aborted })),
      active:
        document.activeElement === host ? `shadow:${ae?.tagName}.${ae?.className}` : document.activeElement?.tagName,
      activeIsOpt: !!ae?.classList?.contains("opt"),
    };
  });
const count = (s, pred) => s.calls.filter(pred).length;
const isHome = (c) => c.url.startsWith("https://home.gamer.com.tw/");
const isSource = (c) => c.url === LIST_URL || isHome(c);
const isPost = (c) => c.method === "POST";
const waitFor = async (page, pred, ms = 5000) => {
  const t0 = Date.now();
  let s;
  while (Date.now() - t0 < ms) {
    s = await snap(page);
    if (pred(s)) return s;
    await sleep(40);
  }
  return s;
};
const openDialog = async (page) => {
  await page.locator("[data-gq-entry]").first().click();
  return waitFor(page, (s) => s.optCount === 4);
};
const clickHint = (page) => page.locator("[data-gq-hint-btn]").click();
const hintDone = (s) => s.hintBtn !== null && s.hintBtn !== "查詢中…";

const Qresp = (question, opts) => ({
  json: { game: "測試作品", question, a1: opts[0], a2: opts[1], a3: opts[2], a4: opts[3], token: FAKE },
});
const listResp = (items) => ({
  json: {
    data: { list: items.map(([csn, title]) => ({ csn, title, nick: "X洨妹" })), totalPage: 1, total: items.length },
  },
});
const article = (lines, extra = "") =>
  `<!doctype html><html><head><title>t</title></head><body><h1 class="article-title">[動畫瘋]${TODAY} 動漫通</h1><div id="article_content" class="text-paragraph">${lines.map((l) => `<div>${l}</div>`).join("")}${extra}<script>window.__inArticleScript=1</script></div></body></html>`;
const SAMPLE_Q = "可愛過頭大危機動畫第01話，矢薙華澄是什麼派?";
const SAMPLE = article([
  `[${TODAY} 動漫通]`,
  "關聯：可愛過頭大危機",
  `問題：${SAMPLE_Q}`,
  "1.貓派",
  "2.狗派",
  "3.鳥派",
  "4.魚派",
  "<br>",
  "A:2",
]);

const scenarios = [];
const scenario = (tag, fn) => scenarios.push({ tag, fn });

scenario("no-click", async () => {
  const G = "no-click";
  const { ctx, page, errors } = await setup([
    { match: GET_URL, resp: Qresp(SAMPLE_Q, ["貓派", "狗派", "鳥派", "魚派"]) },
    { match: LIST_URL, resp: listResp([["100", `[動畫瘋]${TODAY} 動漫通`]]) },
    { match: `${ART}*`, resp: { text: SAMPLE } },
  ]);
  const s0 = await openDialog(page);
  await sleep(800);
  const s = await snap(page);
  check(G, "題目畫面顯示「查閱建議答案」按鈕", s0.hintBtn === "查閱建議答案", s0.hintBtn);
  check(
    G,
    "未按按鈕時對 home.gamer.com.tw 與列表的請求為 0",
    count(s, isSource) === 0,
    s.calls.map((c) => c.url),
  );
  check(G, "未按按鈕時建議區為空、無選項標示", s.hint === "" && s.hinted.length === 0);
  // 非題目畫面不顯示按鈕：送答中／結果
  await page.locator("button.opt").nth(0).click();
  const s2 = await waitFor(page, (x) => /秒後自動關閉/.test(x.main));
  check(G, "結果畫面沒有建議按鈕，且送答後仍未查詢來源", s2.hintBtn === null && count(s2, isSource) === 0);
  check(G, "無頁面錯誤", errors.length === 0, errors);
  await ctx.close();
});

scenario("mock-match", async () => {
  const G = "mock-match";
  // 列表：今天那篇不在第一位（驗證今天優先）；昨天那篇放第一
  const { ctx, page, logs, errors } = await setup([
    { match: GET_URL, resp: Qresp(SAMPLE_Q, ["魚派", "鳥派", "狗派", "貓派"]) }, // 順序打亂
    {
      match: LIST_URL,
      resp: listResp([
        ["200", `[動畫瘋]${YDAY} 動漫通`],
        ["100", `[動畫瘋]${TODAY} 動漫通`],
        ['bad" onclick="x', `[動畫瘋]${TODAY} 動漫通`],
      ]),
    },
    { match: `${ART}100`, resp: { text: SAMPLE } },
    { match: `${ART}200`, resp: { text: article(["問題：別的題目", "1.a", "2.b", "3.c", "4.d", "A:1"]) } },
  ]);
  await openDialog(page);
  await page.locator("button.opt").nth(0).focus();
  await page.locator("[data-gq-hint-btn]").focus();
  await page.keyboard.press("Enter");
  const s = await waitFor(page, hintDone);
  const srcUrls = s.calls.filter(isSource).map((c) => c.url);
  check(
    G,
    "今天的文章優先：列表後第一個文章請求是今天的 sn",
    srcUrls[0] === LIST_URL && srcUrls[1] === `${ART}100`,
    srcUrls,
  );
  check(G, "非數字 sn 被略過，不產生請求", !srcUrls.some((u) => u.includes("bad")));
  check(G, "比對成功後不再抓其他文章", srcUrls.length === 2, srcUrls);
  check(
    G,
    "選項打亂後依文字對應：建議 C. 狗派",
    /建議答案：C\. 狗派（來源：X洨妹 \d\d\/\d\d）/.test(s.hint) && s.hint.includes(TODAY),
    s.hint,
  );
  check(G, "對應選項加上視覺標示（index 2）", JSON.stringify(s.hinted) === "[2]", s.hinted);
  check(G, "來源連結為固定前綴 + 數字 sn", s.hintLink === `${ART}100`, s.hintLink);
  check(
    G,
    "來源請求皆為 GET 且 anonymous（不帶 cookie）",
    s.calls.filter(isSource).every((c) => c.method === "GET" && c.anonymous),
  );
  check(G, "顯示建議後送答呼叫 0 次", count(s, isPost) === 0);
  check(G, "焦點不在選項上（仍在建議按鈕）", !s.activeIsOpt && /BUTTON\.btn/.test(s.active), s.active);
  check(G, "選項仍可操作（未被停用）", !s.optsDisabled);
  check(G, "文章內 script 未執行", (await page.evaluate(() => window.__inArticleScript)) === undefined);
  const aria = await page.evaluate(() =>
    document.querySelector("[data-gq-host]").shadowRoot.querySelectorAll("button.opt")[2].getAttribute("aria-label"),
  );
  check(G, "建議選項 aria-label 註明（建議答案）", aria === "選項 C：狗派（建議答案）", aria);
  // 再按一次：文章已快取，只重抓列表
  await clickHint(page);
  const s2 = await waitFor(page, (x) => hintDone(x) && count(x, isSource) >= 3);
  await sleep(200);
  const s3 = await snap(page);
  check(
    G,
    "再次查詢：文章使用快取，只多 1 次列表請求",
    count(s3, isSource) === 3 && count(s3, isHome) === 1,
    s3.calls.filter(isSource).map((c) => c.url),
  );
  check(G, "再次查詢結果相同", s3.hinted.join() === "2" && s2.hint === s.hint);
  // 使用者自行點選才送出
  await page.locator("button.opt").nth(2).click();
  const s4 = await waitFor(page, (x) => count(x, isPost) === 1);
  check(G, "使用者點選後才送出 1 次", count(s4, isPost) === 1);
  check(G, "token 不在 console", !logs.some((l) => l.includes(FAKE)));
  check(G, "無頁面錯誤", errors.length === 0, errors);
  await ctx.close();
});

scenario("mismatch", async () => {
  const G = "mismatch";
  const { ctx, page } = await setup([
    { match: GET_URL, resp: Qresp("完全不同的題目？", ["貓派", "狗派", "鳥派", "魚派"]) },
    {
      match: LIST_URL,
      resp: listResp([
        ["100", `[動畫瘋]${TODAY} 動漫通`],
        ["200", `[動畫瘋]${YDAY} 動漫通`],
      ]),
    },
    { match: `${ART}*`, resp: { text: SAMPLE } },
  ]);
  await openDialog(page);
  await clickHint(page);
  const s = await waitFor(page, hintDone);
  check(G, "題目不同：顯示「找不到相符題目」", s.hint === "找不到相符題目", s.hint);
  check(G, "往回比對列表內全部文章（2 篇）", count(s, isHome) === 2);
  check(G, "無選項標示、送答 0 次、選項可用", s.hinted.length === 0 && count(s, isPost) === 0 && !s.optsDisabled);
  check(G, "按鈕改為可重試", s.hintBtn === "重新查閱建議答案", s.hintBtn);
  await ctx.close();
  // 題目相同但選項文字對不上 → 視為失敗
  const b = await setup([
    { match: GET_URL, resp: Qresp(SAMPLE_Q, ["貓派", "兔派", "鳥派", "魚派"]) },
    { match: LIST_URL, resp: listResp([["100", `[動畫瘋]${TODAY} 動漫通`]]) },
    { match: `${ART}*`, resp: { text: SAMPLE } },
  ]);
  await openDialog(b.page);
  await clickHint(b.page);
  const s2 = await waitFor(b.page, hintDone);
  check(G, "題目相同但找不到對應選項：視為比對失敗", s2.hint === "找不到相符題目" && s2.hinted.length === 0, s2.hint);
  await b.ctx.close();
});

scenario("normalize", async () => {
  const G = "normalize";
  const body = article([
    "問題：ＡＢＣ　作品，誰是主角？",
    "１．Ｓａｂｅｒ",
    "２、ｒｉｎ",
    "3. Archer",
    "4.Lancer",
    "Ａ：２",
  ]);
  const { ctx, page } = await setup([
    { match: GET_URL, resp: Qresp("abc作品,誰是主角?", ["lancer", "Archer", "RIN", "saber"]) },
    { match: LIST_URL, resp: listResp([["300", `[動畫瘋]${TODAY} 動漫通`]]) },
    { match: `${ART}300`, resp: { text: body } },
  ]);
  await openDialog(page);
  await clickHint(page);
  const s = await waitFor(page, hintDone);
  check(
    G,
    "全形／半形、大小寫、空白正規化後比對成功（C. RIN）",
    /建議答案：C\. RIN/.test(s.hint) && s.hinted.join() === "2",
    s.hint,
  );
  await ctx.close();
});

scenario("errors", async () => {
  const G = "errors";
  const cases = [
    [
      "列表 HTTP 500",
      [{ match: LIST_URL, resp: { status: 500, text: "x" } }],
      /查閱建議答案失敗：伺服器回應異常（HTTP 500）/,
    ],
    ["列表非 JSON", [{ match: LIST_URL, resp: { text: "<html>oops</html>" } }], /^來源格式無法解析$/],
    ["列表 JSON 結構不符", [{ match: LIST_URL, resp: { json: { data: { foo: 1 } } } }], /^來源格式無法解析$/],
    ["列表沒有動漫通文章", [{ match: LIST_URL, resp: listResp([["1", "別的文章"]]) }], /^來源格式無法解析$/],
    ["列表 timeout", [{ match: LIST_URL, resp: { event: "timeout" } }], /查閱建議答案失敗：連線逾時/],
    ["列表網路錯誤", [{ match: LIST_URL, resp: { event: "error" } }], /查閱建議答案失敗：網路錯誤/],
    [
      "文章 HTTP 404",
      [
        { match: LIST_URL, resp: listResp([["100", `[動畫瘋]${TODAY} 動漫通`]]) },
        { match: `${ART}*`, resp: { status: 404, text: "" } },
      ],
      /HTTP 404/,
    ],
    [
      "文章 timeout",
      [
        { match: LIST_URL, resp: listResp([["100", `[動畫瘋]${TODAY} 動漫通`]]) },
        { match: `${ART}*`, resp: { event: "timeout" } },
      ],
      /連線逾時/,
    ],
    [
      "文章非預期 HTML（無 #article_content）",
      [
        { match: LIST_URL, resp: listResp([["100", `[動畫瘋]${TODAY} 動漫通`]]) },
        { match: `${ART}*`, resp: { text: "<html><body>維護中</body></html>" } },
      ],
      /^來源格式無法解析$/,
    ],
    [
      "文章缺答案行",
      [
        { match: LIST_URL, resp: listResp([["100", `[動畫瘋]${TODAY} 動漫通`]]) },
        { match: `${ART}*`, resp: { text: article([`問題：${SAMPLE_Q}`, "1.貓派", "2.狗派", "3.鳥派", "4.魚派"]) } },
      ],
      /^來源格式無法解析$/,
    ],
  ];
  for (const [name, routes, re] of cases) {
    const { ctx, page, errors } = await setup([
      { match: GET_URL, resp: Qresp(SAMPLE_Q, ["貓派", "狗派", "鳥派", "魚派"]) },
      ...routes,
    ]);
    await openDialog(page);
    await clickHint(page);
    const s = await waitFor(page, hintDone);
    const ok =
      re.test(s.hint ?? "") && s.hinted.length === 0 && count(s, isPost) === 0 && !s.optsDisabled && s.optCount === 4;
    check(G, `${name}：顯示錯誤、題目與選項不受影響`, ok, s.hint);
    if (name === "列表 HTTP 500") {
      // 答題流程不受影響：仍可手動送出一次
      await page.locator("button.opt").nth(1).click();
      const s2 = await waitFor(page, (x) => /秒後自動關閉/.test(x.main));
      check(G, "查詢失敗後仍可正常手動送答（POST 1 次）", count(s2, isPost) === 1);
    }
    if (errors.length) check(G, `${name}：無頁面錯誤`, false, errors);
    await ctx.close();
  }
  // 失敗後可再按一次重試（第二次成功）
  const { ctx, page } = await setup([
    { match: GET_URL, resp: Qresp(SAMPLE_Q, ["貓派", "狗派", "鳥派", "魚派"]) },
    { match: LIST_URL, resp: [{ event: "timeout" }, listResp([["100", `[動畫瘋]${TODAY} 動漫通`]])] },
    { match: `${ART}*`, resp: { text: SAMPLE } },
  ]);
  await openDialog(page);
  await clickHint(page);
  await waitFor(page, hintDone);
  await clickHint(page);
  const s = await waitFor(page, (x) => hintDone(x) && x.hinted.length > 0);
  check(G, "失敗後再按一次可重試成功", s.hinted.join() === "1" && /B\. 狗派/.test(s.hint), s.hint);
  await ctx.close();
  // M1：文章第一次無法解析不快取，重試時重抓並成功
  {
    const { ctx, page } = await setup([
      { match: GET_URL, resp: Qresp(SAMPLE_Q, ["貓派", "狗派", "鳥派", "魚派"]) },
      { match: LIST_URL, resp: listResp([["100", `[動畫瘋]${TODAY} 動漫通`]]) },
      { match: `${ART}*`, resp: [{ text: "<html><body>維護中</body></html>" }, { text: SAMPLE }] },
    ]);
    await openDialog(page);
    await clickHint(page);
    const s1 = await waitFor(page, hintDone);
    check(
      G,
      "M1 第一次文章非預期 HTML：來源格式無法解析",
      s1.hint === "來源格式無法解析" && count(s1, isHome) === 1,
      s1.hint,
    );
    await clickHint(page);
    const s2 = await waitFor(page, (x) => hintDone(x) && x.hinted.length > 0);
    check(
      G,
      "M1 重試：文章被重抓（共 2 次）且比對成功",
      count(s2, isHome) === 2 && s2.hinted.join() === "1" && /B\. 狗派/.test(s2.hint),
      { hint: s2.hint, articleFetches: count(s2, isHome) },
    );
    await clickHint(page);
    const s3 = await waitFor(page, (x) => hintDone(x) && count(x, (c) => c.url === LIST_URL) === 3);
    await sleep(200);
    const s4 = await snap(page);
    check(G, "M1 解析成功後才快取：第三次不再抓文章", count(s4, isHome) === 2 && s3.hinted.join() === "1");
    await ctx.close();
  }
});

scenario("xss", async () => {
  const G = "xss";
  const evil = "<img src=x onerror=window.__pwn=1>";
  const enc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const body = article(
    [`問題：${SAMPLE_Q}`, `1.${enc(evil)}`, "2.狗派", "3.鳥派", "4.魚派", "A:1"],
    `<img src="x" onerror="window.__pwn=2"><script>window.__pwn=3</script><iframe src="javascript:parent.__pwn=4"></iframe>`,
  );
  const { ctx, page, errors } = await setup([
    { match: GET_URL, resp: Qresp(SAMPLE_Q, [evil, "狗派", "鳥派", "魚派"]) },
    { match: LIST_URL, resp: listResp([["100", `[動畫瘋]${TODAY} 動漫通`]]) },
    { match: `${ART}*`, resp: { text: body } },
  ]);
  await openDialog(page);
  await clickHint(page);
  const s = await waitFor(page, hintDone);
  await sleep(300);
  const pwn = await page.evaluate(() => window.__pwn);
  const imgs = await page.evaluate(
    () =>
      document
        .querySelector("[data-gq-host]")
        .shadowRoot.querySelectorAll("[data-gq-hint] img, [data-gq-hint] script, [data-gq-hint] iframe").length,
  );
  check(G, "來源內的 script／onerror／iframe 都未執行", pwn === undefined, pwn);
  check(G, "來源文字以文字顯示（含原樣的 <img …>）", s.hint.includes(`建議答案：A. ${evil}`) && imgs === 0, s.hint);
  check(G, "無頁面錯誤", errors.length === 0, errors);
  await ctx.close();
});

scenario("late", async () => {
  const G = "late";
  // 1) 查詢中關閉 dialog：晚到的列表不寫入、也不會再抓文章
  {
    const { ctx, page } = await setup([
      { match: GET_URL, resp: Qresp(SAMPLE_Q, ["貓派", "狗派", "鳥派", "魚派"]) },
      { match: LIST_URL, resp: { manual: true } },
      { match: `${ART}*`, resp: { text: SAMPLE } },
    ]);
    await openDialog(page);
    await clickHint(page);
    const s0 = await waitFor(page, (x) => x.hintBtn === "查詢中…");
    check(G, "查詢中顯示「查詢中…」", s0.hintBtn === "查詢中…" && /正在查詢/.test(s0.hint));
    // 查詢中連按不會重複發請求
    await clickHint(page);
    const sx = await snap(page);
    check(G, "查詢中再按不重複請求", count(sx, (c) => c.url === LIST_URL) === 1);
    await page.keyboard.press("Escape");
    await waitFor(page, (x) => !x.open);
    await sleep(100); // close 事件在 open=false 之後才非同步派送
    const listId = await page.evaluate((u) => window.__h.calls.findIndex((c) => c.url === u), LIST_URL);
    const abortedOnClose = await page.evaluate((i) => window.__h.calls[i].aborted, listId);
    check(G, "關閉 dialog 時 abort 進行中的來源請求", abortedOnClose === true);
    await page.evaluate(([i, r]) => window.__h.deliver(i, r), [listId, listResp([["100", `[動畫瘋]${TODAY} 動漫通`]])]);
    await sleep(300);
    const s1 = await snap(page);
    check(G, "關閉後晚到：不抓文章", count(s1, isHome) === 0);
    // 重新開啟：新題目，建議區為 idle
    await page.locator("[data-gq-entry]").first().click();
    const s2 = await waitFor(page, (x) => x.optCount === 4);
    check(G, "重新開啟後建議區為初始狀態", s2.hint === "" && s2.hintBtn === "查閱建議答案" && s2.hinted.length === 0, {
      hint: s2.hint,
      btn: s2.hintBtn,
    });
    await ctx.close();
  }
  // 2) 文章請求進行中，dialog 關閉再開（等同重新取題）；舊文章回應晚到也不寫入
  {
    const { ctx, page } = await setup([
      { match: GET_URL, resp: Qresp(SAMPLE_Q, ["貓派", "狗派", "鳥派", "魚派"]) },
      { match: LIST_URL, resp: listResp([["100", `[動畫瘋]${TODAY} 動漫通`]]) },
      { match: `${ART}*`, resp: { manual: true } },
    ]);
    await openDialog(page);
    await clickHint(page);
    await waitFor(page, (x) => count(x, isHome) === 1);
    const artId = await page.evaluate(() =>
      window.__h.calls.findIndex((c) => c.url.startsWith("https://home.gamer.com.tw/")),
    );
    await page.keyboard.press("Escape");
    await waitFor(page, (x) => !x.open);
    await page.locator("[data-gq-entry]").first().click();
    await waitFor(page, (x) => x.optCount === 4);
    // 繞過 abort 強制送達舊回應（模擬 abort 失敗仍到達）
    await page.evaluate(
      ([i, text]) => {
        window.__h.calls[i].settled = false;
        window.__h.deliver(i, { text });
      },
      [artId, SAMPLE],
    );
    await sleep(300);
    const s = await snap(page);
    check(
      G,
      "重新取題後舊文章回應晚到：不寫入建議、不標示選項",
      s.hint === "" && s.hinted.length === 0 && s.hintBtn === "查閱建議答案",
      s.hint,
    );
    // 再查一次：舊回應未寫入快取，應重新抓文章
    await page.evaluate(
      ([u, text]) => {
        window.__h.routes.find((r) => r.match === u).resp = { text };
      },
      [`${ART}*`, SAMPLE],
    );
    await clickHint(page);
    const s3 = await waitFor(page, (x) => hintDone(x) && x.hinted.length > 0);
    check(
      G,
      "晚到的舊回應未寫入快取（再查重新抓文章並成功）",
      count(s3, isHome) === 2 && s3.hinted.join() === "1",
      s3.calls.filter(isHome).length,
    );
    await ctx.close();
  }
  // 3) 查詢中送答：結果晚到不寫入，且不影響送答
  {
    const { ctx, page } = await setup([
      { match: GET_URL, resp: Qresp(SAMPLE_Q, ["貓派", "狗派", "鳥派", "魚派"]) },
      { match: LIST_URL, resp: { manual: true } },
      { match: ANS_URL, resp: { json: { ok: 1, gift: "測試獎勵" } } },
    ]);
    await openDialog(page);
    await clickHint(page);
    await page.locator("button.opt").nth(3).click();
    const s = await waitFor(page, (x) => /秒後自動關閉/.test(x.main));
    const listId = await page.evaluate((u) => window.__h.calls.findIndex((c) => c.url === u), LIST_URL);
    await page.evaluate(
      ([i, r]) => {
        window.__h.calls[i].settled = false;
        window.__h.deliver(i, r);
      },
      [listId, listResp([["100", `[動畫瘋]${TODAY} 動漫通`]])],
    );
    await sleep(300);
    const s2 = await snap(page);
    check(G, "查詢中送答：送答 1 次、結果正常顯示", count(s, isPost) === 1 && /測試獎勵/.test(s.main));
    check(
      G,
      "送答後列表晚到：不抓文章、不改畫面",
      count(s2, isHome) === 0 && /測試獎勵/.test(s2.main) && s2.hint === null,
    );
    await ctx.close();
  }
});

scenario("live", async () => {
  const G = "live";
  if (!LIVE) return obs(G, "略過（--no-live）", null);
  // Node 端先未登入抓列表與今天的文章，取出題目與選項作為 mock 題目
  const listRes = await liveFetch(LIST_URL);
  let data;
  try {
    data = JSON.parse(listRes.text);
  } catch {
    return check(G, "實站列表為 JSON", false, listRes.status);
  }
  const items = (data?.data?.list ?? []).map((x) => ({ sn: String(x.csn), title: String(x.title) }));
  obs(G, "實站列表第 1 頁", {
    status: listRes.status,
    count: items.length,
    titles: items.map((x) => `${x.sn} ${x.title}`),
  });
  const todayItem = items.find((x) => x.title.includes(`${TODAY} 動漫通`));
  check(G, `實站列表含今天（${TODAY}）的動漫通`, !!todayItem, todayItem);
  if (!todayItem) return;
  const artRes = await liveFetch(`${ART}${todayItem.sn}`);
  const seg = artRes.text.slice(artRes.text.indexOf('id="article_content"'));
  const lines = seg
    .slice(0, seg.indexOf("<script"))
    .replace(/<br\s*\/?>/g, "\n")
    .replace(/<\/div>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const qLine = lines.find((l) => /^問題[:：]/.test(l));
  const opts = [1, 2, 3, 4].map((n) => lines.find((l) => l.startsWith(`${n}.`))?.slice(2));
  const ans = Number(lines.find((l) => /^A[:：]/.test(l))?.replace(/^A[:：]\s*/, ""));
  obs(G, "今天文章（Node 端以 regex 獨立擷取）", { sn: todayItem.sn, question: qLine, opts, ans });
  if (!qLine || opts.some((o) => !o) || !ans) return check(G, "Node 端擷取今天文章", false);
  const question = qLine.replace(/^問題[:：]/, "");
  const shuffled = [opts[3], opts[1], opts[0], opts[2]]; // 打亂順序
  const expectIdx = shuffled.indexOf(opts[ans - 1]);
  const before = { ...live };
  const { ctx, page, errors } = await setup([
    { match: GET_URL, resp: Qresp(question, shuffled) },
    { match: LIST_URL, resp: { live: true } },
    { match: `${ART}*`, resp: { live: true } },
  ]);
  await openDialog(page);
  await sleep(500);
  check(G, "未按按鈕前實站來源代發 0 次", live.list === before.list && live.article === before.article);
  await clickHint(page);
  const s = await waitFor(page, hintDone, 25000);
  check(
    G,
    "實站：今天文章 + mock 題目（選項打亂）比對成功",
    s.hinted.length === 1 &&
      s.hinted[0] === expectIdx &&
      s.hint.includes(`${["A", "B", "C", "D"][expectIdx]}. ${opts[ans - 1]}`) &&
      s.hint.includes(TODAY),
    s.hint,
  );
  check(
    G,
    "實站：只抓列表 1 次 + 今天文章 1 次",
    live.list - before.list === 1 && live.article - before.article === 1,
    { list: live.list - before.list, article: live.article - before.article },
  );
  check(G, "實站：來源連結指向今天文章", s.hintLink === `${ART}${todayItem.sn}`, s.hintLink);
  check(G, "實站：送答 0 次、焦點不在選項", count(s, isPost) === 0 && !s.activeIsOpt);
  check(G, "無頁面錯誤", errors.length === 0, errors);
  await page.screenshot({ path: path.join(HERE, "hint-live-match.png") }).catch(() => {});
  await ctx.close();
  // 題目不同：實站往回比對（最多 10 篇）後顯示找不到
  const b0 = { ...live };
  const b = await setup([
    { match: GET_URL, resp: Qresp("這是一題不存在於來源的測試題目？", shuffled) },
    { match: LIST_URL, resp: { live: true } },
    { match: `${ART}*`, resp: { live: true } },
  ]);
  await openDialog(b.page);
  await clickHint(b.page);
  const s2 = await waitFor(b.page, hintDone, 60000);
  check(G, "實站：題目不同顯示「找不到相符題目」", s2.hint === "找不到相符題目", s2.hint);
  check(G, "實站：往回比對文章數 ≤ 10", live.article - b0.article <= 10, live.article - b0.article);
  await b.page.screenshot({ path: path.join(HERE, "hint-live-mismatch.png") }).catch(() => {});
  await b.ctx.close();
});

staticChecks();
for (const { tag, fn } of scenarios) {
  if (ONLY && tag !== ONLY) continue;
  try {
    await fn();
  } catch (e) {
    check(tag, "情境例外", false, String(e?.stack || e));
  }
}
await browser.close();
check("safety", "送答 URL 網路層嘗試 0 次", ansNetworkAttempts === 0, ansNetworkAttempts);
check("safety", "代發只限建議答案來源（其他 URL 0 次）", live.other === 0, live);
const fail = results.filter((r) => r.pass === false).length;
const pass = results.filter((r) => r.pass === true).length;
fs.writeFileSync(
  OUT,
  JSON.stringify({ at: new Date().toISOString(), live, ansNetworkAttempts, pass, fail, results }, null, 1),
);
console.log(`\n${pass} PASS / ${fail} FAIL；實站代發 ${JSON.stringify(live)}；送答網路嘗試 ${ansNetworkAttempts}`);
process.exit(fail ? 1 : 0);
