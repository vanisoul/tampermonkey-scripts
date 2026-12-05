// ==UserScript==
// @name           巴哈動畫瘋答題
// @namespace      https://github.com/vanisoul/tampermonkey-typescript
// @version        2.2.0
// @description    巴哈主站與論壇新增動畫瘋答題入口，手動作答
// @author         Vanisoul
// @match          https://www.gamer.com.tw/*
// @match          https://forum.gamer.com.tw/*
// @connect        ani.gamer.com.tw
// @connect        api.gamer.com.tw
// @connect        home.gamer.com.tw
// @grant          GM_xmlhttpRequest
// @grant          GM_registerMenuCommand
// @grant          GM_openInTab
// @noframes
// @run-at         document-idle
// @license        MIT
// @updateHistory  1.0.1 (2024-01-04) 封裝 API, 邏輯未改變
// @updateHistory  1.1.0 (2024-01-12) 改為 react 版本 & 第三方元件使用 MUI
// @updateHistory  1.2.0 (2025-05-30) 適配巴哈姆特新版網站，更新掛載點到左側選單動畫瘋項目附近
// @updateHistory  1.2.1 (2025-05-30) 優化 UX
// @updateHistory  1.3.0 (2025-05-30) 多網站適配：支援主站和論壇站不同的掛載方式
// @updateHistory  2.0.0 (2026-12-04) 改為原生 JS 單檔：主站兩側欄與論壇首頁入口、送答防重複、結果倒數自動關閉、Shadow DOM 樣式隔離
// @updateHistory  2.1.0 (2026-12-05) 題目畫面新增「查閱建議答案」：按下才查詢 X洨妹 動漫通創作並比對題目與選項，只顯示建議、不自動送出
// ==/UserScript==

