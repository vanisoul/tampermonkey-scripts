import nodeAssert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadUserscript, readUserscript, USERSCRIPT_PATH } from "./load-userscript.mjs";

// VM 物件來自不同 realm，深度比較前先複製成本 realm 的資料。
const assert = {
  ...nodeAssert,
  deepEqual(actual, expected) {
    nodeAssert.deepEqual(structuredClone(actual), structuredClone(expected));
  },
};

const api = loadUserscript();
const {
  SETTINGS_KEY,
  DEFAULT_SETTINGS,
  SPEEDS,
  MANUAL_INTENT_WINDOW_MS,
  normalizeSettings,
  nextSpeed,
  formatSpeed,
  parseWatchId,
  backoffDelay,
  classifyRateChange,
  menuLabels,
  speedToggleToast,
  speedStepToast,
  isSpeedIntentEvent,
  createEnhancer,
} = api;
const source = readUserscript();
const scriptPath = fileURLToPath(USERSCRIPT_PATH);

function metadata() {
  const block = /\/\/ ==UserScript==\n([\s\S]*?)\/\/ ==\/UserScript==/.exec(source)[1];
  return block
    .trim()
    .split("\n")
    .map((line) => /^\/\/ @(\S+)(?:\s+(.*))?$/.exec(line))
    .map((match) => [match[1], (match[2] ?? "").trim()]);
}

