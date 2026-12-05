// T300 實站驗收共用工具：建立 Tampermonkey 模擬注入碼、主世界觀察碼與操作輔助。
// 不保存 cookie／storageState；不登入；遇 .ad-showing 時除了按觸發鍵觀察之外不操作影片。
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const SCRIPT_PATH = join(HERE, "..", "..", "youtube-enhancer.user.js");
export const PLAYWRIGHT = "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";
export const CHROME = "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome";
/** 目前正式腳本的 sha256（每輪結果都記錄，對應調度者要求）。 */
export const scriptSha256 = () => createHash("sha256").update(readFileSync(SCRIPT_PATH)).digest("hex");
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 產生模擬 Tampermonkey 的注入碼（正式腳本原文一字不改，包在函式參數中提供 GM_*／unsafeWindow）。
 * mode = "isolated"：以 CDP Page.addScriptToEvaluateOnNewDocument({ worldName }) 在 isolated world 執行；
 *   unsafeWindow 是「同步 DOM 事件橋接」物件：document.querySelector(sel) 回傳代理，代理的 getVideoData()
 *   透過 CustomEvent 同步請主世界讀取真正的 #movie_player.getVideoData()（只回傳 isLive 等純資料）。
 * mode = "main"：以 context.addInitScript 在主世界執行，unsafeWindow 就是頁面 window（接近 Chrome 版 TM 預設沙盒）。
 * 兩種模式都：@match 只允許 www.youtube.com、@noframes 只在頂層、document-idle（DOMContentLoaded 後）才執行。
 */
export function buildInjection(mode, { preset = {}, gmInfo } = {}) {
  const source = readFileSync(SCRIPT_PATH, "utf8");
  const info = gmInfo ?? {
    scriptHandler: "Tampermonkey",
    version: "5.3.3",
    script: { name: "YouTube Enhancer", version: "1.0.0" },
  };
  return `(() => {
  const MODE = ${JSON.stringify(mode)};
  if (window.top !== window) return; // @noframes
  if (location.hostname !== "www.youtube.com") return; // @match https://www.youtube.com/*
  // GM 儲存：存在 sessionStorage（同分頁重新載入後保留，模擬 TM 持久儲存；新 context 即清空，不留 cookie）
  const STORE_KEY = "__tmSimStore";
  const store = (() => {
    try {
      const raw = sessionStorage.getItem(STORE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return ${JSON.stringify(preset)};
  })();
  const persist = () => {
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify(store));
    } catch (e) {}
  };
  const menu = [];
  const valueListeners = [];
  const st = { mode: MODE, injectedAt: null, dclAt: null, registerCalls: 0, bridgeCalls: 0, isolatedProbe: null, errors: [] };
  const pub = () => {
    try {
      document.documentElement.setAttribute("data-tm-state", JSON.stringify({ ...st, store, menu: menu.map((m) => ({ id: m.id, name: m.name })) }));
    } catch (e) {}
  };
  const GM_getValue = (k, d) => (k in store ? store[k] : d);
  const GM_setValue = (k, v) => {
    const old = store[k];
    store[k] = v;
    persist();
    pub();
    for (const l of valueListeners) if (l.key === k) setTimeout(() => l.fn(k, old, v, false), 0);
  };
  let nextId = 1;
  const GM_registerMenuCommand = (name, fn, opts) => {
    st.registerCalls++;
    const id = opts && typeof opts === "object" && opts.id !== undefined ? opts.id : undefined;
    const found = id !== undefined ? menu.find((m) => m.id === id) : undefined;
    if (found) {
      found.name = name;
      found.fn = fn;
      pub();
      return found.id;
    }
    const m = { id: id ?? nextId++, name, fn };
    menu.push(m);
    pub();
    return m.id;
  };
  const GM_addValueChangeListener = (key, fn) => {
    valueListeners.push({ key, fn });
    return valueListeners.length;
  };
  const GM_info = ${JSON.stringify(info)};
  // isolated 模式的 unsafeWindow 橋接
  const bridge = (sel) => {
    st.bridgeCalls++;
    const root = document.documentElement;
    root.setAttribute("data-tm-bridge-sel", sel);
    root.removeAttribute("data-tm-bridge-result");
    document.dispatchEvent(new CustomEvent("tm-unsafe-bridge"));
    const raw = root.getAttribute("data-tm-bridge-result");
    pub();
    return raw ? JSON.parse(raw) : null;
  };
  const bridgedUnsafeWindow = {
    document: {
      querySelector(sel) {
        const r = bridge(sel);
        if (!r || !r.exists) return null;
        const proxy = {};
        if (r.hasGetVideoData) {
          proxy.getVideoData = () => {
            const rr = bridge(sel);
            if (rr && rr.error) throw new Error(rr.error);
            return rr ? rr.videoData : undefined;
          };
        }
        return proxy;
      },
    },
  };
  const unsafeWindowShim = MODE === "main" ? window : bridgedUnsafeWindow;
  const run = () => {
    st.injectedAt = Math.round(performance.now());
    try {
      (function (GM_getValue, GM_setValue, GM_registerMenuCommand, GM_addValueChangeListener, GM_info, unsafeWindow) {
${source}
      })(GM_getValue, GM_setValue, GM_registerMenuCommand, GM_addValueChangeListener, GM_info, unsafeWindowShim);
    } catch (e) {
      st.errors.push(String(e && e.stack || e));
    }
    pub();
  };
  // 給測試端：從主世界觸發選單 callback（模擬使用者點 Tampermonkey 選單）
  document.addEventListener("tm-invoke-menu", () => {
    const idx = Number(document.documentElement.getAttribute("data-tm-invoke"));
    const m = menu[idx];
    if (m) m.fn();
  });
  // 給測試端：isolated world 自己看得到 #movie_player 的 getVideoData 嗎？
  document.addEventListener("tm-isolated-probe", () => {
    const p = document.querySelector("#movie_player");
    st.isolatedProbe = { mode: MODE, exists: !!p, typeofGetVideoData: p ? typeof p.getVideoData : null, windowIsMain: typeof window.ytInitialPlayerResponse !== "undefined" || typeof window.yt !== "undefined" };
    pub();
  });
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      st.dclAt = Math.round(performance.now());
      run();
    }, { once: true });
  } else run();
})();`;
}

