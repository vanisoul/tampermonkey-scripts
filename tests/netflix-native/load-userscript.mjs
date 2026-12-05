import { readFileSync } from "node:fs";
import { createContext, Script } from "node:vm";

export const USERSCRIPT_PATH = new URL("../../netflix/netflix-enhancer.user.js", import.meta.url);
export const TEST_MARKER = "/* TEST_EXPORTS */";
export const TEST_GLOBAL = "NETFLIX_TEST_EXPORTS";
export const CORE_EXPORTS = Object.freeze([
  "SETTINGS_KEY",
  "DEFAULT_SETTINGS",
  "SPEEDS",
  "RATE_TOLERANCE",
  "API_VERIFY_DELAY_MS",
  "SCRIPT_WRITE_WINDOW_MS",
  "MANUAL_INTENT_WINDOW_MS",
  "MAX_REVERTS",
  "REVERT_RESET_MS",
  "TRANSITION_MS",
  "SKIP_COOLDOWN_MS",
  "NEXT_LOCK_MS",
  "TOAST_DURATION_MS",
  "TOAST_MAX",
  "normalizeSettings",
  "nextSpeed",
  "formatSpeed",
  "parseWatchId",
  "backoffDelay",
  "classifyRateChange",
  "menuLabels",
  "speedToggleToast",
  "speedStepToast",
  "isSpeedIntentEvent",
  "createEnhancer",
]);

export function readUserscript() {
  return readFileSync(USERSCRIPT_PATH, "utf8");
}

// 只在記憶體中轉換測試副本；正式腳本不暴露任何測試 API（SPEC §10.1）。
export function transformUserscript(source, { exports: names = CORE_EXPORTS, skipBootstrap = true } = {}) {
  if (typeof source !== "string" || source.split(TEST_MARKER).length !== 2) {
    throw new Error("正式腳本必須包含唯一的 /* TEST_EXPORTS */ 測試標記");
  }
  if (!names.every((name) => /^[A-Za-z_$][\w$]*$/.test(name))) {
    throw new TypeError("測試匯出名稱必須為合法 JavaScript 識別字");
  }
  const calls = [...source.matchAll(/^([ \t]*)bootstrap\(\);[ \t]*$/gm)];
  if (calls.length !== 1 || calls[0].index < source.indexOf(TEST_MARKER)) {
    throw new Error("正式腳本必須在測試標記後包含唯一的獨立 bootstrap();");
  }
  let result = source;
  if (skipBootstrap) result = result.replace(/^([ \t]*)bootstrap\(\);[ \t]*$/m, "$1/* 測試停用自動啟動 */");
  return result.replace(TEST_MARKER, `globalThis.${TEST_GLOBAL} = { ${[...new Set(names)].join(", ")} };`);
}

export function loadUserscript({ globals = {}, ...options } = {}) {
  const context = createContext({ console, Date, Math, setTimeout, clearTimeout, ...globals });
  new Script(transformUserscript(readUserscript(), options), { filename: USERSCRIPT_PATH.pathname }).runInContext(
    context,
    { timeout: 5000 },
  );
  return context[TEST_GLOBAL];
}
