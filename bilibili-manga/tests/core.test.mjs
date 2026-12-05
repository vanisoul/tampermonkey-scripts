import assert from "node:assert/strict";
import { test } from "node:test";
import { loadUserscript, readUserscript, transformUserscript } from "./load-userscript.mjs";

const plain = (value) => JSON.parse(JSON.stringify(value));
const api = loadUserscript();
const { normalizeSettings, extendedTimeout, redactUrl, menuItems, patchXhr, bootstrap, SETTINGS_KEY, DEFAULT_SETTINGS } = api;

// 假的頁面 XHR：記錄 send 當下的 timeout。
function fakePage() {
  class FakeXHR {
    timeout = 0;
    open(method, url) { this.url = url; }
    send() { this.sentTimeout = this.timeout; FakeXHR.sends++; }
  }
  FakeXHR.sends = 0;
  return { XMLHttpRequest: FakeXHR };
}
function fakeGm(initial) {
  const store = new Map(initial === undefined ? [] : [[SETTINGS_KEY, initial]]);
  const menus = new Map();
  let seq = 0;
  return {
    store, menus,
    labels: () => [...menus.values()].map((m) => m.label),
    click: (prefix) => [...menus.values()].find((m) => m.label.startsWith(prefix)).callback(),
    gm: {
      getValue: (key) => store.get(key),
      setValue: (key, value) => store.set(key, plain(value)),
      registerMenu: (label, callback) => { const id = ++seq; menus.set(id, { label, callback }); return id; },
      unregisterMenu: (id) => menus.delete(id),
    },
  };
}
function sendWith(page, timeout, url = "https://manga.bilibili.com/twirp/comic.v1.Comic/GetImageIndex?device=pc") {
  const xhr = new page.XMLHttpRequest();
  xhr.open("POST", url);
  xhr.timeout = timeout;
  xhr.send();
  return xhr.sentTimeout;
}
function setup(initial) {
  const page = fakePage();
  const gm = fakeGm(initial);
  const logs = [];
  const toasts = [];
  const instance = bootstrap({ pageWindow: page, gm: gm.gm, notify: (m) => toasts.push(m), log: (...a) => logs.push(a.join(" ")) });
  return { page, ...gm, logs, toasts, instance };
}

