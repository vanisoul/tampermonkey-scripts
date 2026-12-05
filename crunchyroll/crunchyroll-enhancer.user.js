// ==UserScript==
// @name         Crunchyroll 播放增強
// @namespace    https://github.com/vanisoul/tampermonkey-scripts
// @version      1.0.0
// @description  自動跳過片頭與片尾、結尾換集，以及依影片與語系記住字幕時序校正。
// @author       Vanisoul
// @license      MIT
// @match        https://www.crunchyroll.com/*
// @run-at       document-idle
// @noframes
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        GM_openInTab
// ==/UserScript==

(() => {
  // biome-ignore lint/suspicious/noRedundantUseStrict: userscript 以 classic script 執行。
  "use strict";

  const SETTINGS_KEY = "crunchyroll-enhancer:v1:settings";
  const OFFSET_PREFIX = "crunchyroll-enhancer:v1:offset:";
  const DEFAULT_SETTINGS = Object.freeze({ skipIntro: true, skipCredits: true, autoNext: true, endOffset: 0.5 });
  const SPONSOR_URL = "https://p.ecpay.com.tw/599195F";
  const MAX_OFFSET_MS = 30000;

  function normalizeSettings(value) {
    const v = value && typeof value === "object" ? value : {};
    return {
      skipIntro: typeof v.skipIntro === "boolean" ? v.skipIntro : true,
      skipCredits: typeof v.skipCredits === "boolean" ? v.skipCredits : true,
      autoNext: typeof v.autoNext === "boolean" ? v.autoNext : true,
      endOffset:
        typeof v.endOffset === "number" && Number.isFinite(v.endOffset) ? Math.min(1, Math.max(0, v.endOffset)) : 0.5,
    };
  }

  function normalizeOffset(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return 0;
    return Math.min(MAX_OFFSET_MS, Math.max(-MAX_OFFSET_MS, Math.round(value / 100) * 100));
  }

  function parseWatchId(path) {
    return String(path).match(/\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?watch\/([A-Z0-9]+)(?:\/|$)/i)?.[1] ?? null;
  }

  function offsetKey(id, audio, track) {
    return (
      OFFSET_PREFIX +
      [id, audio?.language || "unknown", audio?.role || "main", track.language, track.role]
        .map((v) => encodeURIComponent(String(v)))
        .join(":")
    );
  }

  function shortcutAction(event) {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.keyCode === 229 ||
      event.repeat ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.shiftKey
    )
      return null;
    const path = typeof event.composedPath === "function" ? event.composedPath() : [event.target];
    if (
      path.some(
        (e) =>
          e?.isContentEditable ||
          e?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='textbox']"),
      )
    ) {
      return null;
    }
    if (event.key === "[") return -100;
    if (event.key === "]") return 100;
    return event.key === "\\" ? "reset" : null;
  }

  function parseTime(value) {
    const match = String(value)
      .trim()
      .match(/^(?:(\d+):)?([0-5]?\d):([0-5]\d)(?:[.,](\d{1,3}))?$/);
    if (!match) return Number.NaN;
    return (
      Number(match[1] || 0) * 3600 +
      Number(match[2]) * 60 +
      Number(match[3]) +
      Number((match[4] || "0").padEnd(3, "0")) / 1000
    );
  }

  function splitFields(text, count) {
    const result = [];
    let rest = text;
    for (let i = 1; i < count; i++) {
      const comma = rest.indexOf(",");
      if (comma < 0) return [];
      result.push(rest.slice(0, comma).trim());
      rest = rest.slice(comma + 1);
    }
    result.push(rest.trim());
    return result;
  }

  function cleanAssText(text) {
    let drawing = false;
    return text
      .split(/(\{[^}]*\})/g)
      .map((part) => {
        if (part.startsWith("{") && part.endsWith("}")) {
          const mode = [...part.matchAll(/\\p(\d+)/g)].pop();
          if (mode) drawing = Number(mode[1]) !== 0;
          return "";
        }
        return drawing ? "" : part;
      })
      .join("")
      .replace(/\\[Nn]/g, "\n")
      .replace(/\\h/g, "\u00a0")
      .trim();
  }

  function parseSubtitles(source) {
    if (typeof source !== "string" || source.length > 2_000_000) throw new Error("字幕資料超出範圍");
    const lines = source.replace(/^\uFEFF/, "").split(/\r?\n/);
    const cues = [];
    let resX = 640;
    let resY = 360;
    if (/^WEBVTT(?:\s|$)/.test(lines[0])) {
      for (let i = 1; i < lines.length; i++) {
        const time = lines[i].match(/^(\S+)\s+-->\s+(\S+)/);
        if (!time) continue;
        const start = parseTime(time[1]);
        const end = parseTime(time[2]);
        const text = [];
        while (++i < lines.length && lines[i].trim()) text.push(lines[i]);
        if (Number.isFinite(start) && end > start) {
          cues.push({
            start,
            end,
            text: text.join("\n").replace(/<[^>]*>/g, ""),
            alignment: 2,
            fontSize: 25,
            margin: 20,
          });
        }
      }
    } else {
      let section = "";
      let styleFormat = [];
      let eventFormat = [];
      const styles = new Map();
      for (const line of lines) {
        if (/^\[.*\]$/.test(line.trim())) {
          section = line.trim().toLowerCase();
          continue;
        }
        const pair = line.match(/^([^:]+):\s*(.*)$/);
        if (!pair) continue;
        const [, name, value] = pair;
        if (name === "PlayResX" && Number(value) > 0) resX = Math.min(8192, Number(value));
        if (name === "PlayResY" && Number(value) > 0) resY = Math.min(8192, Number(value));
        if (name === "Format" && section.includes("styles"))
          styleFormat = value
            .toLowerCase()
            .split(",")
            .map((s) => s.trim());
        if (name === "Style" && styleFormat.length) {
          const fields = splitFields(value, styleFormat.length);
          const style = Object.fromEntries(styleFormat.map((key, i) => [key, fields[i]]));
          styles.set(style.name, style);
        }
        if (name === "Format" && section === "[events]")
          eventFormat = value
            .toLowerCase()
            .split(",")
            .map((s) => s.trim());
        if (name !== "Dialogue" || section !== "[events]" || eventFormat.at(-1) !== "text") continue;
        const values = splitFields(value, eventFormat.length);
        if (!values.length) continue;
        const event = Object.fromEntries(eventFormat.map((key, i) => [key, values[i]]));
        const start = parseTime(event.start);
        const end = parseTime(event.end);
        const text = cleanAssText(event.text);
        if (!Number.isFinite(start) || !(end > start) || !text) continue;
        const style = styles.get(event.style) || {};
        const align = [...event.text.matchAll(/\\an([1-9])/g)].pop();
        const pos = event.text.match(/\\pos\(\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)\s*\)/);
        cues.push({
          start,
          end,
          text,
          alignment: Number(align?.[1] || style.alignment) || 2,
          fontSize: Math.min(100, Math.max(8, Number(style.fontsize) || 28)),
          margin: Math.min(resY / 2, Math.max(0, Number(event.marginv) || Number(style.marginv) || 20)),
          bold: style.bold === "-1",
          italic: style.italic === "-1" || /\\i1\b/.test(event.text),
          position: pos ? { x: Number(pos[1]), y: Number(pos[2]) } : null,
        });
      }
    }
    if (!cues.length || cues.length > 20000) throw new Error("沒有可支援的字幕內容");
    return { cues: cues.sort((a, b) => a.start - b.start), resX, resY };
  }

  function activeCues(cues, time, offsetMs) {
    const t = time - offsetMs / 1000;
    return cues.filter((cue) => cue.start <= t && t < cue.end).slice(0, 12);
  }

  // 僅走已驗證的播放器容器祖先，不掃描整棵 React 樹或帳號狀態。
  function findDesktopPlayer(root) {
    if (!root) return null;
    try {
      const key = Object.keys(root).find((key) => key.startsWith("__reactFiber$"));
      let fiber = root[key];
      for (let i = 0; fiber && i < 30; i++, fiber = fiber.return) {
        const desktop = fiber.stateNode?.player;
        if (desktop?._katamariPlayer?.playerOrchestrator?._mediaEngine) return desktop;
      }
    } catch {
      /* 網站改版或 sandbox 不允許時，字幕功能安全停用。 */
    }
    return null;
  }

  function readAudio(engine) {
    let audio = null;
    try {
      const subscription = engine.activeAudioTrack$?.subscribe((value) => {
        audio = value;
      });
      subscription?.unsubscribe();
    } catch {
      /* 沒有音軌識別時不套用偏移，避免跨配音誤用。 */
    }
    return audio;
  }

  function readSnapshot(page) {
    const doc = page.document;
    const id = parseWatchId(page.location.pathname);
    const root = doc.querySelector("#player-container");
    const video = root?.querySelector("video");
    if (!id || !root || !video) return null;
    const desktop = findDesktopPlayer(root);
    const orch = desktop?._katamariPlayer?.playerOrchestrator;
    const engine = orch?._mediaEngine;
    const model = engine?._activeVideoModel;
    // URL 先變、舊播放器仍存在的換集空窗，不操作舊影片。
    if (model && model.id !== id) return null;
    const track = orch?.tracksOrchestrator?._currentTextTrack;
    const tracks = model?.manifest?.stitchedElements?.flatMap((part) => part.textTracks || []) || [];
    const external =
      track && tracks.find((t) => t.language === track.language && t.role === track.role && t.externalTextUrl);
    return {
      id,
      root,
      video,
      desktop,
      engine,
      model,
      track,
      external,
      audio: engine && readAudio(engine),
      pendingTrack: orch?.tracksOrchestrator?._pendingTextTrack,
      annotations: desktop?._viewModels?.skipEventVM?._annotations || [],
      nextVM: desktop?._viewModels?.nextEpisodeVM,
    };
  }

  function isUsable(button, win, requireVisible = true) {
    if (!button || button.disabled || button.getAttribute("aria-disabled") === "true" || !button.isConnected)
      return false;
    if (!requireVisible) return true;
    if (button.closest("[hidden], [aria-hidden='true']")) return false;
    const style = win.getComputedStyle(button);
    return (
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      Number(style.opacity) !== 0 &&
      button.getClientRects().length > 0
    );
  }

  function findSkip(snapshot, win) {
    const time = snapshot.video.currentTime;
    const annotation = snapshot.annotations.find(
      (a) =>
        a.type === "SKIP_EVENT" &&
        a.canSkip !== false &&
        time >= a.start &&
        time < a.end &&
        ["intro", "credits"].includes(a.subtype),
    );
    for (const button of snapshot.root.querySelectorAll("button")) {
      const label = (button.getAttribute("aria-label") || button.textContent || "").trim();
      let type = /^(跳過片頭|略過片頭|Skip Intro)$/i.test(label)
        ? "intro"
        : /^(跳過片尾名單|跳過片尾|略過片尾|Skip Credits)$/i.test(label)
          ? "credits"
          : null;
      if (annotation?.localizedLabel === label) type = annotation.subtype;
      if (!type) continue;
      if (snapshot.annotations.some((a) => a.subtype === type) && annotation?.subtype !== type) continue;
      // 官方會將按鈕自動淡出；只有已確認仍在此跳過區間才可點隱藏按鈕。
      const timed = annotation?.subtype === type;
      if (isUsable(button, win, !timed)) return { button, type, annotation: timed ? annotation : null };
    }
    return null;
  }

  function shouldAdvance(video, settings, creditUntil, now, creditEnd = Number.NaN, recentlyPlaying = false) {
    if (
      !settings.autoNext ||
      !Number.isFinite(video.duration) ||
      video.duration <= 1 ||
      !Number.isFinite(video.currentTime)
    )
      return false;
    if (video.ended) return true;
    const remaining = video.duration - video.currentTime;
    if (remaining < -1) return false;
    const recentCredits = now < creditUntil;
    if (recentCredits && remaining <= 1) return true;
    // 官方跳片尾已要求 seek 到真正結尾，但 seeked 永遠沒到時也能救回。
    // 必須有本腳本剛點擊的片尾註記，且註記終點確實在片長 ±1 秒內。
    if (video.seeking)
      return (
        recentCredits &&
        now >= creditUntil - 13000 &&
        Number.isFinite(creditEnd) &&
        Math.abs(video.duration - creditEnd) <= 1
      );
    return settings.endOffset > 0 && (!video.paused || recentlyPlaying) && remaining <= settings.endOffset;
  }

  function createEnhancer({ win, page = win, gm, now = () => Date.now(), snapshot = () => readSnapshot(page) }) {
    const doc = win.document;
    let settings;
    try {
      settings = normalizeSettings(gm.get(SETTINGS_KEY, DEFAULT_SETTINGS));
    } catch {
      settings = { ...DEFAULT_SETTINGS };
    }
    let context = null;
    let subtitle = null;
    let overlay = null;
    let toastNode = null;
    let toastTimer = null;
    let timer = null;
    let observer = null;
    let scheduled = null;
    let stopped = false;
    let menuIds = [];
    let menuSignature = "";
    let lastRender = "";
    const listeners = [];

    function toast(message) {
      if (stopped || !doc.body) return;
      if (!toastNode) {
        toastNode = doc.createElement("div");
        toastNode.id = "crunchyroll-enhancer-toast";
        toastNode.setAttribute("role", "status");
        toastNode.style.cssText =
          "position:fixed;left:50%;top:8%;transform:translateX(-50%);z-index:2147483647;max-width:85%;padding:10px 16px;border-radius:8px;background:#202024ed;color:white;font:15px/1.5 sans-serif;pointer-events:none;text-align:center";
      }
      // 加入目前全螢幕節點，避免 toast 被全螢幕遮住。
      (doc.fullscreenElement || doc.body).append(toastNode);
      toastNode.textContent = message;
      win.clearTimeout(toastTimer);
      toastTimer = win.setTimeout(() => {
        toastNode?.remove();
      }, 3200);
    }

    function readOffset(key) {
      try {
        return normalizeOffset(JSON.parse(page.localStorage.getItem(key) || "null")?.offsetMs);
      } catch {
        return 0;
      }
    }

    function offsetDescription(value) {
      return value === 0 ? "未校正" : `${value > 0 ? "延後" : "提前"} ${(Math.abs(value) / 1000).toFixed(1)} 秒`;
    }

    function updateSettings(patch) {
      const next = normalizeSettings({ ...settings, ...patch });
      try {
        gm.set(SETTINGS_KEY, next);
        settings = next;
      } catch {
        toast("設定儲存失敗，未變更");
        return;
      }
      refreshMenus(true);
      tick();
    }

    function refreshMenus(force = false) {
      const offset = subtitle?.offset ?? 0;
      const signature = JSON.stringify([settings, subtitle?.key, offset]);
      if (!force && signature === menuSignature) return;
      menuSignature = signature;
      for (const id of menuIds) gm.unregister(id);
      menuIds = [];
      const add = (label, callback) => menuIds.push(gm.register(label, callback));
      add(`自動跳過片頭：${settings.skipIntro ? "開" : "關"}`, () =>
        updateSettings({ skipIntro: !settings.skipIntro }),
      );
      add(`自動跳過片尾名單：${settings.skipCredits ? "開" : "關"}`, () =>
        updateSettings({ skipCredits: !settings.skipCredits }),
      );
      add(`自動下一集：${settings.autoNext ? "開" : "關"}`, () => updateSettings({ autoNext: !settings.autoNext }));
      add(`換集時機：結尾前 ${settings.endOffset} 秒`, () => {
        const values = [0, 0.25, 0.5, 0.75, 1];
        updateSettings({ endOffset: values[(values.indexOf(settings.endOffset) + 1) % values.length] });
        toast(settings.endOffset === 0 ? "換集時機：播放結束時" : `換集時機：結尾前 ${settings.endOffset} 秒`);
      });
      add(`字幕提前 0.1 秒 [（目前${offsetDescription(offset)}）`, () => adjustOffset(-100));
      add(`字幕延後 0.1 秒 ]（目前${offsetDescription(offset)}）`, () => adjustOffset(100));
      add("重設本集此語系的字幕校正 \\", () => adjustOffset("reset"));
      add("贊助", () => gm.open(SPONSOR_URL, { active: true }));
    }

    function clearOverlay() {
      overlay?.remove();
      overlay = null;
      lastRender = "";
    }

    function sameSubtitle(s, current) {
      return (
        s &&
        current &&
        current.model === s.model &&
        current.engine === s.engine &&
        current.track === s.track &&
        (!current.pendingTrack || current.pendingTrack === s.track) &&
        current.audio?.language &&
        offsetKey(current.id, current.audio, current.track) === s.key &&
        String(current.external?.externalTextUrl) === s.externalURL &&
        String(current.external?.videoUrl) === s.cleanURL
      );
    }

    function restoreSource(s) {
      if (!s?.switched) return;
      try {
        const current = snapshot();
        if (
          sameSubtitle(s, current) &&
          (s.engine._textTrackVideoSwitchInProgress || String(s.engine._activeTextTrack?.videoUrl) === s.cleanURL)
        ) {
          s.engine.setTextTrack(s.track);
        }
      } catch {
        /* 已卸載的播放器不再操作。 */
      }
    }

    function discardSubtitle(restore = true) {
      const previous = subtitle;
      subtitle = null;
      previous?.abort?.abort();
      if (restore) restoreSource(previous);
      clearOverlay();
    }

    function syncSubtitle(current) {
      if (!current) {
        discardSubtitle();
        return;
      }
      const supported =
        !current.pendingTrack &&
        current.engine &&
        current.track?.format === 2 &&
        current.track.language !== "none" &&
        current.audio?.language &&
        current.external?.format === 1 &&
        current.external.videoUrl &&
        current.external.externalTextUrl;
      const key = supported ? offsetKey(current.id, current.audio, current.track) : null;
      if (subtitle?.key === key && sameSubtitle(subtitle, current)) return;
      discardSubtitle();
      if (!key) return;
      subtitle = {
        key,
        offset: readOffset(key),
        model: current.model,
        engine: current.engine,
        track: current.track,
        externalURL: String(current.external.externalTextUrl),
        cleanURL: String(current.external.videoUrl),
        status: "idle",
        abort: null,
        switched: false,
        saved: true,
      };
    }

    function validSubtitle(s) {
      return !stopped && subtitle === s && s.offset !== 0 && sameSubtitle(s, snapshot());
    }

    async function loadSubtitle(s) {
      s.status = "loading";
      s.abort = new win.AbortController();
      const timeout = win.setTimeout(() => s.abort.abort(), 15000);
      try {
        const url = new page.URL(s.externalURL);
        if (url.protocol !== "https:" || !/(^|\.)crunchyrollcdn\.com$/.test(url.hostname)) {
          throw new Error("不支援的字幕來源");
        }
        const response = await page.fetch(url.href, { credentials: "omit", signal: s.abort.signal });
        if (!response.ok) throw new Error("字幕下載失敗");
        const parsed = parseSubtitles(await response.text());
        if (!validSubtitle(s)) return;
        s.parsed = parsed;
        // 保留官方所選語系，僅讓媒體引擎換成站方提供的無字幕影像。
        s.engine.setTextTrack({ ...s.track, videoUrl: new page.URL(s.cleanURL) });
        s.switched = true;
        s.status = "switching";
        s.startedAt = now();
      } catch {
        if (!validSubtitle(s)) return;
        s.status = "failed";
        restoreSource(s);
        toast("字幕校正未能套用，保留官方字幕；已儲存的偏移不會刪除");
      } finally {
        win.clearTimeout(timeout);
      }
    }

    function renderSubtitles(current) {
      const s = subtitle;
      if (!s || s.offset === 0 || s.status === "failed") return;
      if (s.status === "idle") {
        void loadSubtitle(s);
        return;
      }
      if (s.status === "switching") {
        const ready =
          !s.engine._textTrackVideoSwitchInProgress &&
          String(s.engine._activeTextTrack?.videoUrl) === s.cleanURL &&
          current.video.readyState >= 1;
        if (!ready) {
          if (now() - s.startedAt > 15000) {
            s.status = "failed";
            restoreSource(s);
            toast("字幕影像切換逾時，已嘗試還原官方字幕");
          }
          return;
        }
        s.status = "ready";
        toast(
          `${s.saved ? "已套用本集" : "本集"}${s.track.displayName || s.track.language}字幕校正：${offsetDescription(s.offset)}`,
        );
      }
      if (s.status !== "ready") return;
      const active = activeCues(s.parsed.cues, current.video.currentTime, s.offset);
      const signature = JSON.stringify([active, current.root.clientWidth]);
      if (signature === lastRender && overlay?.parentNode === current.root) return;
      if (!overlay) {
        overlay = doc.createElement("div");
        overlay.id = "crunchyroll-enhancer-subtitles";
        overlay.setAttribute("aria-hidden", "true");
        overlay.style.cssText = "position:absolute;inset:0;z-index:900;pointer-events:none;overflow:hidden";
        current.root.append(overlay);
      }
      overlay.replaceChildren();
      lastRender = signature;
      const groups = new Map();
      for (const cue of active) {
        const anchor = JSON.stringify([cue.alignment, cue.position, cue.margin]);
        if (!groups.has(anchor)) groups.set(anchor, []);
        groups.get(anchor).push(cue);
      }
      for (const group of groups.values()) {
        const cue = group[0];
        const line = doc.createElement("div");
        const align = Math.min(9, Math.max(1, cue.alignment));
        const column = (align - 1) % 3;
        const row = Math.floor((align - 1) / 3);
        const x = cue.position
          ? Math.min(100, Math.max(0, (cue.position.x / s.parsed.resX) * 100))
          : [4, 50, 96][column];
        const y = cue.position
          ? Math.min(100, Math.max(0, (cue.position.y / s.parsed.resY) * 100))
          : row === 1
            ? 50
            : row === 2
              ? (cue.margin / s.parsed.resY) * 100
              : 100 - (cue.margin / s.parsed.resY) * 100;
        const font = Math.min(64, Math.max(12, (current.root.clientWidth / s.parsed.resX) * cue.fontSize));
        line.style.cssText = `position:absolute;left:${x}%;top:${y}%;transform:translate(${[0, -50, -100][column]}%,${row === 0 ? -100 : row === 1 ? -50 : 0}%);max-width:92%;white-space:pre-wrap;text-align:${["left", "center", "right"][column]};color:white;font:${cue.italic ? "italic " : ""}${cue.bold ? "bold " : ""}${font}px/1.25 Arial,"Noto Sans TC",sans-serif;text-shadow:0 1px 2px black,1px 0 2px black,-1px 0 2px black,0 -1px 2px black`;
        line.textContent = group.map((c) => c.text).join("\n");
        overlay.append(line);
      }
    }

    function adjustOffset(delta) {
      tick();
      const s = subtitle;
      if (!s) {
        toast("此影片字幕暫不支援校正，未變更設定");
        return false;
      }
      const value = delta === "reset" ? 0 : normalizeOffset(s.offset + delta);
      try {
        if (value === 0) page.localStorage.removeItem(s.key);
        else page.localStorage.setItem(s.key, JSON.stringify({ offsetMs: value }));
      } catch {
        toast("字幕偏移儲存失敗，未變更");
        return false;
      }
      if (value === 0) {
        discardSubtitle();
        syncSubtitle(snapshot());
      } else {
        s.offset = value;
        s.saved = false;
        if (s.status === "failed") s.status = "idle";
        lastRender = "";
      }
      toast(`本集字幕${offsetDescription(value)}${value === 0 ? "，正在還原官方字幕" : "，已儲存"}`);
      refreshMenus(true);
      tick();
      return true;
    }

    function runSkip(current) {
      const skip = findSkip(current, win);
      if (!skip || !(skip.type === "intro" ? settings.skipIntro : settings.skipCredits)) return;
      const key = skip.annotation?.id || skip.type;
      const old = context.skips.get(key);
      if (old && (old.attempts >= 2 || now() - old.at < 2000 || Math.abs(current.video.currentTime - old.time) > 0.25))
        return;
      context.skips.set(key, { attempts: (old?.attempts || 0) + 1, at: now(), time: current.video.currentTime });
      if (skip.type === "credits" && !old) {
        context.creditUntil = now() + 15000;
        context.creditEnd = skip.annotation?.end;
        context.creditStart = current.video.currentTime;
      }
      skip.button.click();
      toast(skip.type === "intro" ? "已跳過片頭" : "已跳過片尾名單");
    }

    function runNext(current) {
      const recentlyPlaying = !context.manualPaused && now() - context.lastPlayingAt <= 5000;
      if (!shouldAdvance(current.video, settings, context.creditUntil, now(), context.creditEnd, recentlyPlaying))
        return;
      if (context.nextAttempts >= 3 || (context.nextAttempts && now() - context.nextAt < 4000)) return;
      const button = current.root.querySelector("[data-testid='next-episode-button']");
      const viaButton = isUsable(button, win, false);
      const viaVM = current.nextVM?._nextEpisodeGuid && typeof current.nextVM.loadNextEpisode === "function";
      if (!viaButton && !viaVM) {
        if (!context.noNextNotified) {
          context.noNextNotified = true;
          toast("目前沒有可操作的下一集");
        }
        return;
      }
      context.nextAttempts++;
      context.nextAt = now();
      if (viaButton) button.click();
      else current.nextVM.loadNextEpisode();
      toast(context.nextAttempts === 1 ? "正在切換下一集" : "重新嘗試切換下一集");
    }

    function tick() {
      if (stopped) return;
      let current;
      try {
        current = snapshot();
      } catch {
        return;
      }
      if (!current) {
        // 暫時讀不到快照不代表已換集，保留此影片的點擊去重與重試上限。
        if (!parseWatchId(page.location.pathname)) context = null;
        discardSubtitle();
        refreshMenus();
        return;
      }
      if (!context || context.id !== current.id) {
        discardSubtitle();
        context = {
          id: current.id,
          video: current.video,
          model: current.model,
          skips: new Map(),
          creditUntil: 0,
          nextAttempts: 0,
          nextAt: 0,
          lastPlayingAt: Number.NEGATIVE_INFINITY,
          manualPaused: false,
        };
      }
      context.video = current.video;
      context.model = current.model;
      if (!current.video.paused) {
        context.lastPlayingAt = now();
        context.manualPaused = false;
      }
      if (current.video.currentTime < (context.creditStart ?? Number.NEGATIVE_INFINITY) - 1) context.creditUntil = 0;
      syncSubtitle(current);
      refreshMenus();
      renderSubtitles(current);
      runSkip(current);
      runNext(current);
    }

    function schedule() {
      if (scheduled !== null || stopped) return;
      scheduled = win.setTimeout(() => {
        scheduled = null;
        tick();
      }, 100);
    }

    function onPauseIntent(event) {
      if (!event.isTrusted || !context) return;
      // click capture 與站方切換暫停位於同一事件流程；長按期間的補查不會提前清除意圖。
      const pointer = event.type === "click" && event.target?.closest?.("#player-container");
      const button =
        event.target?.closest?.("[data-testid='play-pause-button']") &&
        event.type === "keydown" &&
        ["Enter", " "].includes(event.key);
      const editable =
        event.target?.isContentEditable || event.target?.closest?.("input, textarea, select, [contenteditable]");
      const key =
        event.type === "keydown" &&
        !editable &&
        !event.isComposing &&
        !event.repeat &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        !event.shiftKey &&
        [" ", "k", "K"].includes(event.key);
      if (!pointer && !button && !key) return;
      const current = snapshot();
      if (current) context.manualPaused = !current.video.paused;
    }

    function onKey(event) {
      const action = shortcutAction(event);
      if (action === null || !parseWatchId(page.location.pathname)) return;
      if (adjustOffset(action)) {
        event.preventDefault();
        event.stopPropagation();
      }
    }

    function start() {
      refreshMenus(true);
      for (const type of ["timeupdate", "ended", "seeked", "playing", "loadedmetadata", "emptied"]) {
        doc.addEventListener(type, schedule, true);
        listeners.push([doc, type, schedule, true]);
      }
      doc.addEventListener("keydown", onKey, true);
      listeners.push([doc, "keydown", onKey, true]);
      for (const type of ["click", "keydown"]) {
        doc.addEventListener(type, onPauseIntent, true);
        listeners.push([doc, type, onPauseIntent, true]);
      }
      const onStorage = (event) => {
        if (event.key === null || event.key === subtitle?.key) {
          discardSubtitle();
          schedule();
        }
      };
      win.addEventListener("storage", onStorage);
      listeners.push([win, "storage", onStorage, false]);
      observer = new win.MutationObserver(schedule);
      observer.observe(doc.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["aria-hidden", "disabled"],
      });
      timer = win.setInterval(tick, 250);
      tick();
    }

    function stop() {
      if (stopped) return;
      discardSubtitle();
      stopped = true;
      observer?.disconnect();
      win.clearInterval(timer);
      win.clearTimeout(scheduled);
      win.clearTimeout(toastTimer);
      toastNode?.remove();
      for (const [target, type, callback, capture] of listeners) target.removeEventListener(type, callback, capture);
      for (const id of menuIds) gm.unregister(id);
      menuIds = [];
    }

    return { start, stop, tick, adjustOffset, getState: () => ({ context, subtitle, settings }) };
  }

  function bootstrap() {
    if (window.top !== window.self || document.documentElement.hasAttribute("data-crunchyroll-enhancer")) return;
    document.documentElement.setAttribute("data-crunchyroll-enhancer", "1");
    const enhancer = createEnhancer({
      win: window,
      page: unsafeWindow,
      gm: {
        get: GM_getValue,
        set: GM_setValue,
        register: GM_registerMenuCommand,
        unregister: GM_unregisterMenuCommand,
        open: GM_openInTab,
      },
    });
    enhancer.start();
    window.addEventListener("pagehide", (event) => {
      if (event.persisted) return; // bfcache 凍結後會繼續使用同一實例。
      enhancer.stop();
      document.documentElement.removeAttribute("data-crunchyroll-enhancer");
    });
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) enhancer.tick();
    });
  }

  /* TEST_EXPORTS */
  bootstrap();
})();
