// 純函式單元測試（node:test，零依賴）。情境編號對應 SPEC §7。
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadUserscriptApi } from "./helpers/load-userscript.mjs";

const api = loadUserscriptApi();
// vm 另一個 realm 建立的物件，先轉成本 realm 的一般物件再比對。
const plain = (x) => JSON.parse(JSON.stringify(x));

describe("parseTriggerKeyInput（§3.2 觸發鍵輸入規則）", () => {
  it("#37 取消（null）→ cancel", () => {
    assert.deepEqual(plain(api.parseTriggerKeyInput(null)), { status: "cancel" });
  });
  it("#37 空字串 → cancel", () => {
    assert.deepEqual(plain(api.parseTriggerKeyInput("")), { status: "cancel" });
  });
  it("#30 只有空白（含全形空白）→ cancel", () => {
    for (const s of [" ", "   ", "\t", "\u3000"]) {
      assert.deepEqual(plain(api.parseTriggerKeyInput(s)), { status: "cancel" }, JSON.stringify(s));
    }
  });
  it("#28 H → 轉小寫 h", () => {
    assert.deepEqual(plain(api.parseTriggerKeyInput("H")), { status: "ok", key: "h", conflict: false });
  });
  it("#29 前後空白 ' h ' → h", () => {
    assert.deepEqual(plain(api.parseTriggerKeyInput(" h ")), { status: "ok", key: "h", conflict: false });
  });
  it("#31 hh、👍🏽 → invalid", () => {
    assert.equal(api.parseTriggerKeyInput("hh").status, "invalid");
    assert.equal(api.parseTriggerKeyInput("👍🏽").status, "invalid");
  });
  it("#32 😀（1 個 code point）→ ok", () => {
    assert.deepEqual(plain(api.parseTriggerKeyInput("😀")), { status: "ok", key: "😀", conflict: false });
  });
  it("控制字元 → invalid", () => {
    assert.equal(api.parseTriggerKeyInput("\u200b").status, "invalid");
    assert.equal(api.parseTriggerKeyInput("\u0007").status, "invalid");
  });
  it("İ 轉小寫後變 2 個 code point → invalid（§3.2 第 4 點：以轉小寫後的結果判斷長度）", () => {
    assert.equal([..."İ".toLowerCase()].length, 2);
    assert.deepEqual(plain(api.parseTriggerKeyInput("İ")), { status: "invalid" });
  });
  it("轉小寫後仍是 1 個 code point 的大寫字母 → ok（É→é、Σ→σ）", () => {
    assert.equal(api.parseTriggerKeyInput("É").key, "é");
    assert.equal(api.parseTriggerKeyInput("Σ").key, "σ");
  });
  it("#23 k 屬於衝突鍵", () => {
    assert.deepEqual(plain(api.parseTriggerKeyInput("k")), { status: "ok", key: "k", conflict: true });
    assert.deepEqual(plain(api.parseTriggerKeyInput("K")), { status: "ok", key: "k", conflict: true });
  });
  it("§3.1 衝突鍵集合完整且不含 h", () => {
    const expected = "k j l f t i m c 0 1 2 3 4 5 6 7 8 9 , . < > + - [ ] w a s d / n p ?".split(" ");
    assert.deepEqual([...api.CONFLICT_KEYS].sort(), [...expected].sort());
    assert.equal(api.CONFLICT_KEYS.has("h"), false);
  });
});

describe("parseSecondsInput（§3.2 秒數輸入規則）", () => {
  it("#37 取消／空字串／只有空白 → cancel", () => {
    for (const s of [null, "", "  "]) {
      assert.deepEqual(plain(api.parseSecondsInput(s)), { status: "cancel" }, JSON.stringify(s));
    }
  });
  it("#34 ' 15 ' → 15", () => {
    assert.deepEqual(plain(api.parseSecondsInput(" 15 ")), { status: "ok", seconds: 15 });
  });
  it("#35 全形 ９０ → 90", () => {
    assert.deepEqual(plain(api.parseSecondsInput("９０")), { status: "ok", seconds: 90 });
  });
  it("#36 90abc、-30、0、1.5、1e3、3601 → invalid", () => {
    for (const s of ["90abc", "-30", "0", "1.5", "1e3", "3601", "+5", "0x10", "１.５"]) {
      assert.equal(api.parseSecondsInput(s).status, "invalid", s);
    }
  });
  it("邊界 1 與 3600 → ok", () => {
    assert.equal(api.parseSecondsInput("1").seconds, 1);
    assert.equal(api.parseSecondsInput("3600").seconds, 3600);
  });
});

