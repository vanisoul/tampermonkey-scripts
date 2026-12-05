// 以 node:vm 載入 userscript，取得檔尾測試出口的純函式。
// 不提供 GM_getValue，所以 userscript 走「匯出、不執行 init()」分支（見 userscript 檔尾註解）。
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
export const YOUTUBE_DIR = join(HERE, "..", "..");
export const USERSCRIPT_PATH = join(YOUTUBE_DIR, "youtube-enhancer.user.js");
export const SPEC_PATH = join(YOUTUBE_DIR, "SPEC.md");

export function readUserscript() {
  return readFileSync(USERSCRIPT_PATH, "utf8");
}

export function loadUserscriptApi() {
  const module = { exports: {} };
  const context = vm.createContext({ module, console });
  vm.runInContext(readUserscript(), context, { filename: USERSCRIPT_PATH });
  return module.exports;
}
