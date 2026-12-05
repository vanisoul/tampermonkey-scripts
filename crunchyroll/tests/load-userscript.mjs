import { readFileSync, existsSync, readdirSync } from "node:fs";
import { createContext, Script } from "node:vm";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const path = new URL("../crunchyroll-enhancer.user.js", import.meta.url);
export const source = () => readFileSync(path, "utf8");
export function transform() {
  const text = source();
  if (text.split("/* TEST_EXPORTS */").length !== 2 || [...text.matchAll(/^ {2}bootstrap\(\);$/gm)].length !== 1) {
    throw new Error("測試標記或啟動行不唯一");
  }
  return text
    .replace(
      "/* TEST_EXPORTS */",
      "globalThis.CR_TEST = { normalizeSettings, normalizeOffset, parseWatchId, offsetKey, shortcutAction, parseTime, parseSubtitles, cleanAssText, activeCues, shouldAdvance, createEnhancer, readSnapshot };",
    )
    .replace(/^ {2}bootstrap\(\);$/m, "  /* 測試停用啟動 */");
}
export function load() {
  const context = createContext({ console, URL });
  new Script(transform()).runInContext(context);
  return context.CR_TEST;
}

export async function browser() {
  const root = join(homedir(), ".npm", "_npx");
  const modules = [
    process.env.PLAYWRIGHT_CORE,
    process.env.PLAYWRIGHT_MODULE,
    ...(existsSync(root) ? readdirSync(root).map((d) => join(root, d, "node_modules", "playwright-core")) : []),
  ].filter(Boolean);
  const cache = join(homedir(), ".cache", "ms-playwright");
  const executables = [
    process.env.CHROMIUM_PATH,
    ...(existsSync(cache)
      ? readdirSync(cache)
          .filter((d) => /^chromium-\d+$/.test(d))
          .reverse()
          .flatMap((d) => [join(cache, d, "chrome-linux64", "chrome"), join(cache, d, "chrome-linux", "chrome")])
      : []),
  ].filter(Boolean);
  const executablePath = executables.find(existsSync);
  for (const mod of modules) {
    if (!executablePath) break;
    const file = mod.endsWith(".mjs") || mod.endsWith(".js") ? mod : join(mod, "index.mjs");
    if (!existsSync(file)) continue;
    const { chromium } = await import(pathToFileURL(file).href);
    return chromium.launch({ executablePath, headless: true, args: ["--no-sandbox"] });
  }
  throw new Error("找不到既有 Playwright／Chromium；不下載瀏覽器或新增相依套件");
}

export const ASS = `[Script Info]
PlayResX: 640
PlayResY: 360
[V4+ Styles]
Format: Name, Fontsize, Bold, Italic, Alignment, MarginV
Style: Default,28,-1,0,2,20
Style: Sign,18,0,-1,8,10
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:10.00,0:00:11.00,Default,,0,0,0,,第一句\\N第二行,包含逗號
Dialogue: 0,0:00:12.00,0:00:13.00,Sign,,0,0,0,,{\\an7\\pos(50,40)}<img src=x onerror=alert(1)>
Dialogue: 0,0:00:14.00,0:00:15.00,Default,,0,0,0,,{\\p1}m 0 0 l 10 10{\\p0}可見文字
`;
