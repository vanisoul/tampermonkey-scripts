// ==UserScript==
// @name         愛奇藝快轉
// @namespace    https://github.com/vanisoul/tampermonkey-typescript
// @version      2.1.0
// @description  愛奇藝播放頁：快捷鍵快轉（預設 J 鍵 90 秒），設定走油猴選單
// @author       Vanisoul
// @license      MIT
// @match        https://www.iq.com/*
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
  // biome-ignore lint/suspicious/noRedundantUseStrict: userscript 以 classic script 執行，並非 ES module
  "use strict";

  // ── 設定與快捷鍵規則（純函式：不碰 DOM 狀態、儲存或計時器） ──
  const SETTINGS_KEY = "iqiyi-skip:v1:settings";
  const DEFAULT_SETTINGS = Object.freeze({ skipKey: "j", skipSeconds: 90 });
  const MIN_SECONDS = 1;
  const MAX_SECONDS = 600;
  // 站方占用：M 靜音；空白與方向鍵不符合單一英數字規則，已自然排除。
  const RESERVED_KEYS = Object.freeze(["m"]);
  const PLAYER_VIDEO_SELECTOR = ".iqp-player-g.iqp-player.iqp-player-pc > video";
  const AD_VIDEO_SELECTOR = "#adcontainer video";
  const AD_SKIP_BUTTON_SELECTOR = ".skipad-btn";
  const EDITABLE_TAGS = /^(?:INPUT|TEXTAREA|SELECT)$/i;

  const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

  /** 回傳錯誤訊息；合法時回傳空字串。value 可為大小寫字母或數字。 */
  function skipKeyError(value) {
    if (typeof value !== "string" || !/^[a-z0-9]$/i.test(value)) return "快轉鍵必須是單一英文字母或數字。";
    if (RESERVED_KEYS.includes(value.toLowerCase())) return "M 是站方的靜音鍵，請改用其他按鍵。";
    return "";
  }

  function skipSecondsError(value) {
    if (!Number.isInteger(value) || value < MIN_SECONDS || value > MAX_SECONDS) {
      return `快轉秒數必須是 ${MIN_SECONDS}–${MAX_SECONDS} 的整數。`;
    }
    return "";
  }

  /** 逐欄驗證；不合法或缺少的欄位改用預設值。 */
  function normalizeSettings(raw) {
    const source = isPlainObject(raw) ? raw : {};
    return {
      skipKey: skipKeyError(source.skipKey) ? DEFAULT_SETTINGS.skipKey : source.skipKey.toLowerCase(),
      skipSeconds: skipSecondsError(source.skipSeconds) ? DEFAULT_SETTINGS.skipSeconds : source.skipSeconds,
    };
  }

  /** 設定視窗的文字輸入轉成設定；回傳 { settings, errors }，errors 依欄位列出訊息。 */
  function parseSettingsForm({ skipKey, skipSeconds } = {}) {
    const key = typeof skipKey === "string" ? skipKey.trim() : "";
    const secondsText = typeof skipSeconds === "string" ? skipSeconds.trim() : String(skipSeconds ?? "");
    const seconds = /^\d+$/.test(secondsText) ? Number(secondsText) : Number.NaN;
    const errors = {};
    const keyMessage = skipKeyError(key);
    const secondsMessage = skipSecondsError(seconds);
    if (keyMessage) errors.skipKey = keyMessage;
    if (secondsMessage) errors.skipSeconds = secondsMessage;
    if (keyMessage || secondsMessage) return { settings: null, errors };
    return { settings: { skipKey: key.toLowerCase(), skipSeconds: seconds }, errors };
  }

  function isEditableNode(node) {
    if (!node) return false;
    if (EDITABLE_TAGS.test(node.tagName || "") || node.isContentEditable === true) return true;
    return (
      typeof node.closest === "function" && Boolean(node.closest("[contenteditable]:not([contenteditable='false'])"))
    );
  }

  /**
   * 判斷 keydown 是否應觸發快轉。
   * ownHosts：本腳本 Shadow DOM 宿主元素；事件路徑經過它們時一律略過。
   */
  function shouldHandleShortcut(event, skipKey, ownHosts = []) {
    if (!event || typeof event.key !== "string" || skipKeyError(skipKey)) return false;
    if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229) return false;
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return false;
    let path = [];
    try {
      if (typeof event.composedPath === "function") path = event.composedPath();
    } catch {
      return false;
    }
    const source = path[0] || event.target;
    if (isEditableNode(source)) return false;
    if (ownHosts.some((host) => host && (path.includes(host) || event.target === host))) return false;
    return event.key.toLowerCase() === skipKey.toLowerCase();
  }

  /**
   * 計算快轉結果：
   * - { type: "skip", time }：一般快轉
   * - { type: "end", time }：超過片長，跳到片尾前 1 秒
   * - null：不動作（時間無效或已在最後 1 秒內）
   */
  function computeSkipTarget(currentTime, duration, skipSeconds) {
    if (!Number.isFinite(currentTime) || !Number.isFinite(duration) || !Number.isFinite(skipSeconds)) return null;
    const end = duration - 1;
    const target = currentTime + skipSeconds;
    if (target < end) return { type: "skip", time: target };
    if (currentTime < end) return { type: "end", time: end };
    return null;
  }

  // ── 播放器 DOM（每次按鍵重新查詢，不快取） ──
  function findMainVideo(document) {
    return document.querySelector(PLAYER_VIDEO_SELECTOR);
  }

  const isVisible = (node) => node.offsetWidth > 0 && node.offsetHeight > 0;

  /**
   * 片頭廣告中：#adcontainer 內有可見且尚未 ended 的 video（不論是否暫停），或「VIP跳廣告」按鈕可見。
   * 不播放的廣告 video 尺寸為 0×0；暫停或兩支廣告交替的空檔仍算廣告中。
   */
  function isAdPlaying(document) {
    for (const video of document.querySelectorAll(AD_VIDEO_SELECTOR)) {
      if (!video.ended && isVisible(video)) return true;
    }
    for (const button of document.querySelectorAll(AD_SKIP_BUTTON_SELECTOR)) {
      if (isVisible(button)) return true;
    }
    return false;
  }

  // ── 原生設定視窗與不搶焦點的吐司（Shadow DOM） ──
  const CSS = `
:host{all:initial;font:15px/1.5 system-ui,sans-serif;color:#e8edf5;color-scheme:dark}
*{box-sizing:border-box}
dialog{color:inherit;background:#16202d;border:1px solid #52657d;border-radius:16px;width:min(420px,92vw);padding:22px}
dialog::backdrop{background:#0009}
h2{margin:0 0 14px;font-size:20px}
.field{margin:12px 0}
label{display:flex;gap:10px;align-items:center}
input{font:inherit;padding:7px;border:1px solid #8190a4;border-radius:7px;background:#0d1520;color:inherit}
input[aria-invalid=true]{border-color:#ff8f8f}
input.key{width:60px;text-transform:lowercase}input.seconds{width:110px}
.hint{font-size:13px;color:#c1cfdf;margin:4px 0 0}
.error{font-size:13px;color:#ffbdbd;min-height:1.4em;margin:4px 0 0}
.actions{display:flex;justify-content:flex-end;gap:10px;margin-top:16px}
button{font:inherit;cursor:pointer;padding:7px 14px;color:inherit;background:#26364c;border:1px solid #8190a4;border-radius:8px}
button[type=submit]{background:#075a73;border-color:#70d8ff}
button:disabled{opacity:.55;cursor:default}
button:focus-visible,input:focus-visible{outline:3px solid #70d8ff;outline-offset:2px}
.toast{position:fixed;top:24px;right:24px;max-width:min(440px,85vw);padding:12px 18px;background:#182b3a;color:#fff;
 border:1px solid #70d8ff;border-radius:12px;z-index:2147483647;pointer-events:none;overflow-wrap:anywhere}
.toast:empty{display:none}
`;

  function createUI({ document, getSettings = () => DEFAULT_SETTINGS, onSave = () => {}, toastDuration = 2600 } = {}) {
    if (!document?.createElement) throw new TypeError("需要 document");
    const view = document.defaultView;
    const el = (tag, text, attrs = {}) => {
      const node = document.createElement(tag);
      if (text !== undefined) node.textContent = text;
      for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
      return node;
    };
    const makeHost = (name) => {
      const host = el("div", undefined, { "data-iqiyi-skip": name });
      const root = host.attachShadow({ mode: "open" });
      root.append(el("style", CSS));
      return { host, root };
    };
    // 吐司與設定視窗分開掛載：全螢幕時只搬動吐司，不影響 modal dialog。
    const toastLayer = makeHost("toast");
    const dialogLayer = makeHost("dialog");
    const status = el("div", "", { class: "toast", role: "status", "aria-live": "polite", "aria-atomic": "true" });
    toastLayer.root.append(status);
    const parent = () => document.body || document.documentElement;
    parent().append(toastLayer.host, dialogLayer.host);

    // 站方 hotkeys 掛在 document 冒泡階段，事件在那裡已被重定向為宿主元素，
    // 不會被當成輸入框；在宿主攔下冒泡，避免在設定視窗輸入 m／空白時操作背景影片。
    const stopBubble = (event) => event.stopPropagation();
    for (const type of ["keydown", "keyup", "keypress"]) dialogLayer.host.addEventListener(type, stopBubble);

    let destroyed = false;
    let timer;
    let dialog;
    let listeners;
    let priorFocus;

    function placeToast() {
      const full = document.fullscreenElement;
      const target = full && !/^(?:VIDEO|IFRAME|IMG|CANVAS)$/i.test(full.tagName) ? full : parent();
      if (toastLayer.host.parentNode !== target) target.append(toastLayer.host);
    }

    function toast(message) {
      if (destroyed) return;
      view.clearTimeout(timer);
      placeToast();
      status.textContent = String(message);
      timer = view.setTimeout(() => {
        status.textContent = "";
      }, toastDuration);
    }

    function close() {
      if (!dialog) return;
      listeners?.abort();
      listeners = undefined;
      const old = dialog;
      dialog = undefined;
      if (old.open) old.close();
      old.remove();
      if (priorFocus?.isConnected && typeof priorFocus.focus === "function") priorFocus.focus({ preventScroll: true });
      priorFocus = undefined;
    }

    function open() {
      if (destroyed || dialog) return;
      if (!dialogLayer.host.isConnected) parent().append(dialogLayer.host);
      const current = normalizeSettings(getSettings());
      priorFocus = document.activeElement;
      listeners = new view.AbortController();
      const signal = listeners.signal;
      dialog = el("dialog", undefined, { "aria-labelledby": "iqs-title" });
      const form = el("form", undefined, { novalidate: "" });
      form.append(el("h2", "愛奇藝快轉設定", { id: "iqs-title" }));

      const inputs = {};
      const errors = {};
      function field(name, labelText, attrs, hintText) {
        const wrap = el("div", undefined, { class: "field" });
        const label = el("label", labelText);
        const input = el("input", undefined, {
          name,
          id: `iqs-${name}`,
          "aria-describedby": `iqs-${name}-hint iqs-${name}-error`,
          ...attrs,
        });
        input.value = String(current[name]);
        label.append(input);
        const hint = el("p", hintText, { class: "hint", id: `iqs-${name}-hint` });
        const error = el("p", "", { class: "error", id: `iqs-${name}-error`, role: "alert" });
        wrap.append(label, hint, error);
        form.append(wrap);
        inputs[name] = input;
        errors[name] = error;
      }
      field(
        "skipKey",
        "快轉鍵",
        { type: "text", maxlength: 1, class: "key", autocomplete: "off", spellcheck: "false" },
        "單一英文字母或數字，不分大小寫；不可用 M（站方靜音鍵）。",
      );
      field(
        "skipSeconds",
        "快轉秒數",
        { type: "number", min: MIN_SECONDS, max: MAX_SECONDS, step: 1, class: "seconds", inputmode: "numeric" },
        `${MIN_SECONDS}–${MAX_SECONDS} 的整數。`,
      );

      const actions = el("div", undefined, { class: "actions" });
      const cancel = el("button", "取消", { type: "button" });
      const save = el("button", "儲存", { type: "submit" });
      actions.append(cancel, save);
      form.append(actions);
      cancel.addEventListener("click", () => close(), { signal });

      form.addEventListener(
        "submit",
        async (event) => {
          event.preventDefault();
          if (save.disabled) return;
          const parsed = parseSettingsForm({ skipKey: inputs.skipKey.value, skipSeconds: inputs.skipSeconds.value });
          let firstInvalid;
          for (const name of ["skipKey", "skipSeconds"]) {
            const message = parsed.errors[name] || "";
            errors[name].textContent = message;
            inputs[name].setAttribute("aria-invalid", String(Boolean(message)));
            if (message && !firstInvalid) firstInvalid = inputs[name];
          }
          if (firstInvalid) {
            firstInvalid.focus();
            return;
          }
          const active = dialog;
          save.disabled = true;
          try {
            await onSave(parsed.settings);
            if (destroyed || dialog !== active) return;
            close();
            toast("設定已儲存");
          } catch {
            if (!destroyed && dialog === active) {
              errors.skipSeconds.textContent = "儲存失敗，請重試。";
              save.disabled = false;
            }
          }
        },
        { signal },
      );
      dialog.addEventListener(
        "cancel",
        (event) => {
          event.preventDefault();
          close();
        },
        { signal },
      );
      dialog.addEventListener("close", () => close(), { signal });
      // 站方若攔下 Esc 的預設行為，原生 cancel 不會發生；開啟期間在 capture 階段自行關閉。
      view.addEventListener(
        "keydown",
        (event) => {
          if (event.key !== "Escape" || event.isComposing || event.keyCode === 229 || !dialog?.open) return;
          event.preventDefault();
          event.stopPropagation();
          close();
        },
        { capture: true, signal },
      );
      dialog.append(form);
      dialogLayer.root.append(dialog);
      dialog.showModal();
      inputs.skipKey.focus();
      inputs.skipKey.select();
    }

    function destroy() {
      if (destroyed) return;
      close();
      destroyed = true;
      view.clearTimeout(timer);
      for (const type of ["keydown", "keyup", "keypress"]) dialogLayer.host.removeEventListener(type, stopBubble);
      toastLayer.host.remove();
      dialogLayer.host.remove();
    }

    return {
      open,
      close,
      toast,
      destroy,
      hosts: [toastLayer.host, dialogLayer.host],
      get isOpen() {
        return Boolean(dialog?.open);
      },
    };
  }

  // ── 生命週期與 GM API 邊界 ──
  const GUARD = Symbol.for("iqiyi-skip:v1:instance");
  const MENU_LABEL = "開啟愛奇藝快轉設定";
  const safely = (callback) => {
    try {
      return callback();
    } catch {
      return undefined;
    }
  };

  function bootstrap({
    window: view = globalThis.window,
    gm = {
      getValue: (key) => GM_getValue(key),
      setValue: (key, value) => GM_setValue(key, value),
      registerMenu: (label, callback) => GM_registerMenuCommand(label, callback),
      unregisterMenu: (id) => GM_unregisterMenuCommand(id),
      onValueChange: (key, callback) => GM_addValueChangeListener(key, callback),
    },
  } = {}) {
    if (view[GUARD]) return view[GUARD];
    const document = view.document;
    let settings = normalizeSettings(safely(() => gm.getValue(SETTINGS_KEY)));
    let destroyed = false;
    let ui;
    let menuId;
    let donationMenuId;

    function ensureUI() {
      if (destroyed) return undefined;
      if (!ui && document.documentElement) {
        ui = createUI({
          document,
          getSettings: () => settings,
          async onSave(value) {
            const normalized = normalizeSettings(value);
            await gm.setValue(SETTINGS_KEY, normalized);
            if (!destroyed) settings = normalized;
          },
        });
      }
      return ui;
    }

    function openSettings() {
      ensureUI()?.open();
    }

    function keydown(event) {
      if (destroyed || ui?.isOpen) return;
      if (!shouldHandleShortcut(event, settings.skipKey, ui ? ui.hosts : [])) return;
      const video = findMainVideo(document);
      if (!video) return;
      if (isAdPlaying(document)) {
        ensureUI()?.toast("廣告播放中，無法快轉");
        return;
      }
      if (video.readyState === 0 || !Number.isFinite(video.duration)) return;
      const result = computeSkipTarget(video.currentTime, video.duration, settings.skipSeconds);
      if (!result) return;
      const ok = safely(() => {
        video.currentTime = result.time;
        return true;
      });
      if (!ok) return;
      event.preventDefault();
      ensureUI()?.toast(result.type === "skip" ? `快轉 ${settings.skipSeconds} 秒` : "已跳到片尾前 1 秒");
    }

    function onValueChange(_name, _oldValue, newValue) {
      if (!destroyed) settings = normalizeSettings(newValue);
    }

    function pagehide(event) {
      if (!event.persisted) destroy();
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      view.removeEventListener("keydown", keydown, true);
      view.removeEventListener("pagehide", pagehide);
      if (menuId !== undefined) safely(() => gm.unregisterMenu(menuId));
      if (donationMenuId !== undefined) safely(() => gm.unregisterMenu(donationMenuId));
      ui?.destroy();
      ui = undefined;
      if (view[GUARD] === instance) delete view[GUARD];
    }

    const instance = Object.freeze({ destroy });
    Object.defineProperty(view, GUARD, { configurable: true, value: instance });
    try {
      view.addEventListener("keydown", keydown, true);
      view.addEventListener("pagehide", pagehide);
      menuId = gm.registerMenu(MENU_LABEL, openSettings);
      donationMenuId = gm.registerMenu("贊助", () => GM_openInTab("https://p.ecpay.com.tw/599195F", { active: true }));
      // 其他分頁修改設定時同步；GM 不支援時仍可運作。
      safely(() => gm.onValueChange(SETTINGS_KEY, onValueChange));
      return instance;
    } catch {
      destroy();
      console.warn("愛奇藝快轉未能初始化；已清理並沿用原站。");
      return null;
    }
  }

  /* TEST_EXPORTS */
  bootstrap();
})();
