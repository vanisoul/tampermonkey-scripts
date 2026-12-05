// ==UserScript==
// @name         YouTube 快轉
// @namespace    https://github.com/vanisoul/tampermonkey-typescript
// @version      1.1.0
// @description  按觸發鍵（預設 h）讓 YouTube 影片往後跳指定秒數（預設 90 秒），可在 Tampermonkey 選單修改
// @author       Vanisoul
// @license      MIT
// @match        https://www.youtube.com/*
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        GM_addValueChangeListener
// @grant        unsafeWindow
// ==/UserScript==

// 規格：youtube/SPEC.md（2026-12-05 定案）。條文後的 §n 指 SPEC 章節。
// 原生 JS、無框架、無 build；不使用 YouTube 未公開 API 改變播放狀態（§1）。

(function () {
  "use strict";

  // ---------------------------------------------------------------------------
  // 常數（§3.1、§5）
  // ---------------------------------------------------------------------------

  const KEY_TRIGGER = "youtubeEnhancer.triggerKey";
  const KEY_SECONDS = "youtubeEnhancer.skipSeconds";
  const DEFAULT_TRIGGER = "h";
  const DEFAULT_SECONDS = 90;
  const MIN_SECONDS = 1;
  const MAX_SECONDS = 3600;
  const VIDEO_SELECTOR = "#movie_player > div.html5-video-container > video";
  const PLAYER_SELECTOR = "#movie_player";
  const TOAST_MS = 2000;

  // YouTube 衝突鍵集合（§3.1）：設為觸發鍵時警告但仍儲存。
  const CONFLICT_KEYS = new Set([
    // 播放控制
    "k", "j", "l",
    // 介面
    "f", "t", "i", "m", "c",
    // 跳到百分比
    "0", "1", "2", "3", "4", "5", "6", "7", "8", "9",
    // 逐格／速度
    ",", ".", "<", ">",
    // 字幕字型／全景
    "+", "-", "[", "]", "w", "a", "s", "d",
    // 搜尋
    "/",
    // 搭配 Shift
    "n", "p", "?",
  ]);

  const TEXT = {
    skipped: (n) => `+${n} 秒`,
    adShowing: "廣告中，略過",
    triggerSet: (k) => `觸發鍵已設為 ${k}`,
    triggerSetConflict: (k) => `觸發鍵已設為 ${k}（YouTube 也使用此鍵，將由本腳本優先）`,
    triggerInvalid: "觸發鍵只能是 1 個字元",
    secondsSet: (n) => `快轉秒數已設為 ${n} 秒`,
    secondsInvalid: "快轉秒數須為 1～3600 的整數",
    triggerPrompt: "請輸入觸發鍵（1 個字元）",
    secondsPrompt: "請輸入快轉秒數（1～3600 的整數）",
    triggerMenu: (k) => `設定觸發鍵（目前 ${k}）`,
    triggerMenuFixed: "設定觸發鍵",
    secondsMenu: (n) => `設定快轉秒數（目前 ${n} 秒）`,
    secondsMenuFixed: "設定快轉秒數",
  };

  // ---------------------------------------------------------------------------
  // 純函式（不碰 DOM／GM，可單元測試）
  // ---------------------------------------------------------------------------

  /** 剛好 1 個 Unicode code point，且不是控制字元（§3.2）。 */
  function isSingleNonControlChar(s) {
    return typeof s === "string" && [...s].length === 1 && !/\p{C}/u.test(s);
  }

  /**
   * 解析選單輸入的觸發鍵（§3.2 觸發鍵輸入規則）。
   * @returns {{status:"cancel"}|{status:"invalid"}|{status:"ok", key:string, conflict:boolean}}
   */
  function parseTriggerKeyInput(input) {
    if (input === null || input === undefined) return { status: "cancel" };
    const s = String(input).trim();
    if (s === "") return { status: "cancel" };
    if (!isSingleNonControlChar(s)) return { status: "invalid" };
    const key = s.toLowerCase();
    // 以轉小寫後的結果判斷長度（例："İ" 轉小寫後是 2 個 code point），避免存入讀回時會退回預設的值。
    if (!isSingleNonControlChar(key)) return { status: "invalid" };
    return { status: "ok", key, conflict: CONFLICT_KEYS.has(key) };
  }

  /** 全形數字 ０～９ 轉半形。 */
  function toHalfWidthDigits(s) {
    return s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  }

  /**
   * 解析選單輸入的秒數（§3.2 秒數輸入規則）。
   * @returns {{status:"cancel"}|{status:"invalid"}|{status:"ok", seconds:number}}
   */
  function parseSecondsInput(input) {
    if (input === null || input === undefined) return { status: "cancel" };
    const trimmed = String(input).trim();
    if (trimmed === "") return { status: "cancel" };
    const s = toHalfWidthDigits(trimmed);
    if (!/^[0-9]+$/.test(s)) return { status: "invalid" };
    const n = Number.parseInt(s, 10);
    if (!Number.isInteger(n) || n < MIN_SECONDS || n > MAX_SECONDS) return { status: "invalid" };
    return { status: "ok", seconds: n };
  }

  /** 讀取儲存的觸發鍵；不合法時本次用預設值（不覆寫儲存值）（§3.2 讀取儲存值）。 */
  function normalizeStoredTriggerKey(value) {
    if (typeof value !== "string") return DEFAULT_TRIGGER;
    const s = value.trim();
    if (s === "" || !isSingleNonControlChar(s)) return DEFAULT_TRIGGER;
    return s.toLowerCase();
  }

  /** 讀取儲存的秒數；不合法（含字串 "90"）時本次用預設值（§3.2 讀取儲存值）。 */
  function normalizeStoredSeconds(value) {
    if (typeof value !== "number" || !Number.isInteger(value)) return DEFAULT_SECONDS;
    if (value < MIN_SECONDS || value > MAX_SECONDS) return DEFAULT_SECONDS;
    return value;
  }

  /** input／textarea／select 或 contenteditable（§4 第 4 步）。 */
  function isEditableTarget(el) {
    if (!el) return false;
    if (el.isContentEditable === true) return true;
    const tag = typeof el.tagName === "string" ? el.tagName.toLowerCase() : "";
    return tag === "input" || tag === "textarea" || tag === "select";
  }

  /** 階段一：是否「符合觸發鍵」（§4 第 1～5 步）。 */
  function matchesTrigger(event, triggerKey) {
    if (typeof event.key !== "string") return false;
    if (event.isComposing || event.key === "Process") return false;
    if (event.ctrlKey || event.altKey || event.metaKey) return false;
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    const origin = (path && path[0]) || event.target;
    if (isEditableTarget(origin)) return false;
    return event.key.toLowerCase() === triggerKey;
  }

  /** 計算 seek 目標；無效時回傳 null（§6）。 */
  function computeSeekTarget(currentTime, seconds, seekable) {
    let target = currentTime + seconds;
    if (!Number.isFinite(target)) return null;
    if (seekable && seekable.length > 0) {
      const end = seekable.end(seekable.length - 1);
      if (Number.isFinite(end) && target > end) target = end;
    }
    // 夾值後不往前（seekable 結尾早於目前時間或已在結尾）就不 seek，避免倒退。
    if (!(target > currentTime)) return null;
    return target;
  }

  /**
   * 選單名稱是否可用 { id } 更新（§3.3 第 2、4、6 點）。
   * GM_info.version：TM 文件型別寫「the script version」，但腳本版本另在 GM_info.script.version；
   * 實務上頂層 version 是 Tampermonkey 本身版本。為避免誤判，頂層 version 與腳本版本相同時視為無法判斷，
   * 退回固定名稱。實站確認由 T300 負責（SPEC §8 第 2 點）。
   */
  function canUpdateMenu(info) {
    if (!info || typeof info !== "object") return false;
    if (info.scriptHandler !== "Tampermonkey") return false;
    const version = info.version;
    if (typeof version !== "string") return false;
    const scriptVersion = info.script && typeof info.script.version === "string" ? info.script.version : null;
    if (scriptVersion !== null && scriptVersion === version) return false;
    const m = /^(\d+)\./.exec(version) || /^(\d+)$/.exec(version);
    if (!m) return false;
    return Number.parseInt(m[1], 10) >= 5;
  }

  // ---------------------------------------------------------------------------
  // 執行期（需要 DOM 與 GM_*）
  // ---------------------------------------------------------------------------

  function init() {
    const state = {
      triggerKey: normalizeStoredTriggerKey(safeGetValue(KEY_TRIGGER)),
      skipSeconds: normalizeStoredSeconds(safeGetValue(KEY_SECONDS)),
    };

    // §4：腳本注入時立即在 window capture 綁定，沒有延遲。
    window.addEventListener("keydown", onKeydown, true);

    let toastEl = null;
    let toastTimer = 0;

    function safeGetValue(key) {
      try {
        return GM_getValue(key);
      } catch (err) {
        console.debug("[YouTube Enhancer] GM_getValue 失敗", err);
        return undefined;
      }
    }

    function onKeydown(event) {
      try {
        if (!matchesTrigger(event, state.triggerKey)) return;
        // 符合觸發鍵：一律攔截，不交給 YouTube（Q8 B2）。
        event.preventDefault();
        event.stopPropagation();
        handleSkip(event);
      } catch (err) {
        console.debug("[YouTube Enhancer] keydown 處理失敗", err);
      }
    }

    /** 階段二：決定是否 seek（§4 第 6～13 步）。 */
    function handleSkip(event) {
      if (event.repeat) return;
      if (location.pathname.startsWith("/shorts/")) return;
      const video = findVideo();
      if (!video) return;
      const player = document.querySelector(PLAYER_SELECTOR);
      if (player && player.classList.contains("ad-showing")) {
        showToast(TEXT.adShowing);
        return;
      }
      if (isLive()) return;
      const seconds = state.skipSeconds;
      const target = computeSeekTarget(video.currentTime, seconds, video.seekable);
      if (target === null) return;
      video.currentTime = target;
      showToast(TEXT.skipped(seconds));
    }

    /** 每次重新查詢，不快取；duration 必須是有限數（§5）。 */
    function findVideo() {
      const video = document.querySelector(VIDEO_SELECTOR);
      if (!video || !Number.isFinite(video.duration)) return null;
      return video;
    }

    /** 直播判斷：unsafeWindow 只用於此處（§2、§4 第 10 步）。任何失敗都視為不是直播。 */
    function isLive() {
      try {
        const p = unsafeWindow.document.querySelector("#movie_player");
        return typeof p?.getVideoData === "function" && p.getVideoData()?.isLive === true;
      } catch (err) {
        return false;
      }
    }

    /** 非阻塞吐司（§3.4）；不可聚焦、不改變焦點（§3.5）。 */
    function showToast(message) {
      const host = document.fullscreenElement ?? document.body;
      if (!host) return;
      if (toastTimer) clearTimeout(toastTimer);
      if (toastEl) toastEl.remove();
      const el = document.createElement("div");
      el.setAttribute("aria-live", "polite");
      el.setAttribute("data-youtube-enhancer-toast", "");
      el.textContent = message;
      el.style.cssText = [
        "position: fixed",
        "right: 24px",
        "bottom: 80px",
        "z-index: 2147483647",
        "max-width: 80vw",
        "padding: 8px 14px",
        "border-radius: 6px",
        "background: rgba(0, 0, 0, 0.8)",
        "color: #fff",
        "font: 500 14px/1.4 Roboto, Arial, sans-serif",
        "white-space: nowrap",
        "pointer-events: none",
        "user-select: none",
      ].join("; ");
      host.appendChild(el);
      toastEl = el;
      toastTimer = setTimeout(() => {
        el.remove();
        if (toastEl === el) toastEl = null;
        toastTimer = 0;
      }, TOAST_MS);
    }

    // --- 選單（§3.3） --------------------------------------------------------

    let menuUpdatable = false;
    try {
      menuUpdatable = canUpdateMenu(typeof GM_info === "undefined" ? null : GM_info);
    } catch (err) {
      menuUpdatable = false;
    }
    const menuIds = { trigger: undefined, seconds: undefined };

    function triggerLabel() {
      return menuUpdatable ? TEXT.triggerMenu(state.triggerKey) : TEXT.triggerMenuFixed;
    }

    function secondsLabel() {
      return menuUpdatable ? TEXT.secondsMenu(state.skipSeconds) : TEXT.secondsMenuFixed;
    }

    function onTriggerMenu() {
      const result = parseTriggerKeyInput(prompt(TEXT.triggerPrompt, state.triggerKey));
      if (result.status === "cancel") return;
      if (result.status === "invalid") {
        showToast(TEXT.triggerInvalid);
        return;
      }
      GM_setValue(KEY_TRIGGER, result.key);
      state.triggerKey = result.key;
      updateMenus();
      showToast(result.conflict ? TEXT.triggerSetConflict(result.key) : TEXT.triggerSet(result.key));
    }

    function onSecondsMenu() {
      const result = parseSecondsInput(prompt(TEXT.secondsPrompt, String(state.skipSeconds)));
      if (result.status === "cancel") return;
      if (result.status === "invalid") {
        showToast(TEXT.secondsInvalid);
        return;
      }
      GM_setValue(KEY_SECONDS, result.seconds);
      state.skipSeconds = result.seconds;
      updateMenus();
      showToast(TEXT.secondsSet(result.seconds));
    }

    /** 選單 callback 外層保護：例外只寫入 console.debug。 */
    function guarded(fn) {
      return function () {
        try {
          fn();
        } catch (err) {
          console.debug("[YouTube Enhancer] 選單處理失敗", err);
        }
      };
    }
    const menuTrigger = guarded(onTriggerMenu);
    const menuSeconds = guarded(onSecondsMenu);

    function registerMenus() {
      try {
        menuIds.trigger = GM_registerMenuCommand(triggerLabel(), menuTrigger);
      } catch (err) {
        console.debug("[YouTube Enhancer] 註冊選單失敗", err);
      }
      try {
        menuIds.seconds = GM_registerMenuCommand(secondsLabel(), menuSeconds);
      } catch (err) {
        console.debug("[YouTube Enhancer] 註冊選單失敗", err);
      }
      try {
        GM_registerMenuCommand("贊助", () => GM_openInTab("https://p.ecpay.com.tw/599195F", { active: true }));
      } catch (err) {
        console.debug("[YouTube Enhancer] 註冊贊助選單失敗", err);
      }
    }

    const hasMenuId = (id) => id !== undefined && id !== null;

    /** 可更新時以 { id } 重新註冊更新名稱；不可更新時不再呼叫（§3.3 第 3～5 點）。 */
    function updateMenus() {
      if (!menuUpdatable) return;
      // 啟動時沒有取得 id 的項目不更新，避免每次改設定都新增一個選單項目。
      try {
        if (hasMenuId(menuIds.trigger)) {
          GM_registerMenuCommand(triggerLabel(), menuTrigger, { id: menuIds.trigger });
        }
        if (hasMenuId(menuIds.seconds)) {
          GM_registerMenuCommand(secondsLabel(), menuSeconds, { id: menuIds.seconds });
        }
      } catch (err) {
        console.debug("[YouTube Enhancer] 更新選單失敗", err);
      }
    }

    try {
      registerMenus();
    } catch (err) {
      console.debug("[YouTube Enhancer] 註冊選單失敗", err);
    }

    // --- 跨分頁同步（§3.2 同步）：不顯示吐司 -------------------------------

    try {
      GM_addValueChangeListener(KEY_TRIGGER, (_name, _oldValue, newValue) => {
        state.triggerKey = normalizeStoredTriggerKey(newValue);
        updateMenus();
      });
      GM_addValueChangeListener(KEY_SECONDS, (_name, _oldValue, newValue) => {
        state.skipSeconds = normalizeStoredSeconds(newValue);
        updateMenus();
      });
    } catch (err) {
      console.debug("[YouTube Enhancer] 註冊同步監聽失敗", err);
    }
  }

  // ---------------------------------------------------------------------------
  // 進入點
  // 測試用出口：只有在「沒有 GM_getValue（非 Tampermonkey）且有 CommonJS module」時才匯出純函式、
  // 不執行 init()。Tampermonkey 一定有 @grant 的 GM_getValue，所以不會走到匯出分支，不影響油猴執行。
  // ---------------------------------------------------------------------------

  const testApi = {
    KEY_TRIGGER,
    KEY_SECONDS,
    DEFAULT_TRIGGER,
    DEFAULT_SECONDS,
    CONFLICT_KEYS,
    TEXT,
    isSingleNonControlChar,
    parseTriggerKeyInput,
    parseSecondsInput,
    toHalfWidthDigits,
    normalizeStoredTriggerKey,
    normalizeStoredSeconds,
    isEditableTarget,
    matchesTrigger,
    computeSeekTarget,
    canUpdateMenu,
  };

  if (typeof GM_getValue === "undefined" && typeof module === "object" && module && module.exports) {
    module.exports = testApi;
  } else {
    init();
  }
})();
