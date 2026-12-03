import { mkdir, readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";

const entry = "src/anihk-streaming/main.js";
const output = "dist/anihk-streaming-enhancer.user.js";
await mkdir("dist", { recursive: true });
const result = spawnSync("bun", ["build", entry, "--target=browser", "--format=iife", `--outfile=${output}`], {
  stdio: "inherit",
});
if (result.status !== 0) process.exit(result.status || 1);
const source = await readFile(entry, "utf8");
const metadata = source.match(/^\/\/ ==UserScript==[\s\S]*?^\/\/ ==\/UserScript==/m)?.[0];
if (!metadata) throw new Error("缺少 Userscript metadata");
const bundle = (await readFile(output, "utf8")).replace(/\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\s*/, "");
await writeFile(output, `${metadata}\n\n${bundle}`);
console.log(`已產生 ${output}`);
