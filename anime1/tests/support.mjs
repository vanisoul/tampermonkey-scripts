// 測試共用：以記憶體轉換載入正式 userscript、尋找本機 Playwright／Chromium、產生模擬頁面。
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createContext, Script } from "node:vm";

export const USERSCRIPT_PATH = new URL("../anime1-player.user.js", import.meta.url);
export const SPEC_PATH = new URL("../SPEC.md", import.meta.url);
export const TEST_MARKER = "/* TEST_EXPORTS */";
export const TEST_GLOBAL = "ANIME1_TEST_EXPORTS";
export const CORE_EXPORTS = Object.freeze([
  "SETTINGS_KEY", "DEFAULT_SETTINGS", "validateSettings", "normalizeSettings", "isEditable",
  "shortcutAction", "seekTarget", "pickTargetVideo", "findNextLink", "parseFormNumber",
]);

export const readUserscript = () => readFileSync(USERSCRIPT_PATH, "utf8");

// 只轉換記憶體中的測試副本；可安裝的正式檔不暴露測試 API。
export function transformUserscript(source, { exports: names = CORE_EXPORTS, skipBootstrap = true } = {}) {
  if (source.split(TEST_MARKER).length !== 2) throw new Error("正式腳本必須包含唯一的 /* TEST_EXPORTS */ 標記");
  const calls = [...source.matchAll(/^bootstrap\(\);$/gm)];
  if (calls.length !== 1 || calls[0].index < source.indexOf(TEST_MARKER)) {
    throw new Error("正式腳本必須在測試標記後包含唯一的 bootstrap();");
  }
  let result = source;
  if (skipBootstrap) result = result.replace(/^bootstrap\(\);$/m, "/* 測試停用自動啟動 */");
  return result.replace(TEST_MARKER, `globalThis.${TEST_GLOBAL} = { ${names.join(", ")} };`);
}

export function loadUserscript(options) {
  const context = createContext({ console, setTimeout, clearTimeout, setInterval, clearInterval });
  new Script(transformUserscript(readUserscript(), options), { filename: USERSCRIPT_PATH.pathname })
    .runInContext(context, { timeout: 5000 });
  return context[TEST_GLOBAL];
}

// 只使用本機既有的 playwright-core 與 Chromium，不下載。回傳 { chromium, executablePath } 或 { reason }。
export async function findBrowser() {
  const npx = join(homedir(), ".npm", "_npx");
  const cores = [];
  if (existsSync(npx)) {
    for (const dir of readdirSync(npx).sort()) {
      const core = join(npx, dir, "node_modules", "playwright-core");
      if (existsSync(join(core, "index.mjs"))) cores.push(core);
    }
  }
  const cache = join(homedir(), ".cache", "ms-playwright");
  const executables = [process.env.CHROMIUM_PATH].filter(Boolean);
  if (existsSync(cache)) {
    for (const dir of readdirSync(cache).filter((name) => /^chromium-\d+$/.test(name)).sort().reverse()) {
      executables.push(join(cache, dir, "chrome-linux64", "chrome"));
    }
  }
  const executablePath = executables.find((path) => existsSync(path));
  if (!executablePath) return { reason: "找不到本機 Chromium（可設定 CHROMIUM_PATH）；依規定不下載瀏覽器" };
  // 優先使用與 chromium-1243 搭配的 1.64.x。
  const version = (core) => JSON.parse(readFileSync(join(core, "package.json"), "utf8")).version;
  cores.sort((a, b) => Number(version(b).startsWith("1.64")) - Number(version(a).startsWith("1.64")));
  if (process.env.PLAYWRIGHT_CORE) cores.unshift(process.env.PLAYWRIGHT_CORE);
  for (const core of cores) {
    try {
      const { chromium } = await import(pathToFileURL(join(core, "index.mjs")).href);
      return { chromium, executablePath, core };
    } catch { /* 試下一個 */ }
  }
  return { reason: "找不到本機 playwright-core（可設定 PLAYWRIGHT_CORE）；依規定不新增 npm 依賴" };
}

// ── 模擬頁面（結構比照 site-probe 研究；自製內容，非第三方 fixture） ──
const SITE_STYLE = `
.video-js { position: relative; width: 480px; height: 120px; background: #000; }
.video-js video { width: 100%; height: 100%; }
.vjs-big-play-button { position: absolute; left: 10px; top: 10px; }
.vjs-has-started .vjs-big-play-button { display: none; }`;

