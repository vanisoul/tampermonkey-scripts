// LINE TV 增強功能 2.0.0 實站自動測試（SPEC §9 自動測試 1–13）
// - 用 GM shim 在 document-idle（DOMContentLoaded 後）把 linetv-enhancer.user.js 注入 https://www.linetv.tw/
// - 只使用未登入可觀看的免費集數；只按登入提示的「直接觀看」；不點廣告、不繞過付費或 CAPTCHA。
// 用法：node linetv/test/run-live.mjs
// 環境變數：PLAYWRIGHT_MODULE、CHROMIUM_PATH、LINETV_EPISODE（預設 /drama/23569/eps/1）、HEADLESS（預設 1）
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { loadavg } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = join(HERE, "..", "linetv-enhancer.user.js");
const RESULTS_DIR = join(HERE, "results");
const SHOT_DIR = join(RESULTS_DIR, "screenshots");
mkdirSync(SHOT_DIR, { recursive: true });

const PLAYWRIGHT_MODULE =
  process.env.PLAYWRIGHT_MODULE || "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";
const CHROMIUM_PATH =
  process.env.CHROMIUM_PATH || "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome";
const EPISODE = process.env.LINETV_EPISODE || "/drama/23569/eps/1";
const DRAMA_PREFIX = EPISODE.replace(/\/eps\/.*$/, "");
const ORIGIN = "https://www.linetv.tw";
const HEADLESS = process.env.HEADLESS !== "0";

const { chromium } = await import(PLAYWRIGHT_MODULE.startsWith("/") ? pathToFileURL(PLAYWRIGHT_MODULE).href : PLAYWRIGHT_MODULE);
const USER_SCRIPT = readFileSync(SCRIPT_PATH, "utf8");

// ---------------------------------------------------------------- 結果紀錄
const results = new Map();
const setResult = (id, name, status, evidence) => {
  results.set(id, { id, name, status, evidence });
  console.log(`[${status}] #${id} ${name}`);
  if (status !== "PASS") {
    const failedChecks = Array.isArray(evidence?.checks) ? evidence.checks.filter((c) => !c.ok) : null;
    console.log("   ", JSON.stringify(failedChecks ?? evidence).slice(0, 1500));
  }
};
const TEST_NAMES = {
  1: "播放中按 j 快轉約 90 秒，吐司約 2 秒後消失",
  2: "焦點在 .video-js 上按 j 仍有效",
  3: "暫停時按 j 不快轉、不 preventDefault，提示「影片暫停中，未快轉」",
  4: "preroll 期間按 j 不快轉，提示「廣告播放中，未快轉」",
  5: "Ctrl+J、Shift+J、按住不放（repeat）不處理",
  6: "在輸入框中按 j 不處理",
  7: "暫停廣告隱藏；選單關閉後恢復站方原本行為",
  8: "選單三項文字、點擊效果、id 不變、秒數循環",
  9: "設定正規化",
  10: "跨分頁同步（模擬值變更）",
  11: "全螢幕時吐司掛在全螢幕元素底下",
  12: "站內換頁（首頁 → 播放頁）後快捷鍵仍有效",
  13: "無播放器頁面按 j 不 preventDefault",
  14: "片尾保護：少跳時顯示實際秒數（最少 1）；最後 1 秒內不快轉",
  15: "按鍵設定實際生效（K → 按 k 快轉、按 j 不會）",
  16: "保守 GM shim：選單項目總數維持 3；GM_addStyle 回傳 undefined 時開關仍有效",
};
const runTest = async (id, fn) => {
  try {
    const { status, evidence } = await fn();
    setResult(id, TEST_NAMES[id], status, evidence);
  } catch (error) {
    const text = String(error?.stack || error);
    const crashed = /Target crashed|has been closed|Target closed/.test(text);
    setResult(id, TEST_NAMES[id], crashed ? "BLOCKED" : "FAIL", {
      ...(crashed ? { reason: "瀏覽器 renderer crash 或頁面已關閉（環境問題，例如主機記憶體不足）" } : {}),
      error: text.slice(0, 1500),
    });
  }
};
const shot = async (page, name) => {
  const path = join(SHOT_DIR, `${name}.jpg`);
  await page.screenshot({ path, type: "jpeg", quality: 50 }).catch(() => {});
  return `linetv/test/results/screenshots/${name}.jpg`;
};
const near = (value, expected, tolerance) => Math.abs(value - expected) <= tolerance;

