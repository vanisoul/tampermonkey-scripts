// ==UserScript==
// @name         Anime1 播放增強
// @namespace    https://github.com/vanisoul/tampermonkey-typescript
// @version      1.1.0
// @description  Anime1.me 快轉／快退、自動下一集（含倒數）、自動開始與預設播放速度
// @author       Vanisoul
// @match        https://anime1.me/*
// @run-at       document-idle
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        GM_unregisterMenuCommand
// @grant        GM_addValueChangeListener
// @license      MIT
// ==/UserScript==

// 注意：Anime1.me 已停站（2026-12-05 起持續回 Cloudflare 522），此改版尚未在實站驗證，
// 僅通過本機模擬頁測試。如未來復站，再依 README「待實站驗證」清單重新確認。

(function () {
"use strict";

// ── 純政策：設定驗證、按鍵過濾、跳轉計算、目標影片與下一集連結（不碰儲存與計時器） ──
const SETTINGS_KEY = "anime1-player:v1:settings";
const INSTANCE_FLAG = Symbol.for("anime1-player:v1:instance");
const TOAST_MS = 1500;
const AUTO_START_TIMEOUT_MS = 15000;
const AUTO_START_CHECK_MS = 4000;
const AUTO_START_RECHECK_MS = 2000;
const AUTO_START_GIVE_UP_MS = 12000;
const DOM_MARKER = "data-anime1-player";
const DEFAULT_SETTINGS = Object.freeze({
  skipKey: "j",
  skipSeconds: 90,
  rewindKey: "h",
  rewindSeconds: 10,
  autoNext: true,
  endOffset: 0,
  nextCountdown: 5,
  autoStart: true,
  defaultSpeed: 1,
});

const isKey = (v) => typeof v === "string" && /^[^\s\p{C}]$/u.test(v);
const isBool = (v) => typeof v === "boolean";
const intIn = (min, max) => (v) => Number.isInteger(v) && v >= min && v <= max;
const isSpeed = (v) => typeof v === "number" && v >= 0.25 && v <= 4 && Number.isInteger(v * 4);
const KEY_ERROR = "請輸入單一可見字元（不可為空白）";
const FIELD_RULES = Object.freeze({
  skipKey: [isKey, KEY_ERROR],
  skipSeconds: [intIn(1, 600), "請輸入 1–600 的整數"],
  rewindKey: [isKey, KEY_ERROR],
  rewindSeconds: [intIn(1, 600), "請輸入 1–600 的整數"],
  autoNext: [isBool, "必須是開或關"],
  endOffset: [intIn(0, 600), "請輸入 0–600 的整數"],
  nextCountdown: [intIn(0, 30), "請輸入 0–30 的整數"],
  autoStart: [isBool, "必須是開或關"],
  defaultSpeed: [isSpeed, "請輸入 0.25–4，間隔 0.25"],
});

// 逐欄驗證：不合法欄位回到預設值並記錄錯誤；兩鍵相同時兩者都回預設。
function validateSettings(raw) {
  const source = raw !== null && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const settings = {};
  const errors = {};
  for (const [name, [valid, message]] of Object.entries(FIELD_RULES)) {
    const value = source[name];
    if (valid(value)) settings[name] = typeof value === "string" ? value.toLowerCase() : value;
    else {
      settings[name] = DEFAULT_SETTINGS[name];
      errors[name] = message;
    }
  }
  if (settings.skipKey === settings.rewindKey) {
    if (!errors.skipKey && !errors.rewindKey) errors.rewindKey = "不可與快轉鍵相同";
    settings.skipKey = DEFAULT_SETTINGS.skipKey;
    settings.rewindKey = DEFAULT_SETTINGS.rewindKey;
  }
  return { settings, errors };
}

const normalizeSettings = (raw) => validateSettings(raw).settings;

function isEditable(node) {
  if (!node || typeof node !== "object") return false;
  const tag = String(node.tagName || "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || node.isContentEditable === true;
}

const eventOrigin = (event) => (typeof event.composedPath === "function" && event.composedPath()[0]) || event.target;

// 回傳 "skip"／"rewind"／null。
function shortcutAction(event, settings) {
  if (!event || event.repeat || event.isComposing || event.keyCode === 229) return null;
  if (event.ctrlKey || event.altKey || event.metaKey || isEditable(eventOrigin(event))) return null;
  const key = typeof event.key === "string" ? event.key.toLowerCase() : "";
  if (key === settings.skipKey) return "skip";
  if (key === settings.rewindKey) return "rewind";
  return null;
}

// 新的播放位置；無法或不需移動時回 null（不丟例外）。
function seekTarget(media, delta) {
  if (!media || !(media.readyState >= 1)) return null;
  const { duration, currentTime: now } = media;
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(now)) return null;
  if (delta > 0) {
    const target = Math.min(now + delta, duration - 0.1);
    return target > now ? target : null;
  }
  const target = Math.max(now + delta, 0);
  return target < now ? target : null;
}

// 正在播放（最近開始者優先）→ 最近播放／點擊 → 頁面唯一的一支。
function pickTargetVideo(videos, { startedAt = new WeakMap(), last = null } = {}) {
  const list = Array.from(videos || []);
  const stamp = (video) => startedAt.get(video) || 0;
  const playing = list.filter((video) => !video.paused && !video.ended);
  if (playing.length) return playing.reduce((best, video) => (stamp(video) > stamp(best) ? video : best));
  if (last && list.includes(last)) return last;
  return list.length === 1 ? list[0] : null;
}

// 只在影片所屬 article（或頁面唯一的 article）內找「下一集」。
function findNextLink(video, doc) {
  let article = (video && typeof video.closest === "function" && video.closest("article")) || null;
  if (!article && doc) {
    const articles = doc.querySelectorAll("article");
    if (articles.length === 1) article = articles[0];
  }
  if (!article) return null;
  const link = Array.from(article.querySelectorAll(".entry-content a"))
    .find((a) => String(a.textContent || "").trim().includes("下一集") && a.getAttribute("href"));
  return link ? link.href : null;
}

// ── UI：單一 Shadow DOM host，內含吐司與設定視窗 ──
const STYLE = `
:host { all: initial; }
.toast { position: fixed; left: 50%; bottom: 12%; transform: translateX(-50%); max-width: 80vw;
  display: flex; gap: 12px; align-items: center; padding: 10px 16px; border-radius: 8px;
  background: rgba(20, 20, 20, .9); color: #fff; font: 15px/1.4 system-ui, sans-serif;
  box-shadow: 0 4px 16px rgba(0, 0, 0, .35); pointer-events: none; }
.toast[hidden], .error[hidden] { display: none; }
.toast button { pointer-events: auto; }
button { font: inherit; padding: 4px 12px; border-radius: 6px; border: 1px solid #888; background: #f4f4f4; color: #222; cursor: pointer; }
button[type=submit] { background: #1f6feb; border-color: #1f6feb; color: #fff; }
.overlay { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
  background: rgba(0, 0, 0, .45); pointer-events: auto; font: 14px/1.5 system-ui, sans-serif; }
.dialog { width: min(380px, 92vw); max-height: 90vh; overflow: auto; padding: 16px 20px; border-radius: 10px;
  background: #fff; color: #222; box-shadow: 0 8px 32px rgba(0, 0, 0, .4); }
h2 { margin: 0 0 12px; font-size: 17px; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 6px 0 0; }
.row input[type=text] { width: 6em; padding: 3px 6px; font: inherit; }
.error { margin: 2px 0 0; color: #c62828; font-size: 12px; text-align: right; }
.actions { display: flex; gap: 8px; margin-top: 16px; }
.actions .spacer { flex: 1; }
`;
const FORM_FIELDS = Object.freeze([
  ["skipKey", "快轉鍵", "key"],
  ["skipSeconds", "快轉秒數", "int"],
  ["rewindKey", "快退鍵", "key"],
  ["rewindSeconds", "快退秒數", "int"],
  ["autoNext", "自動下一集", "bool"],
  ["endOffset", "片尾前幾秒跳下一集（0＝播完）", "int"],
  ["nextCountdown", "下一集倒數秒數（0＝立即）", "int"],
  ["autoStart", "自動開始", "bool"],
  ["defaultSpeed", "預設播放速度（0.25–4）", "decimal"],
]);
// 表單數字格式：整數欄只收數字，速度欄可有小數；其他寫法（0x10、1e1、空白）一律不合法。
const NUMBER_FORMATS = Object.freeze({ int: /^\d+$/, decimal: /^\d+(?:\.\d+)?$/ });
const parseFormNumber = (text, type) => (NUMBER_FORMATS[type].test(text) ? Number(text) : NaN);

function createUI(doc) {
  const host = doc.createElement("div");
  host.setAttribute("data-anime1-player-ui", "");
  host.style.cssText = "position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>${STYLE}</style><div class="toast" role="status" aria-live="polite" hidden></div>`;
  const toastEl = root.querySelector(".toast");
  let hideTimer = 0;

  // 全螢幕時移入全螢幕元素，否則掛在 body。
  function mount() {
    const full = doc.fullscreenElement;
    const parent = full && full.tagName !== "VIDEO" ? full : doc.body || doc.documentElement;
    if (host.parentNode !== parent) parent.appendChild(host);
  }

  let generation = 0;

  // 回傳 handle：吐司仍是這一則時可只更新文字（倒數用，不重建按鈕）。
  function toast(text, { persist = false, action = null } = {}) {
    mount();
    clearTimeout(hideTimer);
    const current = ++generation;
    const label = doc.createElement("span");
    label.textContent = text;
    toastEl.replaceChildren(label);
    if (action) {
      const button = doc.createElement("button");
      button.type = "button";
      button.textContent = action.label;
      button.addEventListener("click", action.onClick);
      toastEl.append(button);
    }
    toastEl.hidden = false;
    if (!persist) hideTimer = setTimeout(hideToast, TOAST_MS);
    const isCurrent = () => current === generation && !toastEl.hidden;
    return {
      isCurrent,
      setText(next) {
        if (isCurrent()) label.textContent = next;
      },
    };
  }

  function hideToast() {
    clearTimeout(hideTimer);
    generation += 1;
    toastEl.hidden = true;
    toastEl.replaceChildren();
  }

  doc.addEventListener("fullscreenchange", mount);
  return { host, root, mount, toast, hideToast };
}

function createSettingsDialog({ doc, ui, readSettings, saveSettings }) {
  let overlay = null;
  let restoreFocus = null;
  const fieldsOf = () => FORM_FIELDS.map(([name, , type]) => [name, type, overlay.querySelector(`[name=${name}]`)]);

  function fill(settings) {
    for (const [name, type, input] of fieldsOf()) {
      if (type === "bool") input.checked = settings[name];
      else input.value = String(settings[name]);
    }
  }

  function readForm() {
    const values = {};
    for (const [name, type, input] of fieldsOf()) {
      if (type === "bool") values[name] = input.checked;
      else if (type === "key") values[name] = input.value;
      else values[name] = parseFormNumber(input.value, type);
    }
    return values;
  }

  function save() {
    const { settings, errors } = validateSettings(readForm());
    let firstInvalid = null;
    for (const [name, , input] of fieldsOf()) {
      const error = overlay.querySelector(`#a1-error-${name}`);
      error.textContent = errors[name] || "";
      error.hidden = !errors[name];
      input.setAttribute("aria-invalid", String(Boolean(errors[name])));
      if (errors[name] && !firstInvalid) firstInvalid = input;
    }
    if (firstInvalid) return firstInvalid.focus();
    saveSettings(settings);
    close();
    ui.toast("設定已儲存");
  }

  function open() {
    if (overlay) return;
    let active = doc.activeElement;
    while (active && active.shadowRoot && active.shadowRoot.activeElement) active = active.shadowRoot.activeElement;
    restoreFocus = active;
    overlay = doc.createElement("div");
    overlay.className = "overlay";
    overlay.innerHTML = `<form class="dialog" role="dialog" aria-modal="true" aria-labelledby="a1-title" tabindex="-1" novalidate>
      <h2 id="a1-title">Anime1 播放增強設定</h2>
      ${FORM_FIELDS.map(([name, label, type]) => `<label class="row"><span>${label}</span>${type === "bool"
        ? `<input type="checkbox" name="${name}">`
        : `<input type="text" name="${name}" autocomplete="off" aria-describedby="a1-error-${name}"${type === "int" ? ' inputmode="numeric"' : type === "decimal" ? ' inputmode="decimal"' : ""}>`}</label>
      <p class="error" id="a1-error-${name}" hidden></p>`).join("")}
      <div class="actions"><button type="button" data-action="reset">還原預設</button><span class="spacer"></span>
        <button type="button" data-action="cancel">取消</button><button type="submit">儲存</button></div>
    </form>`;
    fill(readSettings());
    // 只有按下與放開都在背景上才算點背景（拖曳選字放開在背景不關閉）。
    let pressedOnBackdrop = false;
    overlay.addEventListener("pointerdown", (event) => {
      pressedOnBackdrop = event.target === overlay;
    });
    overlay.addEventListener("click", (event) => {
      const action = event.target.closest && event.target.closest("[data-action]");
      const backdrop = event.target === overlay && pressedOnBackdrop;
      pressedOnBackdrop = false;
      if (backdrop || (action && action.dataset.action === "cancel")) close();
      else if (action && action.dataset.action === "reset") fill(DEFAULT_SETTINGS);
    });
    overlay.querySelector("form").addEventListener("submit", (event) => {
      event.preventDefault();
      save();
    });
    // 視窗內按鍵不外洩給站方播放器。
    for (const type of ["keydown", "keyup", "keypress"]) {
      overlay.addEventListener(type, (event) => {
        event.stopPropagation();
        if (type !== "keydown") return;
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        } else if (event.key === "Tab") trapTab(event);
      });
    }
    ui.mount();
    ui.root.append(overlay);
    overlay.querySelector("input").focus();
  }

  // Tab／Shift+Tab 在視窗內循環。
  function trapTab(event) {
    const items = Array.from(overlay.querySelectorAll("input, button"));
    const first = items[0];
    const last = items[items.length - 1];
    const active = ui.root.activeElement;
    const inside = items.includes(active);
    if (event.shiftKey && (!inside || active === first)) last.focus();
    else if (!event.shiftKey && (!inside || active === last)) first.focus();
    else return;
    event.preventDefault();
  }

  function close() {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    if (restoreFocus && restoreFocus.isConnected && typeof restoreFocus.focus === "function") restoreFocus.focus();
    restoreFocus = null;
  }

  return { open, close, isOpen: () => overlay !== null };
}

// ── 啟動：事件、選單與功能 ──
function defaultGm() {
  return {
    getValue: (key) => GM_getValue(key),
    setValue: (key, value) => GM_setValue(key, value),
    registerMenu: (label, callback) => GM_registerMenuCommand(label, callback),
    unregisterMenu: typeof GM_unregisterMenuCommand === "function" ? (id) => GM_unregisterMenuCommand(id) : null,
    onChange: typeof GM_addValueChangeListener === "function"
      ? (key, callback) => GM_addValueChangeListener(key, callback) : null,
  };
}

function bootstrap(env = {}) {
  const win = env.window || window;
  const doc = env.document || win.document;
  // window 旗標防同一世界重複執行；DOM 標記跨 Tampermonkey 沙箱共享。
  const root = doc.documentElement;
  if (win[INSTANCE_FLAG] || root.hasAttribute(DOM_MARKER)) return null;
  Object.defineProperty(win, INSTANCE_FLAG, { value: true });
  root.setAttribute(DOM_MARKER, "1.1.0");
  const gm = env.gm || defaultGm();
  const navigate = env.navigate || ((href) => win.location.assign(href));

  const readSettings = () => normalizeSettings(gm.getValue(SETTINGS_KEY));
  const ui = createUI(doc);
  const dialog = createSettingsDialog({ doc, ui, readSettings, saveSettings });
  const records = new WeakMap(); // video → { fired, speedApplied }；loadstart 時重設
  const activity = { startedAt: new WeakMap(), last: null };
  let playSequence = 0;
  let countdown = null; // { video, timer }
  let menuIds = [];

  const isVideo = (node) => Boolean(node) && node.tagName === "VIDEO";
  const currentVideo = () => pickTargetVideo(doc.querySelectorAll("video"), activity);

  // 每個 video＋來源一份狀態。
  function recordFor(video) {
    if (!records.has(video)) records.set(video, { fired: false, speedApplied: false });
    return records.get(video);
  }

  // loadstart 視為新來源（含同網址重新載入）：重設紀錄並取消屬於它的倒數。
  function onLoadStart(event) {
    if (!isVideo(event.target)) return;
    records.delete(event.target);
    if (countdown && countdown.video === event.target) cancelCountdown(false);
  }

  function saveSettings(next) {
    const previous = readSettings();
    gm.setValue(SETTINGS_KEY, next);
    applySettingsChange(previous, normalizeSettings(next));
  }

  function applySettingsChange(previous, next) {
    if (next.defaultSpeed !== previous.defaultSpeed) {
      const video = currentVideo();
      if (video) video.playbackRate = next.defaultSpeed;
    }
    if (!next.autoNext) cancelCountdown(false);
    registerMenus();
  }

  function toggle(name, label) {
    const current = readSettings();
    const next = { ...current, [name]: !current[name] };
    saveSettings(next);
    ui.toast(`${label}：${next[name] ? "開啟" : "關閉"}`);
  }

  function registerMenus() {
    if (gm.unregisterMenu) for (const id of menuIds) gm.unregisterMenu(id);
    else if (menuIds.length) return; // 無法移除舊項目時不重複註冊
    const settings = readSettings();
    const mark = (on) => (on ? "✓" : "○");
    menuIds = [
      gm.registerMenu(`自動下一集：${mark(settings.autoNext)}`, () => toggle("autoNext", "自動下一集")),
      gm.registerMenu(`自動開始：${mark(settings.autoStart)}`, () => toggle("autoStart", "自動開始")),
      gm.registerMenu("開啟設定…", () => dialog.open()),
      gm.registerMenu("贊助", () => GM_openInTab("https://p.ecpay.com.tw/599195F", { active: true })),
    ];
  }

  // 快轉／快退與倒數的 Esc。
  function onKeyDown(event) {
    if (dialog.isOpen()) return;
    if (event.key === "Escape" && countdown && !isEditable(eventOrigin(event))) {
      cancelCountdown(true);
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const settings = readSettings();
    const action = shortcutAction(event, settings);
    if (!action) return;
    const video = currentVideo();
    if (!video) {
      if (doc.querySelector("video")) ui.toast("請先播放一集");
      return;
    }
    const seconds = action === "skip" ? settings.skipSeconds : settings.rewindSeconds;
    const target = seekTarget(video, action === "skip" ? seconds : -seconds);
    if (target === null) return;
    video.currentTime = target;
    event.preventDefault();
    event.stopPropagation();
    ui.toast(action === "skip" ? `⏩ +${seconds} 秒` : `⏪ −${seconds} 秒`);
  }

  // 自動下一集：timeupdate／ended／seeked 時依最新設定判斷。
  function inTriggerZone(video, settings) {
    if (settings.endOffset === 0) return video.ended;
    return Number.isFinite(video.duration) && video.duration - video.currentTime <= settings.endOffset;
  }

  function onProgress(event) {
    const video = event.target;
    if (!isVideo(video)) return;
    const settings = readSettings();
    const record = recordFor(video);
    if (!inTriggerZone(video, settings)) {
      if (record.fired) {
        record.fired = false;
        if (countdown && countdown.video === video) cancelCountdown(true);
      }
      return;
    }
    if (!settings.autoNext || record.fired || (settings.endOffset > 0 && video.paused)) return;
    record.fired = true;
    const href = findNextLink(video, doc);
    if (!href) return ui.toast("沒有下一集");
    if (settings.nextCountdown === 0) return navigate(href);
    startCountdown(video, href, settings.nextCountdown);
  }

  function startCountdown(video, href, seconds) {
    cancelCountdown(false);
    let left = seconds;
    let handle = null;
    const text = () => `${left} 秒後播放下一集`;
    // 「取消」按鈕只建立一次，每秒只更新文字；被其他吐司取代時才重建。
    const render = () => {
      if (handle && handle.isCurrent()) return handle.setText(text());
      handle = ui.toast(text(), { persist: true, action: { label: "取消", onClick: () => cancelCountdown(true) } });
    };
    const timer = setInterval(() => {
      left -= 1;
      if (left > 0) return render();
      cancelCountdown(false);
      navigate(href);
    }, 1000);
    countdown = { video, timer };
    render();
  }

  function cancelCountdown(notify) {
    if (!countdown) return;
    clearInterval(countdown.timer);
    countdown = null;
    if (notify) ui.toast("已取消自動下一集");
    else ui.hideToast();
  }

  // 每個 video＋來源第一次 playing 時套用預設速度。
  function onPlaying(event) {
    const video = event.target;
    if (!isVideo(video)) return;
    const record = recordFor(video);
    if (record.speedApplied) return;
    record.speedApplied = true;
    video.playbackRate = readSettings().defaultSpeed;
  }

  function onPlay(event) {
    if (!isVideo(event.target)) return;
    activity.startedAt.set(event.target, ++playSequence);
    activity.last = event.target;
  }

  function onPointerDown(event) {
    const origin = eventOrigin(event);
    const container = origin && typeof origin.closest === "function" && origin.closest(".video-js, .vjscontainer");
    const video = container && (isVideo(container) ? container : container.querySelector("video"));
    if (video) activity.last = video;
  }

  // 自動開始：每次頁面載入只點一次第一個可見的大播放鍵。
  function setupAutoStart() {
    if (!readSettings().autoStart) return;
    let done = false;
    let observer = null;
    let timeout = 0;
    const finish = () => {
      done = true;
      if (observer) observer.disconnect();
      clearTimeout(timeout);
    };
    const visible = (el) => el.getClientRects().length > 0 && win.getComputedStyle(el).visibility !== "hidden";
    const attempt = () => {
      if (done) return;
      if (!readSettings().autoStart || playSequence > 0) return finish(); // 已關閉或使用者已自行播放
      const button = doc.querySelector(".vjs-big-play-button");
      if (!button || !visible(button)) return;
      finish();
      const player = button.closest(".video-js");
      const video = (player && (isVideo(player) ? player : player.querySelector("video"))) || doc.querySelector("video");
      button.click();
      const clickedAt = Date.now();
      // 仍在載入（或尚未取得來源）且沒有錯誤時延後再查，最多到點擊後約 12 秒。
      const check = () => {
        // 已觸發過 play／playing（例如使用者開播後很快暫停）就不提示。
        if (video && (!video.paused || activity.startedAt.has(video))) return;
        const loading = video && !video.error && (video.networkState === 2 || !video.currentSrc);
        if (loading && Date.now() - clickedAt < AUTO_START_GIVE_UP_MS - AUTO_START_RECHECK_MS / 2) {
          return setTimeout(check, AUTO_START_RECHECK_MS);
        }
        ui.toast("尚未開始播放，若被瀏覽器擋下請手動點擊播放");
      };
      setTimeout(check, AUTO_START_CHECK_MS);
    };
    attempt();
    if (done) return;
    observer = new win.MutationObserver(attempt);
    observer.observe(doc.documentElement, {
      childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden"],
    });
    timeout = setTimeout(finish, AUTO_START_TIMEOUT_MS);
  }

  win.addEventListener("keydown", onKeyDown, true);
  doc.addEventListener("pointerdown", onPointerDown, true);
  doc.addEventListener("play", onPlay, true);
  doc.addEventListener("playing", onPlaying, true);
  doc.addEventListener("loadstart", onLoadStart, true);
  for (const type of ["timeupdate", "ended", "seeked"]) doc.addEventListener(type, onProgress, true);
  if (gm.onChange) {
    gm.onChange(SETTINGS_KEY, (name, oldValue, newValue, remote) => {
      if (remote) applySettingsChange(normalizeSettings(oldValue), normalizeSettings(newValue));
    });
  }
  registerMenus();
  setupAutoStart();
  return { ui, dialog };
}

/* TEST_EXPORTS */
bootstrap();
})();
