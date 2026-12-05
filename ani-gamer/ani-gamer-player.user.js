// ==UserScript==
// @name         動畫瘋播放增強
// @namespace    https://github.com/vanisoul/tampermonkey-typescript
// @version      2.1.0
// @description  動畫瘋播放頁：J 鍵快轉、預設播放速度、可選的自動同意分級提示
// @author       Vanisoul
// @license      MIT
// @match        https://ani.gamer.com.tw/animeVideo.php*
// @noframes
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        GM_unregisterMenuCommand
// @grant        GM_addValueChangeListener
// ==/UserScript==

(() => {
  // biome-ignore lint/suspicious/noRedundantUseStrict: userscript 以 classic script 執行，不是 ES module
  "use strict";

  // ---------------------------------------------------------------------------
  // 常數
  // ---------------------------------------------------------------------------

  const STORAGE_KEY = "aniPlayer.settings";
  const PLAYER_ID = "ani_video";
  const VIDEO_ID = "ani_video_html5_api";
  /**
   * 任一個 class 存在就視為播廣告。站方在送出廣告 src 前就加上 m3u8 廣告 class，正片 loadedmetadata 後才移除；
   * VAST 廣告要等 loadedmetadata 之後才加上 vjs-ad-playing；IMA 廣告期間只有 m3u8 廣告 class。
   */
  const AD_CLASSES = ["vjs-ad-playing", "vjs-anigamer-m3u8-ad-playing", "vjs-anigamer-ad-playing"];
  /** 使用者調速意圖之後，多久內的 ratechange 算手動調速（毫秒） */
  const RATE_INTENT_MS = 1000;
  const RATE_MIN = 0.5;
  const RATE_MAX = 5;
  const SKIP_MIN = 1;
  const SKIP_MAX = 600;
  const TOAST_MS = 2000;
  /**
   * 站方已占用的單一字元快捷鍵（方向鍵不是單一字元，已由長度檢查排除）。
   * `<`、`>` 是 Shift+,、Shift+. 的 e.key，站方用來調速。
   */
  const RESERVED_KEYS = new Set([
    " ",
    "0",
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
    "7",
    "8",
    "9",
    "m",
    "t",
    "f",
    "d",
    ",",
    ".",
    "<",
    ">",
  ]);

  const DEFAULTS = Object.freeze({
    skipKey: "j",
    skipSeconds: 90,
    defaultRate: 1.5,
    rememberManualRate: false,
    autoAgreeAgeGate: false,
  });

  // ---------------------------------------------------------------------------
  // 設定：驗證與儲存
  // ---------------------------------------------------------------------------

  const roundRate = (n) => Math.round(n * 100) / 100;
  const clampRate = (n) => Math.min(RATE_MAX, Math.max(RATE_MIN, n));
  const formatRate = (n) => `${roundRate(n)}x`;

  /** 回傳錯誤訊息；合法時回傳空字串 */
  const skipKeyError = (value) => {
    if (typeof value !== "string" || [...value].length !== 1) return "請輸入單一字元";
    if (/[\s\p{C}]/u.test(value)) return "請輸入可列印的字元";
    if (RESERVED_KEYS.has(value.toLowerCase()))
      return "此鍵已被站方快捷鍵占用（空白、0–9、M、T、F、D、逗號、句號、<、>）";
    return "";
  };
  const skipSecondsError = (value) =>
    Number.isInteger(value) && value >= SKIP_MIN && value <= SKIP_MAX ? "" : `請輸入 ${SKIP_MIN}–${SKIP_MAX} 的整數`;
  const defaultRateError = (value) =>
    typeof value === "number" && Number.isFinite(value) && roundRate(value) >= RATE_MIN && roundRate(value) <= RATE_MAX
      ? ""
      : `請輸入 ${RATE_MIN}–${RATE_MAX} 的數字`;

  /** 逐欄驗證，不合法的欄位改用預設值 */
  const normalizeSettings = (raw) => {
    const src = raw && typeof raw === "object" ? raw : {};
    return {
      skipKey: skipKeyError(src.skipKey) ? DEFAULTS.skipKey : src.skipKey.toLowerCase(),
      skipSeconds: skipSecondsError(src.skipSeconds) ? DEFAULTS.skipSeconds : src.skipSeconds,
      defaultRate: defaultRateError(src.defaultRate) ? DEFAULTS.defaultRate : roundRate(src.defaultRate),
      rememberManualRate:
        typeof src.rememberManualRate === "boolean" ? src.rememberManualRate : DEFAULTS.rememberManualRate,
      autoAgreeAgeGate: typeof src.autoAgreeAgeGate === "boolean" ? src.autoAgreeAgeGate : DEFAULTS.autoAgreeAgeGate,
    };
  };

  let settings = normalizeSettings(GM_getValue(STORAGE_KEY, {}));

  /** 寫入 GM 值並立即套用到本分頁 */
  const saveSettings = (patch) => {
    const previous = settings;
    settings = normalizeSettings({ ...settings, ...patch });
    GM_setValue(STORAGE_KEY, { ...settings });
    onSettingsChanged(previous);
  };

  // ---------------------------------------------------------------------------
  // 共用：DOM 與 Shadow DOM 掛載
  // ---------------------------------------------------------------------------

  const getPlayer = () => document.getElementById(PLAYER_ID);
  const getVideo = () => document.getElementById(VIDEO_ID);
  const isAdPlaying = () => {
    const player = getPlayer();
    return player !== null && AD_CLASSES.some((name) => player.classList.contains(name));
  };

  /** 全螢幕時把 host 移進 fullscreenElement（站方整頁全螢幕時為 HTML，就留在 documentElement） */
  const mountHost = (host) => {
    const fs = document.fullscreenElement;
    const parent = fs && fs !== document.documentElement ? fs : document.documentElement;
    if (host.parentNode !== parent) parent.appendChild(host);
  };

  const createShadowHost = (name, css) => {
    const host = document.createElement("div");
    host.setAttribute("data-ani-player", name);
    host.style.cssText = "all: initial; position: static;";
    const root = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = css;
    root.appendChild(style);
    return { host, root };
  };

  // ---------------------------------------------------------------------------
  // 吐司
  // ---------------------------------------------------------------------------

  const toast = (() => {
    let ui = null;
    let timer = 0;
    const ensure = () => {
      if (ui) return ui;
      ui = createShadowHost(
        "toast",
        `
        .toast {
          position: fixed; right: 24px; bottom: 72px; z-index: 2147483647;
          max-width: 360px; padding: 10px 16px; border-radius: 8px;
          background: rgba(20, 20, 20, 0.88); color: #fff;
          font: 14px/1.5 system-ui, "Noto Sans TC", "Microsoft JhengHei", sans-serif;
          box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
          pointer-events: none; opacity: 0; transform: translateY(8px);
          transition: opacity 0.18s ease, transform 0.18s ease;
        }
        .toast.show { opacity: 1; transform: none; }
        `,
      );
      const box = document.createElement("div");
      box.className = "toast";
      box.setAttribute("role", "status");
      box.setAttribute("aria-live", "polite");
      ui.root.appendChild(box);
      ui.box = box;
      return ui;
    };
    const show = (message) => {
      const { host, box } = ensure();
      mountHost(host);
      box.textContent = message;
      box.classList.add("show");
      clearTimeout(timer);
      timer = setTimeout(() => box.classList.remove("show"), TOAST_MS);
    };
    const remount = () => {
      if (ui?.host.isConnected) mountHost(ui.host);
    };
    return { show, remount };
  })();

  // ---------------------------------------------------------------------------
  // 設定視窗
  // ---------------------------------------------------------------------------

  const settingsDialog = (() => {
    let ui = null;

    const css = `
      .backdrop {
        position: fixed; inset: 0; z-index: 2147483646;
        display: flex; align-items: center; justify-content: center;
        background: rgba(0, 0, 0, 0.45);
        font: 14px/1.5 system-ui, "Noto Sans TC", "Microsoft JhengHei", sans-serif; color: #222;
      }
      .dialog {
        width: min(360px, calc(100vw - 32px)); padding: 20px 22px; border-radius: 12px;
        background: #fff; box-shadow: 0 12px 40px rgba(0, 0, 0, 0.35);
      }
      h2 { margin: 0 0 14px; font-size: 17px; }
      .row { margin-bottom: 12px; }
      .row label { display: block; margin-bottom: 4px; font-weight: 600; }
      .row input[type="text"], .row input[type="number"] {
        box-sizing: border-box; width: 100%; padding: 6px 8px;
        border: 1px solid #bbb; border-radius: 6px; font: inherit;
      }
      .row input[aria-invalid="true"] { border-color: #d33; }
      .hint { color: #666; font-size: 12px; }
      .error { min-height: 1em; color: #d33; font-size: 12px; }
      .check { display: flex; gap: 8px; align-items: center; margin-bottom: 10px; cursor: pointer; }
      .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
      button { padding: 6px 16px; border: 1px solid #bbb; border-radius: 6px; background: #f5f5f5; font: inherit; cursor: pointer; }
      button.primary { border-color: #00b4d8; background: #00b4d8; color: #fff; }
    `;

    const field = (id, label, type, hint) => `
      <div class="row">
        <label for="${id}">${label}</label>
        <input id="${id}" type="${type}" autocomplete="off" aria-describedby="${id}-error">
        <div class="hint">${hint}</div>
        <div class="error" id="${id}-error" role="alert"></div>
      </div>`;

    const build = () => {
      const created = createShadowHost("settings", css);
      const { host, root } = created;
      const wrap = document.createElement("div");
      wrap.className = "backdrop";
      wrap.innerHTML = `
        <form class="dialog" role="dialog" aria-modal="true" aria-labelledby="title" novalidate>
          <h2 id="title">動畫瘋播放增強 設定</h2>
          ${field("skipKey", "快轉鍵", "text", "單一字元，不分大小寫")}
          ${field("skipSeconds", "快轉秒數", "number", `${SKIP_MIN}–${SKIP_MAX} 的整數`)}
          ${field("defaultRate", "預設速度", "number", `${RATE_MIN}–${RATE_MAX}，四捨五入到小數 2 位`)}
          <label class="check"><input id="rememberManualRate" type="checkbox">手動調速存為預設</label>
          <label class="check"><input id="autoAgreeAgeGate" type="checkbox">自動同意分級提示</label>
          <div class="actions">
            <button type="button" id="cancel">取消</button>
            <button type="submit" class="primary" id="save">儲存</button>
          </div>
        </form>`;
      root.appendChild(wrap);

      // 視窗內的鍵盤事件不傳到站方快捷鍵（快轉鍵的處理另以 composedPath 排除）
      for (const type of ["keydown", "keypress", "keyup"]) {
        host.addEventListener(type, (e) => e.stopPropagation());
      }

      const $ = (id) => root.getElementById(id);
      const form = wrap.querySelector("form");
      wrap.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        }
      });
      wrap.addEventListener("mousedown", (e) => {
        if (e.target === wrap) close();
      });
      $("cancel").addEventListener("click", close);
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        submit();
      });

      ui = { ...created, $ };
      return ui;
    };

    const setError = (id, message) => {
      ui.$(id).setAttribute("aria-invalid", message ? "true" : "false");
      ui.$(`${id}-error`).textContent = message;
    };

    const submit = () => {
      const { $ } = ui;
      const skipKey = $("skipKey").value.trim() === "" ? "" : $("skipKey").value;
      const secondsText = $("skipSeconds").value.trim();
      const rateText = $("defaultRate").value.trim();
      const skipSeconds = secondsText === "" ? Number.NaN : Number(secondsText);
      const defaultRate = rateText === "" ? Number.NaN : Number(rateText);
      const errors = {
        skipKey: skipKeyError(skipKey),
        skipSeconds: skipSecondsError(skipSeconds),
        defaultRate: defaultRateError(defaultRate),
      };
      for (const [id, message] of Object.entries(errors)) setError(id, message);
      const firstInvalid = Object.keys(errors).find((id) => errors[id]);
      if (firstInvalid) {
        $(firstInvalid).focus();
        return;
      }
      saveSettings({
        skipKey: skipKey.toLowerCase(),
        skipSeconds,
        defaultRate: roundRate(defaultRate),
        rememberManualRate: $("rememberManualRate").checked,
        autoAgreeAgeGate: $("autoAgreeAgeGate").checked,
      });
      close();
      toast.show("設定已儲存");
    };

    /** 開啟前的焦點元素；關閉時還給它，避免站方快捷鍵因焦點遺失而失效 */
    let restoreFocus = null;

    const open = () => {
      if (!isOpen()) restoreFocus = document.activeElement;
      const { host, $ } = ui ?? build();
      $("skipKey").value = settings.skipKey;
      $("skipSeconds").value = String(settings.skipSeconds);
      $("defaultRate").value = String(settings.defaultRate);
      $("rememberManualRate").checked = settings.rememberManualRate;
      $("autoAgreeAgeGate").checked = settings.autoAgreeAgeGate;
      for (const id of ["skipKey", "skipSeconds", "defaultRate"]) setError(id, "");
      mountHost(host);
      $("skipKey").focus();
      $("skipKey").select();
    };

    function close() {
      ui?.host.remove();
      const target = restoreFocus;
      restoreFocus = null;
      if (target instanceof HTMLElement && target.isConnected) target.focus({ preventScroll: true });
    }

    function isOpen() {
      return ui?.host.isConnected === true;
    }
    const remount = () => {
      if (isOpen()) mountHost(ui.host);
    };
    const contains = (path) => ui !== null && path.includes(ui.host);

    return { open, close, isOpen, remount, contains };
  })();

  document.addEventListener("fullscreenchange", () => {
    toast.remount();
    settingsDialog.remount();
  });

  // ---------------------------------------------------------------------------
  // F1. 快轉鍵
  // ---------------------------------------------------------------------------

  const isEditable = (el) => {
    if (!(el instanceof Element)) return false;
    if (el.matches("input, textarea, select")) return true;
    return el instanceof HTMLElement && el.isContentEditable;
  };

  window.addEventListener(
    "keydown",
    (e) => {
      noteRateIntentKey(e);
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (typeof e.key !== "string" || e.key.toLowerCase() !== settings.skipKey) return;
      const path = e.composedPath();
      if (isEditable(path[0]) || settingsDialog.contains(path)) return;

      const video = getVideo();
      if (!video || !Number.isFinite(video.duration) || isAdPlaying()) return;
      const target = Math.min(video.currentTime + settings.skipSeconds, video.duration - 1);
      if (!(target > video.currentTime)) return;

      e.preventDefault();
      video.currentTime = target;
      toast.show(`⏩ +${settings.skipSeconds} 秒`);
    },
    true,
  );

  // ---------------------------------------------------------------------------
  // F2. 預設播放速度
  // ---------------------------------------------------------------------------

  /** 腳本最後一次套用的速度 */
  let lastAppliedRate = null;
  /** 本集（本次 src）的手動速度；換 src 時清除 */
  let episodeManualRate = null;
  /** 最後一次使用者調速意圖的時間（performance.now()） */
  let rateIntentAt = Number.NEGATIVE_INFINITY;

  const inPlaybackRateMenu = (e) =>
    e.composedPath().some((node) => node instanceof Element && node.matches(".vjs-playback-rate"));

  /**
   * 鍵盤調速意圖：
   * - 站方調速鍵 Shift+, ／ Shift+.（站方以 code 判斷）
   * - 在播放器速度選單上按 Enter 或 Space（video.js 用自己的事件系統觸發選項，不會產生 DOM click）
   */
  function noteRateIntentKey(e) {
    if (!e.isTrusted) return;
    const rateKey = e.shiftKey && (e.code === "Comma" || e.code === "Period");
    const menuKey = (e.key === "Enter" || e.key === " ") && inPlaybackRateMenu(e);
    if (rateKey || menuKey) rateIntentAt = performance.now();
  }

  /** 播放器速度選單（滑鼠） */
  document.addEventListener(
    "click",
    (e) => {
      if (e.isTrusted && inPlaybackRateMenu(e)) rateIntentAt = performance.now();
    },
    true,
  );

  const applyDefaultRate = (video) => {
    if (isAdPlaying() || episodeManualRate !== null) return;
    lastAppliedRate = settings.defaultRate;
    if (video.playbackRate !== settings.defaultRate) video.playbackRate = settings.defaultRate;
  };

  /**
   * 只有使用者調速意圖後約 1 秒內的 ratechange 才算手動調速。
   * 站方載入正片時的 playbackRate(Al) 還原、Space 長按的暫時 2x 與還原，都沒有意圖，因此不算。
   */
  const onRateChange = (video) => {
    const rate = video.playbackRate;
    if (performance.now() - rateIntentAt > RATE_INTENT_MS) return;
    if (rate === lastAppliedRate || isAdPlaying()) return;
    if (settings.rememberManualRate) {
      const saved = roundRate(clampRate(rate));
      lastAppliedRate = rate;
      if (saved !== settings.defaultRate) saveSettings({ defaultRate: saved });
      toast.show(`已存為預設速度 ${formatRate(saved)}`);
    } else {
      episodeManualRate = rate;
    }
  };

  const onMediaEvent = (e) => {
    const video = e.target;
    if (!(video instanceof HTMLMediaElement) || video.id !== VIDEO_ID) return;
    switch (e.type) {
      case "emptied":
      case "loadstart":
        // 換 src：清除本集手動速度；調速意圖只屬於上一個 src，一併清除，
        // 避免調速後 1 秒內換集時，站方的 playbackRate(Al) 還原被當成手動調速
        episodeManualRate = null;
        rateIntentAt = Number.NEGATIVE_INFINITY;
        break;
      case "loadedmetadata":
      case "playing":
        applyDefaultRate(video);
        break;
      case "ratechange":
        onRateChange(video);
        break;
    }
  };

  for (const type of ["emptied", "loadstart", "loadedmetadata", "playing", "ratechange"]) {
    document.addEventListener(type, onMediaEvent, true);
  }

  // ---------------------------------------------------------------------------
  // F3. 自動同意分級提示（預設關閉）
  // ---------------------------------------------------------------------------

  const ageGate = (() => {
    let observer = null;
    let watchingPlayer = false;
    const clicked = new WeakSet();

    const check = () => {
      const button = document.getElementById("adult");
      if (button && !clicked.has(button) && button.offsetParent !== null) {
        clicked.add(button);
        button.click();
      }
    };

    const observe = () => {
      const player = getPlayer();
      watchingPlayer = player !== null;
      observer.disconnect();
      observer.observe(player ?? document.body, { childList: true, subtree: true });
    };

    const onMutations = () => {
      // #ani_video 出現前監看 body；找到後改為只監看 #ani_video；#ani_video 被移除時退回 body
      const player = getPlayer();
      if (!watchingPlayer ? player !== null : player === null) observe();
      check();
    };

    const enable = () => {
      if (observer) return;
      observer = new MutationObserver(onMutations);
      observe();
      check();
    };

    const disable = () => {
      observer?.disconnect();
      observer = null;
      watchingPlayer = false;
    };

    return { sync: () => (settings.autoAgreeAgeGate ? enable() : disable()) };
  })();

  // ---------------------------------------------------------------------------
  // Tampermonkey 選單
  // ---------------------------------------------------------------------------

  let menuIds = [];
  const onOff = (value) => (value ? "開" : "關");

  const registerMenus = () => {
    for (const id of menuIds) GM_unregisterMenuCommand(id);
    menuIds = [
      GM_registerMenuCommand("⚙️ 設定…", () => settingsDialog.open()),
      GM_registerMenuCommand(`自動同意分級提示：${onOff(settings.autoAgreeAgeGate)}`, () => {
        saveSettings({ autoAgreeAgeGate: !settings.autoAgreeAgeGate });
        toast.show(`自動同意分級提示：${onOff(settings.autoAgreeAgeGate)}`);
      }),
      GM_registerMenuCommand(`手動調速存為預設：${onOff(settings.rememberManualRate)}`, () => {
        saveSettings({ rememberManualRate: !settings.rememberManualRate });
        toast.show(`手動調速存為預設：${onOff(settings.rememberManualRate)}`);
      }),
      GM_registerMenuCommand("贊助", () => GM_openInTab("https://p.ecpay.com.tw/599195F", { active: true })),
    ];
  };

  // ---------------------------------------------------------------------------
  // 設定變更：本分頁與其他分頁
  // ---------------------------------------------------------------------------

  function onSettingsChanged(previous) {
    ageGate.sync();
    registerMenus();
    // defaultRate 變更時立即套用（不在播廣告、本集沒有手動速度時；applyDefaultRate 會再檢查）
    const video = getVideo();
    if (previous && previous.defaultRate !== settings.defaultRate && video && video.readyState >= 1) {
      applyDefaultRate(video);
    }
  }

  if (typeof GM_addValueChangeListener === "function") {
    GM_addValueChangeListener(STORAGE_KEY, (_name, _oldValue, newValue, remote) => {
      if (!remote) return;
      const previous = settings;
      settings = normalizeSettings(newValue);
      onSettingsChanged(previous);
    });
  }

  onSettingsChanged();
})();