// ---------------------------------------------------------------- GM shim 與紀錄器（注入頁面）
const buildInitScript = (seed) => `(() => {
  if (window.top !== window) return;               // 對應 @noframes
  if (location.hostname !== "www.linetv.tw") return; // 對應 @match
  window.__docMarker = Math.random().toString(36).slice(2);

  // ---- 紀錄器：keydown（document capture）與吐司節點增減 ----
  window.__keyLog = [];
  document.addEventListener("keydown", (e) => {
    window.__keyLog.push({ e, key: e.key, repeat: e.repeat, ctrl: e.ctrlKey, shift: e.shiftKey,
      preventedAtDocCapture: e.defaultPrevented, target: (e.composedPath()[0] || e.target)?.nodeName });
  }, true);
  window.__toastLog = [];
  const toastInfo = (host) => ({
    text: host.shadowRoot?.querySelector(".toast")?.textContent ?? null,
    parentTag: host.parentNode?.nodeName ?? null,
    parentClass: host.parentNode?.className?.toString?.().slice(0, 80) ?? null,
    parentIsFullscreen: !!document.fullscreenElement && host.parentNode === document.fullscreenElement,
    position: host.isConnected ? getComputedStyle(host).position : null,
    zIndex: host.isConnected ? getComputedStyle(host).zIndex : null,
    pointerEvents: host.isConnected ? getComputedStyle(host).pointerEvents : null,
  });
  new MutationObserver((records) => {
    for (const r of records) {
      for (const n of r.addedNodes) if (n.nodeType === 1 && n.hasAttribute("data-linetv-enhancer-toast"))
        window.__toastLog.push({ type: "add", at: Date.now(), ...toastInfo(n) });
      for (const n of r.removedNodes) if (n.nodeType === 1 && n.hasAttribute("data-linetv-enhancer-toast"))
        window.__toastLog.push({ type: "remove", at: Date.now() });
    }
  }).observe(document, { childList: true, subtree: true }); // init script 執行時 documentElement 可能尚未建立

  // ---- GM shim ----
  const store = new Map(Object.entries(${JSON.stringify(seed)}));
  const valueListeners = [];
  const menu = new Map();
  const shim = { store, menu, setLog: [], menuLog: [], styleLog: [], errors: [] };
  let autoId = 0;
  const fire = (key, oldValue, newValue, remote) => {
    for (const l of valueListeners) if (l.key === key) {
      try { l.fn(key, oldValue, newValue, remote); } catch (err) { shim.errors.push(String(err)); }
    }
  };
  window.GM_getValue = (key, def) => (store.has(key) ? store.get(key) : def);
  window.GM_setValue = (key, value) => {
    const old = store.get(key);
    store.set(key, value);
    shim.setLog.push({ key, value });
    setTimeout(() => fire(key, old, value, false), 0); // Tampermonkey 本分頁寫入也會觸發 listener（remote=false）
  };
  // 保守行為：回傳 undefined（官方文件對回傳值說法不一致）
  window.GM_addStyle = (css) => {
    const s = document.createElement("style");
    s.textContent = css;
    (document.head || document.documentElement).appendChild(s);
    shim.styleLog.push(css);
    return undefined;
  };
  // 保守行為：只有傳入「先前回傳的 id」才原地更新；其他情況（含第一次帶自訂 id）一律產生新的數字 id
  window.GM_registerMenuCommand = (name, fn, options) => {
    const requested = options && typeof options === "object" ? options.id : undefined;
    const update = requested !== undefined && menu.has(requested);
    const id = update ? requested : ++autoId;
    menu.set(id, { name, fn });
    shim.menuLog.push({ id, name, requestedId: requested === undefined ? null : requested, update });
    return id;
  };
  window.GM_addValueChangeListener = (key, fn) => { valueListeners.push({ key, fn }); return valueListeners.length; };
  shim.menuItems = () => [...menu].map(([id, m]) => ({ id, name: m.name }));
  shim.clickMenu = (id) => menu.get(id).fn();
  shim.simulateChange = (key, value, remote = true) => { const old = store.get(key); store.set(key, value); fire(key, old, value, remote); };
  shim.listenerKeys = () => valueListeners.map((l) => l.key);
  window.__gmShim = shim;

  const run = () => {
    try {
${USER_SCRIPT}
      shim.loaded = true;
    } catch (err) { shim.errors.push("userscript: " + String(err)); }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run, { once: true });
  else run();
})();`;

