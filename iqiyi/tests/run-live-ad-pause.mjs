// 實站補充驗證（審查 S1）：片頭廣告暫停、兩支廣告交替空檔時的廣告判斷，以及廣告結束後不誤判。
// 用法：LITE=1 node iqiyi/tests/run-live-ad-pause.mjs [輸出目錄] [第 1 集 URL]
// 唯讀、不登入、不略過或關閉廣告；暫停後會恢復播放。結果寫到 evidence/live-ad-pause.json。
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PW = process.env.PW_MODULE ?? "/tmp/iqprobe/node_modules/playwright-core/index.mjs";
const CHROME = process.env.PW_CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome`;
const { chromium } = await import(PW);

const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] ?? join(here, "evidence");
const url = process.argv[3] ?? "https://www.iq.com/play/%E9%9B%B2%E4%B9%8B%E7%BE%BD-%E7%AC%AC1%E9%9B%86-2d9r925j7po";
const MAXWAIT = Number(process.env.MAXWAIT ?? 480) * 1000;
const userscript = `${readFileSync(join(here, "..", "iqiyi-skip.user.js"), "utf8")}\n//# sourceURL=iqiyi-skip.user.js`;
const gmMock = readFileSync(join(here, "fixture", "gm-mock.js"), "utf8");
mkdirSync(out, { recursive: true });

