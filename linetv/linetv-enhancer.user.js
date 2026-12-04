// ==UserScript==
// @name         Line TV 增強功能
// @namespace    https://greasyfork.org/users/429936
// @version      2.0.0
// @description  LINE TV 隱藏暫停廣告與快捷鍵快轉
// @author       Vanisoul
// @match        https://www.linetv.tw/*
// @license      MIT
// @noframes
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addStyle
// @grant        GM_registerMenuCommand
// @grant        GM_addValueChangeListener
// ==/UserScript==

(() => {
  "use strict";

  // ---------- 設定 ----------
  const KEY_AD = "lineTvAdSkipEnabled";
  const KEY_SKIP = "lineTvVideoSkipEnabled";
  const KEY_HOTKEY = "lineTvSkipHotkey";
  const KEY_SECONDS = "lineTvSkipSeconds";

  const DEFAULT_HOTKEY = "j";
  const DEFAULT_SECONDS = 90;
  const RESERVED_KEYS = ["m", "f"];
  const SECONDS_CYCLE = [30, 60, 90, 120];

  const normalizeBoolean = (value) => (typeof value === "boolean" ? value : true);

  const normalizeHotkey = (value) => {
    if (typeof value !== "string") return DEFAULT_HOTKEY;
    const key = value.toLowerCase();
    if (!/^[a-z]$/.test(key) || RESERVED_KEYS.includes(key)) return DEFAULT_HOTKEY;
    return key;
  };

  const normalizeSeconds = (value) =>
    typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 300 ? value : DEFAULT_SECONDS;

  const NORMALIZERS = {
    [KEY_AD]: normalizeBoolean,
    [KEY_SKIP]: normalizeBoolean,
    [KEY_HOTKEY]: normalizeHotkey,
    [KEY_SECONDS]: normalizeSeconds,
  };

  // 正規化只在讀取時進行，不寫回 GM
  const readSetting = (key) => NORMALIZERS[key](GM_getValue(key));

  const state = {
    adHidden: readSetting(KEY_AD),
    skipEnabled: readSetting(KEY_SKIP),
    hotkey: readSetting(KEY_HOTKEY),
    seconds: readSetting(KEY_SECONDS),
  };

  const STATE_FIELD = {
    [KEY_AD]: "adHidden",
    [KEY_SKIP]: "skipEnabled",
    [KEY_HOTKEY]: "hotkey",
    [KEY_SECONDS]: "seconds",
  };

  // ---------- 隱藏暫停廣告 ----------
  // 樣式只注入一次（不依賴 GM_addStyle 的回傳值），開關只切換 <html> 上的屬性
  const HIDE_PAUSE_AD_ATTR = "data-linetv-enhancer-hide-pause-ad";
  const PAUSE_AD_CSS = `html[${HIDE_PAUSE_AD_ATTR}] .vjs-overlay-pause-ad { display: none !important; }`;

  const applyPauseAdStyle = () => {
    const root = document.documentElement;
    if (!root) return;
    if (state.adHidden) root.setAttribute(HIDE_PAUSE_AD_ATTR, "");
    else root.removeAttribute(HIDE_PAUSE_AD_ATTR);
  };

  // ---------- 吐司 ----------
  const TOAST_VISIBLE_MS = 2000;
  const TOAST_FADE_MS = 300;
  const TOAST_CSS = `
    :host {
      all: initial !important;
      position: fixed !important;
      top: 20px !important;
      right: 20px !important;
      z-index: 2147483647 !important;
      pointer-events: none !important;
      display: block !important;
    }
    :host(.in-fullscreen) { position: absolute !important; }
    .toast {
      background: rgba(0, 0, 0, 0.8);
      color: #fff;
      font-size: 14px;
      font-weight: 500;
      line-height: 1.4;
      font-family: system-ui, -apple-system, "Segoe UI", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif;
      padding: 12px 20px;
      border-radius: 8px;
      white-space: nowrap;
      pointer-events: none;
      opacity: 1;
      transition: opacity ${TOAST_FADE_MS}ms ease;
    }
    .toast.hide { opacity: 0; }
  `;

  let toastHost = null;
  let toastTimers = [];

  const clearToastTimers = () => {
    for (const id of toastTimers) clearTimeout(id);
    toastTimers = [];
  };

  const removeToast = () => {
    clearToastTimers();
    if (toastHost && toastHost.isConnected) toastHost.remove();
    toastHost = null;
  };

  const showToast = (message) => {
    removeToast();
    const fullscreenElement = document.fullscreenElement;
    if (fullscreenElement && fullscreenElement.tagName === "VIDEO") return;
    const parent = fullscreenElement || document.body;
    if (!parent) return;

    const host = document.createElement("div");
    host.setAttribute("data-linetv-enhancer-toast", "");
    if (fullscreenElement) host.classList.add("in-fullscreen");
    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = TOAST_CSS;
    const box = document.createElement("div");
    box.className = "toast";
    box.setAttribute("role", "status");
    box.textContent = message;
    shadow.append(style, box);
    parent.appendChild(host);
    toastHost = host;

    toastTimers.push(
      setTimeout(() => {
        box.classList.add("hide");
        toastTimers.push(
          setTimeout(() => {
            if (toastHost === host) removeToast();
            else if (host.isConnected) host.remove();
          }, TOAST_FADE_MS),
        );
      }, TOAST_VISIBLE_MS),
    );
  };

  // ---------- 快捷鍵快轉 ----------
  const isEditableTarget = (event) => {
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    let node = path.length > 0 ? path[0] : event.target;
    if (node && node.nodeType !== Node.ELEMENT_NODE) node = node.parentElement || null;
    if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
    const tag = node.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (node.isContentEditable) return true;
    return Boolean(node.closest('[role="textbox"]'));
  };

  const onKeyDown = (event) => {
    if (!state.skipEnabled) return;
    if (event.repeat || event.isComposing || event.key === "Process") return;
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    if (typeof event.key !== "string" || event.key.toLowerCase() !== state.hotkey) return;
    if (isEditableTarget(event)) return;

    const video = document.querySelector("video#player_html5_api");
    if (!video || video.tagName !== "VIDEO") return;

    const playerRoot = video.closest(".video-js");
    if (playerRoot && (playerRoot.classList.contains("vjs-ad-playing") || playerRoot.classList.contains("vjs-ad-loading"))) {
      showToast("廣告播放中，未快轉");
      return;
    }
    if (video.paused) {
      showToast("影片暫停中，未快轉");
      return;
    }
    const { duration, currentTime } = video;
    if (!Number.isFinite(duration) || duration <= 0) return;

    const target = Math.min(currentTime + state.seconds, duration - 1);
    if (target <= currentTime) {
      showToast("已接近片尾，未快轉");
      return;
    }

    event.preventDefault();
    video.currentTime = target;
    const skipped =
      target < currentTime + state.seconds ? Math.max(1, Math.round(target - currentTime)) : state.seconds;
    showToast(`⏭️ 快轉 ${skipped} 秒`);
  };

  // ---------- Tampermonkey 選單 ----------
  const MENU_AD = "ad";
  const MENU_SKIP = "skip";
  const MENU_SECONDS = "seconds";
  // GM_registerMenuCommand 第一次回傳的 id；之後用它原地更新文字
  const menuIds = { [MENU_AD]: null, [MENU_SKIP]: null, [MENU_SECONDS]: null };

  const menuText = {
    [MENU_AD]: () => `${state.adHidden ? "✅" : "⬜"} 隱藏暫停廣告`,
    [MENU_SKIP]: () => `${state.skipEnabled ? "✅" : "⬜"} 快轉快捷鍵 ${state.hotkey.toUpperCase()}`,
    [MENU_SECONDS]: () => `⏩ 快轉秒數：${state.seconds} 秒`,
  };

  const nextSeconds = (current) => SECONDS_CYCLE.find((value) => value > current) ?? SECONDS_CYCLE[0];

  const menuHandlers = {
    [MENU_AD]: () => {
      state.adHidden = !state.adHidden;
      GM_setValue(KEY_AD, state.adHidden);
      applyPauseAdStyle();
      renderMenu();
      showToast(state.adHidden ? "已開啟隱藏暫停廣告" : "已關閉隱藏暫停廣告");
    },
    [MENU_SKIP]: () => {
      state.skipEnabled = !state.skipEnabled;
      GM_setValue(KEY_SKIP, state.skipEnabled);
      renderMenu();
      showToast(state.skipEnabled ? "已開啟快轉快捷鍵" : "已關閉快轉快捷鍵");
    },
    [MENU_SECONDS]: () => {
      state.seconds = nextSeconds(state.seconds);
      GM_setValue(KEY_SECONDS, state.seconds);
      renderMenu();
      showToast(`快轉秒數：${state.seconds} 秒`);
    },
  };

  // 第一次註冊不帶 id 並保存回傳值；之後傳入先前回傳的 id 原地更新
  const renderMenu = () => {
    for (const item of [MENU_AD, MENU_SKIP, MENU_SECONDS]) {
      const text = menuText[item]();
      const id = menuIds[item];
      const result =
        id === null || id === undefined
          ? GM_registerMenuCommand(text, menuHandlers[item])
          : GM_registerMenuCommand(text, menuHandlers[item], { id });
      if (id === null || id === undefined) menuIds[item] = result;
    }
  };

  // ---------- 跨分頁同步 ----------
  const onValueChange = (key) => {
    state[STATE_FIELD[key]] = readSetting(key);
    applyPauseAdStyle();
    renderMenu();
  };

  // ---------- 初始化（只執行一次） ----------
  GM_addStyle(PAUSE_AD_CSS);
  applyPauseAdStyle();
  renderMenu();
  window.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("fullscreenchange", removeToast);
  for (const key of [KEY_AD, KEY_SKIP, KEY_HOTKEY, KEY_SECONDS]) {
    GM_addValueChangeListener(key, () => onValueChange(key));
  }
})();
