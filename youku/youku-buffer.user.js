// ==UserScript==
// @name         優酷緩衝調整
// @namespace    https://github.com/vanisoul/tampermonkey-typescript
// @version      2.1.0
// @description  調整優酷播放器緩衝時間（預設 250 秒）；尚未實站測試，待訂閱後驗證
// @author       Vanisoul
// @match        https://v.youku.com/*
// @run-at       document-idle
// @noframes
// @license      MIT
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        GM_unregisterMenuCommand
// @updateHistory    1.0.0 (2024-02-14) 建立 youku BufferTime Change
// @updateHistory    2.0.0 (2026-12-05) 改寫為原生 JS：不再掛勾播放事件、每秒補回緩衝設定、提示改用吐司、驗證選單輸入、快捷鍵不干擾輸入（尚未實站測試，待訂閱後驗證）
// ==/UserScript==

(function () {
  "use strict";

  // ── 常數 ──
  const INSTANCE_FLAG = Symbol.for("vanisoul.youku-buffer");
  const BUFFER_KEY = "bufferTime";
  const SHORTCUT_KEY = "key";
  const DEFAULT_BUFFER = 250;
  const DEFAULT_SHORTCUT = "v";
  const MIN_BUFFER = 10;
  const MAX_BUFFER = 1800;
  const POLL_MS = 1000;
  const TOAST_MS = 3000;
  const MAX_Z_INDEX = "2147483647";

  // ── 純函式：設定驗證 ──
  // 選單輸入的 bufferTime：只接受十進位整數字串，範圍 10–1800。
  function parseBufferInput(raw) {
    if (typeof raw !== "string") return null;
    const text = raw.trim();
    if (!/^\d+$/.test(text)) return null;
    const value = Number(text);
    return value >= MIN_BUFFER && value <= MAX_BUFFER ? value : null;
  }

  // 選單輸入的 key：去掉前後空白後剛好一個 code point。
  function parseShortcutInput(raw) {
    if (typeof raw !== "string") return null;
    const text = raw.trim();
    return Array.from(text).length === 1 ? text : null;
  }

  // 已存的 bufferTime：只要是大於 0 的有限數就原樣套用（不夾到範圍內）。
  function isUsableStoredBuffer(value) {
    return typeof value === "number" && Number.isFinite(value) && value > 0;
  }

  function formatBufferLength(value) {
    return (Math.round(value * 10) / 10).toFixed(1);
  }

  // ── 狀態（啟動時讀一次，之後只由本分頁選單更新） ──
  const state = {
    bufferTime: DEFAULT_BUFFER,
    shortcut: DEFAULT_SHORTCUT,
    shortcutValid: true,
    menuIds: [],
  };

  function loadSettings() {
    state.bufferTime = GM_getValue(BUFFER_KEY, DEFAULT_BUFFER);
    const shortcut = parseShortcutInput(GM_getValue(SHORTCUT_KEY, DEFAULT_SHORTCUT));
    state.shortcutValid = shortcut !== null;
    state.shortcut = shortcut === null ? DEFAULT_SHORTCUT : shortcut;
  }

  // ── 播放器存取（每次重新取值，不快取） ──
  function getVideoPlayer() {
    try {
      const player = unsafeWindow.videoPlayer;
      return player !== null && (typeof player === "object" || typeof player === "function") ? player : null;
    } catch (_) {
      return null;
    }
  }

  // 回傳去重後的播放核心候選，順序固定為 _core、_proxy.player。
  function getCoreCandidates(videoPlayer) {
    const result = [];
    try {
      const core = videoPlayer?.context?.core;
      for (const read of [() => core?._core, () => core?._proxy?.player]) {
        let candidate;
        try {
          candidate = read();
        } catch (_) {
          continue;
        }
        if (candidate !== null && typeof candidate === "object" && !result.includes(candidate)) result.push(candidate);
      }
    } catch (_) {
      // 播放器結構不符時視為沒有候選。
    }
    return result;
  }

  function readBufferLength(videoPlayer) {
    for (const player of getCoreCandidates(videoPlayer)) {
      try {
        const length = player?.mediaEngine?.lastBufferInfo?.video?.bufferLength;
        if (typeof length === "number" && Number.isFinite(length)) return length;
      } catch (_) {
        // 換下一個候選。
      }
    }
    return null;
  }

  function applyToConfig(config, target) {
    if (config === null || typeof config !== "object" || Object.keys(config).length === 0) return;
    for (const prop of ["maxBufferLength", "maxDecodeBufferLength"]) {
      try {
        if (typeof config[prop] !== "undefined" && config[prop] !== target) config[prop] = target;
      } catch (_) {
        // 單一屬性失敗不影響其他屬性。
      }
    }
  }

  function applyBuffer() {
    try {
      const target = state.bufferTime;
      if (!isUsableStoredBuffer(target)) return;
      const videoPlayer = getVideoPlayer();
      if (!videoPlayer) return;
      for (const player of getCoreCandidates(videoPlayer)) {
        try {
          const timelines = player?.mainController?.timelineList;
          if (!Array.isArray(timelines)) continue;
          for (const timeline of timelines) {
            try {
              applyToConfig(timeline?.config, target);
            } catch (_) {
              // 換下一個 timeline。
            }
          }
        } catch (_) {
          // 換下一個候選。
        }
      }
    } catch (_) {
      // 任何例外都不能中斷輪詢。
    }
  }

  // ── 吐司（Shadow DOM，需要時才建立 host） ──
  const toast = { host: null, text: null, timer: null };

  function toastContainer() {
    const full = document.fullscreenElement;
    if (full && String(full.tagName).toUpperCase() !== "VIDEO") return full;
    return document.body || document.documentElement;
  }

  function ensureToastHost() {
    if (toast.host) return toast.host;
    const host = document.createElement("div");
    host.setAttribute("role", "status");
    host.setAttribute("aria-live", "polite");
    // host 仍在網站的 light DOM，樣式全部加上 !important；先 all: initial 清掉網站可能套到 div 的樣式。
    // 以左右撑滿加 flex 置中，讓內層 .toast 的 max-width: 80vw 真正生效。
    for (const [name, value] of [
      ["all", "initial"],
      ["position", "fixed"],
      ["left", "0"],
      ["right", "0"],
      ["bottom", "12%"],
      ["display", "flex"],
      ["justify-content", "center"],
      ["z-index", MAX_Z_INDEX],
      ["pointer-events", "none"],
    ]) {
      host.style.setProperty(name, value, "important");
    }
    const root = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent =
      ".toast{box-sizing:border-box;max-width:80vw;padding:10px 16px;border-radius:8px;" +
      "background:rgba(0,0,0,.82);color:#fff;font:14px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif;" +
      "white-space:pre-wrap;box-shadow:0 4px 16px rgba(0,0,0,.35);pointer-events:none}";
    const text = document.createElement("div");
    text.className = "toast";
    root.appendChild(style);
    root.appendChild(text);
    toast.host = host;
    toast.text = text;
    return host;
  }

  function showToast(message) {
    try {
      const host = ensureToastHost();
      toast.text.textContent = String(message);
      const container = toastContainer();
      if (container && host.parentNode !== container) container.appendChild(host);
      if (toast.timer !== null) clearTimeout(toast.timer);
      toast.timer = setTimeout(hideToast, TOAST_MS);
    } catch (_) {
      // 吐司失敗不影響其他功能。
    }
  }

  function hideToast() {
    toast.timer = null;
    try {
      if (toast.host && toast.host.parentNode) toast.host.parentNode.removeChild(toast.host);
    } catch (_) {
      // 忽略。
    }
  }

  function onFullscreenChange() {
    try {
      if (!toast.host || !toast.host.parentNode || toast.timer === null) return;
      const container = toastContainer();
      if (container && toast.host.parentNode !== container) container.appendChild(toast.host);
    } catch (_) {
      // 忽略。
    }
  }

  // ── 快捷鍵 ──
  function isEditableNode(node) {
    if (!node || typeof node !== "object" || node.nodeType !== 1) return false;
    const tag = String(node.tagName || "").toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (node.isContentEditable === true) return true;
    const getAttr = typeof node.getAttribute === "function" ? (name) => node.getAttribute(name) : () => null;
    const editable = getAttr("contenteditable");
    if (editable !== null && String(editable).toLowerCase() !== "false") return true;
    const role = getAttr("role");
    return role !== null && String(role).toLowerCase() === "textbox";
  }

  function eventNodes(event) {
    let nodes = [];
    try {
      if (typeof event.composedPath === "function") nodes = Array.from(event.composedPath() || []);
    } catch (_) {
      nodes = [];
    }
    if (nodes.length === 0) {
      for (let node = event.target; node; node = node.parentNode) nodes.push(node);
    } else if (event.target && !nodes.includes(event.target)) {
      nodes.unshift(event.target);
    }
    return nodes;
  }

  function shouldHandleShortcut(event, shortcut) {
    if (!event || typeof event.key !== "string") return false;
    if (event.isComposing || event.keyCode === 229 || event.repeat) return false;
    if (event.ctrlKey || event.altKey || event.metaKey) return false;
    if (event.key.toLowerCase() !== String(shortcut).toLowerCase()) return false;
    return !eventNodes(event).some(isEditableNode);
  }

  function bufferStatusMessage() {
    const videoPlayer = getVideoPlayer();
    let message;
    if (!videoPlayer) {
      message = "找不到優酷播放器";
    } else {
      const length = readBufferLength(videoPlayer);
      message =
        length === null
          ? "讀不到緩衝資訊（播放器結構可能已改版）"
          : `目前緩衝：${formatBufferLength(length)} 秒${settingNote()}`;
    }
    if (!isUsableStoredBuffer(state.bufferTime)) message += "；目前設定值無效，未套用";
    return message;
  }

  // 有效時顯示「（設定 N 秒）」；無效時只列出已存的原值，字串加引號，避免看起來像已套用。
  function settingNote() {
    const value = state.bufferTime;
    if (isUsableStoredBuffer(value)) return `（設定 ${value} 秒）`;
    return `（已存的設定值 ${typeof value === "string" ? `"${value}"` : String(value)}）`;
  }

  function onKeydown(event) {
    try {
      if (!shouldHandleShortcut(event, state.shortcut)) return;
      showToast(bufferStatusMessage());
    } catch (_) {
      // 快捷鍵錯誤不影響網站。
    }
  }

  // ── 選單 ──
  function bufferMenuText() {
    const value = state.bufferTime;
    if (isUsableStoredBuffer(value)) return `設定Buffer時間（目前 ${value} 秒）`;
    const shown = typeof value === "number" ? `${value} 秒` : String(value);
    return `設定Buffer時間（目前 ${shown}（無效，未套用））`;
  }

  function shortcutMenuText() {
    const suffix = state.shortcutValid ? "" : "（已存的值無效）";
    return `設定查看目前 video buffer 按鈕（目前 ${state.shortcut}${suffix}）`;
  }

  function onBufferMenu() {
    try {
      const raw = prompt("請輸入Buffer時間（10–1800 秒）", String(state.bufferTime));
      if (raw === null || raw === "") return;
      const value = parseBufferInput(raw);
      if (value === null) {
        showToast("請輸入 10–1800 的整數");
        return;
      }
      GM_setValue(BUFFER_KEY, value);
      state.bufferTime = value;
      applyBuffer();
      showToast(`已設定Buffer時間為 ${value} 秒`);
      refreshMenu();
    } catch (_) {
      // 選單錯誤不影響其他功能。
    }
  }

  function onShortcutMenu() {
    try {
      const raw = prompt("請輸入觸發鍵（一個字）", state.shortcut);
      if (raw === null || raw === "") return;
      const value = parseShortcutInput(raw);
      if (value === null) {
        showToast("只能輸入一個字");
        return;
      }
      GM_setValue(SHORTCUT_KEY, value);
      state.shortcut = value;
      state.shortcutValid = true;
      showToast(`已設定觸發鍵為 ${value}`);
      refreshMenu();
    } catch (_) {
      // 選單錯誤不影響其他功能。
    }
  }

  function registerMenu() {
    // 逐項保存 id，第二項失敗時下次仍能取消第一項。
    state.menuIds = [];
    state.menuIds.push(GM_registerMenuCommand(bufferMenuText(), onBufferMenu));
    state.menuIds.push(GM_registerMenuCommand(shortcutMenuText(), onShortcutMenu));
    state.menuIds.push(GM_registerMenuCommand("贊助", () => GM_openInTab("https://p.ecpay.com.tw/599195F", { active: true })));
  }

  // 在存檔、套用與吐司之後才呼叫；選單 API 丟例外時只影響選單文字，不影響前面的步驟。
  function refreshMenu() {
    for (const id of state.menuIds) {
      try {
        GM_unregisterMenuCommand(id);
      } catch (_) {
        // 管理器不支援時仍繼續重新註冊。
      }
    }
    try {
      registerMenu();
    } catch (_) {
      // 重新註冊失敗時保留已存的設定與輪詢。
    }
  }

  // ── 啟動 ──
  function claimInstance() {
    try {
      if (unsafeWindow[INSTANCE_FLAG]) return false;
      Object.defineProperty(unsafeWindow, INSTANCE_FLAG, { value: true, enumerable: false, configurable: false });
    } catch (_) {
      // 無法設定旗標時仍照常執行（等同舊版沒有防護）。
    }
    return true;
  }

  function bootstrap() {
    if (!claimInstance()) return;
    loadSettings();
    try {
      registerMenu();
    } catch (_) {
      // 選單失敗不影響緩衝套用。
    }
    document.addEventListener("keydown", onKeydown, true);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    applyBuffer();
    setInterval(applyBuffer, POLL_MS);
  }

  /* TEST_EXPORTS */
  bootstrap();
})();