test("metadata：版本、作者、match、run-at、sandbox 與 grant 只列實際用到的", () => {
  const source = readUserscript();
  const meta = source.slice(0, source.indexOf("// ==/UserScript=="));
  assert.match(meta, /@version\s+2\.1\.0\n/);
  assert.match(meta, /@author\s+Vanisoul\n/);
  assert.match(meta, /@namespace\s+https:\/\/github\.com\/vanisoul\//);
  assert.match(meta, /@match\s+https:\/\/manga\.bilibili\.com\/\*\n/);
  assert.match(meta, /@run-at\s+document-start\n/);
  assert.match(meta, /@sandbox\s+raw\n/);
  const grants = [...meta.matchAll(/@grant\s+(\S+)/g)].map((m) => m[1]).sort();
  assert.deepEqual(grants, ["GM_getValue", "GM_openInTab", "GM_registerMenuCommand", "GM_setValue", "GM_unregisterMenuCommand", "unsafeWindow"]);
  for (const name of grants) assert.ok(source.slice(meta.length).includes(name), `${name} 應在程式中使用`);
  assert.doesNotMatch(source, /BILI_MANGA_TEST_EXPORTS/, "正式檔不得包含測試匯出");
});

test("測試轉換器要求唯一標記與 bootstrap", () => {
  assert.throws(() => transformUserscript("bootstrap();"), /測試標記/);
  assert.throws(() => transformUserscript("/* TEST_EXPORTS */\n"), /bootstrap/);
});

test("延長條件邊界：目標 60 秒", () => {
  const s = { enabled: true, targetMs: 60_000, debug: false };
  const cases = [[0, null], [5000, 60_000], [15_000, 60_000], [59_999, 60_000], [60_000, null], [120_000, null],
    [-1, null], [Number.NaN, null], [Infinity, null], ["5000", null], [undefined, null]];
  for (const [input, expected] of cases) assert.equal(extendedTimeout(input, s), expected, `timeout=${input}`);
});

test("延長條件：目標改成 30 秒或 120 秒", () => {
  const s30 = { enabled: true, targetMs: 30_000, debug: false };
  assert.equal(extendedTimeout(5000, s30), 30_000);
  assert.equal(extendedTimeout(15_000, s30), 30_000);
  assert.equal(extendedTimeout(29_999, s30), 30_000);
  assert.equal(extendedTimeout(30_000, s30), null);
  assert.equal(extendedTimeout(59_999, s30), null);
  const s120 = { enabled: true, targetMs: 120_000, debug: false };
  for (const t of [5000, 15_000, 59_999, 60_000, 119_999]) assert.equal(extendedTimeout(t, s120), 120_000);
  assert.equal(extendedTimeout(120_000, s120), null);
  assert.equal(extendedTimeout(0, s120), null);
});

test("停用時一律不改", () => {
  const off = { enabled: false, targetMs: 60_000, debug: false };
  for (const t of [0, 2000, 5000, 15_000, 59_999]) assert.equal(extendedTimeout(t, off), null);
});

test("設定正規化：壞值回預設，合法值保留", () => {
  assert.deepEqual(plain(DEFAULT_SETTINGS), { enabled: true, targetMs: 60_000, debug: false });
  for (const bad of [undefined, null, 42, "x", [], { enabled: "yes", targetMs: 45_000, debug: 1 },
    { targetMs: "60000" }, { targetMs: Number.NaN }, { targetMs: 0 }]) {
    assert.deepEqual(plain(normalizeSettings(bad)), plain(DEFAULT_SETTINGS), JSON.stringify(bad));
  }
  assert.deepEqual(plain(normalizeSettings({ enabled: false, targetMs: 120_000, debug: true, extra: 1 })),
    { enabled: false, targetMs: 120_000, debug: true });
  assert.deepEqual(plain(normalizeSettings({ targetMs: 30_000 })), { enabled: true, targetMs: 30_000, debug: false });
  assert.match(SETTINGS_KEY, /:v\d+:/, "設定 key 帶版本");
});

test("網址遮蔽：只留 origin 與 path，隱藏 query 與 hash", () => {
  assert.equal(redactUrl("https://manga.hdslb.com/bfs/manga/abc.jpg@1100w.avif?token=SECRET&ts=1#frag"),
    "https://manga.hdslb.com/bfs/manga/abc.jpg@1100w.avif?<redacted>");
  assert.equal(redactUrl("/twirp/comic.v1.Comic/ImageToken?device=pc&platform=web"),
    "https://manga.bilibili.com/twirp/comic.v1.Comic/ImageToken?<redacted>");
  assert.equal(redactUrl("https://api.bilibili.com/x/kv-frontend/namespace/data"), "https://api.bilibili.com/x/kv-frontend/namespace/data");
  assert.equal(redactUrl(undefined, "not a base"), "<invalid-url>");
  assert.doesNotMatch(redactUrl("https://a.example/p?token=SECRET"), /SECRET/);
});

test("patchXhr：依目前設定延長，0 與已足夠的值不動", () => {
  const page = fakePage();
  let settings = { enabled: true, targetMs: 60_000, debug: false };
  assert.equal(patchXhr(page, { getSettings: () => settings, log: () => {} }), true);
  assert.deepEqual([0, 2000, 5000, 15_000, 59_999, 60_000, 120_000].map((t) => sendWith(page, t)),
    [0, 60_000, 60_000, 60_000, 60_000, 60_000, 120_000]);
  settings = { ...settings, targetMs: 30_000 };
  assert.deepEqual([5000, 15_000, 59_999].map((t) => sendWith(page, t)), [30_000, 30_000, 59_999]);
  settings = { ...settings, enabled: false };
  assert.equal(sendWith(page, 5000), 5000);
});

test("patchXhr：讀設定失敗時仍照原樣送出", () => {
  const page = fakePage();
  patchXhr(page, { getSettings: () => { throw new Error("boom"); }, log: () => {} });
  assert.equal(sendWith(page, 5000), 5000);
  assert.equal(page.XMLHttpRequest.sends, 1);
});

test("重複安裝只 patch 一次，也只註冊一組選單", () => {
  const page = fakePage();
  const originalSend = page.XMLHttpRequest.prototype.send;
  const gm = fakeGm();
  const first = bootstrap({ pageWindow: page, gm: gm.gm, notify: () => {}, log: () => {} });
  const patchedSend = page.XMLHttpRequest.prototype.send;
  assert.notEqual(patchedSend, originalSend);
  assert.equal(first.patched, true);
  assert.equal(bootstrap({ pageWindow: page, gm: gm.gm, notify: () => {}, log: () => {} }), null);
  assert.equal(patchXhr(page, { getSettings: () => DEFAULT_SETTINGS, log: () => {} }), false);
  assert.equal(page.XMLHttpRequest.prototype.send, patchedSend);
  assert.equal(gm.menus.size, 4);
  sendWith(page, 5000);
  assert.equal(page.XMLHttpRequest.sends, 1, "原始 send 只被呼叫一次");
});

test("選單：標題顯示狀態，切換後儲存、重新註冊、顯示吐司並立即生效", () => {
  const env = setup();
  assert.deepEqual(env.labels(), [
    "逾時延長：開啟（點選切換）",
    "目標逾時：60 秒（點選切換 30／60／120 秒）",
    "除錯紀錄：關閉（點選切換）",
    "贊助",
  ]);
  const oldIds = [...env.menus.keys()];
  env.click("目標逾時");
  assert.ok(oldIds.every((id) => !env.menus.has(id)), "舊選單已解除註冊");
  assert.equal(env.menus.size, 4);
  assert.match(env.labels()[1], /^目標逾時：120 秒/);
  assert.deepEqual(env.store.get(SETTINGS_KEY), { enabled: true, targetMs: 120_000, debug: false });
  assert.deepEqual(env.toasts, ["目標逾時已改為 120 秒"]);
  assert.equal(sendWith(env.page, 60_000), 120_000, "不需重新整理即生效");
  env.click("目標逾時");
  assert.match(env.labels()[1], /^目標逾時：30 秒/);
  env.click("目標逾時");
  assert.match(env.labels()[1], /^目標逾時：60 秒/);

  env.click("逾時延長");
  assert.equal(env.labels()[0], "逾時延長：關閉（點選切換）");
  assert.equal(env.toasts.at(-1), "逾時延長已關閉");
  assert.equal(sendWith(env.page, 5000), 5000);
  env.click("逾時延長");
  assert.equal(env.toasts.at(-1), "逾時延長已開啟");
  assert.equal(sendWith(env.page, 5000), 60_000);
});

test("選單 menuItems 純函式不改動輸入", () => {
  const s = { enabled: true, targetMs: 60_000, debug: false };
  const result = menuItems(s)[0].apply(s);
  assert.equal(s.enabled, true);
  assert.equal(result.settings.enabled, false);
});

test("啟動時讀取已儲存設定，壞值回預設", () => {
  assert.equal(sendWith(setup({ enabled: true, targetMs: 30_000, debug: false }).page, 5000), 30_000);
  assert.equal(sendWith(setup({ enabled: false }).page, 5000), 5000);
  const broken = setup("garbage");
  assert.equal(sendWith(broken.page, 5000), 60_000);
  assert.equal(broken.labels()[0], "逾時延長：開啟（點選切換）");
});

test("除錯紀錄：預設不輸出；開啟後輸出原值、新值與遮蔽網址；關閉後停止", () => {
  const env = setup();
  sendWith(env.page, 5000);
  assert.deepEqual(env.logs, []);
  env.click("除錯紀錄");
  assert.equal(env.toasts.at(-1), "除錯紀錄已開啟");
  sendWith(env.page, 15_000, "https://manga.hdslb.com/bfs/manga/x.jpg@1100w.avif?token=SECRET");
  sendWith(env.page, 0);
  sendWith(env.page, 60_000);
  assert.deepEqual(env.logs, ["[BiliManga] timeout 15000 → 60000 https://manga.hdslb.com/bfs/manga/x.jpg@1100w.avif?<redacted>"]);
  env.click("除錯紀錄");
  sendWith(env.page, 5000);
  assert.equal(env.logs.length, 1);
});

test("多分頁：選單先重讀儲存值，不用過期設定覆蓋另一分頁的變更", () => {
  const a = setup();
  // B 分頁：共用同一個 GM 儲存空間，但有自己的頁面與選單。
  const bMenus = fakeGm();
  bMenus.store = a.store;
  const bPage = fakePage();
  const bToasts = [];
  bootstrap({
    pageWindow: bPage, notify: (m) => bToasts.push(m), log: () => {},
    gm: { ...bMenus.gm, getValue: (key) => a.store.get(key), setValue: (key, value) => a.store.set(key, plain(value)) },
  });
  a.click("目標逾時"); // A 存成 120 秒
  assert.equal(sendWith(bPage, 60_000), 60_000, "B 的 send hook 仍讀自己記憶體中的設定");
  bMenus.click("除錯紀錄"); // B 切換除錯紀錄前先重讀
  assert.deepEqual(a.store.get(SETTINGS_KEY), { enabled: true, targetMs: 120_000, debug: true }, "A 的目標值沒有被蓋掉");
  assert.deepEqual(bMenus.labels(), [
    "逾時延長：開啟（點選切換）",
    "目標逾時：120 秒（點選切換 30／60／120 秒）",
    "除錯紀錄：開啟（點選切換）",
    "贊助",
  ]);
  assert.equal(sendWith(bPage, 60_000), 120_000, "B 重讀後立即生效");
  assert.deepEqual(bToasts, ["除錯紀錄已開啟"]);
  // B 以過期標題（120 秒）切換目標時，以儲存值為準往下一個。
  a.store.set(SETTINGS_KEY, { enabled: true, targetMs: 30_000, debug: true });
  bMenus.click("目標逾時");
  assert.equal(a.store.get(SETTINGS_KEY).targetMs, 60_000);
  assert.equal(bToasts.at(-1), "目標逾時已改為 60 秒");
});

test("GM 儲存失敗時仍套用本頁設定", () => {
  const env = setup();
  env.store.set = () => { throw new Error("quota"); };
  env.click("逾時延長");
  assert.equal(sendWith(env.page, 5000), 5000);
  assert.equal(env.toasts.at(-1), "逾時延長已關閉");
  assert.equal(env.labels()[0], "逾時延長：關閉（點選切換）");
  // 儲存一直失敗（沒有儲存值）時，下一次點選仍以記憶體中的設定為準，可以來回切換。
  env.click("逾時延長");
  assert.equal(sendWith(env.page, 5000), 60_000);
  assert.equal(env.toasts.at(-1), "逾時延長已開啟");
  assert.equal(env.labels()[0], "逾時延長：開啟（點選切換）");
  env.click("目標逾時");
  env.click("目標逾時");
  assert.match(env.labels()[1], /^目標逾時：30 秒/);
  assert.equal(sendWith(env.page, 15_000), 30_000);
});
