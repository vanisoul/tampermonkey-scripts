// T272 補充探查：一般 watch（無 list 參數）播放中的按鍵、音量、Shift+? 快捷鍵清單、舊版 currentTime += 90 行為
// 執行：node youtube/research/site-probe/probe-followup.mjs  → followup-results.json、shortcuts-dialog.png
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";

const OUT = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VIDEO = process.argv[2] || "n61ULEU7CO0"; // 由 probe.mjs 的搜尋結果取得（公開影片）
const R = { startedAt: new Date().toISOString(), video: VIDEO };
const save = () => writeFileSync(join(OUT, "followup-results.json"), JSON.stringify(R, null, 2));

const browser = await chromium.launch({
  executablePath: "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const context = await browser.newContext({ locale: "zh-TW", timezoneId: "Asia/Taipei", viewport: { width: 1366, height: 860 } });
const page = await context.newPage();

const st = () =>
  page.evaluate(() => {
    const p = document.querySelector("#movie_player");
    const v = p.querySelector("video");
    return {
      vt: Math.round(v.currentTime * 100) / 100,
      api: Math.round(p.getCurrentTime() * 100) / 100,
      paused: v.paused,
      state: p.getPlayerState(),
      rs: v.readyState,
      vol: p.getVolume(),
      muted: p.isMuted?.(),
      ad: p.classList.contains("ad-showing"),
      active: document.activeElement?.id || document.activeElement?.tagName,
    };
  });
const waitContent = () =>
  page
    .waitForFunction(
      () => {
        const p = document.querySelector("#movie_player");
        const v = p?.querySelector("video");
        return p && v && !p.classList.contains("ad-showing") && v.readyState >= 2 && Math.abs(v.duration - p.getDuration()) < 2;
      },
      null,
      { timeout: 240000, polling: 1000 },
    )
    .then(() => true)
    .catch(() => false);

try {
  await page.goto(`https://www.youtube.com/watch?v=${VIDEO}`, { waitUntil: "domcontentloaded" });
  R.contentReady = await waitContent();
  await sleep(1500);

  // 1. Shift+? 站內快捷鍵清單
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.keyboard.press("Shift+Slash");
  await sleep(2000);
  R.shortcutsDialog = await page.evaluate(() => {
    const cands = [...document.querySelectorAll("tp-yt-paper-dialog, ytd-popup-container *[role=dialog], .ytp-keyboard-shortcuts, yt-dialog-view-model")].filter(
      (e) => e.getBoundingClientRect().width > 0,
    );
    return cands.map((e) => ({ tag: e.tagName.toLowerCase(), cls: e.className?.toString?.().slice(0, 80), text: e.innerText.slice(0, 4000) }));
  });
  await page.screenshot({ path: join(OUT, "shortcuts-dialog.png") });
  await page.keyboard.press("Escape");
  await sleep(800);
  save();

  // 2. 播放中按鍵（body 焦點），以 API 時間扣掉經過時間
  await page.evaluate(() => {
    const p = document.querySelector("#movie_player");
    p.seekTo(300, true);
    p.playVideo();
  });
  await sleep(4000);
  R.playingKeys = [];
  for (const key of ["h", "l", "j", "ArrowRight", "ArrowLeft"]) {
    await page.evaluate(() => document.activeElement?.blur?.());
    const b = await st();
    const t0 = Date.now();
    await page.keyboard.press(key);
    await sleep(1500);
    const a = await st();
    const el = (Date.now() - t0) / 1000;
    R.playingKeys.push({ key, before: b, after: a, elapsed: el, netApi: Math.round((a.api - b.api - (a.paused ? 0 : el)) * 10) / 10 });
  }
  save();

  // 3. k 暫停／播放（body 焦點）
  R.kToggle = [];
  for (let i = 0; i < 2; i++) {
    await page.evaluate(() => document.activeElement?.blur?.());
    const b = await st();
    await page.keyboard.press("k");
    await sleep(1200);
    R.kToggle.push({ before: b, after: await st() });
  }
  // 4. 音量：body 焦點 vs player 焦點
  R.volume = [];
  for (const focus of ["body", "player"]) {
    for (const key of ["ArrowDown", "ArrowUp"]) {
      await page.evaluate((f) => {
        if (f === "body") document.activeElement?.blur?.();
        else document.querySelector("#movie_player").focus();
      }, focus);
      const b = await st();
      const sy = await page.evaluate(() => scrollY);
      await page.keyboard.press(key);
      await sleep(800);
      R.volume.push({ focus, key, before: b.vol, after: (await st()).vol, scrollYBefore: sy, scrollYAfter: await page.evaluate(() => scrollY), active: b.active });
      await page.evaluate(() => scrollTo(0, 0));
    }
  }
  save();

  // 5. 重新載入，於「已緩衝範圍內」比較舊版直接寫 video.currentTime 與 player API
  //    （headless 下 seek 到未緩衝位置會長期停在 buffering / 播放器重置，見 playingKeys 與報告限制）
  await page.goto(`https://www.youtube.com/watch?v=${VIDEO}`, { waitUntil: "domcontentloaded" });
  R.contentReady2 = await waitContent();
  await sleep(6000);
  R.buffered = await page.evaluate(() => {
    const v = document.querySelector("#movie_player video");
    return [...Array(v.buffered.length).keys()].map((i) => [v.buffered.start(i), v.buffered.end(i)]);
  });
  R.legacy = [];
  const steps = [
    ["video.currentTime += 8", () => (document.querySelector("#movie_player video").currentTime += 8)],
    ["player.seekBy(-5)", () => document.querySelector("#movie_player").seekBy(-5)],
    ["player.seekTo(getCurrentTime()+5, true)", () => {
      const p = document.querySelector("#movie_player");
      p.seekTo(p.getCurrentTime() + 5, true);
    }],
  ];
  for (const [label, fn] of steps) {
    await page.evaluate(() => document.querySelector("#movie_player").pauseVideo());
    await sleep(800);
    const b = await st();
    await page.evaluate(fn);
    const samples = [];
    for (let i = 0; i < 4; i++) {
      await sleep(400);
      samples.push(await st());
    }
    const a = samples.at(-1);
    R.legacy.push({ label, before: b, samples, dApi: Math.round((a.api - b.api) * 10) / 10, dVideo: Math.round((a.vt - b.vt) * 10) / 10 });
  }
  // 直接寫 currentTime 後立刻按 YouTube 快捷鍵，觀察內部時間是否跟上
  await page.evaluate(() => {
    const v = document.querySelector("#movie_player video");
    v.currentTime = 4;
  });
  await sleep(600);
  const b = await st();
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.keyboard.press("ArrowRight");
  await sleep(800);
  R.directWriteThenArrow = { before: b, after: await st() };
  save();

  // 6. 在 window capture 階段對 ArrowRight 做 stopPropagation / preventDefault / stopImmediatePropagation，觀察 YouTube 是否仍快轉 5 秒
  R.intercept = [];
  for (const mode of ["none", "stopPropagation", "preventDefault", "stopImmediatePropagation", "document-capture-stopPropagation"]) {
    await page.evaluate((mode) => {
      const p = document.querySelector("#movie_player");
      p.pauseVideo();
      p.seekTo(4, true);
      window.__h = (e) => {
        if (e.key !== "ArrowRight") return;
        if (mode === "stopPropagation" || mode === "document-capture-stopPropagation") e.stopPropagation();
        if (mode === "preventDefault") e.preventDefault();
        if (mode === "stopImmediatePropagation") e.stopImmediatePropagation();
      };
      window.__hTarget = mode.startsWith("document") ? document : window;
      if (mode !== "none") window.__hTarget.addEventListener("keydown", window.__h, true);
      document.activeElement?.blur?.();
    }, mode);
    await sleep(800);
    const b = await st();
    await page.keyboard.press("ArrowRight");
    await sleep(800);
    const a = await st();
    await page.evaluate(() => window.__hTarget.removeEventListener("keydown", window.__h, true));
    R.intercept.push({ mode, before: b.api, after: a.api, d: Math.round((a.api - b.api) * 10) / 10 });
  }
  save();
} catch (e) {
  R.error = String(e?.stack || e);
}
R.finishedAt = new Date().toISOString();
save();
await context.close();
await browser.close();
console.log("followup done");