const result = {
  input: url,
  lite: process.env.LITE === "1",
  startedAt: new Date().toISOString(),
  steps: [],
  checks: [],
};
const save = (phase) => {
  result.phase = phase;
  writeFileSync(join(out, "live-ad-pause.json"), `${JSON.stringify(result, null, 2)}\n`);
  console.log(`[${new Date().toISOString()}] phase ${phase}`);
};
const check = (name, pass, detail) => {
  result.checks.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}  ${JSON.stringify(detail)}`);
  save(name);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: [
    "--autoplay-policy=no-user-gesture-required",
    "--disable-dev-shm-usage",
    "--disable-gpu",
    "--js-flags=--max-old-space-size=1024",
  ],
});
const context = await browser.newContext({ locale: "zh-TW", viewport: { width: 1280, height: 800 }, bypassCSP: true });
if (result.lite) {
  await context.route("**/*", (route) =>
    ["image", "font"].includes(route.request().resourceType()) ? route.abort() : route.continue(),
  );
}
const page = await context.newPage();
page.on("crash", () => save("crash"));
await page.addInitScript(`globalThis.__gmPreset = {};\n${gmMock}`);

// 與正式腳本 isAdPlaying 相同的條件，另外記錄各項原始狀態
const snap = () =>
  page.evaluate(() => {
    const visible = (node) => node.offsetWidth > 0 && node.offsetHeight > 0;
    const main = document.querySelector(".iqp-player-g.iqp-player.iqp-player-pc > video");
    const ads = [...document.querySelectorAll("#adcontainer video")];
    const skip = [...document.querySelectorAll(".skipad-btn")];
    const toast = document.querySelector("[data-iqiyi-skip=toast]")?.shadowRoot?.querySelector(".toast");
    return {
      t: Date.now(),
      main: main
        ? { ct: Math.round(main.currentTime * 100) / 100, paused: main.paused, duration: main.duration }
        : null,
      ads: ads.map((v) => ({
        paused: v.paused,
        ended: v.ended,
        w: v.offsetWidth,
        h: v.offsetHeight,
        ct: Math.round(v.currentTime * 100) / 100,
      })),
      skipVisible: skip.some(visible),
      oldRule: ads.some((v) => !v.paused && !v.ended && visible(v)),
      newRule: ads.some((v) => !v.ended && visible(v)) || skip.some(visible),
      toast: toast?.textContent ?? null,
    };
  });

async function pressJ(label) {
  await page.evaluate(() => {
    const toast = document.querySelector("[data-iqiyi-skip=toast]")?.shadowRoot?.querySelector(".toast");
    if (toast) toast.textContent = "";
    document.activeElement?.blur?.();
  });
  const before = await snap();
  await page.keyboard.press("j");
  await sleep(600);
  const after = await snap();
  const step = { label, before, after, delta: Math.round((after.main.ct - before.main.ct) * 100) / 100 };
  result.steps.push(step);
  return step;
}

try {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector(".iqp-player-g.iqp-player.iqp-player-pc > video", { state: "attached", timeout: 60000 });
  await page.addScriptTag({ content: userscript });

  // 1. 等廣告開始播放
  let started = Date.now();
  let s;
  while (Date.now() - started < 60000) {
    s = await snap();
    if (s.oldRule) break;
    await sleep(1000);
  }
  result.steps.push({ label: "廣告播放中", snap: s });
  if (!s?.oldRule) throw new Error("60 秒內未偵測到片頭廣告");

  // 2. 暫停廣告：直接暫停廣告 video（等同使用者暫停後 IMA 對 video 的操作；不點擊廣告區以免觸發點擊廣告）
  await page.evaluate(() => {
    for (const video of document.querySelectorAll("#adcontainer video")) if (!video.paused) video.pause();
  });
  await sleep(1500);
  s = await snap();
  const method = "video.pause()";
  result.steps.push({ label: "暫停廣告後", method, snap: s });
  check("廣告暫停後：廣告 video 仍可見、跳廣告鈕可見（新條件成立、舊條件不成立）", s.newRule && !s.oldRule, {
    method,
    ads: s.ads,
    skipVisible: s.skipVisible,
  });
  await sleep(3000);
  const step = await pressJ("廣告暫停中按 J");
  check("廣告暫停中按 J：主片不動作且吐司", step.delta === 0 && step.after.toast === "廣告播放中，無法快轉", {
    delta: step.delta,
    toast: step.after.toast,
    main: step.after.main,
  });

  // 3. 恢復播放，以 300ms 取樣觀察交替空檔
  await page.evaluate(() => {
    for (const video of document.querySelectorAll("#adcontainer video")) {
      if (video.paused && video.offsetWidth > 0) video.play().catch(() => {});
    }
  });
  const samples = [];
  started = Date.now();
  while (Date.now() - started < MAXWAIT) {
    s = await snap();
    samples.push(s);
    if (s.main && !s.main.paused && s.main.ct > 3) break;
    await sleep(300);
  }
  const duringAd = samples.filter((x) => x.main?.paused && x.main.ct === 0);
  const gaps = duringAd.filter((x) => !x.oldRule);
  result.steps.push({
    label: "廣告期間取樣（300ms）",
    total: duringAd.length,
    oldRuleFalse: gaps.length,
    newRuleFalse: duringAd.filter((x) => !x.newRule).length,
    gapSamples: gaps.slice(0, 15),
  });
  check(
    "廣告期間（主片暫停於 0 秒）的取樣：新條件都判為廣告",
    duringAd.every((x) => x.newRule),
    {
      total: duringAd.length,
      oldRuleFalse: gaps.length,
      newRuleFalse: duringAd.filter((x) => !x.newRule).length,
    },
  );

  // 4. 廣告結束後不誤判
  const post = samples.at(-1);
  if (!(post.main && !post.main.paused && post.main.ct > 3)) throw new Error("廣告未在時限內結束");
  check("廣告結束後：新條件不成立（廣告 video 0×0、跳廣告鈕不可見）", !post.newRule, {
    ads: post.ads,
    skipVisible: post.skipVisible,
  });
  const after = await pressJ("廣告結束後按 J");
  check("廣告結束後按 J：currentTime 約 +90 秒", after.delta >= 88 && after.delta <= 93, {
    delta: after.delta,
    toast: after.after.toast,
  });
  save("finished");
} catch (error) {
  result.error = String(error?.stack ?? error).slice(0, 1000);
  save("error");
} finally {
  result.endedAt = new Date().toISOString();
  save(result.phase);
  await browser.close().catch(() => {});
}
const failed = result.checks.filter((c) => !c.pass).length;
console.log(
  `\n${result.checks.length - failed}/${result.checks.length} 通過${result.error ? `；錯誤：${result.error}` : ""}`,
);
process.exit(failed || result.error ? 1 : 0);