// 最小 GM／DOM 替身：只用來驗證設定儲存、選單與同步邏輯（不是 Tampermonkey 實機）。
function fakeRuntime(initialStore = {}) {
  const store = { ...initialStore };
  const reads = [];
  const writes = [];
  const menus = new Map();
  const registrations = [];
  const listeners = [];
  const toasts = [];
  let sequence = 0;
  const gm = {
    getValue(key) {
      reads.push(key);
      return store[key] === undefined ? undefined : structuredClone(store[key]);
    },
    setValue(key, value) {
      writes.push(key);
      const old = store[key];
      store[key] = structuredClone(value);
      for (const [name, callback] of listeners) if (name === key) callback(key, old, structuredClone(value), false);
    },
    registerMenu(label, callback) {
      sequence += 1;
      menus.set(sequence, { label, callback });
      registrations.push(label);
      return sequence;
    },
    unregisterMenu(id) {
      menus.delete(id);
    },
    addValueChangeListener(key, callback) {
      listeners.push([key, callback]);
    },
  };
  const noop = () => {};
  const document = {
    body: {},
    hidden: false,
    addEventListener: noop,
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const window = {
    location: { pathname: "/browse" },
    MutationObserver: class {
      observe() {}
    },
    addEventListener: noop,
  };
  const enhancer = createEnhancer({
    window,
    document,
    page: {},
    gm,
    toast: (message) => toasts.push(message),
    setTimeout: () => 0,
    clearTimeout: noop,
    requestAnimationFrame: () => 0,
    warn: noop,
  });
  enhancer.start();
  return {
    store,
    reads,
    writes,
    registrations,
    toasts,
    labels: () => [...menus.values()].map((item) => item.label),
    click: (index) => [...menus.values()][index].callback(),
    remote(value) {
      const old = store[SETTINGS_KEY];
      store[SETTINGS_KEY] = structuredClone(value);
      for (const [name, callback] of listeners) if (name === SETTINGS_KEY) callback(SETTINGS_KEY, old, value, true);
    },
  };
}

test("A1 node --check 通過且沒有 import/export/require、React、MUI", () => {
  execFileSync(process.execPath, ["--check", scriptPath]);
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.doesNotMatch(source, /^\s*export\s/m);
  assert.doesNotMatch(source, /\brequire\s*\(/);
  assert.doesNotMatch(source, /\bimport\s*\(/);
  assert.doesNotMatch(source, /React|@mui|MUI|jsx/i);
  assert.doesNotMatch(source, /setInterval/);
  assert.doesNotMatch(source, /console\.(log|info|debug)/);
  assert.doesNotMatch(source, /currentTime|fastSeek|\.seek\(/);
});

test("A2 Metadata 與 SPEC §2 完全一致，@grant 恰為 7 項", () => {
  assert.deepEqual(metadata(), [
    ["name", "Netflix 增強器"],
    ["namespace", "https://github.com/vanisoul/tampermonkey-typescript"],
    ["version", "2.1.0"],
    ["description", "Netflix 播放頁自動跳過簡介、前情提要與預告，自動下一集，預設播放速度"],
    ["author", "Vanisoul"],
    ["match", "https://www.netflix.com/*"],
    ["noframes", ""],
    ["run-at", "document-end"],
    ["grant", "GM_getValue"],
    ["grant", "GM_setValue"],
    ["grant", "GM_registerMenuCommand"],
      ["grant", "GM_openInTab"],
    ["grant", "GM_unregisterMenuCommand"],
    ["grant", "GM_addValueChangeListener"],
    ["grant", "unsafeWindow"],
  ]);
  assert.equal(metadata().filter(([key]) => key === "grant").length, 7);
  assert.equal(
    metadata().some(([key]) => key === "namespace"),
    true,
  );
});

test("A3 normalizeSettings：非物件、缺欄位、錯誤型別與非段位速度回到預設", () => {
  const defaults = { skipEnabled: true, autoNextEnabled: true, speedEnabled: true, defaultSpeed: 1 };
  assert.deepEqual(DEFAULT_SETTINGS, defaults);
  for (const value of [undefined, null, 1, "x", true, [], [1, 2]]) assert.deepEqual(normalizeSettings(value), defaults);
  assert.deepEqual(normalizeSettings({ skipEnabled: false }), { ...defaults, skipEnabled: false });
  assert.deepEqual(
    normalizeSettings({ skipEnabled: "false", autoNextEnabled: 0, speedEnabled: null, defaultSpeed: 1.5 }),
    { ...defaults, defaultSpeed: 1.5 },
  );
  for (const bad of [1.1, 6, "2", Number.NaN, Number.POSITIVE_INFINITY, 0, -1, null]) {
    assert.equal(normalizeSettings({ defaultSpeed: bad }).defaultSpeed, 1, String(bad));
  }
  assert.equal(normalizeSettings({ defaultSpeed: 1.2505 }).defaultSpeed, 1.25);
  assert.deepEqual(
    normalizeSettings({ skipEnabled: false, autoNextEnabled: false, speedEnabled: false, defaultSpeed: 5, extra: 1 }),
    { skipEnabled: false, autoNextEnabled: false, speedEnabled: false, defaultSpeed: 5 },
  );
});

test("A4 nextSpeed 依 11 段循環，5 → 0.5，不在清單 → 1", () => {
  assert.deepEqual(SPEEDS, [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]);
  const seen = [];
  let speed = 0.5;
  for (let index = 0; index < 11; index += 1) {
    seen.push(speed);
    speed = nextSpeed(speed);
  }
  assert.deepEqual(seen, SPEEDS);
  assert.equal(speed, 0.5);
  assert.equal(nextSpeed(5), 0.5);
  for (const bad of [1.1, 6, "2", undefined]) assert.equal(nextSpeed(bad), 1);
  assert.equal(formatSpeed(1.5), "1.5x");
  assert.equal(formatSpeed(1), "1x");
});

test("A5 只讀寫 netflix-enhancer:v2:settings，從不讀取舊 key", () => {
  const runtime = fakeRuntime({ "netflix-enhancer-settings": { defaultSpeed: 2, skipEnabled: false } });
  assert.equal(SETTINGS_KEY, "netflix-enhancer:v2:settings");
  assert.deepEqual(runtime.labels(), [...menuLabels(DEFAULT_SETTINGS), "贊助"]);
  for (let index = 0; index < 4; index += 1) runtime.click(index);
  assert.ok(runtime.reads.length > 0 && runtime.writes.length === 4);
  assert.deepEqual([...new Set([...runtime.reads, ...runtime.writes])], [SETTINGS_KEY]);
  assert.deepEqual(runtime.store["netflix-enhancer-settings"], { defaultSpeed: 2, skipEnabled: false });
  assert.deepEqual(runtime.store[SETTINGS_KEY], {
    skipEnabled: false,
    autoNextEnabled: false,
    speedEnabled: false,
    defaultSpeed: 1.25,
  });
});

test("A12（計算）退避延遲與改回分類", () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((n) => backoffDelay(n)),
    [200, 400, 800, 1600, 3200],
  );
  const mark = { rates: [2, 3], until: 1250 };
  assert.equal(classifyRateChange({ rate: 2, mark, now: 1000, lastIntentAt: null }), "script");
  assert.equal(classifyRateChange({ rate: 3.005, mark, now: 1250, lastIntentAt: null }), "script");
  assert.equal(classifyRateChange({ rate: 2, mark, now: 1251, lastIntentAt: null }), "revert");
  assert.equal(classifyRateChange({ rate: 1, mark, now: 1000, lastIntentAt: null }), "revert");
  assert.equal(
    classifyRateChange({ rate: 1, mark, now: 3000, lastIntentAt: 3000 - MANUAL_INTENT_WINDOW_MS }),
    "manual",
  );
  assert.equal(
    classifyRateChange({ rate: 1, mark, now: 3001, lastIntentAt: 3000 - MANUAL_INTENT_WINDOW_MS }),
    "revert",
  );
  assert.equal(classifyRateChange({ rate: 3, mark, now: 1000, lastIntentAt: 1000 }), "script");
});

test("A20 選單 5 項文字與順序；設定變更才重建，未變更不重建", () => {
  assert.deepEqual(menuLabels(DEFAULT_SETTINGS), [
    "跳過簡介／前情提要／預告：開",
    "自動下一集：開",
    "播放速度控制：開",
    "播放速度：1x",
  ]);
  assert.deepEqual(menuLabels({ skipEnabled: false, autoNextEnabled: false, speedEnabled: false, defaultSpeed: 1.5 }), [
    "跳過簡介／前情提要／預告：關",
    "自動下一集：關",
    "播放速度控制：關",
    "播放速度：1.5x",
  ]);
  assert.equal(speedToggleToast(true, true), "播放速度控制：開");
  assert.equal(speedToggleToast(false, true), "播放速度控制：關（已恢復 1x）");
  assert.equal(speedToggleToast(false, false), "播放速度控制：關");
  assert.equal(speedStepToast({ speedEnabled: true, defaultSpeed: 1.75 }), "預設播放速度：1.75x");
  assert.equal(speedStepToast({ speedEnabled: false, defaultSpeed: 1.75 }), "預設播放速度：1.75x（速度控制關閉中）");

  const runtime = fakeRuntime();
  assert.equal(runtime.registrations.length, 5);
  runtime.click(0);
  assert.deepEqual(runtime.registrations.slice(5), [
    "跳過簡介／前情提要／預告：關",
    "自動下一集：開",
    "播放速度控制：開",
    "播放速度：1x",
    "贊助",
  ]);
  assert.deepEqual(runtime.toasts, ["跳過簡介／前情提要／預告：關"]);
  runtime.click(3);
  assert.deepEqual(runtime.labels(), [
    "跳過簡介／前情提要／預告：關",
    "自動下一集：開",
    "播放速度控制：開",
    "播放速度：1.25x",
    "贊助",
  ]);
  assert.equal(runtime.toasts.at(-1), "預設播放速度：1.25x");
  const count = runtime.registrations.length;
  runtime.remote(runtime.store[SETTINGS_KEY]);
  assert.equal(runtime.registrations.length, count, "內容相同的遠端寫入不重建");
});

test("A21 其他分頁寫入：同步設定與選單、不顯示吐司；交錯修改不同欄位不互相覆蓋", () => {
  const runtime = fakeRuntime();
  runtime.remote({ ...DEFAULT_SETTINGS, autoNextEnabled: false });
  assert.equal(runtime.labels()[1], "自動下一集：關");
  assert.deepEqual(runtime.toasts, []);
  // 其他分頁剛寫入 defaultSpeed，但本分頁尚未收到通知；本分頁切換跳過時不得覆蓋。
  runtime.store[SETTINGS_KEY] = { ...runtime.store[SETTINGS_KEY], defaultSpeed: 3 };
  runtime.click(0);
  assert.deepEqual(runtime.store[SETTINGS_KEY], {
    skipEnabled: false,
    autoNextEnabled: false,
    speedEnabled: true,
    defaultSpeed: 3,
  });
  runtime.remote({ ...runtime.store[SETTINGS_KEY], skipEnabled: true, speedEnabled: false });
  assert.deepEqual(runtime.labels(), [
    "跳過簡介／前情提要／預告：開",
    "自動下一集：關",
    "播放速度控制：關",
    "播放速度：3x",
    "贊助",
  ]);
  assert.deepEqual(runtime.toasts, ["跳過簡介／前情提要／預告：關"]);
  runtime.remote("壞資料");
  assert.deepEqual(runtime.labels(), [...menuLabels(DEFAULT_SETTINGS), "贊助"]);
});

test("isSpeedIntentEvent：只接受原生速度選項的 trusted pointer/click/Enter/Space", () => {
  const item = { getAttribute: (name) => (name === "data-uia" ? "playback-speed-item" : null) };
  const active = { getAttribute: (name) => (name === "data-uia" ? "playback-speed-item-active" : null) };
  const container = { getAttribute: (name) => (name === "data-uia" ? "playback-speed" : null) };
  const event = (type, path, extra = {}) => ({ type, isTrusted: true, composedPath: () => path, ...extra });
  assert.equal(isSpeedIntentEvent(event("click", [item, container])), true);
  assert.equal(isSpeedIntentEvent(event("pointerdown", [active])), true);
  assert.equal(isSpeedIntentEvent(event("click", [container])), false);
  assert.equal(isSpeedIntentEvent(event("click", [item], { isTrusted: false })), false);
  assert.equal(isSpeedIntentEvent(event("keydown", [item], { key: "Enter" })), true);
  assert.equal(isSpeedIntentEvent(event("keydown", [item], { key: " " })), true);
  assert.equal(isSpeedIntentEvent(event("keydown", [item], { key: "a" })), false);
});

test("parseWatchId 只接受 /watch/<數字>", () => {
  assert.equal(parseWatchId("/watch/80077209"), "80077209");
  assert.equal(parseWatchId("/watch/1?trackId=2"), "1");
  assert.equal(parseWatchId("/browse"), null);
  assert.equal(parseWatchId("/title/80057281"), null);
  assert.equal(parseWatchId("/tw/watch/1"), null);
});

// 只檢查 Netflix 相關 commit 沒有修改共用 composable／lib。其他站點合併進 main 後可能合法地修改這些檔案，
// 所以不比對整體 diff，而是確認每個動到共用檔的 commit 都沒有同時動到 Netflix 檔案。
test("A23(c) Netflix 相關 commit 沒有修改共用 composable 與 lib", () => {
  const git = (...args) =>
    execFileSync("git", args, { cwd: fileURLToPath(new URL("../../", import.meta.url)), encoding: "utf8" });
  const commits = git(
    "log",
    "--format=%H",
    "4653af49eea3ae26c8c6f17394f3f175fb606ff7..HEAD",
    "--",
    "src/composable",
    "src/lib",
  )
    .split("\n")
    .filter(Boolean);
  for (const sha of commits) {
    const files = git("show", "--name-only", "--format=", sha).split("\n").filter(Boolean);
    const touchesNetflix = files.some((f) => f.startsWith("netflix/") || f.startsWith("tests/netflix-native/"));
    assert.equal(touchesNetflix, false, `commit ${sha} 同時修改共用檔與 Netflix 檔案`);
  }
});
