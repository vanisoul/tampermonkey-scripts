// 純函式測試：node --test iqiyi/tests/
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { TEST_MARKER, loadUserscript, readUserscript } from "./load-userscript.mjs";

const api = loadUserscript();
const plain = (value) => JSON.parse(JSON.stringify(value));

describe("Metadata 與正式腳本", () => {
  const source = readUserscript();
  const meta = source.slice(source.indexOf("// ==UserScript=="), source.indexOf("// ==/UserScript==") + 18);
  const lines = meta
    .split("\n")
    .map((line) => line.match(/^\/\/ @(\S+)\s*(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].trim()]);

  test("與 SPEC §2 完全一致", () => {
    assert.deepEqual(lines, [
      ["name", "愛奇藝快轉"],
      ["namespace", "https://github.com/vanisoul/tampermonkey-typescript"],
      ["version", "2.1.0"],
      ["description", "愛奇藝播放頁：快捷鍵快轉（預設 J 鍵 90 秒），設定走油猴選單"],
      ["author", "Vanisoul"],
      ["license", "MIT"],
      ["match", "https://www.iq.com/*"],
      ["noframes", ""],
      ["run-at", "document-idle"],
      ["grant", "GM_getValue"],
      ["grant", "GM_setValue"],
      ["grant", "GM_registerMenuCommand"],
      ["grant", "GM_openInTab"],
      ["grant", "GM_unregisterMenuCommand"],
      ["grant", "GM_addValueChangeListener"],
    ]);
  });

  test("無 import/export、測試標記唯一、不暴露測試全域", () => {
    assert.doesNotMatch(source, /^\s*(import|export)\s/m);
    assert.equal(source.split(TEST_MARKER).length, 2);
    assert.doesNotMatch(source, /IQIYI_SKIP_TEST_EXPORTS/);
  });
});

describe("normalizeSettings", () => {
  const { normalizeSettings, DEFAULT_SETTINGS } = api;

  test("預設值", () => {
    assert.deepEqual(plain(DEFAULT_SETTINGS), { skipKey: "j", skipSeconds: 90 });
    for (const raw of [undefined, null, "x", 42, [], { other: 1 }]) {
      assert.deepEqual(plain(normalizeSettings(raw)), { skipKey: "j", skipSeconds: 90 });
    }
  });

  test("合法值保留，快轉鍵存小寫", () => {
    assert.deepEqual(plain(normalizeSettings({ skipKey: "K", skipSeconds: 30 })), { skipKey: "k", skipSeconds: 30 });
    assert.deepEqual(plain(normalizeSettings({ skipKey: "7", skipSeconds: 1 })), { skipKey: "7", skipSeconds: 1 });
    assert.deepEqual(plain(normalizeSettings({ skipKey: "z", skipSeconds: 600 })), { skipKey: "z", skipSeconds: 600 });
  });

  test("逐欄驗證：不合法欄位改用預設，另一欄保留", () => {
    for (const skipKey of ["m", "M", " ", "", "jj", "ArrowRight", "Escape", "é", "-", 1, null]) {
      assert.deepEqual(plain(normalizeSettings({ skipKey, skipSeconds: 45 })), { skipKey: "j", skipSeconds: 45 });
    }
    for (const skipSeconds of [0, 601, -5, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "90", null]) {
      assert.deepEqual(plain(normalizeSettings({ skipKey: "l", skipSeconds })), { skipKey: "l", skipSeconds: 90 });
    }
  });

  test("不讀舊版設定欄位", () => {
    assert.deepEqual(plain(normalizeSettings({ iqiyiSkipKey: "k", iqiyiOPTime: 30 })), {
      skipKey: "j",
      skipSeconds: 90,
    });
  });
});

describe("parseSettingsForm（設定視窗輸入）", () => {
  const { parseSettingsForm } = api;

  test("合法輸入", () => {
    assert.deepEqual(plain(parseSettingsForm({ skipKey: " L ", skipSeconds: "120" })), {
      settings: { skipKey: "l", skipSeconds: 120 },
      errors: {},
    });
  });

  test("依欄位回報錯誤", () => {
    const bad = parseSettingsForm({ skipKey: "m", skipSeconds: "0" });
    assert.equal(bad.settings, null);
    assert.match(bad.errors.skipKey, /靜音/);
    assert.match(bad.errors.skipSeconds, /1–600/);
    for (const skipSeconds of ["", "1.5", "601", "1e2", "-1", "abc"]) {
      const result = parseSettingsForm({ skipKey: "j", skipSeconds });
      assert.equal(result.settings, null, skipSeconds);
      assert.ok(result.errors.skipSeconds);
      assert.equal(result.errors.skipKey, undefined);
    }
    for (const skipKey of ["", " ", "ab", "#"]) {
      const result = parseSettingsForm({ skipKey, skipSeconds: "90" });
      assert.match(result.errors.skipKey, /單一英文字母或數字/, JSON.stringify(skipKey));
    }
  });
});