// ---------------------------------------------------------------- 頁面輔助
const browser = await chromium.launch({
  executablePath: CHROMIUM_PATH,
  headless: HEADLESS,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const openPage = async (seed = {}) => {
  const context = await browser.newContext({ locale: "zh-TW", viewport: { width: 1366, height: 800 } });
  await context.addInitScript({ content: buildInitScript(seed) });
  const page = await context.newPage();
  page.__pageErrors = [];
  page.on("pageerror", (err) => page.__pageErrors.push(String(err).slice(0, 300)));
  return { context, page };
};
const videoState = (page) =>
  page.evaluate(() => {
    const v = document.querySelector("video#player_html5_api");
    const root = v?.closest(".video-js");
    return v
      ? { t: v.currentTime, paused: v.paused, dur: v.duration, ad: /vjs-ad-(playing|loading)/.test(root?.className || "") }
      : null;
  });
const resetLogs = (page) => page.evaluate(() => { window.__keyLog.length = 0; window.__toastLog.length = 0; });
const readLogs = (page) =>
  page.evaluate(() => ({
    keys: window.__keyLog.map(({ e, ...rest }) => ({ ...rest, finalDefaultPrevented: e.defaultPrevented })),
    toasts: window.__toastLog.slice(),
    hosts: document.querySelectorAll("[data-linetv-enhancer-toast]").length,
  }));
const currentToast = (page) =>
  page.evaluate(() => {
    const h = document.querySelector("[data-linetv-enhancer-toast]");
    return h ? h.shadowRoot?.querySelector(".toast")?.textContent : null;
  });
const adHideState = (page) =>
  page.evaluate(() => ({
    hideAttr: document.documentElement.hasAttribute("data-linetv-enhancer-hide-pause-ad"),
    styleCount: [...document.querySelectorAll("style")].filter((s) => s.textContent.includes(".vjs-overlay-pause-ad")).length,
  }));
let menuEvidence16 = null;
const menuItems = (page) => page.evaluate(() => window.__gmShim.menuItems());
const clickMenu = (page, id) => page.evaluate((i) => window.__gmShim.clickMenu(i), id);

// 按鍵並量測 currentTime 變化、preventDefault 與吐司
const pressAndMeasure = async (page, key, { waitMs = 1200, action } = {}) => {
  await resetLogs(page);
  const before = await videoState(page);
  const t0 = Date.now();
  if (action) await action();
  else await page.keyboard.press(key);
  await page.waitForTimeout(waitMs);
  const after = await videoState(page);
  const logs = await readLogs(page);
  const elapsed = (Date.now() - t0) / 1000;
  return {
    key,
    before,
    after,
    delta: before && after ? Math.round((after.t - before.t) * 10) / 10 : null,
    elapsed: Math.round(elapsed * 10) / 10,
    keydowns: logs.keys,
    toasts: logs.toasts,
    hostsNow: logs.hosts,
  };
};
const prevented = (m) => m.keydowns.some((k) => k.finalDefaultPrevented);
const toastTexts = (m) => m.toasts.filter((t) => t.type === "add").map((t) => t.text);

const dismissLoginPrompt = async (page) => {
  const watch = page.getByText("直接觀看", { exact: true });
  await watch.first().waitFor({ timeout: 15000 }).catch(() => {});
  if (await watch.count()) {
    await watch.first().click({ timeout: 10000 });
    return true;
  }
  return false;
};
const ensureStarted = async (page) => {
  const started = await page.evaluate(() => document.querySelector(".video-js")?.classList.contains("vjs-has-started"));
  if (!started) await page.locator(".vjs-big-play-button").first().click({ timeout: 5000 }).catch(() => {});
};
const waitMainPlaying = (page, timeout = 60000) =>
  page.waitForFunction(
    () => {
      const v = document.querySelector("video#player_html5_api");
      const root = v?.closest(".video-js");
      return v && !v.paused && v.currentTime > 0.5 && Number.isFinite(v.duration) && !/vjs-ad-(playing|loading)/.test(root?.className || "");
    },
    null,
    { timeout, polling: 250 },
  );
const ensurePlaying = async (page) => {
  const s = await videoState(page);
  if (s && s.paused) await page.evaluate(() => document.querySelector("video#player_html5_api").play().catch(() => {}));
  await waitMainPlaying(page, 30000);
};
// 等主片播放：廣告結束後主片若停在暫停狀態（headless 偶發），呼叫 play() 並記錄次數
const waitPlayingRecover = async (page, timeoutMs = 90000) => {
  const deadline = Date.now() + timeoutMs;
  let manualPlay = 0;
  while (Date.now() < deadline) {
    const ok = await waitMainPlaying(page, 5000).then(() => true, () => false);
    if (ok) return { manualPlay };
    const s = await videoState(page);
    if (s && s.paused && !s.ad) {
      manualPlay++;
      await page.evaluate(() => document.querySelector("video#player_html5_api").play().catch(() => {}));
    }
  }
  throw new Error(`主片未在 ${timeoutMs / 1000} 秒內開始播放（manualPlay=${manualPlay}）`);
};
// 播放頁起播：關閉登入提示 → 起播 → 等主片播放
const startPlayback = async (page, timeoutMs = 240000) => {
  const dismissed = await dismissLoginPrompt(page);
  await ensureStarted(page);
  return { dismissed, ...(await waitPlayingRecover(page, timeoutMs)) };
};
const blurAll = (page) => page.evaluate(() => document.activeElement?.blur?.());

// ================================================================= 主流程（單一頁面、SPA 換頁）
const startedAt = new Date().toISOString();
const loadAtStart = loadavg().map((n) => Math.round(n * 10) / 10);
let mainErrors = {};
let mainFlowError = null;
const main = await openPage({});
const page = main.page;
try {

// ---- #13 首頁（無播放器）按 j ----
await page.goto(`${ORIGIN}/`, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForFunction(() => window.__gmShim?.loaded === true, null, { timeout: 30000 });
await page.waitForTimeout(3000);
await runTest(13, async () => {
  await blurAll(page);
  const m = await pressAndMeasure(page, "j", { waitMs: 800 });
  const hasVideo = await page.evaluate(() => !!document.querySelector("video#player_html5_api"));
  const ok = !hasVideo && m.keydowns.length >= 1 && !prevented(m) && toastTexts(m).length === 0;
  return { status: ok ? "PASS" : "FAIL", evidence: { url: page.url(), hasVideo, keydowns: m.keydowns, toasts: m.toasts, screenshot: await shot(page, "13-home") } };
});

// ---- 站內換頁：首頁 → 播放頁 ----
const markerBefore = await page.evaluate(() => window.__docMarker);
const navInfo = await page.evaluate((prefix) => {
  const link = document.querySelector(`a[href^="${prefix}"]`);
  return { found: !!link, href: link?.getAttribute("href") ?? null };
}, DRAMA_PREFIX);
let navMethod;
if (navInfo.found) {
  navMethod = `click a[href^="${DRAMA_PREFIX}"]`;
  await page.locator(`a[href^="${DRAMA_PREFIX}"]`).first().click({ timeout: 15000 });
} else {
  navMethod = "history.pushState + popstate（首頁找不到目標劇集連結）";
  await page.evaluate((ep) => {
    history.pushState({}, "", ep);
    window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
  }, EPISODE);
}
await page.waitForURL(/\/eps\//, { timeout: 30000 });
const markerAfter = await page.evaluate(() => window.__docMarker);
const spaSameDocument = markerBefore === markerAfter;
const dismissed = await dismissLoginPrompt(page);

// ---- #4 preroll 期間按 j ----
await ensureStarted(page);
let prerollSeen = false;
await page
  .waitForFunction(() => /vjs-ad-playing/.test(document.querySelector(".video-js")?.className || ""), null, { timeout: 10000, polling: 100 })
  .then(() => (prerollSeen = true))
  .catch(() => {});
let prerollMeasure = null;
let prerollShot = null;
if (prerollSeen) {
  await blurAll(page);
  prerollMeasure = await pressAndMeasure(page, "j", { waitMs: 300 });
  prerollShot = await shot(page, "04-preroll");
}
await runTest(4, async () => {
  if (!prerollSeen) return { status: "BLOCKED", evidence: { reason: "本次未觀察到 preroll（.video-js 未出現 vjs-ad-playing）" } };
  const m = prerollMeasure;
  const ok =
    m.before?.ad === true &&
    toastTexts(m).includes("廣告播放中，未快轉") &&
    !prevented(m) &&
    Math.abs(m.delta) < 1;
  return { status: ok ? "PASS" : "FAIL", evidence: { ...m, screenshot: prerollShot } };
});

const mainStart = await waitPlayingRecover(page, 240000); // preroll 組合可能長達 1 分鐘以上
await page.waitForTimeout(1000);

// ---- #12 站內換頁後快捷鍵仍有效 ----
await runTest(12, async () => {
  await blurAll(page);
  const m = await pressAndMeasure(page, "j");
  const ok = spaSameDocument && near(m.delta, 90, 4) && prevented(m);
  return {
    status: ok ? "PASS" : "FAIL",
    evidence: { navMethod, navInfo, spaSameDocument, loginPromptDismissed: dismissed, url: page.url(), delta: m.delta, elapsed: m.elapsed, toasts: toastTexts(m) },
  };
});

// ---- #1 播放中按 j，吐司約 2 秒後消失 ----
await runTest(1, async () => {
  await page.waitForTimeout(2600); // 讓上一則吐司消失
  await ensurePlaying(page);
  await blurAll(page);
  const m = await pressAndMeasure(page, "j", { waitMs: 500 });
  const shotPath = await shot(page, "01-toast");
  await page.waitForTimeout(2600);
  const logs = await readLogs(page);
  const add = logs.toasts.find((t) => t.type === "add");
  const remove = logs.toasts.find((t) => t.type === "remove");
  const lifetime = add && remove ? remove.at - add.at : null;
  const ok =
    near(m.delta, 90, 4) &&
    prevented(m) &&
    add?.text === "⏭️ 快轉 90 秒" &&
    add.parentTag === "BODY" &&
    add.position === "fixed" &&
    add.zIndex === "2147483647" &&
    add.pointerEvents === "none" &&
    lifetime !== null &&
    lifetime >= 2100 &&
    lifetime <= 2900 &&
    logs.hosts === 0;
  return { status: ok ? "PASS" : "FAIL", evidence: { delta: m.delta, elapsed: m.elapsed, toast: add, toastLifetimeMs: lifetime, hostsAfter: logs.hosts, screenshot: shotPath } };
});

// 補充：連按兩次只會有一個吐司
const singleToast = await (async () => {
  await ensurePlaying(page);
  await blurAll(page);
  await resetLogs(page);
  await page.keyboard.press("j");
  await page.waitForTimeout(300);
  await page.keyboard.press("j");
  await page.waitForTimeout(300);
  const logs = await readLogs(page);
  return { hostsAfterTwoPresses: logs.hosts, adds: logs.toasts.filter((t) => t.type === "add").length };
})();

// ---- #2 焦點在 .video-js 上 ----
await runTest(2, async () => {
  await page.waitForTimeout(2600);
  await ensurePlaying(page);
  await page.evaluate(() => document.querySelector(".video-js").focus());
  const focused = await page.evaluate(() => document.activeElement?.classList.contains("video-js"));
  const m = await pressAndMeasure(page, "j");
  const ok = focused && near(m.delta, 90, 4) && prevented(m) && toastTexts(m).includes("⏭️ 快轉 90 秒");
  return { status: ok ? "PASS" : "FAIL", evidence: { activeElementIsVideoJs: focused, delta: m.delta, elapsed: m.elapsed, keydowns: m.keydowns, toasts: toastTexts(m) } };
});

// ---- #5 修飾鍵與 repeat ----
await runTest(5, async () => {
  await ensurePlaying(page);
  await blurAll(page);
  const ctrl = await pressAndMeasure(page, "Control+j", { waitMs: 800 });
  const shift = await pressAndMeasure(page, "Shift+J", { waitMs: 800 });
  // 按住不放：第一次 keydown 是一般按鍵（會快轉），第二次起 repeat=true 不應處理
  await page.keyboard.down("j");
  await page.waitForTimeout(400);
  const repeat = await pressAndMeasure(page, "j(repeat)", { waitMs: 800, action: () => page.keyboard.down("j") });
  await page.keyboard.up("j");
  const repeatEvent = repeat.keydowns.find((k) => k.key === "j");
  const ctrlOk = Math.abs(ctrl.delta) < 3 && !prevented(ctrl) && toastTexts(ctrl).length === 0 && ctrl.keydowns.some((k) => k.ctrl);
  const shiftOk = Math.abs(shift.delta) < 3 && !prevented(shift) && toastTexts(shift).length === 0 && shift.keydowns.some((k) => k.shift);
  const repeatOk = repeatEvent?.repeat === true && Math.abs(repeat.delta) < 3 && !prevented(repeat) && toastTexts(repeat).length === 0;
  const pick = (m) => ({ delta: m.delta, keydowns: m.keydowns, toasts: toastTexts(m) });
  return {
    status: ctrlOk && shiftOk && repeatOk ? "PASS" : "FAIL",
    evidence: { ctrlJ: { ok: ctrlOk, ...pick(ctrl) }, shiftJ: { ok: shiftOk, ...pick(shift) }, repeat: { ok: repeatOk, ...pick(repeat) } },
  };
});

// ---- #6 輸入框 ----
await runTest(6, async () => {
  await page.waitForTimeout(2600);
  await ensurePlaying(page);
  await page.evaluate(() => {
    const wrap = document.createElement("div");
    wrap.id = "__linetv_test_inputs";
    wrap.style.cssText = "position:fixed;left:10px;bottom:10px;z-index:2147483646;background:#fff";
    wrap.innerHTML =
      '<input id="__t_input"><textarea id="__t_textarea"></textarea><select id="__t_select"><option>a</option><option>j</option></select>' +
      '<div id="__t_ce" contenteditable="true">x</div><div role="textbox"><span id="__t_role" tabindex="0">y</span></div>';
    document.body.appendChild(wrap);
  });
  const cases = {};
  for (const id of ["__t_input", "__t_textarea", "__t_select", "__t_ce", "__t_role"]) {
    await page.focus(`#${id}`);
    const m = await pressAndMeasure(page, "j", { waitMs: 600 });
    cases[id] = { delta: m.delta, prevented: prevented(m), toasts: toastTexts(m), target: m.keydowns[0]?.target };
  }
  const inputValue = await page.evaluate(() => document.getElementById("__t_input").value);
  await page.evaluate(() => document.getElementById("__linetv_test_inputs").remove());
  const ok = Object.values(cases).every((c) => Math.abs(c.delta) < 3 && !c.prevented && c.toasts.length === 0) && inputValue === "j";
  return { status: ok ? "PASS" : "FAIL", evidence: { cases, inputValue } };
});

// ---- #8 選單 ----
await runTest(8, async () => {
  await page.waitForTimeout(2600);
  await ensurePlaying(page);
  await blurAll(page);
  const steps = [];
  const record = async (label, id) => {
    await resetLogs(page);
    if (id) await clickMenu(page, id);
    await page.waitForTimeout(200);
    const items = await menuItems(page);
    const store = await page.evaluate(() => Object.fromEntries(window.__gmShim.store));
    const { hideAttr, styleCount } = await adHideState(page);
    const toast = await currentToast(page);
    steps.push({ label, items, store, hideAttr, styleCount, toast });
    return steps.at(-1);
  };
  const ids = (await menuItems(page)).map((i) => i.id);
  const [AD, SKIP, SEC] = ids;
  const checks = [];
  const expect = (label, cond, detail) => checks.push({ label, ok: !!cond, detail });
  const names = (s) => s.items.map((i) => i.name);

  const s0 = await record("初始");
  expect("初始文字", JSON.stringify(names(s0)) === JSON.stringify(["✅ 隱藏暫停廣告", "✅ 快轉快捷鍵 J", "⏩ 快轉秒數：90 秒"]), names(s0));
  const s1 = await record("廣告 → 關", AD);
  expect("廣告關", names(s1)[0] === "⬜ 隱藏暫停廣告" && s1.toast === "已關閉隱藏暫停廣告" && s1.store.lineTvAdSkipEnabled === false && s1.hideAttr === false && s1.styleCount === 1, s1);
  const s2 = await record("廣告 → 開", AD);
  expect("廣告開", names(s2)[0] === "✅ 隱藏暫停廣告" && s2.toast === "已開啟隱藏暫停廣告" && s2.store.lineTvAdSkipEnabled === true && s2.hideAttr === true && s2.styleCount === 1, s2);
  const s3 = await record("快轉 → 關", SKIP);
  expect("快轉關", names(s3)[1] === "⬜ 快轉快捷鍵 J" && s3.toast === "已關閉快轉快捷鍵" && s3.store.lineTvVideoSkipEnabled === false, s3);
  await page.waitForTimeout(2600);
  const offPress = await pressAndMeasure(page, "j", { waitMs: 800 });
  expect("快轉關閉時按 j 不處理（立即生效）", Math.abs(offPress.delta) < 3 && !prevented(offPress) && toastTexts(offPress).length === 0, {
    delta: offPress.delta,
    toasts: toastTexts(offPress),
  });
  const s4 = await record("快轉 → 開", SKIP);
  expect("快轉開", names(s4)[1] === "✅ 快轉快捷鍵 J" && s4.toast === "已開啟快轉快捷鍵" && s4.store.lineTvVideoSkipEnabled === true, s4);
  const cycle = [];
  for (const expected of [120, 30, 60, 90]) {
    const s = await record(`秒數 → ${expected}`, SEC);
    cycle.push(s.store.lineTvSkipSeconds);
    expect(`秒數 ${expected}`, names(s)[2] === `⏩ 快轉秒數：${expected} 秒` && s.toast === `快轉秒數：${expected} 秒` && s.store.lineTvSkipSeconds === expected, s);
    if (expected === 30) {
      await page.waitForTimeout(2600);
      await ensurePlaying(page);
      const m = await pressAndMeasure(page, "j");
      expect("秒數 30 立即生效", near(m.delta, 30, 4) && toastTexts(m).includes("⏭️ 快轉 30 秒"), { delta: m.delta, toasts: toastTexts(m) });
    }
  }
  const menuLog = await page.evaluate(() => window.__gmShim.menuLog);
  const finalIds = (await menuItems(page)).map((i) => i.id);
  const distinct = [...new Set(menuLog.map((l) => l.id))];
  const firstThree = menuLog.slice(0, 3);
  const laterOk = menuLog.slice(3).every((l) => l.update === true && ids.includes(l.requestedId));
  expect("選單 id 不變（只有 3 個 id）", distinct.length === 3 && JSON.stringify(finalIds) === JSON.stringify(ids), { ids, finalIds, distinct, registrations: menuLog.length });
  expect("第一次註冊不帶 id，之後都用先前回傳的 id 更新", firstThree.every((l) => l.requestedId === null) && laterOk, { firstThree, laterOk });
  menuEvidence16 = { menuSizeAfterToggles: finalIds.length, registrations: menuLog.length, distinctIds: distinct, firstThree, laterAllUpdates: laterOk, adToggle: { off: { hideAttr: s1.hideAttr, styleCount: s1.styleCount }, on: { hideAttr: s2.hideAttr, styleCount: s2.styleCount } } };
  const ok = checks.every((c) => c.ok);
  return { status: ok ? "PASS" : "FAIL", evidence: { checks: ok ? checks.map((c) => ({ label: c.label, ok: c.ok })) : checks, secondsCycle: cycle, menuIds: ids } };
});

// ---- #11 全螢幕 ----
await runTest(11, async () => {
  await page.waitForTimeout(2600);
  await ensurePlaying(page);
  let method = "element.requestFullscreen()（page.evaluate）";
  let err = await page.evaluate(() => document.querySelector(".video-js").requestFullscreen().then(() => null, (e) => String(e)));
  if (err) {
    method = "點擊 .vjs-fullscreen-control";
    await page.hover(".video-js").catch(() => {});
    await page.locator(".vjs-fullscreen-control").first().click({ timeout: 5000 }).catch((e) => (err += ` | ${e}`));
  }
  await page.waitForTimeout(800);
  const fs = await page.evaluate(() => {
    const el = document.fullscreenElement;
    return el ? { tag: el.tagName, isVideoJs: el.classList.contains("video-js"), cls: el.className.toString().slice(0, 100) } : null;
  });
  if (!fs) return { status: "BLOCKED", evidence: { reason: "headless 無法進入全螢幕", method, err } };
  await blurAll(page);
  const m = await pressAndMeasure(page, "j", { waitMs: 400 });
  const shotPath = await shot(page, "11-fullscreen");
  const add = m.toasts.find((t) => t.type === "add");
  // 截圖可能耗時超過吐司壽命，所以再按一次，確定吐司存在時才退出全螢幕
  await page.keyboard.press("j");
  await page.waitForTimeout(200);
  const hostsBeforeExit = (await readLogs(page)).hosts;
  await resetLogs(page);
  await page.evaluate(() => document.exitFullscreen());
  await page.waitForTimeout(500);
  const afterExit = await readLogs(page);
  // 補充：<video> 本身全螢幕時靜默
  let videoFs = null;
  const vErr = await page.evaluate(() => document.querySelector("video#player_html5_api").requestFullscreen().then(() => null, (e) => String(e)));
  if (!vErr) {
    await page.waitForTimeout(800);
    await page.waitForTimeout(2000);
    const vm = await pressAndMeasure(page, "j", { waitMs: 500 });
    videoFs = { fullscreenTag: await page.evaluate(() => document.fullscreenElement?.tagName), delta: vm.delta, toasts: toastTexts(vm) };
    await page.evaluate(() => document.exitFullscreen());
    await page.waitForTimeout(500);
  } else videoFs = { error: vErr };
  const ok =
    fs.isVideoJs &&
    near(m.delta, 90, 4) &&
    add?.parentIsFullscreen === true &&
    add.position === "absolute" &&
    hostsBeforeExit === 1 &&
    afterExit.toasts.some((t) => t.type === "remove") &&
    afterExit.hosts === 0;
  return {
    status: ok ? "PASS" : "FAIL",
    evidence: { method, fullscreenElement: fs, delta: m.delta, toast: add, hostsBeforeExit, removedOnFullscreenChange: afterExit.toasts.some((t) => t.type === "remove"), hostsAfterExit: afterExit.hosts, videoElementFullscreen: videoFs, screenshot: shotPath },
  };
});

// ---- #3 暫停時按 j ＋ #7 暫停廣告 ----
let pausedOk = false;
await runTest(3, async () => {
  await page.waitForTimeout(2600);
  await ensurePlaying(page);
  await page.hover(".video-js").catch(() => {});
  await page.locator(".vjs-play-control").first().click({ timeout: 5000 }).catch(async () => {
    await page.evaluate(() => document.querySelector("video#player_html5_api").pause());
  });
  await page.waitForFunction(() => document.querySelector("video#player_html5_api")?.paused, null, { timeout: 5000 });
  pausedOk = true;
  await blurAll(page);
  const m = await pressAndMeasure(page, "j", { waitMs: 600 });
  const ok = m.before?.paused && Math.abs(m.delta) < 0.05 && !prevented(m) && toastTexts(m).includes("影片暫停中，未快轉");
  return { status: ok ? "PASS" : "FAIL", evidence: { before: m.before, delta: m.delta, keydowns: m.keydowns, toasts: toastTexts(m), screenshot: await shot(page, "03-paused") } };
});

await runTest(7, async () => {
  if (!pausedOk) return { status: "BLOCKED", evidence: { reason: "無法暫停影片" } };
  await page.waitForTimeout(2000);
  const adState = () =>
    page.evaluate(() => {
      const el = document.querySelector(".vjs-overlay-pause-ad-pc");
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        display: getComputedStyle(el).display,
        siteHidden: el.classList.contains("vjs-hidden"),
        w: Math.round(r.width),
        h: Math.round(r.height),
        hasGptSlot: !!el.querySelector("[id^='div-gpt-ad']"),
        hideAttr: document.documentElement.hasAttribute("data-linetv-enhancer-hide-pause-ad"),
        styleCount: [...document.querySelectorAll("style")].filter((s) => s.textContent.includes(".vjs-overlay-pause-ad")).length,
      };
    });
  const adMenuId = (await menuItems(page))[0].id;
  const hiddenOn = await adState();
  const shotOn = await shot(page, "07-paused-ad-hidden");
  await clickMenu(page, adMenuId);
  await page.waitForTimeout(800);
  const off = await adState();
  const shotOff = await shot(page, "07-paused-ad-site-default");
  // 關閉狀態下「下一次暫停」的站方行為
  await page.evaluate(() => document.querySelector("video#player_html5_api").play().catch(() => {}));
  await waitMainPlaying(page, 30000).catch(() => {});
  await page.waitForTimeout(2000);
  await page.evaluate(() => document.querySelector("video#player_html5_api").pause());
  await page.waitForTimeout(3000);
  const offNextPause = await adState();
  const shotOffNext = await shot(page, "07-paused-ad-site-default-next-pause");
  await clickMenu(page, adMenuId);
  await page.waitForTimeout(500);
  const onAgain = await adState();
  if (!hiddenOn) return { status: "BLOCKED", evidence: { reason: "頁面上找不到 .vjs-overlay-pause-ad-pc" } };
  // 新 SPEC §9 #7：關閉後樣式不再作用，容器顯示與否只由站方的 vjs-hidden 決定；廣告位尺寸不列入驗收
  const followsSite = (s) => (s.siteHidden ? s.display === "none" : s.display !== "none");
  const ok =
    hiddenOn.display === "none" && hiddenOn.hideAttr && hiddenOn.styleCount === 1 &&
    !off.hideAttr && off.styleCount === 1 && followsSite(off) &&
    !offNextPause.hideAttr && followsSite(offNextPause) &&
    onAgain.display === "none" && onAgain.hideAttr && onAgain.styleCount === 1;
  const note =
    `關閉後容器由站方 vjs-hidden 控制（display=${off.display}，siteHidden=${off.siteHidden}）。` +
    `廣告位尺寸不列入驗收（SPEC §3 已知限制）：關閉當下 ${off.w}×${off.h}、下一次暫停 ${offNextPause.w}×${offNextPause.h}；` +
    "對照 diagnostics.pauseAdBaseline（一開始就關閉隱藏）";
  return { status: ok ? "PASS" : "FAIL", evidence: { enabled: hiddenOn, disabled: off, disabledNextPause: offNextPause, reEnabled: onAgain, note, screenshots: [shotOn, shotOff, shotOffNext] } };
});

// ---- #14 片尾保護 ----
await runTest(14, async () => {
  await page.evaluate(() => {
    const x = document.querySelector("video#player_html5_api");
    x.playbackRate = 0.1; // 放慢播放，避免量測期間自然播到片尾
    x.play().catch(() => {});
  });
  const seekFromEnd = async (offset) => {
    await page.evaluate(
      (o) =>
        new Promise((resolve) => {
          const x = document.querySelector("video#player_html5_api");
          x.addEventListener("seeked", () => resolve(), { once: true });
          x.currentTime = x.duration - o;
          setTimeout(resolve, 10000);
        }),
      offset,
    );
    await page.waitForFunction(
      () => {
        const x = document.querySelector("video#player_html5_api");
        return !x.paused && !x.seeking && x.readyState >= 2;
      },
      null,
      { timeout: 20000, polling: 100 },
    );
  };
  await blurAll(page);
  const cases = {};
  // A：距片尾約 30 秒，設定 90 秒 → 跳到 duration-1，顯示實際秒數
  await seekFromEnd(30);
  let m = await pressAndMeasure(page, "j", { waitMs: 300 });
  let expectedN = Math.max(1, Math.round(m.before.dur - 1 - m.before.t));
  cases.A = {
    before: m.before, after: m.after, toasts: toastTexts(m), prevented: prevented(m), expectedText: `⏭️ 快轉 ${expectedN} 秒`,
    ok: prevented(m) && toastTexts(m).includes(`⏭️ 快轉 ${expectedN} 秒`) && near(m.after.t, m.after.dur - 1, 0.3) && expectedN < 90,
  };
  await page.waitForTimeout(2600);
  // B：距片尾約 1.3 秒 → 實際只跳約 0.3 秒，四捨五入為 0，最少顯示 1
  await seekFromEnd(1.3);
  m = await pressAndMeasure(page, "j", { waitMs: 300 });
  cases.B = {
    before: m.before, after: m.after, toasts: toastTexts(m), prevented: prevented(m), actualJump: Math.round((m.after.t - m.before.t) * 100) / 100,
    ok: prevented(m) && toastTexts(m).includes("⏭️ 快轉 1 秒") && near(m.after.t, m.after.dur - 1, 0.3),
  };
  await page.waitForTimeout(2600);
  // C：已在最後 1 秒內（緊接 B，currentTime ≥ duration-1）→ 不快轉
  m = await pressAndMeasure(page, "j", { waitMs: 300 });
  cases.C = {
    before: m.before, after: m.after, toasts: toastTexts(m), prevented: prevented(m),
    ok: m.before.t >= m.before.dur - 1 && !prevented(m) && toastTexts(m).includes("已接近片尾，未快轉") && Math.abs(m.after.t - m.before.t) < 0.2,
  };
  const shotPath = await shot(page, "14-end-guard");
  const rate = await page.evaluate(() => {
    const x = document.querySelector("video#player_html5_api");
    const r = x.playbackRate;
    x.pause();
    x.playbackRate = 1;
    return r;
  });
  const ok = Object.values(cases).every((c) => c.ok);
  return { status: ok ? "PASS" : "FAIL", evidence: { playbackRateDuringTest: rate, cases, screenshot: shotPath } };
});

mainErrors = { mainStart, pageErrorsMentioningScript: page.__pageErrors.filter((e) => /linetv-enhancer|toast|GM_/.test(e)), shimErrors: await page.evaluate(() => window.__gmShim.errors).catch((e) => [`無法讀取（${String(e).slice(0, 80)}）`]), singleToast };
await main.context.close();
} catch (error) {
  // 主流程中斷（例如 renderer crash）：尚未執行的主流程測試會在輸出時標為 BLOCKED
  mainFlowError = String(error?.stack || error).slice(0, 1500);
  console.log("主流程中斷：", mainFlowError.slice(0, 300));
  mainErrors = { ...mainErrors, mainFlowError };
  await main.context.close().catch(() => {});
}

// ================================================================= 獨立頁面（首頁）：#9、#10
await runTest(9, async () => {
  const cases = [
    { seed: { lineTvSkipSeconds: 500 }, field: "seconds", expected: 90 },
    { seed: { lineTvSkipSeconds: "abc" }, field: "seconds", expected: 90 },
    { seed: { lineTvSkipHotkey: " " }, field: "hotkey", expected: "j" },
    { seed: { lineTvSkipHotkey: "m" }, field: "hotkey", expected: "j" },
    { seed: { lineTvSkipHotkey: "K" }, field: "hotkey", expected: "k" },
  ];
  const out = [];
  for (const c of cases) {
    const { context, page: p } = await openPage(c.seed);
    await p.goto(`${ORIGIN}/`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await p.waitForFunction(() => window.__gmShim?.loaded === true, null, { timeout: 30000 });
    const items = await menuItems(p);
    const setLog = await p.evaluate(() => window.__gmShim.setLog);
    const stored = await p.evaluate(() => Object.fromEntries(window.__gmShim.store));
    const actual =
      c.field === "seconds"
        ? Number(items[2].name.match(/：(\d+) 秒/)?.[1])
        : items[1].name.match(/快轉快捷鍵 (\S+)$/)?.[1]?.toLowerCase();
    // 實際使用值以選單文字判讀（選單文字直接由腳本記憶體狀態產生）；同時確認正規化沒有寫回 GM
    out.push({ seed: c.seed, actual, expected: c.expected, menu: items.map((i) => i.name), setLog, storedUnchanged: JSON.stringify(stored) === JSON.stringify(c.seed), ok: actual === c.expected && setLog.length === 0 && JSON.stringify(stored) === JSON.stringify(c.seed) });
    await context.close();
  }
  return { status: out.every((o) => o.ok) ? "PASS" : "FAIL", evidence: { cases: out } };
});

await runTest(10, async () => {
  const { context, page: p } = await openPage({});
  await p.goto(`${ORIGIN}/`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await p.waitForFunction(() => window.__gmShim?.loaded === true, null, { timeout: 30000 });
  const listenerKeys = await p.evaluate(() => window.__gmShim.listenerKeys());
  const snap = async (label, key, value) => {
    await p.evaluate(([k, v]) => window.__gmShim.simulateChange(k, v, true), [key, value]);
    return p.evaluate((l) => ({
      label: l,
      menu: window.__gmShim.menuItems().map((i) => i.name),
      hideAttr: document.documentElement.hasAttribute("data-linetv-enhancer-hide-pause-ad"),
      styleCount: [...document.querySelectorAll("style")].filter((s) => s.textContent.includes(".vjs-overlay-pause-ad")).length,
      toastHosts: document.querySelectorAll("[data-linetv-enhancer-toast]").length,
    }), label);
  };
  await p.evaluate(() => { window.__toastLog.length = 0; });
  const steps = [
    await snap("秒數 → 60", "lineTvSkipSeconds", 60),
    await snap("快捷鍵 → k", "lineTvSkipHotkey", "k"),
    await snap("快轉 → false", "lineTvVideoSkipEnabled", false),
    await snap("廣告 → false", "lineTvAdSkipEnabled", false),
    await snap("廣告 → true", "lineTvAdSkipEnabled", true),
    await snap("秒數 → 999（不合法）", "lineTvSkipSeconds", 999),
  ];
  const toastLog = await p.evaluate(() => window.__toastLog.slice());
  await context.close();
  const m = steps.map((s) => s.menu);
  const ok =
    ["lineTvAdSkipEnabled", "lineTvVideoSkipEnabled", "lineTvSkipHotkey", "lineTvSkipSeconds"].every((k) => listenerKeys.includes(k)) &&
    m[0][2] === "⏩ 快轉秒數：60 秒" &&
    m[1][1] === "✅ 快轉快捷鍵 K" &&
    m[2][1] === "⬜ 快轉快捷鍵 K" &&
    m[3][0] === "⬜ 隱藏暫停廣告" && steps[3].hideAttr === false && steps[3].styleCount === 1 &&
    m[4][0] === "✅ 隱藏暫停廣告" && steps[4].hideAttr === true && steps[4].styleCount === 1 &&
    m[5][2] === "⏩ 快轉秒數：90 秒" &&
    toastLog.length === 0;
  return { status: ok ? "PASS" : "FAIL", evidence: { listenerKeys, steps, toastsShown: toastLog.length } };
});

// ---- #15 按鍵設定實際生效 ＋ 補充：暫停廣告基準線（一開始就關閉隱藏，供 #7 對照）----
let pauseAdBaseline;
{
  let ctx;
  await runTest(15, async () => {
    const { context, page: p } = await openPage({ lineTvAdSkipEnabled: false, lineTvSkipHotkey: "K" });
    ctx = { context, page: p };
    await p.goto(`${ORIGIN}${EPISODE}`, { waitUntil: "domcontentloaded", timeout: 60000 });
    const start = await startPlayback(p);
    await p.waitForTimeout(1000);
    await blurAll(p);
    const menu = (await menuItems(p)).map((i) => i.name);
    const j = await pressAndMeasure(p, "j", { waitMs: 1000 });
    const k = await pressAndMeasure(p, "k", { waitMs: 1000 });
    const ok =
      menu[1] === "✅ 快轉快捷鍵 K" &&
      Math.abs(j.delta) < 3 && !prevented(j) && toastTexts(j).length === 0 &&
      near(k.delta, 90, 4) && prevented(k) && toastTexts(k).includes("⏭️ 快轉 90 秒");
    return { status: ok ? "PASS" : "FAIL", evidence: { seed: { lineTvSkipHotkey: "K" }, start, menu, pressJ: { delta: j.delta, prevented: prevented(j), toasts: toastTexts(j) }, pressK: { delta: k.delta, prevented: prevented(k), toasts: toastTexts(k) } } };
  });
  try {
    if (!ctx) throw new Error("#15 context 未建立");
    const p = ctx.page;
    await ensurePlaying(p);
    await p.waitForTimeout(2000);
    await p.evaluate(() => document.querySelector("video#player_html5_api").pause());
    await p.waitForTimeout(3000);
    pauseAdBaseline = await p.evaluate(() => {
      const el = document.querySelector(".vjs-overlay-pause-ad-pc");
      const r = el?.getBoundingClientRect();
      return el && { display: getComputedStyle(el).display, siteHidden: el.classList.contains("vjs-hidden"), w: Math.round(r.width), h: Math.round(r.height), gptIframe: !!el.querySelector("iframe") };
    });
    pauseAdBaseline.screenshot = await shot(p, "07-baseline-ad-hiding-off");
  } catch (error) {
    pauseAdBaseline = { error: String(error).slice(0, 300) };
  }
  await ctx?.context.close();
}
console.log("pauseAdBaseline", JSON.stringify(pauseAdBaseline));

// ---- #16 保守 GM shim ----
await runTest(16, async () => {
  const { context, page: p } = await openPage({});
  await p.goto(`${ORIGIN}/`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await p.waitForFunction(() => window.__gmShim?.loaded === true, null, { timeout: 30000 });
  const initial = await p.evaluate(() => ({ menuLog: window.__gmShim.menuLog.slice(), styleLog: window.__gmShim.styleLog.length }));
  const ids = (await menuItems(p)).map((i) => i.id);
  const attrs = [];
  for (let i = 0; i < 3; i++) {
    await clickMenu(p, ids[0]);
    await p.waitForTimeout(50);
    attrs.push((await adHideState(p)).hideAttr);
  }
  for (let i = 0; i < 5; i++) await clickMenu(p, ids[2]);
  for (let i = 0; i < 2; i++) await clickMenu(p, ids[1]);
  await p.waitForTimeout(200); // 讓 listener 觸發的重繪也跑完
  const after = await p.evaluate(() => ({ items: window.__gmShim.menuItems(), registrations: window.__gmShim.menuLog.length, styleLog: window.__gmShim.styleLog.length }));
  // shim 自我檢查：第一次帶自訂 id 會被忽略
  const shimSelfTest = await p.evaluate(() => {
    const r = window.GM_registerMenuCommand("shim 自我檢查", () => {}, { id: "custom-id" });
    const s = window.GM_addStyle("/* shim */");
    return { returnedId: r, ignoredCustomId: r !== "custom-id" && typeof r === "number", addStyleReturned: String(s) };
  });
  await context.close();
  const ok =
    initial.menuLog.length === 3 && initial.menuLog.every((l) => l.requestedId === null) &&
    initial.styleLog === 1 && after.styleLog === 1 &&
    JSON.stringify(attrs) === JSON.stringify([false, true, false]) &&
    after.items.length === 3 && JSON.stringify(after.items.map((i) => i.id)) === JSON.stringify(ids) &&
    shimSelfTest.ignoredCustomId && shimSelfTest.addStyleReturned === "undefined" &&
    menuEvidence16?.menuSizeAfterToggles === 3 && menuEvidence16?.laterAllUpdates === true;
  return {
    status: ok ? "PASS" : "FAIL",
    evidence: { initialRegistrations: initial.menuLog, addStyleCalls: after.styleLog, hideAttrAfterAdClicks: attrs, menuAfterToggles: after.items, registrations: after.registrations, shimSelfTest, fromTest8: menuEvidence16 },
  };
});

await browser.close();

// ================================================================= 輸出
// 去除證據中的 URL query／hash（含劇集 URL 與第三方 URL）與本機絕對路徑
const sanitizeString = (value) =>
  value
    .replace(/https?:\/\/[^\s"'<>)]+/g, (url) => url.replace(/[?#].*$/, ""))
    .replace(/(^|[^\w.])\/(drama|vod|channel)\/[^\s"'?#]*\?[^\s"']*/g, (m) => m.replace(/\?.*$/, ""))
    .replace(/(?:file:\/\/)?\/(?:home|root|Users|tmp)\/[^\s"':)]+/g, "<local-path>");
const sanitize = (value) => {
  if (typeof value === "string") return sanitizeString(value);
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, sanitize(v)]));
  return value;
};
const tests = Object.keys(TEST_NAMES).map(
  (id) =>
    results.get(Number(id)) || {
      id: Number(id),
      name: TEST_NAMES[id],
      status: "BLOCKED",
      evidence: { reason: mainFlowError ? "主流程中斷，未執行（見 diagnostics.mainFlowError）" : "未執行" },
    },
);
const summary = tests.reduce((acc, t) => ((acc[t.status] = (acc[t.status] || 0) + 1), acc), {});
const report = {
  startedAt,
  finishedAt: new Date().toISOString(),
  environment: { episode: EPISODE, headless: HEADLESS, chromium: "CHROMIUM_PATH（本機路徑不記錄）", playwright: "PLAYWRIGHT_MODULE（本機路徑不記錄）", viewport: "1366x800", locale: "zh-TW", loadAvgAtStart: loadAtStart, loadAvgAtEnd: loadavg().map((n) => Math.round(n * 10) / 10) },
  injection: "GM shim（page.addInitScript，DOMContentLoaded 後執行 user.js，主世界；非 Tampermonkey sandbox）",
  summary,
  diagnostics: { ...mainErrors, pauseAdBaseline },
  tests,
};
writeFileSync(join(RESULTS_DIR, "latest.json"), `${JSON.stringify(sanitize(report), null, 2)}\n`);
console.log("summary", JSON.stringify(summary));
console.log("written linetv/test/results/latest.json");
