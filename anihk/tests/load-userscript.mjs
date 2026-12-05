import { readFileSync } from "node:fs";
import { runInThisContext } from "node:vm";

export const USERSCRIPT_PATH = new URL("../anihk-streaming-enhancer.user.js", import.meta.url);
export const TEST_MARKER = "/* TEST_EXPORTS */";
export const TEST_GLOBAL = "ANIHK_TEST_EXPORTS";
export const CORE_EXPORTS = Object.freeze([
  "PREFIX",
  "REGIONS",
  "PLATFORMS",
  "SOURCE_HOSTS",
  "DEFAULT_SETTINGS",
  "safeUrl",
  "urlType",
  "identity",
  "matchScore",
  "parseHtml",
  "structuredAnime",
  "readAnime",
  "streamRecord",
  "mergeStreams",
  "validCache",
  "createCache",
  "createRequester",
  "parseAcgDetail",
  "acgsecrets",
  "parseLibraryDetail",
  "animeLibrary",
  "hasPlatform",
  "parseBahamut",
  "youtubeData",
  "youtubeTitle",
  "parseYoutube",
  "crunchyroll",
  "createService",
  "registerMenus",
]);

export function readUserscript() {
  return readFileSync(USERSCRIPT_PATH, "utf8");
}

// 只在記憶體中轉換測試副本：停用自動啟動並把內部函式掛到指定全域，正式腳本不暴露任何測試 API。
export function transformUserscript(source = readUserscript(), { exports: names = CORE_EXPORTS, global = TEST_GLOBAL } = {}) {
  if (source.split(TEST_MARKER).length !== 2) throw new Error("正式腳本必須包含唯一的 /* TEST_EXPORTS */ 測試標記");
  const calls = [...source.matchAll(/^([ \t]*)bootstrap\(\);[ \t]*$/gm)];
  if (calls.length !== 1 || calls[0].index < source.indexOf(TEST_MARKER)) {
    throw new Error("正式腳本必須在測試標記後包含唯一的獨立 bootstrap();");
  }
  return source
    .replace(/^([ \t]*)bootstrap\(\);[ \t]*$/m, "$1/* 測試停用自動啟動 */")
    .replace(TEST_MARKER, `globalThis.${global} = { ${[...new Set(names)].join(", ")} };`);
}

// 在目前 realm 執行，讓測試的 deepStrictEqual 不受跨 realm 原型影響。
export function loadUserscript() {
  runInThisContext(transformUserscript(), { filename: USERSCRIPT_PATH.pathname });
  const exports = globalThis[TEST_GLOBAL];
  delete globalThis[TEST_GLOBAL];
  return exports;
}
