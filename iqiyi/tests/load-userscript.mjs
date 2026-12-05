import { readFileSync } from "node:fs";
import { Script, createContext } from "node:vm";

export const USERSCRIPT_PATH = new URL("../iqiyi-skip.user.js", import.meta.url);
export const TEST_MARKER = "/* TEST_EXPORTS */";
export const TEST_GLOBAL = "IQIYI_SKIP_TEST_EXPORTS";
export const CORE_EXPORTS = Object.freeze([
  "SETTINGS_KEY",
  "DEFAULT_SETTINGS",
  "normalizeSettings",
  "parseSettingsForm",
  "shouldHandleShortcut",
  "computeSkipTarget",
  "findMainVideo",
  "isAdPlaying",
  "createUI",
  "bootstrap",
]);

export function readUserscript() {
  return readFileSync(USERSCRIPT_PATH, "utf8");
}

// 只轉換記憶體中的測試副本；正式腳本不暴露任何測試 API。
export function transformUserscript(source, { exports: names = CORE_EXPORTS, autoStart = false } = {}) {
  if (typeof source !== "string" || source.split(TEST_MARKER).length !== 2) {
    throw new Error("正式腳本必須包含唯一的 /* TEST_EXPORTS */ 測試標記");
  }
  if (!names.every((name) => /^[A-Za-z_$][\w$]*$/.test(name))) throw new TypeError("測試匯出名稱必須為合法識別字");
  const calls = [...source.matchAll(/^([ \t]*)bootstrap\(\);[ \t]*$/gm)];
  if (calls.length !== 1 || calls[0].index < source.indexOf(TEST_MARKER)) {
    throw new Error("正式腳本必須在測試標記後包含唯一的獨立 bootstrap();");
  }
  let result = source;
  if (!autoStart) result = result.replace(/^([ \t]*)bootstrap\(\);[ \t]*$/m, "$1/* 測試停用自動啟動 */");
  return result.replace(TEST_MARKER, `globalThis.${TEST_GLOBAL} = { ${[...new Set(names)].join(", ")} };`);
}

export function loadUserscript({ globals = {}, ...options } = {}) {
  const context = createContext({ console, setTimeout, clearTimeout, AbortController, ...globals });
  new Script(transformUserscript(readUserscript(), options), { filename: USERSCRIPT_PATH.pathname }).runInContext(
    context,
    { timeout: 5000 },
  );
  return context[TEST_GLOBAL];
}