describe("shouldHandleShortcut（按鍵過濾）", () => {
  const { shouldHandleShortcut } = api;
  const body = { tagName: "BODY", isContentEditable: false, closest: () => null };
  const key = (overrides = {}) => {
    const target = overrides.target ?? body;
    return {
      key: "j",
      keyCode: 74,
      target,
      composedPath: () => [target, { tagName: "HTML" }],
      ...overrides,
    };
  };

  test("一般情況觸發，大小寫鎖定（無 Shift）的 J 也觸發", () => {
    assert.equal(shouldHandleShortcut(key(), "j"), true);
    assert.equal(shouldHandleShortcut(key({ key: "J" }), "j"), true);
    assert.equal(shouldHandleShortcut(key({ key: "k" }), "k"), true);
  });

  test("不同鍵不觸發", () => {
    assert.equal(shouldHandleShortcut(key({ key: "k" }), "j"), false);
    assert.equal(shouldHandleShortcut(key({ key: "ArrowRight" }), "j"), false);
  });

  test("修飾鍵、repeat、IME、defaultPrevented 略過", () => {
    for (const flag of ["ctrlKey", "altKey", "metaKey", "shiftKey", "repeat", "isComposing", "defaultPrevented"]) {
      assert.equal(shouldHandleShortcut(key({ [flag]: true }), "j"), false, flag);
    }
    assert.equal(shouldHandleShortcut(key({ keyCode: 229 }), "j"), false);
  });

  test("可編輯元素略過（以 composedPath()[0] 判斷）", () => {
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT", "input"]) {
      const target = { tagName, closest: () => null };
      assert.equal(shouldHandleShortcut(key({ target }), "j"), false, tagName);
    }
    const editable = { tagName: "DIV", isContentEditable: true, closest: () => null };
    assert.equal(shouldHandleShortcut(key({ target: editable }), "j"), false);
    const child = { tagName: "SPAN", isContentEditable: false, closest: () => ({}) };
    assert.equal(shouldHandleShortcut(key({ target: child }), "j"), false);
    // 事件在 document 層被重定向成宿主，但 composedPath()[0] 仍是 Shadow DOM 內的 input
    const host = { tagName: "DIV", closest: () => null };
    const inner = { tagName: "INPUT", closest: () => null };
    assert.equal(shouldHandleShortcut(key({ target: host, composedPath: () => [inner, host] }), "j"), false);
  });

  test("事件路徑經過本腳本 Shadow DOM 宿主時略過", () => {
    const host = { tagName: "DIV", closest: () => null };
    const button = { tagName: "BUTTON", closest: () => null };
    assert.equal(shouldHandleShortcut(key({ target: host, composedPath: () => [button, host] }), "j", [host]), false);
    assert.equal(shouldHandleShortcut(key(), "j", [host]), true);
  });

  test("無效設定或事件不觸發", () => {
    assert.equal(shouldHandleShortcut(key({ key: "m" }), "m"), false);
    assert.equal(shouldHandleShortcut(null, "j"), false);
    assert.equal(shouldHandleShortcut({ key: undefined }, "j"), false);
    const throwing = key({
      composedPath: () => {
        throw new Error("x");
      },
    });
    assert.equal(shouldHandleShortcut(throwing, "j"), false);
  });
});

