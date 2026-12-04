import { readFileSync } from "node:fs";
import { createContext, Script } from "node:vm";

export const USERSCRIPT_PATH = new URL("../bilibili-manga-timeout-fix.user.js", import.meta.url);
export const TEST_MARKER = "/* TEST_EXPORTS */";
export const TEST_GLOBAL = "BILI_MANGA_TEST_EXPORTS";
export const EXPORTS = Object.freeze([
  "SETTINGS_KEY", "TARGET_OPTIONS", "DEFAULT_SETTINGS", "normalizeSettings", "extendedTimeout",
  "redactUrl", "menuItems", "patchXhr", "createToast", "bootstrap",
]);

// 只轉換記憶體中的測試副本；可安裝的正式檔不暴露任何測試 API。
export function transformUserscript(source, { autoStart = false } = {}) {
  if (source.split(TEST_MARKER).length !== 2) throw new Error("正式腳本必須包含唯一的 /* TEST_EXPORTS */ 測試標記");
  const calls = [...source.matchAll(/^bootstrap\(\);$/gm)];
  if (calls.length !== 1 || calls[0].index < source.indexOf(TEST_MARKER)) {
    throw new Error("正式腳本必須在測試標記後包含唯一的 bootstrap();");
  }
  const result = autoStart ? source : source.replace(/^bootstrap\(\);$/m, "/* 測試停用自動啟動 */");
  return result.replace(TEST_MARKER, `globalThis.${TEST_GLOBAL} = { ${EXPORTS.join(", ")} };`);
}

export const readUserscript = () => readFileSync(USERSCRIPT_PATH, "utf8");
export const browserSource = (options) => transformUserscript(readUserscript(), options);

export function loadUserscript({ globals = {}, ...options } = {}) {
  const context = createContext({ console, URL, setTimeout, clearTimeout, ...globals });
  new Script(browserSource(options), { filename: USERSCRIPT_PATH.pathname }).runInContext(context, { timeout: 5000 });
  return context[TEST_GLOBAL];
}
