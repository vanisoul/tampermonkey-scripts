// ==UserScript==
// @name         Bilibili 漫畫逾時修正
// @namespace    https://github.com/vanisoul/tampermonkey-typescript
// @version      2.1.0
// @description  延長 Bilibili 漫畫閱讀器 XHR 的 timeout（API 與漫畫圖片），避免慢網路時閱讀器初始化或圖片載入失敗。
// @author       Vanisoul
// @match        https://manga.bilibili.com/*
// @run-at       document-start
// @sandbox      raw
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        GM_unregisterMenuCommand
// @noframes
// @license      MIT
// ==/UserScript==

(function () {
"use strict";

// ── 純函式：設定、延長條件、網址遮蔽、選單內容（不碰 DOM、GM 或網路） ──
const SETTINGS_KEY = "bilibili-manga-timeout-fix:v2:settings";
const TARGET_OPTIONS = Object.freeze([30_000, 60_000, 120_000]);
const DEFAULT_SETTINGS = Object.freeze({ enabled: true, targetMs: 60_000, debug: false });
const LOG_PREFIX = "[BiliManga]";

function normalizeSettings(raw) {
  const source = raw !== null && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return {
    enabled: typeof source.enabled === "boolean" ? source.enabled : DEFAULT_SETTINGS.enabled,
    targetMs: TARGET_OPTIONS.includes(source.targetMs) ? source.targetMs : DEFAULT_SETTINGS.targetMs,
    debug: typeof source.debug === "boolean" ? source.debug : DEFAULT_SETTINGS.debug,
  };
}

/** 回傳要改成的新 timeout；不需要改時回傳 null。0 代表不限時，不動。 */
function extendedTimeout(current, settings) {
  if (!settings.enabled) return null;
  if (typeof current !== "number" || !Number.isFinite(current)) return null;
  return current > 0 && current < settings.targetMs ? settings.targetMs : null;
}

/** 只保留 origin 與 path；有 query 時以 ?<redacted> 取代，並移除 hash（避免 token 外流到 console）。 */
function redactUrl(url, base = "https://manga.bilibili.com/") {
  try {
    const parsed = new URL(String(url), base);
    return `${parsed.origin}${parsed.pathname}${parsed.search ? "?<redacted>" : ""}`;
  } catch {
    return "<invalid-url>";
  }
}

const seconds = (ms) => `${ms / 1000} 秒`;
const nextTarget = (ms) => TARGET_OPTIONS[(TARGET_OPTIONS.indexOf(ms) + 1) % TARGET_OPTIONS.length];

/** 選單項目：標題顯示目前狀態，apply 回傳新設定與吐司訊息。 */
function menuItems(settings) {
  return [
    {
      label: `逾時延長：${settings.enabled ? "開啟" : "關閉"}（點選切換）`,
      apply: (s) => ({ settings: { ...s, enabled: !s.enabled }, message: `逾時延長已${s.enabled ? "關閉" : "開啟"}` }),
    },
    {
      label: `目標逾時：${seconds(settings.targetMs)}（點選切換 30／60／120 秒）`,
      apply: (s) => {
        const targetMs = nextTarget(s.targetMs);
        return { settings: { ...s, targetMs }, message: `目標逾時已改為 ${seconds(targetMs)}` };
      },
    },
    {
      label: `除錯紀錄：${settings.debug ? "開啟" : "關閉"}（點選切換）`,
      apply: (s) => ({ settings: { ...s, debug: !s.debug }, message: `除錯紀錄已${s.debug ? "關閉" : "開啟"}` }),
    },
  ];
}

// ── 頁面 XHR 攔截：每次 send 都讀取記憶體中的目前設定 ──
const PATCH_GUARD = Symbol.for("bilibili-manga-timeout-fix:patched");
const INSTANCE_GUARD = Symbol.for("bilibili-manga-timeout-fix:instance");

/** 在 send 時延長 timeout。同一個 prototype 只 patch 一次，回傳是否這次有 patch。 */
function patchXhr(pageWindow, { getSettings, log }) {
  const proto = pageWindow?.XMLHttpRequest?.prototype;
  if (!proto || proto[PATCH_GUARD]) return false;
  const originalOpen = proto.open;
  const originalSend = proto.send;
  const urls = new WeakMap();
  proto.open = function open(method, url) {
    try { urls.set(this, url); } catch { /* 忽略無法記錄的網址 */ }
    return originalOpen.apply(this, arguments);
  };
  proto.send = function send() {
    try {
      const settings = getSettings();
      const from = this.timeout;
      const to = extendedTimeout(from, settings);
      if (to !== null) {
        this.timeout = to;
        if (settings.debug) {
          log(`${LOG_PREFIX} timeout ${from} → ${to}`, redactUrl(urls.get(this), pageWindow.location?.href));
        }
      }
    } catch { /* 延長失敗時照原樣送出，不影響網站 */ }
    return originalSend.apply(this, arguments);
  };
  Object.defineProperty(proto, PATCH_GUARD, { value: true });
  return true;
}

// ── 不搶焦點、不擋點擊的吐司（Shadow DOM 隔離樣式） ──
const TOAST_CSS = `:host{all:initial}
.toast{position:fixed;top:24px;right:24px;z-index:2147483647;max-width:min(420px,85vw);padding:10px 16px;
 font:14px/1.5 system-ui,sans-serif;color:#fff;background:#1f2d3d;border:1px solid #5bc0eb;border-radius:10px;
 box-shadow:0 4px 16px #0006;pointer-events:none;overflow-wrap:anywhere}
.toast:empty{display:none}`;

function createToast(document, duration = 2500) {
  const host = document.createElement("div");
  host.setAttribute("data-bili-manga-timeout-toast", "");
  const style = document.createElement("style");
  style.textContent = TOAST_CSS;
  const box = document.createElement("div");
  box.className = "toast";
  box.setAttribute("role", "status");
  box.setAttribute("aria-live", "polite");
  host.attachShadow({ mode: "open" }).append(style, box);
  let timer;
  return function show(message) {
    // 只在顯示時掛載；document-start 時可能還沒有 body，就先掛在 documentElement。
    const parent = document.body || document.documentElement;
    if (!parent) {
      document.addEventListener("DOMContentLoaded", () => show(message), { once: true });
      return;
    }
    if (host.parentNode !== parent) parent.append(host);
    const view = document.defaultView;
    view.clearTimeout(timer);
    box.textContent = String(message);
    timer = view.setTimeout(() => { box.textContent = ""; }, duration);
  };
}

// ── 啟動：GM 設定與選單在腳本環境，XHR 攔截在頁面環境（unsafeWindow） ──
function bootstrap({
  pageWindow = typeof unsafeWindow === "undefined" ? globalThis : unsafeWindow,
  gm = {
    getValue: (key) => GM_getValue(key),
    setValue: (key, value) => GM_setValue(key, value),
    registerMenu: (label, callback) => GM_registerMenuCommand(label, callback),
    unregisterMenu: (id) => GM_unregisterMenuCommand(id),
  },
  notify,
  log = console.log.bind(console), // document-start 先綁定原生 console，避免網站之後覆寫
} = {}) {
  if (pageWindow[INSTANCE_GUARD]) return null;
  Object.defineProperty(pageWindow, INSTANCE_GUARD, { value: true });
  // 沒有儲存值（從未存過或儲存一直失敗）或讀取失敗時，沿用 fallback（記憶體中的設定）。
  const load = (fallback) => {
    try {
      const raw = gm.getValue(SETTINGS_KEY);
      return raw === undefined ? fallback : normalizeSettings(raw);
    } catch { return fallback; }
  };
  // send hook 只讀這個記憶體中的設定；本分頁切換後立即生效。
  let settings = load(normalizeSettings());
  let show;
  let menuIds = [];

  function registerMenus() {
    for (const id of menuIds) { try { gm.unregisterMenu(id); } catch { /* 已不存在 */ } }
    menuIds = menuItems(settings).map(({ label }, index) => gm.registerMenu(label, () => {
      // 先重讀儲存值，避免用過期設定覆蓋其他分頁剛存的變更。
      settings = load(settings);
      const result = menuItems(settings)[index].apply(settings);
      settings = normalizeSettings(result.settings);
      try { gm.setValue(SETTINGS_KEY, settings); } catch { /* 儲存失敗時仍套用本頁設定 */ }
      registerMenus();
      try { (show ||= notify || createToast(pageWindow.document))(result.message); } catch { /* 吐司失敗不影響設定 */ }
    }));
    menuIds.push(gm.registerMenu("贊助", () => GM_openInTab("https://p.ecpay.com.tw/599195F", { active: true })));
  }

  const patched = patchXhr(pageWindow, { getSettings: () => settings, log });
  registerMenus();
  return { patched, getSettings: () => settings };
}

/* TEST_EXPORTS */
bootstrap();
})();
