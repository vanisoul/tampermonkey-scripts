// 假 YouTube 頁面與 Tampermonkey GM_* shim（Playwright 用，不連實站）。
// page.route 攔截 https://www.youtube.com/**，回傳本檔產生的 HTML；userscript 以 addScriptTag 注入主世界，
// shim 讓 GM_* 為全域函式、unsafeWindow === window。
import { existsSync } from "node:fs";

// 可用環境變數覆寫；未設定時使用本機既有路徑。
export const PLAYWRIGHT_MODULE =
  process.env.PLAYWRIGHT_MODULE || "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";
export const CHROMIUM_PATH =
  process.env.CHROMIUM_PATH || "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome";

export const browserAvailable = () => existsSync(PLAYWRIGHT_MODULE) && existsSync(CHROMIUM_PATH);

/** 假頁面 HTML。`player=false` 模擬首頁／搜尋頁等沒有 #movie_player 的頁面。 */
export function fakePageHtml({ player = true } = {}) {
  const playerHtml = player
    ? `<div id="movie_player" class="html5-video-player" tabindex="-1">
         <div class="html5-video-container"></div>
       </div>`
    : "";
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>fake youtube</title></head>
<body>
  <input id="search" type="text">
  <div id="comment" contenteditable="true"></div>
  <textarea id="chat"></textarea>
  <button id="fs" type="button">fullscreen</button>
  ${playerHtml}
  <script>
    // 假 video：currentTime／duration／seekable 由設定決定，寫入 currentTime 會記錄在 __seeks。
    window.__seeks = [];
    window.makeVideo = function (opts) {
      opts = Object.assign({ currentTime: 10, duration: 600, seekableEnd: 600 }, opts || {});
      const v = document.createElement("video");
      let t = opts.currentTime;
      v.__paused = false;
      Object.defineProperty(v, "currentTime", {
        configurable: true,
        get() { return t; },
        set(x) { t = x; window.__seeks.push(x); },
      });
      Object.defineProperty(v, "duration", { configurable: true, get() { return opts.duration; } });
      Object.defineProperty(v, "seekable", {
        configurable: true,
        get() {
          const end = opts.seekableEnd;
          return end == null
            ? { length: 0, start() { throw new Error("IndexSizeError"); }, end() { throw new Error("IndexSizeError"); } }
            : { length: 1, start() { return 0; }, end() { return end; } };
        },
      });
      return v;
    };
    window.mountVideo = function (opts) {
      const c = document.querySelector("#movie_player > div.html5-video-container");
      if (!c) return null;
      c.replaceChildren();
      const v = window.makeVideo(opts);
      c.appendChild(v);
      return v;
    };
    if (document.querySelector("#movie_player")) window.mountVideo(window.__cfg && window.__cfg.video);
    document.getElementById("fs").addEventListener("click", () => {
      document.querySelector("#movie_player").requestFullscreen();
    });

    // 假 YouTube 快捷鍵處理（document bubble）：記錄收到的事件；k 切換暫停。
    window.__ytKeys = [];
    document.addEventListener("keydown", (e) => {
      if (["Shift", "Control", "Alt", "Meta"].includes(e.key)) return; // 修飾鍵本身不記錄
      const a = document.activeElement;
      window.__ytKeys.push({
        key: e.key,
        repeat: e.repeat,
        shift: e.shiftKey,
        ctrl: e.ctrlKey,
        defaultPrevented: e.defaultPrevented,
        active: a ? a.id || a.tagName : null,
      });
      const v = document.querySelector("#movie_player video");
      if (v && e.key.toLowerCase() === "k") v.__paused = !v.__paused;
    });

    // 收集所有出現過的吐司（含被取代的）。
    window.__toasts = [];
    new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) {
        if (n.nodeType === 1 && n.hasAttribute("data-youtube-enhancer-toast")) {
          window.__toasts.push({ text: n.textContent, parentId: n.parentElement && n.parentElement.id });
        }
      }
    }).observe(document, { childList: true, subtree: true });
  </script>
</body></html>`;
}

/**
 * addInitScript 用：在任何頁面腳本前安裝 GM shim 與設定。
 * cfg = { storage, gmInfo, live, video, promptQueue }
 */
export function gmShimInit(cfg) {
  window.__cfg = cfg;
  const store = Object.assign({}, cfg.storage || {});
  const gm = { store, menus: [], menuCalls: [], listeners: {}, nextId: 1, prompts: [] };
  window.__gm = gm;
  window.GM_getValue = (k, d) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : d);
  const fire = (k, oldV, newV, remote) => (gm.listeners[k] || []).forEach((fn) => fn(k, oldV, newV, remote));
  window.GM_setValue = (k, v) => {
    const old = store[k];
    store[k] = v;
    fire(k, old, v, false);
  };
  // 模擬 TM 5：帶 { id } 且 id 已存在時更新名稱，否則新建項目。
  let failsLeft = cfg.menuRegisterFails || 0; // 前 N 次註冊丟例外（模擬啟動時註冊失敗）
  window.GM_registerMenuCommand = (name, fn, opts) => {
    if (failsLeft > 0) {
      failsLeft--;
      throw new Error("register failed");
    }
    gm.menuCalls.push({ name, opts: opts === undefined ? null : opts });
    const id = opts && typeof opts === "object" && opts.id != null ? opts.id : undefined;
    const existing = id !== undefined ? gm.menus.find((m) => m.id === id) : undefined;
    if (existing) {
      existing.name = name;
      existing.fn = fn;
      return id;
    }
    const m = { id: id !== undefined ? id : gm.nextId++, name, fn };
    gm.menus.push(m);
    return m.id;
  };
  window.GM_addValueChangeListener = (k, fn) => {
    (gm.listeners[k] = gm.listeners[k] || []).push(fn);
    return k;
  };
  // 模擬其他分頁寫入。
  window.__remoteSet = (k, v) => {
    const old = store[k];
    store[k] = v;
    fire(k, old, v, true);
  };
  window.GM_info = cfg.gmInfo;
  window.unsafeWindow = window;
  gm.promptQueue = (cfg.promptQueue || []).slice();
  window.prompt = (msg, def) => {
    gm.prompts.push({ msg, def });
    return gm.promptQueue.length ? gm.promptQueue.shift() : null;
  };
  if (cfg.live !== undefined) {
    document.addEventListener("DOMContentLoaded", () => {
      const p = document.querySelector("#movie_player");
      if (!p) return;
      if (cfg.live === "throw") {
        p.getVideoData = () => {
          throw new Error("boom");
        };
      } else {
        p.getVideoData = () => ({ isLive: cfg.live });
      }
    });
  }
}
