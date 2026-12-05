// 模擬 Netflix 播放頁與 Tampermonkey GM API 的瀏覽器測試夾具。
// 只以 page.route 回應本機假頁面，不連線到 Netflix；也不代表 Tampermonkey 實機安裝驗證。
import { readUserscript } from "./load-userscript.mjs";

export const SETTINGS_KEY = "netflix-enhancer:v2:settings";
// Playwright 來源：優先使用 PLAYWRIGHT_MODULE 或可解析的 "playwright" 套件；
// 本機沒有 node_modules 時，退回 npx 快取（與 bilibili、T291 相同的本機路徑）。不下載瀏覽器。
export const PLAYWRIGHT_MODULE = process.env.PLAYWRIGHT_MODULE || "playwright";
export const PLAYWRIGHT_FALLBACK = "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";
export const CHROMIUM_PATH =
  process.env.CHROMIUM_PATH || "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome";

const FAKE_HTML = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>Netflix（模擬）</title>
<style>
body{margin:0;background:#000;color:#fff;font-family:sans-serif}
.watch-video{position:relative;width:800px;height:500px}
video{display:block;width:640px;height:360px;background:#111}
button,[role=button]{display:inline-block;min-width:80px;min-height:24px;margin:2px}
[data-uia="playback-speed"]{display:inline-block;padding:20px;background:#333}
</style></head><body>
<div id="layout"></div>
</body></html>`;

// 在頁面最前面執行：GM 替身、unsafeWindow 替身、假 Cadmium、記錄器。
function initFake({ settings, settingsKey }) {
  const T = {
    store: {},
    listeners: [],
    menus: [],
    registrations: [],
    unregistered: [],
    toasts: [],
    clicks: [],
    apiCalls: [],
    rateLog: [],
    currentTimeWrites: 0,
    seekCalls: 0,
    setIntervalCalls: 0,
    mainQueries: 0,
    sessions: [],
    mode: { throwError: false, noop: false, lateMs: 0 },
    videos: new Map(),
    nextVideoId: 1,
  };
  window.T = T;
  if (settings !== undefined) T.store[settingsKey] = structuredClone(settings);

  // ── GM 替身（含跨分頁 listener 模擬）──
  let menuSequence = 0;
  window.GM_getValue = (key) => (T.store[key] === undefined ? undefined : structuredClone(T.store[key]));
  window.GM_setValue = (key, value) => {
    const old = T.store[key];
    T.store[key] = structuredClone(value);
    for (const item of T.listeners) if (item.key === key) item.callback(key, old, structuredClone(value), false);
  };
  window.GM_registerMenuCommand = (label, callback) => {
    menuSequence += 1;
    T.menus.push({ id: menuSequence, label, callback });
    T.registrations.push(label);
    return menuSequence;
  };
  window.GM_unregisterMenuCommand = (id) => {
    T.unregistered.push(id);
    T.menus = T.menus.filter((item) => item.id !== id);
  };
  window.GM_addValueChangeListener = (key, callback) => {
    T.listeners.push({ key, callback });
    return T.listeners.length;
  };
  window.unsafeWindow = window;
  T.labels = () => T.menus.map((item) => item.label);
  T.menu = (index) => T.menus[index].callback();
  T.remote = (value) => {
    const old = T.store[settingsKey];
    T.store[settingsKey] = structuredClone(value);
    for (const item of T.listeners)
      if (item.key === settingsKey) item.callback(settingsKey, old, structuredClone(value), true);
  };

  // ── 記錄器 ──
  const nativeSetInterval = window.setInterval;
  window.setInterval = function (...args) {
    T.setIntervalCalls += 1;
    return nativeSetInterval.apply(this, args);
  };
  const currentTime = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime");
  Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
    configurable: true,
    get() {
      return currentTime.get.call(this);
    },
    set(value) {
      T.currentTimeWrites += 1;
      currentTime.set.call(this, value);
    },
  });
  HTMLMediaElement.prototype.fastSeek = () => {
    T.currentTimeWrites += 1;
  };
  const nativeQuery = Document.prototype.querySelector;
  Document.prototype.querySelector = function (selector) {
    if (selector === ".watch-video video") T.mainQueries += 1;
    return nativeQuery.call(this, selector);
  };
  const nativeAttachShadow = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) {
    const root = nativeAttachShadow.call(this, init);
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.classList?.contains("toast")) T.toasts.push({ text: node.textContent, at: Date.now() });
        }
      }
    }).observe(root, { childList: true, subtree: true });
    return root;
  };
  T.toastTexts = () => T.toasts.map((item) => item.text);
  T.speedToasts = () => T.toastTexts().filter((text) => text.startsWith("播放速度 "));
  T.liveToasts = () => {
    const host = document.querySelector("[data-netflix-enhancer-toast]");
    return host ? [...host.shadowRoot.querySelectorAll(".toast")].map((node) => node.textContent) : [];
  };
  document.addEventListener(
    "ratechange",
    (event) => T.rateLog.push({ video: event.target.dataset.vid, rate: event.target.playbackRate, at: Date.now() }),
    true,
  );
  // 模擬 Netflix 以 Navigation API 攔截同文件導覽（不整頁重載）。
  if (window.navigation) {
    window.navigation.addEventListener("navigate", (event) => {
      if (event.canIntercept && !event.hashChange && !event.downloadRequest)
        event.intercept({ handler: async () => {} });
    });
  }

  // ── 假 Cadmium videoPlayer ──
  T.session = (movieId) => T.sessions.find((item) => item.movieId === String(movieId));
  T.addSession = (movieId, video = null) => {
    const existing = T.session(movieId);
    if (existing) {
      if (video) existing.video = video;
      return existing;
    }
    const session = {
      sessionId: 1000 + T.sessions.length,
      movieId: String(movieId),
      internal: 1,
      video,
      write(rate) {
        if (Math.abs(rate - session.internal) < 1e-9) return;
        session.internal = rate;
        const apply = () => {
          if (session.video) session.video.playbackRate = rate;
        };
        if (T.mode.lateMs > 0) setTimeout(apply, T.mode.lateMs);
        else apply();
      },
    };
    session.player = {
      getMovieId: () => Number(session.movieId),
      getPlaybackRate: () => session.internal,
      setPlaybackRate(...args) {
        T.apiCalls.push({ method: "setPlaybackRate", movieId: session.movieId, args, at: Date.now() });
        if (T.mode.throwError) throw new Error("模擬 Cadmium 例外");
        if (T.mode.noop) return;
        session.write(Math.min(Number(args[0]), 2));
      },
      seek: () => {
        T.seekCalls += 1;
      },
    };
    T.sessions.push(session);
    return session;
  };
  const videoPlayer = {
    getAllPlayerSessionIds(...args) {
      T.apiCalls.push({ method: "getAllPlayerSessionIds", args });
      return T.sessions.map((session) => session.sessionId);
    },
    getVideoPlayerBySessionId(...args) {
      T.apiCalls.push({ method: "getVideoPlayerBySessionId", args });
      return T.sessions.find((session) => session.sessionId === args[0])?.player ?? null;
    },
  };
  window.netflix = { appContext: { state: { playerApp: { getAPI: () => ({ videoPlayer }) } } } };
  T.rateCalls = (movieId) =>
    T.apiCalls
      .filter(
        (call) => call.method === "setPlaybackRate" && (movieId === undefined || call.movieId === String(movieId)),
      )
      .map((call) => call.args[0]);

  // ── DOM 夾具 ──
  T.layout = () => document.getElementById("layout");
  T.buildPlayer = () => {
    T.layout().innerHTML = `<div class="watch-video" data-uia="watch-video"><div data-uia="video-canvas" id="canvas"></div>
<div id="controls"></div><div data-uia="playback-speed" id="speed-menu"></div></div>`;
    const menu = document.getElementById("speed-menu");
    for (const rate of [0.5, 0.75, 1, 1.25, 1.5]) {
      const item = document.createElement("div");
      item.setAttribute("role", "button");
      item.tabIndex = 0;
      item.dataset.uia = "playback-speed-item";
      item.dataset.rate = String(rate);
      item.textContent = `${rate}x`;
      const choose = () => T.currentSession()?.write(rate);
      item.addEventListener("click", choose);
      item.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") choose();
      });
      menu.appendChild(item);
    }
  };
  T.makeVideo = (parent = document.getElementById("canvas")) => {
    const video = document.createElement("video");
    video.dataset.vid = String(T.nextVideoId++);
    video.muted = true;
    let readyState = 4;
    Object.defineProperty(video, "readyState", {
      configurable: true,
      get: () => readyState,
    });
    video.setReady = (value) => {
      readyState = value;
    };
    parent.appendChild(video);
    T.videos.set(video.dataset.vid, video);
    return video;
  };
  T.video = () => document.querySelector(".watch-video video");
  T.currentSession = () => T.sessions.find((session) => session.video === T.video()) ?? null;
  T.episode = (movieId) => {
    const old = T.video();
    old?.remove();
    const video = T.makeVideo();
    T.addSession(movieId, video);
    return video.dataset.vid;
  };
  T.navigate = (movieId) => {
    if (window.navigation) return window.navigation.navigate(`/watch/${movieId}`, { history: "replace" }).committed;
    history.replaceState(null, "", `/watch/${movieId}`);
  };
  T.navigatePath = (path) => window.navigation.navigate(path, { history: "replace" }).committed;
  T.button = (uia, attrs = {}) => {
    const button = document.createElement("button");
    button.dataset.uia = uia;
    button.textContent = uia;
    for (const [key, value] of Object.entries(attrs)) {
      if (key === "style") button.style.cssText = value;
      else button.setAttribute(key, value);
    }
    button.addEventListener("click", () => T.clicks.push({ uia, at: Date.now() }));
    (document.getElementById("controls") ?? document.body).appendChild(button);
    return button;
  };
  T.clickCount = (uia) => T.clicks.filter((item) => item.uia === uia).length;
  // 模擬播放器在沒有使用者意圖下把速度改回（內部值與影片一起改）。
  T.revert = (rate = 1) => {
    const session = T.currentSession();
    if (session) session.internal = rate;
    T.video().playbackRate = rate;
  };
  T.fire = (type, video = T.video()) => video.dispatchEvent(new Event(type));
}

export async function launchBrowser() {
  let playwright;
  try {
    playwright = await import(PLAYWRIGHT_MODULE);
  } catch (error) {
    if (process.env.PLAYWRIGHT_MODULE) throw error;
    playwright = await import(PLAYWRIGHT_FALLBACK);
  }
  const { chromium } = playwright;
  return chromium.launch({ executablePath: CHROMIUM_PATH, headless: true, args: ["--no-sandbox"] });
}

/**
 * 建立假頁面並注入正式腳本（等同 @run-at document-end）。
 * @param {import("playwright").Browser} browser
 */
export async function openFake(
  browser,
  {
    path = "/watch/1",
    settings = { defaultSpeed: 1.5 },
    build = "player",
    sessions = [],
    before,
    beforeArg,
    inject = true,
  } = {},
) {
  const page = await browser.newPage();
  const consoleMessages = [];
  const errors = [];
  page.on("console", (message) => consoleMessages.push({ type: message.type(), text: message.text() }));
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://www.netflix.com/**", (route) => {
    if (route.request().resourceType() === "document") {
      return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: FAKE_HTML });
    }
    return route.fulfill({ status: 204, body: "" });
  });
  await page.route(/^(?!https:\/\/www\.netflix\.com\/)/, (route) => route.abort());
  // 假時鐘安裝後立即暫停：虛擬時間只隨 tick()（clock.runFor）前進，不隨真實時間流動，避免計時相關斷言不穩定。
  await page.clock.install({ time: new Date("2026-12-05T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-12-05T00:00:01Z"));
  await page.addInitScript(initFake, { settings, settingsKey: SETTINGS_KEY });
  await page.goto(`https://www.netflix.com${path}`);
  const id = /^\/watch\/(\d+)/.exec(path)?.[1] ?? "1";
  await page.evaluate(
    ({ build, id, sessions }) => {
      if (build === "player") {
        T.buildPlayer();
        T.episode(id);
      }
      for (const movieId of sessions) T.addSession(movieId);
    },
    { build, id, sessions },
  );
  if (before) await page.evaluate(before, beforeArg);
  const fake = {
    page,
    consoleMessages,
    errors,
    eval: (fn, arg) => page.evaluate(fn, arg),
    inject: async () => {
      await page.addScriptTag({ content: readUserscript() });
      await fake.tick(50);
    },
    flush: () =>
      page.evaluate(
        () =>
          new Promise((resolve) => {
            const first = new MessageChannel();
            first.port1.onmessage = () => {
              const second = new MessageChannel();
              second.port1.onmessage = () => resolve();
              second.port2.postMessage(0);
            };
            first.port2.postMessage(0);
          }),
      ),
    tick: async (ms, step = 25) => {
      await fake.flush();
      for (let elapsed = 0; elapsed < ms; elapsed += step) {
        await page.clock.runFor(Math.min(step, ms - elapsed));
        await fake.flush();
      }
    },
    rate: () => page.evaluate(() => T.video()?.playbackRate),
  };
  if (inject) await fake.inject();
  return fake;
}