(() => {
  const GET_URL = "https://ani.gamer.com.tw/ajax/animeGetQuestion.php";
  const ANS_URL = "https://ani.gamer.com.tw/ajax/animeAnsQuestion.php";
  const ANI_HREF = "https://ani.gamer.com.tw";
  const LOGIN_URL = "https://user.gamer.com.tw/login.php";
  const LABEL = "動畫瘋答題";
  const REQUEST_TIMEOUT = 10000;
  const COUNTDOWN_SECONDS = 5;
  const TOAST_MS = 5000;
  const MOUNT_TIMEOUT = 30000;
  const PERSIST_GAP = 500;
  const REMOUNT_LIMIT = 5;
  const REMOUNT_WINDOW = 60000;
  const MSG_UNKNOWN = "送答結果不明，請勿重複作答，請至動畫瘋確認";
  // 查閱建議答案（SPEC §4.8）：固定來源，只 GET、不帶 cookie
  const HINT_LIST_URL = "https://api.gamer.com.tw/home/v2/creation_list.php?owner=blackxblue&page=1&row=10";
  const HINT_ARTICLE_PREFIX = "https://home.gamer.com.tw/artwork.php?sn=";
  const HINT_SOURCE = "X洨妹";
  const HINT_MAX_ARTICLES = 10;
  const LETTERS = ["A", "B", "C", "D"];

  if (window.top !== window.self) return;

  // ---------- 請求層 ----------

  // 回傳 { promise, abort }；任何失敗都 reject { kind, status }，絕不 log 回應內容
  function gmJson(method, url, data, extra) {
    return gmRequest(method, url, data, extra, true);
  }

  // 只讀 GET 取文字（建議答案的來源 HTML）；不帶 cookie
  function gmText(url) {
    return gmRequest("GET", url, null, { anonymous: true }, false);
  }

  function gmRequest(method, url, data, extra, asJson) {
    let settled = false;
    let handle = null;
    let rejectFn = null;
    const promise = new Promise((resolve, reject) => {
      rejectFn = reject;
      const done = (fn, value) => {
        if (settled) return;
        settled = true;
        fn(value);
      };
      const fail = (kind, status) => done(reject, { kind, status });
      const details = {
        method,
        url,
        timeout: REQUEST_TIMEOUT,
        onload: (res) => {
          const status = Number(res?.status) || 0;
          if (status < 200 || status >= 300) return fail("http", status);
          if (!asJson) return done(resolve, typeof res.responseText === "string" ? res.responseText : "");
          let parsed;
          try {
            parsed = JSON.parse(res.responseText);
          } catch {
            return fail("parse", status);
          }
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return fail("parse", status);
          done(resolve, parsed);
        },
        onerror: () => fail("network"),
        ontimeout: () => fail("timeout"),
        onabort: () => fail("abort"),
        ...extra,
      };
      if (data != null) {
        details.data = data;
        details.headers = { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" };
      }
      try {
        handle = GM_xmlhttpRequest(details);
      } catch {
        fail("network");
      }
    });
    const abort = () => {
      if (settled) return;
      try {
        handle?.abort?.();
      } catch {
        // 忽略
      }
      if (!settled) {
        settled = true;
        rejectFn({ kind: "abort" });
      }
    };
    return { promise, abort };
  }

  const isText = (v) => typeof v === "string" && v.trim() !== "";
  const textOr = (v) => (v == null ? "" : String(v).trim());

  function describeLoadFailure(err) {
    switch (err?.kind) {
      case "timeout":
        return "連線逾時";
      case "http":
        return `伺服器回應異常（HTTP ${err.status}）`;
      case "parse":
        return "伺服器回應格式異常";
      default:
        return "網路錯誤";
    }
  }

  // ---------- 狀態 ----------

  // phase：idle | loading | question | loadError | submitting | result
  const state = {
    phase: "idle",
    seq: 0,
    getReq: null,
    question: null,
    error: null,
    result: null,
    countdown: 0,
  };
  // token 只放 closure，不進 DOM、storage 或 log
  let token = null;
  let countdownTimer = 0;
  let lastTrigger = null;
  // 建議答案：只影響題目畫面的建議區，絕不碰 token 與 phase
  // status：idle | loading | ok | error
  const hint = { seq: 0, status: "idle", match: null, message: "", reqs: [] };
  // 已解析成功的文章（sn → 解析結果），只在本次頁面生命週期內有效
  const articleCache = new Map();

  // ---------- UI ----------

  const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
dialog {
  --bg: #fff; --fg: #1f2328; --muted: #57606a; --border: #d0d7de; --accent: #117e96; --accent-fg: #fff;
  --opt-bg: #f6f8fa; --opt-hover: #e7f5f8; --ok: #1a7f37; --warn: #9a6700; --err: #cf222e;
  width: min(720px, calc(100vw - 32px)); max-height: calc(100vh - 32px); padding: 0; border: 1px solid var(--border);
  border-radius: 12px; background: var(--bg); color: var(--fg); box-shadow: 0 12px 40px rgba(0, 0, 0, .3);
  font: 15px/1.6 system-ui, -apple-system, "Segoe UI", "Microsoft JhengHei", "PingFang TC", sans-serif;
}
dialog::backdrop { background: rgba(0, 0, 0, .45); }
.wrap { display: flex; flex-direction: column; max-height: calc(100vh - 34px); }
header { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px;
  border-bottom: 1px solid var(--border); }
h2 { margin: 0; font-size: 18px; font-weight: 700; }
.x { border: 0; background: transparent; color: var(--muted); font-size: 22px; line-height: 1; padding: 4px 8px;
  border-radius: 6px; cursor: pointer; }
.x:hover { background: var(--opt-bg); }
main { padding: 16px; overflow: auto; }
footer { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--border); }
.btn { border: 1px solid var(--border); background: var(--bg); color: var(--fg); padding: 6px 14px; border-radius: 6px;
  font: inherit; cursor: pointer; }
.btn.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }
.btn:focus-visible, .x:focus-visible, .opt:focus-visible, a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.game { margin: 0 0 4px; color: var(--muted); font-size: 14px; }
.q { margin: 0 0 16px; font-size: 17px; font-weight: 600; white-space: pre-wrap; word-break: break-word; }
.opts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.opt { display: flex; gap: 8px; align-items: flex-start; text-align: left; width: 100%; min-height: 48px; padding: 10px 12px;
  border: 1px solid var(--border); border-radius: 8px; background: var(--opt-bg); color: var(--fg); font: inherit;
  cursor: pointer; white-space: normal; word-break: break-word; }
.opt:hover:not(:disabled) { background: var(--opt-hover); border-color: var(--accent); }
.opt:disabled { cursor: not-allowed; opacity: .6; }
.opt b { flex: none; color: var(--accent); }
.status { margin: 0; color: var(--muted); }
.box { padding: 12px 14px; border-radius: 8px; border: 1px solid var(--border); border-left-width: 4px; }
.box.ok { border-left-color: var(--ok); }
.box.warn { border-left-color: var(--warn); }
.box.err { border-left-color: var(--err); }
.box h3 { margin: 0 0 4px; font-size: 16px; }
.box p { margin: 0; white-space: pre-wrap; word-break: break-word; }
.box a { color: var(--accent); }
.cd { margin: 12px 0 0; color: var(--muted); font-size: 13px; }
.opt.hinted { border-color: var(--ok); box-shadow: inset 0 0 0 1px var(--ok); }
.opt .tag { flex: none; margin-left: auto; padding: 0 6px; border-radius: 4px; background: var(--ok); color: var(--bg);
  font-size: 12px; line-height: 20px; }
.hint { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; margin-top: 16px; }
.hint-out:empty { display: none; }
.hint-out { width: 100%; }
.hint-out p { margin: 0; white-space: pre-wrap; word-break: break-word; }
.hint-out a { color: var(--accent); }
.toast { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; display: flex; flex-direction: column; gap: 8px;
  max-width: min(420px, calc(100vw - 32px)); pointer-events: none; }
.toast div { padding: 10px 14px; border-radius: 8px; background: #24292f; color: #fff; box-shadow: 0 6px 20px rgba(0, 0, 0, .3);
  font: 14px/1.5 system-ui, -apple-system, "Segoe UI", "Microsoft JhengHei", "PingFang TC", sans-serif;
  white-space: pre-wrap; word-break: break-word; pointer-events: auto; }
@media (max-width: 599px) {
  dialog { width: 100vw; max-width: 100vw; height: 100vh; height: 100dvh; max-height: none; margin: 0; border-radius: 0; }
  .wrap { height: 100%; max-height: none; }
  main { flex: 1; }
  .opts { grid-template-columns: 1fr; }
}
@media (prefers-color-scheme: dark) {
  dialog { --bg: #1c2128; --fg: #e6edf3; --muted: #9da7b3; --border: #3d444d; --accent: #3fb6cf; --accent-fg: #0d1117;
    --opt-bg: #262c36; --opt-hover: #1f3a44; --ok: #3fb950; --warn: #d29922; --err: #f85149; }
  .toast div { background: #e6edf3; color: #1f2328; }
}
`;

  let ui = null;

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [key, value] of Object.entries(attrs)) {
        if (value == null || value === false) continue;
        if (key === "text") node.textContent = value;
        else if (key === "class") node.className = value;
        else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
        else node.setAttribute(key, value === true ? "" : value);
      }
    }
    if (children) for (const child of children) if (child) node.append(child);
    return node;
  }

  function ensureUi() {
    if (ui?.host.isConnected) return ui;
    const host = el("div", { "data-gq-host": "" });
    const root = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = CSS;
    const title = el("h2", { id: "gq-title", text: LABEL });
    const body = el("main", { "aria-live": "polite" });
    const footer = el("footer");
    const closeX = el("button", { type: "button", class: "x", "aria-label": "關閉", title: "關閉", text: "×" });
    const dialog = el("dialog", { "aria-labelledby": "gq-title" }, [
      el("div", { class: "wrap" }, [el("header", null, [title, closeX]), body, footer]),
    ]);
    const toast = el("div", { class: "toast", "aria-live": "polite", role: "status" });
    closeX.addEventListener("click", () => dialog.close());
    // 點 backdrop：事件目標是 dialog 本身（內容都包在 .wrap 內）
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener("close", onDialogClosed);
    root.append(style, dialog, toast);
    document.body.append(host);
    ui = { host, root, dialog, body, footer, toast };
    return ui;
  }

  function showToast(message) {
    const { toast } = ensureUi();
    const item = el("div", { text: message });
    toast.append(item);
    setTimeout(() => item.remove(), TOAST_MS);
  }

  function render() {
    if (!ui) return;
    const { body, footer } = ui;
    const main = [];
    const actions = [];
    switch (state.phase) {
      case "loading":
        main.push(el("p", { class: "status", text: "載入題目中…" }));
        break;
      case "question": {
        const q = state.question;
        if (q.game) main.push(el("p", { class: "game", text: q.game }));
        main.push(el("p", { class: "q", id: "gq-q", tabindex: "-1", text: q.question }));
        const opts = q.options.map((text, idx) =>
          el(
            "button",
            {
              type: "button",
              class: "opt",
              "data-gq-opt": String(idx),
              "aria-label": `選項 ${LETTERS[idx]}：${text}`,
              onclick: () => submitAnswer(idx),
            },
            [el("b", { text: `${LETTERS[idx]}.` }), el("span", { text })],
          ),
        );
        main.push(
          el("div", { class: "opts", role: "group", "aria-label": "答案選項", "aria-describedby": "gq-q" }, opts),
        );
        main.push(
          el("div", { class: "hint" }, [
            el("button", { type: "button", class: "btn", "data-gq-hint-btn": "", onclick: lookupHint }),
            el("div", { class: "hint-out", "data-gq-hint": "", "aria-live": "polite" }),
          ]),
        );
        break;
      }
      case "submitting":
        main.push(el("p", { class: "status", "data-gq-focus": "", tabindex: "-1", text: "送答中…" }));
        break;
      case "loadError": {
        const err = state.error;
        const children = [el("h3", { text: err.title }), el("p", { text: err.text })];
        if (err.nologin) {
          children.push(
            el("p", null, [
              el("a", { href: LOGIN_URL, target: "_blank", rel: "noopener noreferrer", text: "前往登入巴哈姆特" }),
            ]),
          );
        }
        main.push(el("div", { class: "box warn" }, children));
        if (err.retry) {
          actions.push(el("button", { type: "button", class: "btn primary", text: "重新取題", onclick: startFetch }));
        }
        break;
      }
      case "result": {
        const r = state.result;
        main.push(
          el("div", { class: `box ${r.tone}`, "data-gq-focus": "", tabindex: "-1" }, [
            el("h3", { text: r.title }),
            el("p", { text: r.text }),
          ]),
        );
        // 倒數每秒更新，不讓螢幕閱讀器反覆朗讀
        main.push(
          el("p", {
            class: "cd",
            "data-gq-countdown": "",
            "aria-live": "off",
            text: `${state.countdown} 秒後自動關閉`,
          }),
        );
        break;
      }
      default:
        break;
    }
    const closeBtn = el("button", { type: "button", class: "btn", text: "關閉", onclick: () => ui.dialog.close() });
    actions.push(closeBtn);
    const active = ui.root.activeElement;
    const hadFocus = !!active && ui.dialog.contains(active);
    body.replaceChildren(...main);
    footer.replaceChildren(...actions);
    if (state.phase === "question") renderHint();
    // 原本有焦點的節點被替換時，把焦點留在 dialog 內的合理位置
    if (hadFocus && !(ui.root.activeElement && ui.dialog.contains(ui.root.activeElement))) {
      const target =
        // 題目畫面焦點放題目文字，絕不自動落在選項上（避免連按 Enter 誤送）
        (state.phase === "question" && body.querySelector(".q")) ||
        // 送答中／結果焦點放狀態文字或結果區，不放「關閉」（避免連按 Enter 誤關）
        ((state.phase === "submitting" || state.phase === "result") && body.querySelector("[data-gq-focus]")) ||
        (state.phase === "loadError" && footer.querySelector("button.primary")) ||
        closeBtn;
      target.focus();
    }
  }

  // 只更新建議區與選項標示，不重建題目畫面，也不移動焦點
  function renderHint() {
    if (!ui || state.phase !== "question") return;
    const btn = ui.body.querySelector("[data-gq-hint-btn]");
    const out = ui.body.querySelector("[data-gq-hint]");
    if (!btn || !out) return;
    const loading = hint.status === "loading";
    btn.textContent = loading ? "查詢中…" : hint.status === "idle" ? "查閱建議答案" : "重新查閱建議答案";
    btn.setAttribute("aria-busy", loading ? "true" : "false");
    const q = state.question;
    for (const opt of ui.body.querySelectorAll("button.opt")) {
      const idx = Number(opt.getAttribute("data-gq-opt"));
      const on = hint.status === "ok" && hint.match?.index === idx;
      opt.classList.toggle("hinted", on);
      opt.querySelector(".tag")?.remove();
      if (on) opt.append(el("span", { class: "tag", "aria-hidden": "true", text: "建議" }));
      const label = `選項 ${LETTERS[idx]}：${q.options[idx]}`;
      opt.setAttribute("aria-label", on ? `${label}（建議答案）` : label);
    }
    const nodes = [];
    if (loading) {
      nodes.push(el("p", { class: "status", text: "正在查詢建議答案…" }));
    } else if (hint.status === "ok") {
      const m = hint.match;
      nodes.push(
        el("div", { class: "box ok" }, [
          el("p", {
            text: `建議答案：${LETTERS[m.index]}. ${q.options[m.index]}（來源：${HINT_SOURCE} ${m.date}）`,
          }),
          el("p", null, [
            el("a", {
              href: `${HINT_ARTICLE_PREFIX}${m.sn}`,
              target: "_blank",
              rel: "noopener noreferrer",
              text: "查看來源文章",
            }),
          ]),
          el("p", { class: "status", text: "僅供參考，請自行點選選項作答。" }),
        ]),
      );
    } else if (hint.status === "error") {
      nodes.push(el("div", { class: "box warn" }, [el("p", { text: hint.message })]));
    }
    out.replaceChildren(...nodes);
  }

  function resetHint() {
    hint.seq += 1;
    for (const req of hint.reqs.splice(0)) req.abort();
    hint.status = "idle";
    hint.match = null;
    hint.message = "";
  }

  // 正規化：全形／半形視為相同、大小寫不分、去除空白
  const normalize = (s) =>
    String(s ?? "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/\s+/g, "");

  function taipeiMonthDay(date) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Taipei",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const get = (type) => parts.find((p) => p.type === type)?.value ?? "";
    return `${get("month")}/${get("day")}`;
  }

  // 列表 JSON → [{ sn, date }]；sn 只接受純數字，標題需符合「[動畫瘋]MM/DD 動漫通」
  function parseHintList(data) {
    const list = data?.data?.list;
    if (!Array.isArray(list)) return null;
    const items = [];
    for (const item of list.slice(0, HINT_MAX_ARTICLES)) {
      const sn = String(item?.csn ?? "");
      const title = String(item?.title ?? "").normalize("NFKC");
      const m = title.match(/^\s*\[動畫瘋\]\s*(\d{1,2})\/(\d{1,2})\s*動漫通\s*$/);
      if (!/^\d{1,12}$/.test(sn) || !m) continue;
      items.push({ sn, date: `${m[1].padStart(2, "0")}/${m[2].padStart(2, "0")}` });
    }
    return items;
  }

  // 文章 HTML → { question, options[4], answer }；無法解析回傳 null。
  // 以 DOMParser 解析，節點不插入頁面、script 不執行；只讀 text node。
  function parseArticle(html) {
    let doc;
    try {
      doc = new DOMParser().parseFromString(html, "text/html");
    } catch {
      return null;
    }
    const root = doc.getElementById("article_content");
    if (!root) return null;
    const chunks = [];
    const BLOCK = /^(DIV|P|LI|UL|OL|H[1-6]|TR|TABLE|BLOCKQUOTE|SECTION|ARTICLE)$/;
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) chunks.push(child.nodeValue);
        else if (child.nodeType === 1) {
          const tag = child.tagName.toUpperCase();
          if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT" || tag === "TEMPLATE") continue;
          if (tag === "BR") {
            chunks.push("\n");
            continue;
          }
          const block = BLOCK.test(tag);
          if (block) chunks.push("\n");
          walk(child);
          if (block) chunks.push("\n");
        }
      }
    };
    walk(root);
    const lines = chunks
      .join("")
      .split("\n")
      .map((line) => line.normalize("NFKC").trim())
      .filter(Boolean);
    let question = null;
    let answer = null;
    const options = [];
    for (const line of lines) {
      let m = line.match(/^問題\s*:\s*(.+)$/);
      if (m && question == null) {
        question = m[1];
        continue;
      }
      m = line.match(/^([1-4])\s*[.、]\s*(.+)$/);
      if (m && question != null && options[m[1] - 1] == null) {
        options[m[1] - 1] = m[2];
        continue;
      }
      m = line.match(/^a\s*:\s*([1-4])$/i);
      if (m && question != null) answer = Number(m[1]);
    }
    if (!question || answer == null || options.length !== 4 || !options.every((o) => o)) return null;
    return { question, options, answer };
  }

  // 題目完全相等，且文章第 n 個選項的文字對應到目前題目唯一一個選項；不直接使用編號
  function matchArticle(article, q) {
    if (normalize(article.question) !== normalize(q.question)) return -1;
    const want = normalize(article.options[article.answer - 1]);
    const hits = q.options.map((o, i) => (normalize(o) === want ? i : -1)).filter((i) => i >= 0);
    return hits.length === 1 ? hits[0] : -1;
  }

  async function lookupHint() {
    if (state.phase !== "question" || hint.status === "loading") return;
    resetHint();
    const mySeq = hint.seq;
    const q = state.question;
    const alive = () => mySeq === hint.seq && state.phase === "question" && state.question === q && !!ui?.dialog.open;
    const track = (req) => {
      hint.reqs.push(req);
      return req.promise.finally(() => {
        const i = hint.reqs.indexOf(req);
        if (i >= 0) hint.reqs.splice(i, 1);
      });
    };
    hint.status = "loading";
    renderHint();
    let outcome;
    try {
      const items = parseHintList(await track(gmJson("GET", HINT_LIST_URL, null, { anonymous: true, nocache: true })));
      if (!alive()) return;
      if (!items?.length) throw { kind: "format" };
      const today = taipeiMonthDay(new Date());
      const ordered = [...items.filter((it) => it.date === today), ...items.filter((it) => it.date !== today)];
      let parsedAny = false;
      for (const item of ordered) {
        let article = articleCache.get(item.sn);
        if (!article) {
          const html = await track(gmText(`${HINT_ARTICLE_PREFIX}${item.sn}`));
          if (!alive()) return;
          article = parseArticle(html);
          // 只快取解析成功的文章；無法解析（可能剩發文或維護中）留待重試時重抓
          if (article) articleCache.set(item.sn, article);
        }
        if (!article) continue;
        parsedAny = true;
        const index = matchArticle(article, q);
        if (index >= 0) {
          outcome = { status: "ok", match: { index, sn: item.sn, date: item.date } };
          break;
        }
      }
      if (!outcome) {
        outcome = parsedAny
          ? { status: "error", message: "找不到相符題目" }
          : { status: "error", message: "來源格式無法解析" };
      }
    } catch (err) {
      if (!alive()) return;
      outcome =
        err?.kind === "format" || err?.kind === "parse"
          ? { status: "error", message: "來源格式無法解析" }
          : { status: "error", message: `查閱建議答案失敗：${describeLoadFailure(err)}` };
    }
    if (!alive()) return;
    hint.status = outcome.status;
    hint.match = outcome.match ?? null;
    hint.message = outcome.message ?? "";
    renderHint();
  }

  function clearCountdown() {
    if (countdownTimer) clearInterval(countdownTimer);
    countdownTimer = 0;
  }

  function startCountdown() {
    clearCountdown();
    state.countdown = COUNTDOWN_SECONDS;
    countdownTimer = setInterval(() => {
      state.countdown -= 1;
      if (state.countdown <= 0) {
        clearCountdown();
        ui.dialog.close();
        return;
      }
      const node = ui.body.querySelector("[data-gq-countdown]");
      if (node) node.textContent = `${state.countdown} 秒後自動關閉`;
    }, 1000);
  }

  // ---------- 流程 ----------

  function openDialog(trigger) {
    const { dialog } = ensureUi();
    if (dialog.open) {
      dialog.querySelector("button")?.focus();
      return;
    }
    lastTrigger = trigger instanceof Element ? trigger : document.activeElement;
    dialog.showModal();
    if (state.phase === "submitting") {
      render();
      return;
    }
    startFetch();
  }

  function onDialogClosed() {
    clearCountdown();
    resetHint();
    if (state.phase !== "submitting") {
      state.seq += 1;
      state.getReq?.abort();
      state.getReq = null;
      token = null;
      state.phase = "idle";
      state.question = null;
      state.error = null;
      state.result = null;
    }
    const target = lastTrigger;
    lastTrigger = null;
    if (target?.isConnected && typeof target.focus === "function") {
      try {
        target.focus({ preventScroll: true });
      } catch {
        // 忽略
      }
    }
  }

  function startFetch() {
    if (state.phase === "submitting") return;
    state.getReq?.abort();
    state.seq += 1;
    const mySeq = state.seq;
    token = null;
    resetHint();
    state.phase = "loading";
    state.question = null;
    state.error = null;
    render();
    const req = gmJson("GET", GET_URL, null, { nocache: true });
    state.getReq = req;
    req.promise.then(
      (data) => {
        if (mySeq !== state.seq || !ui?.dialog.open) return;
        state.getReq = null;
        applyQuestion(data);
      },
      (err) => {
        if (mySeq !== state.seq || !ui?.dialog.open) return;
        state.getReq = null;
        state.phase = "loadError";
        const serverSide = err?.kind === "http" || err?.kind === "parse";
        state.error = {
          title: serverSide ? "伺服器回應異常" : "載入問題失敗，請檢查網路連線",
          text: describeLoadFailure(err),
          retry: true,
        };
        render();
      },
    );
  }

  function applyQuestion(data) {
    if (data.nologin) {
      state.phase = "loadError";
      state.error = { title: "請先登入巴哈姆特", text: "登入後再開啟動畫瘋答題。", nologin: true };
    } else if (data.error) {
      state.phase = "loadError";
      state.error = { title: "無法取得題目", text: textOr(data.msg) || "伺服器未提供原因" };
    } else {
      const options = [data.a1, data.a2, data.a3, data.a4];
      if (!isText(data.token) || !options.every(isText)) {
        state.phase = "loadError";
        state.error = { title: "題目格式異常", text: "伺服器回傳的題目缺少必要欄位，請稍後再試。", retry: true };
      } else {
        token = data.token;
        resetHint();
        state.phase = "question";
        state.question = { game: textOr(data.game), question: textOr(data.question), options };
      }
    }
    render();
  }

  function submitAnswer(idx) {
    // 同步鎖定：只有 question 狀態且持有 token 時才送出一次
    if (state.phase !== "question" || !token) return;
    const sendToken = token;
    token = null;
    resetHint();
    state.phase = "submitting";
    for (const btn of ui.body.querySelectorAll("button.opt")) btn.disabled = true;
    render();
    const body = `token=${encodeURIComponent(sendToken)}&ans=${idx + 1}`;
    // 送答不 abort：關閉 dialog 後仍等待回應
    gmJson("POST", ANS_URL, body).promise.then(
      (data) => finishSubmit(interpretAnswer(data)),
      () => finishSubmit({ tone: "warn", title: "送答結果不明", text: MSG_UNKNOWN }),
    );
  }

  function interpretAnswer(data) {
    if (data.error) {
      return { tone: "err", title: "送答結果", text: textOr(data.msg) || "伺服器未提供訊息" };
    }
    const text = textOr(data.gift) || textOr(data.msg) || "已送出，結果不明，請至動畫瘋確認";
    return { tone: "ok", title: "已送出答案", text };
  }

  function finishSubmit(result) {
    state.question = null;
    if (ui?.dialog.open) {
      state.phase = "result";
      state.result = result;
      state.countdown = COUNTDOWN_SECONDS;
      render();
      startCountdown();
    } else {
      state.phase = "idle";
      state.result = null;
      showToast(`${LABEL}｜${result.title}：${result.text}`);
    }
  }

  // ---------- 入口 ----------

  function bindEntry(node) {
    node.setAttribute("data-gq-entry", "");
    node.setAttribute("role", "button");
    node.setAttribute("tabindex", "0");
    node.setAttribute("aria-label", LABEL);
    node.setAttribute("title", LABEL);
    node.addEventListener("click", (event) => {
      event.preventDefault();
      openDialog(node);
    });
    node.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
        event.preventDefault();
        openDialog(node);
      }
    });
    return node;
  }

  function forumIcon() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: "24", height: "24", "aria-hidden": "true" })) {
      svg.setAttribute(k, v);
    }
    svg.setAttribute("focusable", "false");
    svg.style.flex = "none";
    const rect = document.createElementNS(ns, "rect");
    for (const [k, v] of Object.entries({
      x: "3",
      y: "3",
      width: "18",
      height: "18",
      rx: "4",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.8",
    })) {
      rect.setAttribute(k, v);
    }
    const text = document.createElementNS(ns, "text");
    for (const [k, v] of Object.entries({
      x: "12",
      y: "16.2",
      "text-anchor": "middle",
      "font-size": "11",
      "font-weight": "700",
      fill: "currentColor",
    })) {
      text.setAttribute(k, v);
    }
    text.textContent = "答";
    svg.append(rect, text);
    return svg;
  }

  // 主站：兩個側欄（展開抽屜、收合列）各掛一個
  function mountMain() {
    const containers = document.querySelectorAll(".main-sidebar__left, .main-sidebar__brief");
    let targets = 0;
    let mounted = 0;
    for (const container of containers) {
      const link = container.querySelector(`a.sidenav-section__link[href="${ANI_HREF}"]`);
      const li = link?.closest("li.sidenav-section__item");
      if (!li?.parentElement) continue;
      targets += 1;
      if (li.parentElement.querySelector(":scope > li > [data-gq-entry]")) {
        mounted += 1;
        continue;
      }
      const a = bindEntry(
        el("a", { class: "sidenav-section__link", "data-collapse-tippy": LABEL, style: "cursor:pointer" }, [
          el("div", { class: "sidenav__icon service__icon icon-ani" }),
          el("p", { class: "sidenav-section__title", text: LABEL }),
        ]),
      );
      li.after(el("li", { class: "sidenav-section__item" }, [a]));
      mounted += 1;
    }
    return { containers: containers.length, targets, mounted };
  }

  // 論壇首頁（React 新版）：aside 內動畫瘋項目後面
  function mountForumHome(canInsert) {
    const links = [...document.querySelectorAll(`aside a[href="${ANI_HREF}"]`)];
    let inserted = 0;
    let missing = 0;
    for (const link of links) {
      const li = link.closest("li");
      const list = li?.parentElement;
      if (!list || list.querySelector(":scope > li > [data-gq-entry]")) continue;
      if (!canInsert()) {
        missing += 1;
        continue;
      }
      const a = bindEntry(el("a", { class: link.className }, [forumIcon()]));
      // 只有展開抽屜（官方項目帶文字）才加文字；間距對齊官方 12px
      if (link.textContent.trim()) a.append(el("span", { text: LABEL, style: "margin-left:12px" }));
      li.after(el("li", null, [a]));
      inserted += 1;
    }
    return { targets: links.length, inserted, missing };
  }

  // 論壇 B/C 頁：p.TOP-btn 存在才掛
  function mountTopBtn() {
    const bar = document.querySelector("p.TOP-btn");
    if (!bar) return { targets: 0, mounted: 0 };
    if (!bar.querySelector(":scope > [data-gq-entry]")) {
      const a = bindEntry(el("a", { class: "gq-topbtn", "data-tooltiptext": LABEL }, [forumIcon()]));
      a.append(el("span", { class: "text-tooltip", text: LABEL }));
      a.style.cssText = "display:inline-flex;align-items:center;justify-content:center;cursor:pointer;color:inherit";
      bar.append(a);
    }
    return { targets: 1, mounted: 1 };
  }

  function startMounting() {
    let observer = null;
    let scheduled = false;
    let lastRun = 0;
    let persistent = false;
    let stopped = false;
    let forumEverMounted = false;
    const remounts = [];

    const stop = () => {
      stopped = true;
      observer?.disconnect();
      observer = null;
    };

    // 論壇首頁補回上限：每分鐘最多 REMOUNT_LIMIT 次
    const canInsert = () => {
      if (!forumEverMounted) return true;
      const now = Date.now();
      while (remounts.length && now - remounts[0] > REMOUNT_WINDOW) remounts.shift();
      if (remounts.length >= REMOUNT_LIMIT) return false;
      remounts.push(now);
      return true;
    };

    const run = () => {
      scheduled = false;
      if (stopped) return;
      lastRun = Date.now();
      const main = mountMain();
      const home = mountForumHome(canInsert);
      mountTopBtn();
      if (home.targets > 0) {
        persistent = true;
        if (home.inserted > 0) forumEverMounted = true;
        if (home.missing > 0) {
          console.debug("[gamer-question] 論壇首頁入口補回次數已達上限，停止監看；可改用選單開啟");
          stop();
        }
        return;
      }
      if (persistent) return;
      const mainDone = main.containers >= 2 && main.targets === main.containers && main.mounted === main.targets;
      // TOP-btn 掛上不影響側欄判斷；側欄未完成就繼續監看到逾時
      if (mainDone) stop();
    };

    const schedule = () => {
      if (scheduled || stopped) return;
      scheduled = true;
      const wait = persistent ? Math.max(0, lastRun + PERSIST_GAP - Date.now()) : 0;
      setTimeout(() => requestAnimationFrame(run), wait);
    };

    run();
    if (stopped) return;
    observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => {
      if (persistent || stopped) return;
      // 背景分頁 rAF 暫停時仍能掛上：停止前同步再跑一次
      run();
      if (!persistent) stop();
    }, MOUNT_TIMEOUT);
  }

  // ---------- 啟動 ----------

  if (typeof GM_registerMenuCommand === "function") {
    GM_registerMenuCommand("開啟動畫瘋答題", () => openDialog(null));
    GM_registerMenuCommand("贊助", () => GM_openInTab("https://p.ecpay.com.tw/599195F", { active: true }));
  }
  if (document.body) startMounting();
  else document.addEventListener("DOMContentLoaded", startMounting, { once: true });
})();
