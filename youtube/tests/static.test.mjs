// 靜態檢查：metadata 與 SPEC §2 完全一致、node --check、禁止事項。
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { readUserscript, SPEC_PATH, USERSCRIPT_PATH } from "./helpers/load-userscript.mjs";

const source = readUserscript();
const extractMeta = (text) => {
  const m = /\/\/ ==UserScript==\n[\s\S]*?\/\/ ==\/UserScript==/.exec(text);
  assert.ok(m, "找不到 metadata 區塊");
  return m[0];
};
// 去掉註解，避免說明文字影響禁止事項檢查。
const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("metadata（§2）", () => {
  it("與 SPEC §2 的 metadata 區塊逐字相同，且位於檔案開頭", () => {
    const spec = readFileSync(SPEC_PATH, "utf8");
    const section = spec.slice(spec.indexOf("## 2. Metadata"));
    assert.equal(extractMeta(source), extractMeta(section));
    assert.ok(source.startsWith("// ==UserScript==\n"));
  });
  it("#17 有 @noframes；沒有 @run-at、@require、@downloadURL、@updateURL、@exclude", () => {
    const meta = extractMeta(source);
    assert.match(meta, /^\/\/ @noframes$/m);
    for (const k of ["@run-at", "@require", "@downloadURL", "@updateURL", "@exclude", "@resource"]) {
      assert.equal(meta.includes(k), false, k);
    }
  });
});

describe("語法與禁止事項", () => {
  it("node --check 通過", () => {
    execFileSync(process.execPath, ["--check", USERSCRIPT_PATH]);
  });
  it("不使用 eval／new Function／alert／GM_unregisterMenuCommand", () => {
    assert.doesNotMatch(code, /\beval\s*\(/);
    assert.doesNotMatch(code, /new\s+Function\b/);
    assert.doesNotMatch(code, /\balert\s*\(/);
    assert.doesNotMatch(code, /GM_unregisterMenuCommand/);
  });
  it("§3.5 不呼叫 focus()／blur()，不設 tabindex", () => {
    assert.doesNotMatch(code, /\.(focus|blur)\s*\(/);
    assert.doesNotMatch(code, /tabindex|tabIndex/);
  });
  it("§2 unsafeWindow 只出現在直播判斷一處", () => {
    const uses = code.match(/unsafeWindow[^\n;]*/g) ?? [];
    assert.deepEqual(uses, ['unsafeWindow.document.querySelector("#movie_player")']);
  });
  it("§1 不用未公開播放器 API 改變播放狀態（seekBy／seekTo 等）", () => {
    assert.doesNotMatch(code, /\.(seekBy|seekTo|playVideo|pauseVideo|nextVideo)\s*\(/);
  });
  it("不讀舊 key triggerKey／OPTime（§3.1）", () => {
    assert.doesNotMatch(code, /["']triggerKey["']|OPTime/);
  });
  it("沒有 import／require 外部模組", () => {
    assert.doesNotMatch(code, /^\s*import\s/m);
    assert.doesNotMatch(code, /\brequire\s*\(/);
  });
});
