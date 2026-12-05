// 純邏輯測試：以 node:vm 載入正式 userscript（不啟動 bootstrap）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { loadUserscript, readUserscript, SPEC_PATH } from "./support.mjs";

const core = loadUserscript();
const {
  DEFAULT_SETTINGS, validateSettings, normalizeSettings, shortcutAction, seekTarget, pickTargetVideo, findNextLink,
  parseFormNumber,
} = core;
const plain = (value) => JSON.parse(JSON.stringify(value));
const settingsWith = (patch) => plain(normalizeSettings({ ...DEFAULT_SETTINGS, ...patch }));

describe("檔案與 Metadata", () => {
  const source = readUserscript();

  test("Metadata 與 SPEC 第 2 節逐行一致", () => {
    const spec = readFileSync(SPEC_PATH, "utf8");
    const block = spec.split("## 2. Metadata")[1].match(/```text\n([\s\S]*?)```/)[1];
    const expected = block.trim().split("\n").map((line) => line.trim().split(/\s+/).join(" "));
    const header = source.match(/\/\/ ==UserScript==\n([\s\S]*?)\/\/ ==\/UserScript==/)[1];
    const actual = header.trim().split("\n").map((line) => line.replace(/^\/\/\s*/, "").trim().split(/\s+/).join(" "));
    assert.deepEqual(actual, expected);
  });

  test("原生 IIFE、use strict、Symbol 旗標，沒有外部依賴", () => {
    assert.match(source, /^\(function \(\) \{\n"use strict";/m);
    assert.match(source, /Symbol\.for\("anime1-player:v1:instance"\)/);
    assert.match(source, /const DOM_MARKER = "data-anime1-player";/);
    assert.doesNotMatch(source, /@require|\bReact\b|@mui|\bimport\s|\brequire\(/);
    assert.equal(core.SETTINGS_KEY, "anime1-player:v1:settings");
  });
});

describe("設定逐欄驗證", () => {
  test("預設值", () => {
    assert.deepEqual(plain(DEFAULT_SETTINGS), {
      skipKey: "j", skipSeconds: 90, rewindKey: "h", rewindSeconds: 10, autoNext: true,
      endOffset: 0, nextCountdown: 5, autoStart: true, defaultSpeed: 1,
    });
    for (const raw of [undefined, null, "x", 42, [], {}]) assert.deepEqual(plain(normalizeSettings(raw)), plain(DEFAULT_SETTINGS));
  });

  test("合法值保留，按鍵存成小寫", () => {
    const raw = { skipKey: "K", skipSeconds: 600, rewindKey: "é", rewindSeconds: 1, autoNext: false,
      endOffset: 600, nextCountdown: 30, autoStart: false, defaultSpeed: 0.25 };
    assert.deepEqual(plain(validateSettings(raw)), { settings: { ...raw, skipKey: "k" }, errors: {} });
    assert.equal(normalizeSettings({ endOffset: 0, nextCountdown: 0, defaultSpeed: 4 }).defaultSpeed, 4);
    assert.equal(normalizeSettings({ endOffset: 0, nextCountdown: 0 }).nextCountdown, 0);
  });

  test("不合法欄位只回到該欄預設值", () => {
    const cases = {
      skipKey: ["", " ", "ab", "\n", "\u0007", 1, null],
      skipSeconds: [0, 601, 1.5, "90", NaN, Infinity, -1],
      rewindSeconds: [0, 601, 2.5, "10"],
      autoNext: ["false", "true", 0, 1, null],
      autoStart: ["false", 0],
      endOffset: [-1, 601, 0.5, "0"],
      nextCountdown: [-1, 31, 1.5],
      defaultSpeed: [0, 0.2, 0.3, 4.25, 1.1, "1.5", NaN],
    };
    for (const [name, values] of Object.entries(cases)) {
      for (const value of values) {
        const { settings, errors } = validateSettings({ ...DEFAULT_SETTINGS, autoNext: false, [name]: value });
        assert.equal(settings[name], DEFAULT_SETTINGS[name], `${name}=${String(value)}`);
        assert.ok(errors[name], `${name}=${String(value)} 應有錯誤訊息`);
        if (name !== "autoNext") assert.equal(settings.autoNext, false, "其他欄位不受影響");
      }
    }
  });

  test("字串 \"false\" 不會被當成 true 以外的值", () => {
    assert.equal(normalizeSettings({ autoNext: "false" }).autoNext, true);
    assert.equal(normalizeSettings({ autoNext: false }).autoNext, false);
  });

  test("skipKey 與 rewindKey 相同（不分大小寫）時兩者回預設並標示錯誤", () => {
    for (const raw of [{ skipKey: "k", rewindKey: "k" }, { skipKey: "K", rewindKey: "k" }, { skipKey: "h" }]) {
      const { settings, errors } = validateSettings(raw);
      assert.equal(settings.skipKey, "j");
      assert.equal(settings.rewindKey, "h");
      if (raw.rewindKey) assert.equal(errors.rewindKey, "不可與快轉鍵相同");
    }
  });
});

describe("表單數字格式", () => {
  test("整數欄只接受純數字", () => {
    assert.equal(parseFormNumber("30", "int"), 30);
    assert.equal(parseFormNumber("0", "int"), 0);
    for (const text of ["0x10", "1e1", " 30", "30 ", "-1", "+5", "1.5", "", "abc", "３０"]) {
      assert.ok(Number.isNaN(parseFormNumber(text, "int")), JSON.stringify(text));
    }
  });

  test("速度欄允許小數", () => {
    assert.equal(parseFormNumber("1.25", "decimal"), 1.25);
    assert.equal(parseFormNumber("2", "decimal"), 2);
    for (const text of ["1e0", ".5", "1.", "0x1", " 1", ""]) {
      assert.ok(Number.isNaN(parseFormNumber(text, "decimal")), JSON.stringify(text));
    }
  });
});

describe("按鍵過濾", () => {
  const settings = settingsWith({});
  const key = (patch = {}) => ({ key: "j", target: { tagName: "BODY" }, ...patch });

  test("快轉／快退鍵，大小寫都可觸發", () => {
    assert.equal(shortcutAction(key(), settings), "skip");
    assert.equal(shortcutAction(key({ key: "J", shiftKey: true }), settings), "skip");
    assert.equal(shortcutAction(key({ key: "H" }), settings), "rewind");
    assert.equal(shortcutAction(key({ key: "k" }), settings), null);
    assert.equal(shortcutAction(key({ key: undefined }), settings), null);
  });

  test("忽略輸入元素（含 composedPath 第一個節點）", () => {
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT", "input"]) {
      assert.equal(shortcutAction(key({ target: { tagName } }), settings), null, tagName);
    }
    assert.equal(shortcutAction(key({ target: { tagName: "DIV", isContentEditable: true } }), settings), null);
    const host = { tagName: "DIV" };
    assert.equal(shortcutAction(key({ target: host, composedPath: () => [{ tagName: "INPUT" }, host] }), settings), null);
    assert.equal(shortcutAction(key({ target: host, composedPath: () => [{ tagName: "SPAN" }, host] }), settings), "skip");
  });

  test("忽略 IME、長按重複與 Ctrl／Alt／Meta", () => {
    for (const patch of [{ isComposing: true }, { keyCode: 229 }, { repeat: true }, { ctrlKey: true }, { altKey: true }, { metaKey: true }]) {
      assert.equal(shortcutAction(key(patch), settings), null, JSON.stringify(patch));
    }
  });

  test("自訂按鍵", () => {
    const custom = settingsWith({ skipKey: "L", rewindKey: "," });
    assert.equal(shortcutAction(key({ key: "l" }), custom), "skip");
    assert.equal(shortcutAction(key({ key: "," }), custom), "rewind");
    assert.equal(shortcutAction(key({ key: "j" }), custom), null);
  });
});

describe("跳轉計算", () => {
  const media = (patch) => ({ readyState: 4, duration: 300, currentTime: 100, ...patch });

  test("duration 非有限值或尚未可操作時回 null 且不丟例外", () => {
    for (const patch of [{ duration: NaN }, { duration: Infinity }, { duration: 0 }, { readyState: 0 }, { currentTime: NaN }]) {
      assert.equal(seekTarget(media(patch), 90), null, JSON.stringify(patch));
    }
    assert.equal(seekTarget(null, 90), null);
  });

  test("快轉上限 duration - 0.1、快退下限 0、相同位置不動作", () => {
    assert.equal(seekTarget(media(), 90), 190);
    assert.equal(seekTarget(media({ currentTime: 250 }), 90), 299.9);
    assert.equal(seekTarget(media({ currentTime: 299.9 }), 90), null);
    assert.equal(seekTarget(media(), -10), 90);
    assert.equal(seekTarget(media({ currentTime: 4 }), -10), 0);
    assert.equal(seekTarget(media({ currentTime: 0 }), -10), null);
  });
});

describe("目標影片選擇", () => {
  const video = (paused = true, ended = false) => ({ paused, ended });

  test("正在播放者優先，多支時取最近開始者", () => {
    const [a, b, c] = [video(false), video(false), video()];
    const startedAt = new WeakMap([[a, 2], [b, 1]]);
    assert.equal(pickTargetVideo([a, b, c], { startedAt, last: c }), a);
    startedAt.set(b, 3);
    assert.equal(pickTargetVideo([a, b, c], { startedAt }), b);
  });

  test("沒有播放中時取最近播放／點擊者；已播完不算播放中", () => {
    const [a, b] = [video(false, true), video()];
    assert.equal(pickTargetVideo([a, b], { last: b }), b);
    assert.equal(pickTargetVideo([a, b], { last: { paused: true } }), null, "不在頁面上的 last 不採用");
  });

  test("只有一支時就是它；多支且沒有紀錄時不動作", () => {
    const only = video();
    assert.equal(pickTargetVideo([only]), only);
    assert.equal(pickTargetVideo([video(), video()]), null);
    assert.equal(pickTargetVideo([]), null);
  });
});

describe("下一集連結搜尋", () => {
  const link = (text, href) => ({ textContent: text, href: href && `https://anime1.me${href}`, getAttribute: () => href });
  const article = (links) => ({ querySelectorAll: (selector) => (selector === ".entry-content a" ? links : []) });
  const videoIn = (owner) => ({ closest: (selector) => (selector === "article" ? owner : null) });
  const doc = (articles) => ({ querySelectorAll: (selector) => (selector === "article" ? articles : []) });

  test("只在影片所屬 article 內找", () => {
    const newest = article([link("全集連結", "/?cat=1")]);
    const older = article([link("全集連結", "/?cat=1"), link(" 下一集 ", "/?p=3")]);
    assert.equal(findNextLink(videoIn(older), doc([newest, older])), "https://anime1.me/?p=3");
    assert.equal(findNextLink(videoIn(newest), doc([newest, older])), null, "最新集沒有下一集，不可借用其他 article");
  });

  test("影片不在 article 內時只接受頁面唯一的 article", () => {
    const single = article([link("下一集", "/?p=9")]);
    assert.equal(findNextLink(videoIn(null), doc([single])), "https://anime1.me/?p=9");
    assert.equal(findNextLink(videoIn(null), doc([single, single])), null);
    assert.equal(findNextLink(videoIn(null), doc([])), null);
  });

  test("沒有 href 的「下一集」不採用", () => {
    assert.equal(findNextLink(videoIn(article([link("下一集", null)])), doc([])), null);
  });
});