describe("computeSkipTarget（目標時間）", () => {
  const { computeSkipTarget } = api;

  test("一般快轉", () => {
    assert.deepEqual(plain(computeSkipTarget(10, 3379.84, 90)), { type: "skip", time: 100 });
    assert.deepEqual(plain(computeSkipTarget(0, 200, 90)), { type: "skip", time: 90 });
  });

  test("超過片長時跳到片尾前 1 秒", () => {
    assert.deepEqual(plain(computeSkipTarget(3300, 3379.84, 90)), { type: "end", time: 3378.84 });
    // 剛好等於 duration - 1 也視為片尾
    assert.deepEqual(plain(computeSkipTarget(109, 200, 90)), { type: "end", time: 199 });
    assert.deepEqual(plain(computeSkipTarget(108.5, 200, 90)), { type: "skip", time: 198.5 });
  });

  test("已在最後 1 秒內不動作", () => {
    assert.equal(computeSkipTarget(199, 200, 90), null);
    assert.equal(computeSkipTarget(199.5, 200, 90), null);
    assert.equal(computeSkipTarget(200, 200, 90), null);
    assert.equal(computeSkipTarget(0, 0.5, 90), null);
  });

  test("非有限值不動作", () => {
    assert.equal(computeSkipTarget(0, Number.NaN, 90), null);
    assert.equal(computeSkipTarget(0, Number.POSITIVE_INFINITY, 90), null);
    assert.equal(computeSkipTarget(Number.NaN, 100, 90), null);
  });
});

describe("bootstrap（GM 替身、無 DOM）", () => {
  function fakeWindow() {
    const listeners = [];
    return {
      listeners,
      document: { documentElement: null, querySelector: () => null, querySelectorAll: () => [] },
      addEventListener: (type, fn, capture) => listeners.push({ type, fn, capture }),
      removeEventListener(type, fn) {
        const i = listeners.findIndex((l) => l.type === type && l.fn === fn);
        if (i >= 0) listeners.splice(i, 1);
      },
    };
  }
  function fakeGm(stored) {
    const calls = { menus: [], unregistered: [], watch: [] };
    return {
      calls,
      getValue: () => stored,
      setValue: () => {},
      registerMenu: (label, fn) => {
        calls.menus.push({ label, fn });
        return 7;
      },
      unregisterMenu: (id) => calls.unregistered.push(id),
      onValueChange: (key, fn) => calls.watch.push({ key, fn }),
    };
  }

  test("guard 防止重複啟動；pagehide（非 persisted）清理 listener 與選單", () => {
    const { bootstrap } = api;
    const win = fakeWindow();
    const gm = fakeGm(undefined);
    const first = bootstrap({ window: win, gm });
    assert.equal(bootstrap({ window: win, gm }), first);
    assert.deepEqual(
      gm.calls.menus.map((m) => m.label),
      ["開啟愛奇藝快轉設定", "贊助"],
    );
    assert.equal(gm.calls.watch[0].key, "iqiyi-skip:v1:settings");
    const keydown = win.listeners.find((l) => l.type === "keydown");
    assert.equal(keydown.capture, true);
    const pagehide = win.listeners.find((l) => l.type === "pagehide");
    pagehide.fn({ persisted: true });
    assert.equal(win.listeners.length, 2);
    pagehide.fn({ persisted: false });
    assert.equal(win.listeners.length, 0);
    assert.deepEqual(gm.calls.unregistered, [7, 7]);
    assert.equal(win[Symbol.for("iqiyi-skip:v1:instance")], undefined);
    assert.notEqual(bootstrap({ window: win, gm }), first);
  });
});

describe("isAdPlaying（廣告判斷）", () => {
  const { isAdPlaying } = api;
  const video = (o = {}) => ({ paused: false, ended: false, offsetWidth: 966, offsetHeight: 543, ...o });
  const hidden = { paused: true, ended: false, offsetWidth: 0, offsetHeight: 0 };
  const doc = (ads, buttons = []) => ({
    querySelectorAll: (selector) =>
      selector === "#adcontainer video" ? ads : selector === ".skipad-btn" ? buttons : [],
  });
  const button = (visible) => ({ offsetWidth: visible ? 80 : 0, offsetHeight: visible ? 30 : 0 });

  test("可見的廣告 video：播放中或暫停中都算廣告", () => {
    assert.equal(isAdPlaying(doc([video(), hidden])), true);
    assert.equal(isAdPlaying(doc([video({ paused: true }), hidden])), true);
    assert.equal(isAdPlaying(doc([hidden, video({ paused: true })])), true); // 交替空檔
  });

  test("只有「VIP跳廣告」鈕可見也算廣告", () => {
    assert.equal(isAdPlaying(doc([hidden, hidden], [button(true)])), true);
  });

  test("廣告 video 皆 0×0 或已 ended、按鈕隱藏：不是廣告", () => {
    assert.equal(isAdPlaying(doc([hidden, hidden], [button(false)])), false);
    assert.equal(isAdPlaying(doc([video({ ended: true, paused: true })])), false);
    assert.equal(isAdPlaying(doc([])), false);
  });
});