/** 主世界觀察碼（context.addInitScript）：鍵盤事件到達紀錄、吐司插入紀錄、unsafeWindow 橋接的主世界端。 */
export const OBSERVER = () => {
  if (window.top !== window) return;
  const d = (n) => {
    if (!n) return null;
    if (n === window) return "window";
    if (n === document) return "document";
    if (!n.tagName) return String(n.nodeName);
    let s = n.tagName.toLowerCase();
    if (n.id) s += `#${n.id}`;
    if (n.classList && n.classList.length) s += `.${[...n.classList].slice(0, 2).join(".")}`;
    if (n.hasAttribute && n.hasAttribute("data-youtube-enhancer-toast")) s += "[toast]";
    return s;
  };
  window.__lt = { keys: [], toasts: [], d };
  const mk = (label) => (e) => {
    if (e.key === "Shift" || e.key === "Control" || e.key === "Alt" || e.key === "Meta") return;
    window.__lt.keys.push({ label, key: e.key, repeat: e.repeat, dp: e.defaultPrevented, t: Math.round(performance.now()) });
  };
  window.addEventListener("keydown", mk("window-capture(observer,先於腳本)"), true);
  document.addEventListener("keydown", mk("document-bubble"), false);
  window.addEventListener("keydown", mk("window-bubble"), false);
  new MutationObserver((recs) => {
    for (const r of recs)
      for (const n of r.addedNodes)
        if (n.nodeType === 1 && n.hasAttribute("data-youtube-enhancer-toast"))
          window.__lt.toasts.push({
            text: n.textContent,
            parent: d(n.parentElement),
            parentIsFullscreen: !!document.fullscreenElement && n.parentElement === document.fullscreenElement,
            tabindex: n.getAttribute("tabindex"),
            ariaLive: n.getAttribute("aria-live"),
            pointerEvents: n.style.pointerEvents,
            t: Math.round(performance.now()),
          });
  }).observe(document, { childList: true, subtree: true });
  document.addEventListener("tm-unsafe-bridge", () => {
    const root = document.documentElement;
    const sel = root.getAttribute("data-tm-bridge-sel");
    let r;
    try {
      const el = document.querySelector(sel);
      if (!el) r = { exists: false };
      else {
        const has = typeof el.getVideoData === "function";
        let vd;
        if (has) {
          const v = el.getVideoData();
          vd = v ? { isLive: v.isLive, video_id: v.video_id } : v;
        }
        r = { exists: true, hasGetVideoData: has, videoData: vd };
      }
    } catch (e) {
      r = { exists: true, error: String(e) };
    }
    root.setAttribute("data-tm-bridge-result", JSON.stringify(r));
  });
};

/** 主世界讀狀態（page.evaluate） */
export const readState = () => {
  const p = document.querySelector("#movie_player");
  const v = document.querySelector("#movie_player > div.html5-video-container > video");
  const toast = document.querySelector("[data-youtube-enhancer-toast]");
  let api = null;
  let vd = null;
  try {
    api = p?.getCurrentTime ? Math.round(p.getCurrentTime() * 100) / 100 : null;
    const x = p?.getVideoData?.();
    vd = x ? { id: x.video_id, isLive: x.isLive } : null;
  } catch {}
  let tm = null;
  try {
    tm = JSON.parse(document.documentElement.getAttribute("data-tm-state"));
  } catch {}
  return {
    now: Math.round(performance.now()),
    url: location.href,
    t: v ? Math.round(v.currentTime * 100) / 100 : null,
    dur: v ? v.duration : null,
    paused: v ? v.paused : null,
    ended: v ? v.ended : null,
    seeking: v ? v.seeking : null,
    readyState: v ? v.readyState : null,
    muted: v ? v.muted : null,
    volume: v ? v.volume : null,
    rate: v ? v.playbackRate : null,
    api,
    videoData: vd,
    ad: p ? p.classList.contains("ad-showing") : null,
    adCreated: p ? p.classList.contains("ad-created") : null,
    active: window.__lt?.d(document.activeElement) ?? null,
    fullscreen: window.__lt?.d(document.fullscreenElement) ?? null,
    toastNow: toast ? { text: toast.textContent, parent: window.__lt.d(toast.parentElement) } : null,
    toastsTotal: window.__lt?.toasts.length ?? null,
    scrollY: Math.round(window.scrollY),
    tm: tm ? { mode: tm.mode, injectedAt: tm.injectedAt, dclAt: tm.dclAt, bridgeCalls: tm.bridgeCalls, registerCalls: tm.registerCalls, errors: tm.errors, store: tm.store, menu: tm.menu, isolatedProbe: tm.isolatedProbe } : null,
  };
};