// 模擬站方 video.js：包裝 video、加入大播放鍵；點擊後才設定來源（比照 data-apireq 流程）。
const siteScript = (config) => `(() => {
  const CONFIG = ${JSON.stringify(config)};
  window.__bigPlayClicks = 0;
  window.__docKeys = [];
  document.addEventListener("keydown", (event) => { window.__docKeys.push(event.key); });
  window.__wav = (seconds) => {
    const rate = 8000, size = rate * seconds, buffer = new ArrayBuffer(44 + size), view = new DataView(buffer);
    const text = (offset, value) => [...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
    text(0, "RIFF"); view.setUint32(4, 36 + size, true); text(8, "WAVEfmt ");
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, rate, true); view.setUint32(28, rate, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true);
    text(36, "data"); view.setUint32(40, size, true); new Uint8Array(buffer, 44).fill(128);
    return URL.createObjectURL(new Blob([buffer], { type: "audio/wav" }));
  };
  const init = () => document.querySelectorAll("video.video-js").forEach((video) => {
    const wrap = document.createElement("div");
    wrap.className = "video-js vjs-big-play-centered";
    wrap.id = video.id;
    video.id += "_html5_api";
    video.className = "vjs-tech";
    video.parentNode.insertBefore(wrap, video);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "vjs-big-play-button";
    button.textContent = "Play";
    wrap.append(video, button);
    button.addEventListener("click", () => {
      window.__bigPlayClicks += 1;
      window.__bigPlayClickedAt = performance.now();
      wrap.classList.add("vjs-has-started");
      if (CONFIG.block) return; // 模擬：沒有取得來源
      const start = () => {
        if (!video.src) video.src = window.__wav(CONFIG.duration);
        if (!CONFIG.blockPlay) video.play().catch(() => {}); // blockPlay：有來源但播放被擋
      };
      if (CONFIG.playDelay) setTimeout(start, CONFIG.playDelay); else start(); // playDelay：模擬 API 回應慢
    });
  });
  if (CONFIG.marked) document.documentElement.setAttribute("data-anime1-player", "other-sandbox");
  if (CONFIG.initDelay) setTimeout(init, CONFIG.initDelay); else init();
})();`;

const articleHtml = ({ id, title, vid, next }, linkTitle) => `
<article id="post-${id}" class="post-${id} post type-post">
  <header class="entry-header"><h2 class="entry-title">${linkTitle ? `<a href="/?p=${id}" rel="bookmark">${title}</a>` : title}</h2></header>
  <div class="entry-content">
    <div class="vjscontainer"><video id="vjs-${vid}" data-apireq="fake-${vid}" data-vid="${vid}" class="video-js vjs-big-play-centered" controls preload="none"></video></div>
    <p><a href="/?cat=1">全集連結</a>${next ? `<br><a href="/?p=${next}">下一集</a>` : ""}</p>
  </div>
  <footer class="entry-footer">分類: <a href="/category/test">測試動畫</a></footer>
</article>`;

export function pageHtml({ articles, category = false, userscript, config = {} }) {
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>模擬 Anime1</title><style>${SITE_STYLE}</style></head>
<body><button id="focus">焦點</button><input id="search"><div id="editable" contenteditable="true">留言</div>
<main>${articles.map((article) => articleHtml(article, category)).join("")}</main>
<aside><a href="/?p=999">測試動畫 [9]</a><a href="/page/2">上一頁</a></aside>
<button id="fullscreen" type="button">全螢幕</button>
<script>${siteScript({ duration: 60, ...config })}
document.querySelector("#fullscreen").addEventListener("click", () => document.querySelector(".video-js").requestFullscreen());
</script>${userscript ? `<script>${userscript}</script>` : ""}</body></html>`;
}

// 模擬 GM API：以 localStorage 保存（跨頁面保留），選單與監聽記錄在 window 上。
export function installGmMock() {
  const KEY = "__gm_store";
  const load = () => JSON.parse(localStorage.getItem(KEY) || "{}");
  window.__menus = new Map();
  window.__menuSequence = 0;
  window.__unregistered = [];
  window.__gmListeners = [];
  window.GM_getValue = (key, fallback) => (key in load() ? load()[key] : fallback);
  window.GM_setValue = (key, value) => {
    const store = load();
    const old = store[key];
    store[key] = value;
    localStorage.setItem(KEY, JSON.stringify(store));
    for (const [name, callback] of window.__gmListeners) if (name === key) callback(key, old, value, false);
  };
  window.GM_registerMenuCommand = (label, callback) => {
    const id = ++window.__menuSequence;
    window.__menus.set(id, { label, callback });
    return id;
  };
  window.GM_unregisterMenuCommand = (id) => {
    window.__unregistered.push(id);
    window.__menus.delete(id);
  };
  window.GM_addValueChangeListener = (key, callback) => window.__gmListeners.push([key, callback]);
}
