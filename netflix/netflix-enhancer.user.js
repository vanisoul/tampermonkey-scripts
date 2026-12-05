// ==UserScript==
// @name         Netflix 增強器
// @namespace    https://github.com/vanisoul/tampermonkey-typescript
// @version      2.1.0
// @description  Netflix 播放頁自動跳過簡介、前情提要與預告，自動下一集，預設播放速度
// @author       Vanisoul
// @match        https://www.netflix.com/*
// @noframes
// @run-at       document-end
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        GM_unregisterMenuCommand
// @grant        GM_addValueChangeListener
// @grant        unsafeWindow
// ==/UserScript==

// 注意：2.0.0 只通過本機假頁面的自動化測試與程式審查，尚未以 Netflix 訂閱帳號實測。
// 之後有訂閱帳號時，依 netflix/SPEC.md §10.3（L-A1～L-N）實測再確認行為。

(() => {
  // biome-ignore lint/suspicious/noRedundantUseStrict: userscript 以 classic script 執行，需要明確啟用 strict mode。
  "use strict";

  // ── 設定與純邏輯（SPEC §3、§4.5、§7.2）──
  const SETTINGS_KEY = "netflix-enhancer:v2:settings";
  const DEFAULT_SETTINGS = Object.freeze({
    skipEnabled: true,
    autoNextEnabled: true,
    speedEnabled: true,
    defaultSpeed: 1,
  });
  const SPEEDS = Object.freeze([0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]);
  const SPEED_STEP_TOLERANCE = 0.001;
  const RATE_TOLERANCE = 0.01;
  const API_MAX_RATE = 2;
  const API_VERIFY_DELAY_MS = 250;
  const SCRIPT_WRITE_WINDOW_MS = 1000;
  const MANUAL_INTENT_WINDOW_MS = 1500;
  const BACKOFF_BASE_MS = 200;
  const MAX_REVERTS = 5;
  const REVERT_RESET_MS = 10000;
  const TRANSITION_MS = 3000;
  const SKIP_COOLDOWN_MS = 2000;
  const NEXT_LOCK_MS = 4000;
  const TOAST_DURATION_MS = 2000;
  const TOAST_MAX = 3;

  const SKIP_TARGETS = Object.freeze([
    Object.freeze({ selector: '[data-uia="player-skip-intro"]', toast: "已跳過簡介" }),
    Object.freeze({ selector: '[data-uia="player-skip-recap"]', toast: "已跳過前情提要" }),
    Object.freeze({ selector: '[data-uia="player-skip-preplay"]', toast: "已跳過預告" }),
  ]);
  const NEXT_SELECTORS = Object.freeze([
    '[data-uia="next-episode-seamless-button-draining"]',
    '[data-uia="next-episode-seamless-button"]',
  ]);
  const MAIN_VIDEO_SELECTORS = Object.freeze([
    ".watch-video video",
    '[data-uia="video-canvas"] video',
    '[data-uia="watch-video"] video',
  ]);
  const SPEED_ITEM_UIA = Object.freeze(["playback-speed-item", "playback-speed-item-active"]);
  const MEDIA_EVENTS = Object.freeze(["loadedmetadata", "playing", "ratechange", "emptied", "timeupdate"]);
  const ABANDON_TOAST = "速度持續被改回，本集停止調整";
  const TOAST_HOST_ATTR = "data-netflix-enhancer-toast";

  function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function findSpeedStep(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
    return SPEEDS.find((step) => Math.abs(step - value) <= SPEED_STEP_TOLERANCE);
  }

  function normalizeSettings(stored) {
    const source = isPlainObject(stored) ? stored : {};
    const merged = { ...DEFAULT_SETTINGS, ...source };
    const result = {};
    for (const key of ["skipEnabled", "autoNextEnabled", "speedEnabled"]) {
      result[key] = typeof merged[key] === "boolean" ? merged[key] : DEFAULT_SETTINGS[key];
    }
    result.defaultSpeed = findSpeedStep(merged.defaultSpeed) ?? DEFAULT_SETTINGS.defaultSpeed;
    return result;
  }

  function settingsEqual(a, b) {
    return Object.keys(DEFAULT_SETTINGS).every((key) => a[key] === b[key]);
  }

  function nextSpeed(speed) {
    const step = findSpeedStep(speed);
    if (step === undefined) return 1;
    return SPEEDS[(SPEEDS.indexOf(step) + 1) % SPEEDS.length];
  }

  function formatSpeed(rate) {
    return `${rate}x`;
  }

  function parseWatchId(pathname) {
    const match = /^\/watch\/(\d+)/.exec(typeof pathname === "string" ? pathname : "");
    return match ? match[1] : null;
  }

  function ratesClose(a, b) {
    return Math.abs(a - b) <= RATE_TOLERANCE;
  }

  function backoffDelay(count) {
    return BACKOFF_BASE_MS * 2 ** count;
  }

  // 依 SPEC §4.5 順序分類 ratechange：腳本寫入 → 手動 → 播放器改回。
  function classifyRateChange({ rate, mark, now, lastIntentAt }) {
    if (mark && now <= mark.until && mark.rates.some((value) => ratesClose(value, rate))) return "script";
    if (typeof lastIntentAt === "number" && now - lastIntentAt <= MANUAL_INTENT_WINDOW_MS) return "manual";
    return "revert";
  }

  function onOff(enabled) {
    return enabled ? "開" : "關";
  }

  function menuLabels(settings) {
    return [
      `跳過簡介／前情提要／預告：${onOff(settings.skipEnabled)}`,
      `自動下一集：${onOff(settings.autoNextEnabled)}`,
      `播放速度控制：${onOff(settings.speedEnabled)}`,
      `播放速度：${formatSpeed(settings.defaultSpeed)}`,
    ];
  }

  function speedToggleToast(enabled, hasVideo) {
    if (enabled) return "播放速度控制：開";
    return hasVideo ? "播放速度控制：關（已恢復 1x）" : "播放速度控制：關";
  }

  function speedStepToast(settings) {
    return `預設播放速度：${formatSpeed(settings.defaultSpeed)}${settings.speedEnabled ? "" : "（速度控制關閉中）"}`;
  }

  function isSpeedIntentEvent(event) {
    if (!event || !event.isTrusted) return false;
    if (event.type === "keydown" && event.key !== "Enter" && event.key !== " ") return false;
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    return path.some(
      (node) =>
        node && typeof node.getAttribute === "function" && SPEED_ITEM_UIA.includes(node.getAttribute("data-uia")),
    );
  }

  // ── 吐司（SPEC §7.1）──
  function createToaster({ document, setTimeout, clearTimeout }) {
    let host = null;
    let list = null;
    const items = [];

    function placeHost() {
      if (!host) return;
      const fullscreen = document.fullscreenElement;
      const parent = fullscreen && fullscreen !== document.documentElement ? fullscreen : document.documentElement;
      if (host.parentNode !== parent) parent.appendChild(host);
    }

    function ensureHost() {
      if (host) return;
      host = document.createElement("div");
      host.setAttribute(TOAST_HOST_ATTR, "");
      const root = host.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = `:host{all:initial;position:fixed;right:24px;bottom:72px;z-index:2147483647;pointer-events:none}
.list{display:flex;flex-direction:column;align-items:flex-end;gap:8px;pointer-events:none}
.toast{max-width:min(420px,80vw);padding:10px 16px;border-radius:8px;background:rgba(20,20,20,.88);color:#fff;
font:14px/1.5 system-ui,-apple-system,"Segoe UI","Noto Sans TC",sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.4);
pointer-events:none;overflow-wrap:anywhere}`;
      list = document.createElement("div");
      list.className = "list";
      list.setAttribute("aria-live", "polite");
      list.setAttribute("role", "status");
      root.append(style, list);
      document.addEventListener("fullscreenchange", placeHost);
      placeHost();
    }

    function remove(item) {
      const index = items.indexOf(item);
      if (index === -1) return;
      items.splice(index, 1);
      clearTimeout(item.timer);
      item.element.remove();
    }

    function show(message) {
      ensureHost();
      placeHost();
      const element = document.createElement("div");
      element.className = "toast";
      element.textContent = message;
      list.appendChild(element);
      const item = { element, timer: 0 };
      item.timer = setTimeout(() => remove(item), TOAST_DURATION_MS);
      items.push(item);
      while (items.length > TOAST_MAX) remove(items[0]);
    }

    return { show };
  }

  // ── 執行階段（SPEC §4–§8）──
  function createEnhancer(env) {
    const { window, document, page, gm, toast } = env;
    const now = env.now || (() => Date.now());
    const setTimer = env.setTimeout || ((fn, ms) => window.setTimeout(fn, ms));
    const clearTimer = env.clearTimeout || ((id) => window.clearTimeout(id));
    const requestFrame = env.requestAnimationFrame || ((fn) => window.requestAnimationFrame(fn));
    const warn = env.warn || ((...args) => console.warn("[Netflix 增強器]", ...args));

    let settings = readSettings();
    let current = null;
    let pendingEmptied = null;
    let scanPending = false;
    let lastIntentAt = null;
    let lastNextClickAt = Number.NEGATIVE_INFINITY;
    let menuIds = [];
    // 情境以 video 元素為 key 保存（SPEC §4.2）；媒體事件經此對應目前情境，元素移除後可被回收。
    const contexts = new WeakMap();
    const speedToasted = new WeakMap();
    const clickedButtons = new WeakSet();
    const skipCooldownUntil = new Map();

    function readSettings() {
      return normalizeSettings(gm.getValue(SETTINGS_KEY));
    }

    // ── 主影片與情境 ──
    function isVisible(element) {
      if (!element || !element.isConnected) return false;
      if (![...element.getClientRects()].some((rect) => rect.width * rect.height > 0)) return false;
      for (let node = element; node && node.nodeType === 1; node = node.parentElement) {
        const style = window.getComputedStyle(node);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
      }
      return true;
    }

    function isClickable(element) {
      if (!element || !element.isConnected) return false;
      if (element.disabled || element.hasAttribute("disabled") || element.hasAttribute("hidden")) return false;
      if (element.getAttribute("aria-hidden") === "true") return false;
      return isVisible(element);
    }

    function findMainVideo() {
      for (const selector of MAIN_VIDEO_SELECTORS) {
        const video = document.querySelector(selector);
        if (video) return video;
      }
      const visible = [...document.querySelectorAll("video")].filter(
        (video) => !video.closest(".preview-video, .billboard-row") && isVisible(video),
      );
      return visible.length === 1 ? visible[0] : null;
    }

    function cancelTimers(ctx) {
      for (const key of ["backoffTimer", "resetTimer", "transitionTimer"]) {
        if (ctx[key]) clearTimer(ctx[key]);
        ctx[key] = 0;
      }
    }

    function retire(ctx) {
      if (!ctx) return;
      ctx.dead = true;
      cancelTimers(ctx);
    }

    function clearContext() {
      retire(current);
      current = null;
    }

    function createContext(video, watchId, inherit = {}) {
      retire(current);
      const ctx = {
        video,
        watchId,
        createdAt: now(),
        transitional: false,
        transitionExpired: false,
        transitionTimer: 0,
        manual: Boolean(inherit.manual),
        // manualRate 只用於 emptied 後同一集重建情境時繼承手動速度（SPEC §4.2）。
        manualRate: inherit.manual ? inherit.manualRate : null,
        manualInherited: Boolean(inherit.manual),
        target: null,
        applying: false,
        rerun: false,
        rerunOptions: null,
        usedFallback: false,
        sessionMovieId: null,
        mark: null,
        applied: false,
        reverts: 0,
        backoffTimer: 0,
        resetTimer: 0,
        abandoned: false,
        nextClicked: Boolean(inherit.nextClicked),
        dead: false,
      };
      contexts.set(video, ctx);
      current = ctx;
      return ctx;
    }

    function toastedSet(video) {
      let set = speedToasted.get(video);
      if (!set) {
        set = new Set();
        speedToasted.set(video, set);
      }
      return set;
    }

    function scriptControlsSpeed(ctx) {
      return settings.speedEnabled && !ctx.manual && !ctx.abandoned && ctx.target !== null;
    }

    function updateContext(video, watchId) {
      if (!video) {
        clearContext();
        return;
      }
      if (!current || current.video !== video) {
        const inherit = {};
        if (pendingEmptied && pendingEmptied.video === video) {
          // 同一元素 emptied 後重建：保留已點下一集；同一集再保留手動速度（SPEC §4.2、§12.2）。
          inherit.nextClicked = pendingEmptied.nextClicked;
          if (pendingEmptied.watchId === watchId) {
            inherit.manual = pendingEmptied.manual;
            inherit.manualRate = pendingEmptied.manualRate;
          }
        }
        pendingEmptied = null;
        createContext(video, watchId, inherit);
        return;
      }
      const ctx = current;
      if (ctx.watchId === watchId) {
        if (ctx.transitional) {
          ctx.transitional = false;
          ctx.transitionExpired = false;
          if (ctx.transitionTimer) clearTimer(ctx.transitionTimer);
          ctx.transitionTimer = 0;
        }
        return;
      }
      if (ctx.transitional) {
        if (ctx.transitionExpired) createContext(video, watchId, { nextClicked: ctx.nextClicked });
        return;
      }
      if (now() - ctx.createdAt < TRANSITION_MS) {
        // 先換影片、後換 URL：同一情境改用新 id（SPEC §4.2）。
        const oldId = ctx.watchId;
        ctx.watchId = watchId;
        const set = toastedSet(video);
        if (set.has(oldId)) set.add(watchId);
        if (ctx.manualInherited) {
          // 同一元素先 emptied 後換 URL：手動速度不帶進新一集（SPEC §12.3）。
          ctx.manual = false;
          ctx.manualRate = null;
          ctx.manualInherited = false;
          if (canAutoApply(ctx)) applyRate(ctx, settings.defaultSpeed, { toast: true });
          return;
        }
        if (scriptControlsSpeed(ctx) && (ctx.usedFallback || ctx.sessionMovieId !== watchId)) {
          applyRate(ctx, ctx.target, { sync: true });
        }
        return;
      }
      ctx.transitional = true;
      ctx.transitionExpired = false;
      ctx.transitionTimer = setTimer(() => {
        ctx.transitionTimer = 0;
        if (ctx.dead) return;
        ctx.transitionExpired = true;
        requestScan();
      }, TRANSITION_MS);
    }

    // ── 播放速度套用（SPEC §4.3）──
    function findPlayer(watchId) {
      try {
        const videoPlayer = page?.netflix?.appContext?.state?.playerApp?.getAPI?.()?.videoPlayer;
        if (!videoPlayer || typeof videoPlayer.getAllPlayerSessionIds !== "function") return null;
        const ids = videoPlayer.getAllPlayerSessionIds();
        if (!ids || typeof ids.length !== "number") return null;
        for (let index = 0; index < ids.length; index += 1) {
          const player = videoPlayer.getVideoPlayerBySessionId(ids[index]);
          if (player && typeof player.getMovieId === "function" && String(player.getMovieId()) === watchId) {
            return player;
          }
        }
      } catch {
        return null;
      }
      return null;
    }

    function callSetRate(player, rate) {
      if (!player || typeof player.setPlaybackRate !== "function") return false;
      try {
        player.setPlaybackRate(Number(rate));
        return true;
      } catch {
        return false;
      }
    }

    function setMark(ctx, rates, until) {
      ctx.mark = { rates, until };
    }

    function writeVideoRate(ctx, rate) {
      setMark(ctx, [rate], now() + SCRIPT_WRITE_WINDOW_MS);
      try {
        ctx.video.playbackRate = rate;
      } catch (error) {
        warn("無法設定播放速度", error);
      }
    }

    // 非選單／開關指令的套用，遇到使用者已手動改速時一律讓步、不寫入（Q5，T316 M1）。
    function yieldsToManual(ctx, options) {
      return ctx.manual && !options.command;
    }

    function applyRate(ctx, rate, options = {}) {
      ctx.target = rate;
      if (ctx.applying) {
        ctx.rerun = true;
        ctx.rerunOptions = { ...(ctx.rerunOptions || {}), ...options };
        return;
      }
      runApply(ctx, options);
    }

    function runApply(ctx, options) {
      if (ctx.dead) return;
      ctx.applying = true;
      ctx.rerun = false;
      ctx.rerunOptions = null;
      const rate = ctx.target;
      const video = ctx.video;
      const player = findPlayer(ctx.watchId);
      ctx.sessionMovieId = player ? ctx.watchId : null;

      if (rate <= API_MAX_RATE + RATE_TOLERANCE) {
        setMark(ctx, [rate], now() + SCRIPT_WRITE_WINDOW_MS);
        const called = callSetRate(player, rate);
        if (called && ratesClose(video.playbackRate, rate)) {
          finishApply(ctx, rate, false, options);
          return;
        }
        if (!called) {
          writeVideoRate(ctx, ctx.target);
          finishApply(ctx, rate, true, options);
          return;
        }
        setTimer(() => {
          if (ctx.dead) return finishApply(ctx, rate, false, options);
          if (ratesClose(video.playbackRate, rate)) return finishApply(ctx, rate, false, options);
          if (yieldsToManual(ctx, options)) return finishApply(ctx, rate, false, options);
          writeVideoRate(ctx, ctx.target);
          finishApply(ctx, rate, true, options);
        }, API_VERIFY_DELAY_MS);
        return;
      }

      // rate > 2：API 先設 2，再直接寫目標，250 ms 後補寫一次。
      // 中間值 2 只在首次套用的第 1 步到 250 ms 檢查完成前接受；改回後的重套只接受目標（SPEC §4.3，T316 L2）。
      const acceptsIntermediate = !options.revert;
      if (acceptsIntermediate) setMark(ctx, [API_MAX_RATE, rate], Number.POSITIVE_INFINITY);
      else setMark(ctx, [rate], now() + SCRIPT_WRITE_WINDOW_MS);
      const called = callSetRate(player, API_MAX_RATE);
      try {
        video.playbackRate = rate;
      } catch (error) {
        warn("無法設定播放速度", error);
      }
      setTimer(() => {
        if (ctx.dead) return finishApply(ctx, rate, !called, options);
        if (acceptsIntermediate) setMark(ctx, [API_MAX_RATE, rate], now());
        if (yieldsToManual(ctx, options)) return finishApply(ctx, rate, !called, options);
        if (!ratesClose(video.playbackRate, rate)) writeVideoRate(ctx, ctx.target);
        finishApply(ctx, rate, !called, options);
      }, API_VERIFY_DELAY_MS);
    }

    function finishApply(ctx, rate, usedFallback, options) {
      ctx.applying = false;
      if (ctx.dead) return;
      ctx.usedFallback = usedFallback;
      const success = ratesClose(ctx.video.playbackRate, ctx.target);
      if (success && ctx.target === rate) {
        ctx.applied = true;
        if (options.toast) {
          const set = toastedSet(ctx.video);
          if (!set.has(ctx.watchId)) {
            set.add(ctx.watchId);
            toast(`播放速度 ${formatSpeed(rate)}`);
          }
        }
        if (ctx.reverts > 0) scheduleRevertReset(ctx);
      }
      // 流程結束前以最新目標再檢查一次；只有速度不符或有待辦的 API 同步時才再走一次。
      const pending = ctx.rerunOptions || {};
      const merged = { ...options, ...pending };
      const needsRerun = ctx.rerun && (pending.sync || !ratesClose(ctx.video.playbackRate, ctx.target));
      const targetChanged = ctx.target !== rate && !ratesClose(ctx.video.playbackRate, ctx.target);
      if ((needsRerun || targetChanged) && !yieldsToManual(ctx, merged)) {
        runApply(ctx, merged);
      } else {
        ctx.rerun = false;
        ctx.rerunOptions = null;
      }
    }

    function canAutoApply(ctx) {
      if (!ctx || ctx !== current || ctx.dead) return false;
      const video = ctx.video;
      return (
        settings.speedEnabled &&
        video.isConnected &&
        video.readyState >= 1 &&
        !ctx.transitional &&
        !ctx.manual &&
        !ctx.abandoned &&
        !ratesClose(video.playbackRate, settings.defaultSpeed)
      );
    }

    function canApplyNow(ctx) {
      return Boolean(
        ctx && ctx === current && !ctx.dead && ctx.video.isConnected && ctx.video.readyState >= 1 && !ctx.transitional,
      );
    }

    function autoApply(ctx) {
      if (!canAutoApply(ctx)) return;
      if (ctx.applied) {
        handleRevert(ctx);
        return;
      }
      applyRate(ctx, settings.defaultSpeed, { toast: true });
    }

    // ── 改回退避（SPEC §4.5、§12.1）──
    // 10 秒後速度仍等於目標才歸零；到期時不等於目標就不歸零，等下次回到目標再重新計時（SPEC §4.5、§12.1）。
    function scheduleRevertReset(ctx) {
      if (ctx.resetTimer) clearTimer(ctx.resetTimer);
      ctx.resetTimer = setTimer(() => {
        ctx.resetTimer = 0;
        if (!ctx.dead && ratesClose(ctx.video.playbackRate, settings.defaultSpeed)) ctx.reverts = 0;
      }, REVERT_RESET_MS);
    }

    function resetSpeedState(ctx) {
      ctx.manual = false;
      ctx.manualRate = null;
      ctx.manualInherited = false;
      ctx.abandoned = false;
      ctx.reverts = 0;
      cancelBackoff(ctx);
    }

    function cancelBackoff(ctx) {
      for (const key of ["backoffTimer", "resetTimer"]) {
        if (ctx[key]) clearTimer(ctx[key]);
        ctx[key] = 0;
      }
    }

    function handleRevert(ctx) {
      if (ctx.resetTimer) {
        clearTimer(ctx.resetTimer);
        ctx.resetTimer = 0;
      }
      // 套用進行中：該流程的 250 ms 檢查與結束前重新檢查會處理這次改回，不另計數。
      // 退避等待中：已排定的重套會處理，合併為同一次改回、不重複計數（T316 L3）。
      if (ctx.applying || ctx.backoffTimer) return;
      if (ctx.reverts >= MAX_REVERTS) {
        ctx.abandoned = true;
        toast(ABANDON_TOAST);
        return;
      }
      const delay = backoffDelay(ctx.reverts);
      ctx.reverts += 1;
      ctx.backoffTimer = setTimer(() => {
        ctx.backoffTimer = 0;
        if (ctx.dead || ctx !== current) return;
        if (ratesClose(ctx.video.playbackRate, settings.defaultSpeed)) {
          // 延遲期間速度已自行回到目標：歸零計時應已由 onRateChange 啟動，未啟動才補上（SPEC §12.1）。
          if (!ctx.resetTimer) scheduleRevertReset(ctx);
          return;
        }
        if (ctx.applying || !canAutoApply(ctx)) return;
        applyRate(ctx, settings.defaultSpeed, { revert: true });
      }, delay);
    }

    // ── 媒體事件（document capture，SPEC §4.4）──
    function onMediaEvent(event) {
      const ctx = contexts.get(event.target);
      if (!ctx || ctx !== current) return;
      if (parseWatchId(window.location.pathname) === null) {
        clearContext();
        return;
      }
      try {
        switch (event.type) {
          case "timeupdate":
            requestScan();
            break;
          case "emptied":
            pendingEmptied = {
              video: ctx.video,
              watchId: ctx.watchId,
              manual: ctx.manual,
              manualRate: ctx.manualRate,
              nextClicked: ctx.nextClicked,
            };
            clearContext();
            requestScan();
            break;
          case "loadedmetadata":
          case "playing":
            autoApply(ctx);
            break;
          case "ratechange":
            onRateChange(ctx);
            break;
        }
      } catch (error) {
        warn("處理影片事件失敗", error);
      }
    }

    function onRateChange(ctx) {
      if (ctx.transitional) return;
      const rate = ctx.video.playbackRate;
      // 觀察到速度等於目標即開始（或重新開始）10 秒歸零計時（SPEC §12.1，T316 L1）。
      if (ctx.reverts > 0 && !ctx.manual && ratesClose(rate, settings.defaultSpeed)) scheduleRevertReset(ctx);
      const kind = classifyRateChange({ rate, mark: ctx.mark, now: now(), lastIntentAt });
      if (kind === "script") return;
      if (kind === "manual") {
        ctx.manual = true;
        ctx.manualRate = rate;
        ctx.manualInherited = false;
        cancelBackoff(ctx);
        return;
      }
      if (canAutoApply(ctx)) handleRevert(ctx);
    }

    function onIntent(event) {
      if (isSpeedIntentEvent(event)) lastIntentAt = now();
    }

    // ── 跳過與下一集（SPEC §5、§6）──
    function clickSkip() {
      if (!settings.skipEnabled) return;
      const time = now();
      for (const target of SKIP_TARGETS) {
        if (time < (skipCooldownUntil.get(target.selector) ?? Number.NEGATIVE_INFINITY)) continue;
        for (const element of document.querySelectorAll(target.selector)) {
          if (clickedButtons.has(element) || !isClickable(element)) continue;
          clickedButtons.add(element);
          skipCooldownUntil.set(target.selector, time + SKIP_COOLDOWN_MS);
          element.click();
          toast(target.toast);
          return;
        }
      }
    }

    function clickNext() {
      if (!settings.autoNextEnabled) return;
      const ctx = current;
      if (!ctx || ctx.dead || ctx.transitional || ctx.nextClicked) return;
      if (!ctx.video.isConnected || ctx.video.readyState < 1) return;
      const time = now();
      if (time - lastNextClickAt < NEXT_LOCK_MS) return;
      for (const selector of NEXT_SELECTORS) {
        for (const element of document.querySelectorAll(selector)) {
          if (clickedButtons.has(element) || !isClickable(element)) continue;
          clickedButtons.add(element);
          ctx.nextClicked = true;
          lastNextClickAt = time;
          element.click();
          toast("已前往下一集");
          return;
        }
      }
    }

    // ── 掃描排程（SPEC §8）──
    function runScan() {
      if (!scanPending) return;
      scanPending = false;
      try {
        scan();
      } catch (error) {
        warn("掃描失敗", error);
      }
    }

    function requestScan() {
      if (scanPending) return;
      scanPending = true;
      if (document.hidden) setTimer(runScan, 0);
      else requestFrame(runScan);
    }

    function scan() {
      const watchId = parseWatchId(window.location.pathname);
      if (watchId === null) {
        clearContext();
        pendingEmptied = null;
        return;
      }
      const before = current;
      updateContext(findMainVideo(), watchId);
      if (current && current !== before) autoApply(current);
      clickSkip();
      clickNext();
    }

    // ── 設定、選單與多分頁同步（SPEC §3.2、§7.2）──
    function registerMenus() {
      for (const id of menuIds) {
        try {
          gm.unregisterMenu(id);
        } catch (error) {
          warn("取消選單失敗", error);
        }
      }
      const handlers = [toggleSkip, toggleAutoNext, toggleSpeed, cycleSpeed];
      menuIds = menuLabels(settings).map((label, index) => gm.registerMenu(label, handlers[index]));
      menuIds.push(gm.registerMenu("贊助", () => GM_openInTab("https://p.ecpay.com.tw/599195F", { active: true })));
    }

    function commitSettings(next, { remote }) {
      const previous = settings;
      settings = next;
      if (!settingsEqual(previous, next)) registerMenus();
      applySettingEffects(previous, next, { remote });
      requestScan();
    }

    function updateSetting(key, value) {
      const latest = readSettings();
      const next = normalizeSettings({ ...latest, [key]: value });
      gm.setValue(SETTINGS_KEY, next);
      commitSettings(next, { remote: false });
      return next;
    }

    function markToasted(ctx) {
      if (ctx) toastedSet(ctx.video).add(ctx.watchId);
    }

    function applySettingEffects(previous, next, { remote }) {
      const ctx = current && !current.dead ? current : null;
      if (previous.speedEnabled && !next.speedEnabled) {
        if (ctx) {
          cancelBackoff(ctx);
          applyRate(ctx, 1, { command: true });
        }
        return;
      }
      if (!next.speedEnabled || !ctx) return;
      if (!previous.speedEnabled) {
        resetSpeedState(ctx);
        if (!remote) markToasted(ctx);
        ctx.target = next.defaultSpeed;
        if (canApplyNow(ctx) && !ratesClose(ctx.video.playbackRate, next.defaultSpeed))
          applyRate(ctx, next.defaultSpeed, { command: true });
        return;
      }
      if (previous.defaultSpeed !== next.defaultSpeed) {
        if (remote) {
          if (canAutoApply(ctx)) applyRate(ctx, next.defaultSpeed);
          return;
        }
        resetSpeedState(ctx);
        markToasted(ctx);
        ctx.target = next.defaultSpeed;
        if (canApplyNow(ctx) && !ratesClose(ctx.video.playbackRate, next.defaultSpeed))
          applyRate(ctx, next.defaultSpeed, { command: true });
      }
    }

    function toggleSkip() {
      const next = updateSetting("skipEnabled", !settings.skipEnabled);
      toast(menuLabels(next)[0]);
    }

    function toggleAutoNext() {
      const next = updateSetting("autoNextEnabled", !settings.autoNextEnabled);
      toast(menuLabels(next)[1]);
    }

    function toggleSpeed() {
      const hasVideo = Boolean(current && !current.dead);
      const next = updateSetting("speedEnabled", !settings.speedEnabled);
      toast(speedToggleToast(next.speedEnabled, hasVideo));
    }

    function cycleSpeed() {
      const next = updateSetting("defaultSpeed", nextSpeed(settings.defaultSpeed));
      toast(speedStepToast(next));
    }

    function onRemoteChange(name, _oldValue, newValue, remote) {
      if (name !== SETTINGS_KEY || remote !== true) return;
      try {
        commitSettings(normalizeSettings(newValue), { remote: true });
      } catch (error) {
        warn("同步設定失敗", error);
      }
    }

    function start() {
      registerMenus();
      gm.addValueChangeListener(SETTINGS_KEY, onRemoteChange);
      for (const type of MEDIA_EVENTS) document.addEventListener(type, onMediaEvent, true);
      for (const type of ["pointerdown", "click", "keydown"]) {
        window.addEventListener(type, onIntent, { capture: true, passive: true });
      }
      const observer = new window.MutationObserver(requestScan);
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["disabled", "hidden", "aria-hidden"],
      });
      if (window.navigation && typeof window.navigation.addEventListener === "function") {
        window.navigation.addEventListener("currententrychange", requestScan);
      }
      window.addEventListener("popstate", requestScan);
      document.addEventListener("visibilitychange", () => {
        if (scanPending && document.hidden) setTimer(runScan, 0);
      });
      requestScan();
    }

    return { start };
  }

  function bootstrap() {
    const page = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
    const gm = {
      getValue: (key) => GM_getValue(key),
      setValue: (key, value) => GM_setValue(key, value),
      registerMenu: (label, callback) => GM_registerMenuCommand(label, callback),
      unregisterMenu: (id) => GM_unregisterMenuCommand(id),
      addValueChangeListener: (key, callback) => GM_addValueChangeListener(key, callback),
    };
    const toaster = createToaster({
      document,
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (id) => window.clearTimeout(id),
    });
    try {
      createEnhancer({ window, document, page, gm, toast: toaster.show }).start();
    } catch (error) {
      console.warn("[Netflix 增強器] 啟動失敗", error);
    }
  }

  /* TEST_EXPORTS */
  bootstrap();
})();
