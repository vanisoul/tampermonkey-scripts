import { readFileSync } from "node:fs";
import { createContext, Script } from "node:vm";

export const USERSCRIPT_PATH = new URL("../../bilibili/bilibili-enhancer.user.js", import.meta.url);
export const TEST_MARKER = "/* TEST_EXPORTS */";
export const TEST_GLOBAL = "BILIBILI_TEST_EXPORTS";
export const CORE_EXPORTS = Object.freeze([
  "SETTINGS_KEY", "HALF_LIFE_MS", "DEFAULT_SETTINGS", "normalizeSettings", "shouldHandleShortcut",
  "rankQualities", "isTrustedCdnHost", "parseMediaUrl", "resourceKey", "buildCandidateUrl",
  "validateRangeResponse", "decayEvidence", "recordOutcome", "sampleBeta", "selectCandidate", "evidenceKey",
]);

// Only transform the in-memory test copy. The installable script exposes no test API.
export function transformUserscript(source, {
  exports: names = CORE_EXPORTS,
  autoStart = false,
  skipBootstrap = !autoStart,
} = {}) {
  if (typeof source !== "string" || source.split(TEST_MARKER).length !== 2) {
    throw new Error("正式腳本必須包含唯一的 /* TEST_EXPORTS */ 測試標記");
  }
  if (!Array.isArray(names) || !names.every((name) => typeof name === "string" && /^[A-Za-z_$][\w$]*$/.test(name))) {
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

export function browserSource(options = {}) {
  return transformUserscript(readFileSync(USERSCRIPT_PATH, "utf8"), options);
}

export function loadUserscript({ globals = {}, now, rng, ...options } = {}) {
  const TestDate = now === undefined ? Date : class extends Date {
    constructor(...args) { super(...(args.length ? args : [typeof now === "function" ? now() : now])); }
    static now() { return typeof now === "function" ? now() : now; }
  };
  const math = Object.create(Math);
  if (rng !== undefined) math.random = rng;
  const context = createContext({
    console, URL, URLSearchParams, Uint8Array, ArrayBuffer, TextDecoder, TextEncoder,
    RangeError, TypeError, Error, AbortController, Date: TestDate, Math: math,
    setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
    ...globals,
  });
  new Script(browserSource(options), { filename: USERSCRIPT_PATH.pathname }).runInContext(context, { timeout: 5000 });
  return context[TEST_GLOBAL];
}