describe("讀取儲存值（§3.2 讀取儲存值）", () => {
  it("#39 觸發鍵：' '、非字串、多字元 → 預設 h；'H' → h", () => {
    assert.equal(api.normalizeStoredTriggerKey(" "), "h");
    assert.equal(api.normalizeStoredTriggerKey(undefined), "h");
    assert.equal(api.normalizeStoredTriggerKey(5), "h");
    assert.equal(api.normalizeStoredTriggerKey("hh"), "h");
    assert.equal(api.normalizeStoredTriggerKey("H"), "h");
    assert.equal(api.normalizeStoredTriggerKey(" k "), "k");
  });
  it("#38 秒數：'90'、'abc'、-5、1.5、3601、NaN → 預設 90", () => {
    for (const v of ["90", "abc", -5, 0, 1.5, 3601, Number.NaN, undefined, null]) {
      assert.equal(api.normalizeStoredSeconds(v), 90, String(v));
    }
    assert.equal(api.normalizeStoredSeconds(15), 15);
  });
});

describe("matchesTrigger（§4 階段一）", () => {
  const ev = (o = {}) => ({
    key: "h",
    isComposing: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    shiftKey: false,
    target: { tagName: "BODY", isContentEditable: false },
    ...o,
  });
  it("#1 h 符合", () => assert.equal(api.matchesTrigger(ev(), "h"), true));
  it("#2 Shift+H（key 為 H）符合", () => assert.equal(api.matchesTrigger(ev({ key: "H", shiftKey: true }), "h"), true));
  it("#3 Ctrl／Alt／Meta 不符合", () => {
    for (const m of ["ctrlKey", "altKey", "metaKey"]) assert.equal(api.matchesTrigger(ev({ [m]: true }), "h"), false, m);
  });
  it("#8 組字中或 key=Process 不符合", () => {
    assert.equal(api.matchesTrigger(ev({ isComposing: true }), "h"), false);
    assert.equal(api.matchesTrigger(ev({ key: "Process" }), "h"), false);
  });
  it("沒有 key 的合成事件不符合", () => assert.equal(api.matchesTrigger(ev({ key: undefined }), "h"), false));
  it("#6 #7 input／textarea／select／contenteditable 不符合", () => {
    for (const t of [
      { tagName: "INPUT" },
      { tagName: "TEXTAREA" },
      { tagName: "SELECT" },
      { tagName: "DIV", isContentEditable: true },
    ]) {
      assert.equal(api.matchesTrigger(ev({ target: t }), "h"), false, JSON.stringify(t));
    }
  });
  it("composedPath()[0] 優先於 target（shadow DOM 內的輸入框）", () => {
    const e = ev({ composedPath: () => [{ tagName: "INPUT" }, { tagName: "YT-SEARCHBOX" }] });
    assert.equal(api.matchesTrigger(e, "h"), false);
  });
  it("其他鍵不符合；觸發鍵改 k 時 k 符合", () => {
    assert.equal(api.matchesTrigger(ev({ key: "j" }), "h"), false);
    assert.equal(api.matchesTrigger(ev({ key: "k" }), "k"), true);
  });
});

describe("computeSeekTarget（§6）", () => {
  const seekable = (end) => ({ length: 1, end: () => end });
  it("一般情況 +秒數", () => assert.equal(api.computeSeekTarget(10, 90, seekable(600)), 100));
  it("#11 超過 seekable 結尾 → 夾到結尾", () => assert.equal(api.computeSeekTarget(100, 90, seekable(150)), 150));
  it("seekable 為空 → 不夾，交給瀏覽器", () => assert.equal(api.computeSeekTarget(100, 90, { length: 0 }), 190));
  it("seekable 結尾早於目前時間或已在結尾 → null（不倒退、不原地 seek）", () => {
    assert.equal(api.computeSeekTarget(200, 90, seekable(150)), null);
    assert.equal(api.computeSeekTarget(150, 90, seekable(150)), null);
  });
  it("目標不是有限數 → null", () => {
    assert.equal(api.computeSeekTarget(Number.NaN, 90, { length: 0 }), null);
    assert.equal(api.computeSeekTarget(Number.POSITIVE_INFINITY, 90, { length: 0 }), null);
  });
});

describe("canUpdateMenu（§3.3 第 2、4、6 點）", () => {
  it("#42 Tampermonkey 5 以上 → 可更新", () => {
    assert.equal(api.canUpdateMenu({ scriptHandler: "Tampermonkey", version: "5.3.3", script: { version: "1.0.0" } }), true);
  });
  it("Tampermonkey 4.x → 固定名稱", () => {
    assert.equal(api.canUpdateMenu({ scriptHandler: "Tampermonkey", version: "4.19.0", script: { version: "1.0.0" } }), false);
  });
  it("其他管理器、欄位缺少或無法解析 → 固定名稱", () => {
    assert.equal(api.canUpdateMenu({ scriptHandler: "Violentmonkey", version: "2.20.0" }), false);
    assert.equal(api.canUpdateMenu({ scriptHandler: "Tampermonkey" }), false);
    assert.equal(api.canUpdateMenu({ scriptHandler: "Tampermonkey", version: "beta" }), false);
    assert.equal(api.canUpdateMenu(null), false);
  });
  it("頂層 version 與腳本版本相同（可能其實是腳本版本）→ 固定名稱", () => {
    assert.equal(api.canUpdateMenu({ scriptHandler: "Tampermonkey", version: "5.0.0", script: { version: "5.0.0" } }), false);
  });
});
