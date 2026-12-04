// A2：本機 fixture 驗證（F1–F3、設定視窗、吐司）
// 用法：node ani-gamer/research/verify/run-fixture.mjs
// 需要：ffmpeg（產生測試影片到 /tmp）、既有 Playwright 模組與 Chromium（不另行安裝）。
import { execFileSync } from "node:child_process";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PW = process.env.PW_MODULE ?? "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";
const CHROME = process.env.PW_CHROME ?? "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome";
const { chromium } = await import(PW);

const here = dirname(fileURLToPath(import.meta.url));
const userscriptPath = process.env.USERSCRIPT ?? join(here, "..", "..", "ani-gamer-player.user.js");
const userscript = `${readFileSync(userscriptPath, "utf8")}\n//# sourceURL=ani-gamer-player.user.js`;
const fixtureHtml = readFileSync(join(here, "fixture.html"));
const gmMockPath = join(here, "gm-mock.js");

// 200 秒、160x90、5fps 的 VP8 測試影片
const videoPath = "/tmp/ani-gamer-fixture-200s.webm";
if (!existsSync(videoPath)) {
  execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "testsrc=size=160x90:rate=5",
    "-t",
    "200",
    "-c:v",
    "libvpx",
    "-b:v",
    "40k",
    videoPath,
  ]);
}

const server = createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/animeVideo.php") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(fixtureHtml);
    return;
  }
  if (url.pathname === "/video.webm") {
    const size = statSync(videoPath).size;
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? "");
    if (m) {
      const start = m[1] ? Number(m[1]) : 0;
      const end = m[2] ? Number(m[2]) : size - 1;
      res.writeHead(206, {
        "content-type": "video/webm",
        "accept-ranges": "bytes",
        "content-range": `bytes ${start}-${end}/${size}`,
        "content-length": end - start + 1,
      });
      createReadStream(videoPath, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { "content-type": "video/webm", "accept-ranges": "bytes", "content-length": size });
      createReadStream(videoPath).pipe(res);
    }
    return;
  }
  res.writeHead(404).end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const results = [];
const check = (name, pass, detail) => {
  results.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail === undefined ? "" : `  ${JSON.stringify(detail)}`}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openPage({ preset = {}, query = "", injectEarly = false } = {}) {
  const context = await browser.newContext({ locale: "zh-TW" });
  const page = await context.newPage();
  const errors = [];
  const dialogs = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("dialog", async (d) => {
    dialogs.push(d.type());
    await d.dismiss();
  });
  await page.addInitScript(`window.__gmPreset = ${JSON.stringify(preset)};`);
  await page.addInitScript({ path: gmMockPath });
  await page.goto(`${base}/animeVideo.php?sn=1${query}`, { waitUntil: injectEarly ? "domcontentloaded" : "load" });
  await page.addScriptTag({ content: userscript });
  return { context, page, errors, dialogs };
}

const video = (page, expr) =>
  page.evaluate(`(() => { const v = document.getElementById("ani_video_html5_api"); return ${expr}; })()`);
const waitMeta = (page) => page.waitForFunction(() => document.getElementById("ani_video_html5_api")?.readyState >= 1);
const toastText = (page) =>
  page.evaluate(() => {
    const host = document.querySelector('[data-ani-player="toast"]');
    const box = host?.shadowRoot.querySelector(".toast");
    return box
      ? {
          text: box.textContent,
          show: box.classList.contains("show"),
          live: box.getAttribute("aria-live"),
          parent: host.parentNode.nodeName,
        }
      : null;
  });
const settingsValue = (page) => page.evaluate(() => window.__gm.store.get("aniPlayer.settings"));
const playAndSettle = async (page) => {
  await video(page, "v.play()");
  await page.waitForFunction(() => !document.getElementById("ani_video_html5_api").paused);
  await sleep(200);
};
const waitMainPlaying = async (page, ep) => {
  await page.waitForFunction((e) => {
    const v = document.getElementById("ani_video_html5_api");
    const p = document.getElementById("ani_video");
    return v.src.includes(`main=${e}`) && !v.paused && !p.classList.contains("vjs-anigamer-m3u8-ad-playing");
  }, ep);
  await sleep(200);
};
/** 站方換集：changeSrc（記 Al）→ VAST 廣告 → 正片（videoLoaded 還原 Al 再 play） */
const siteEpisode = async (page, ep) => {
  await page.evaluate(() => window.__site.changeSrc());
  const al = await page.evaluate(() => window.__site.Al);
  await page.evaluate(() => window.__site.playVastAd());
  await page.waitForFunction(
    () =>
      document.getElementById("ani_video").classList.contains("vjs-ad-playing") &&
      !document.getElementById("ani_video_html5_api").paused,
  );
  await sleep(200);
  const adRate = await video(page, "v.playbackRate");
  await page.evaluate((e) => window.__site.playMain(e), ep);
  await waitMainPlaying(page, ep);
  const mainRate = await video(page, "v.playbackRate");
  return { al, adRate, mainRate };
};
const recordDefaultPrevented = (page) =>
  page.evaluate(() => {
    window.__lastPrevented = null;
    window.addEventListener("keydown", (e) => {
      window.__lastPrevented = e.defaultPrevented;
    });
  });

try {
  // ------------------------------------------------------------------ 主流程
  {
    const { context, page, errors, dialogs } = await openPage();
    await waitMeta(page);
    await recordDefaultPrevented(page);

    check("載入無錯誤", errors.length === 0, errors);
    check(
      "選單註冊 3 項",
      (await page.evaluate(() => window.__gm.menuTitles())).length === 3,
      await page.evaluate(() => window.__gm.menuTitles()),
    );
    check("沒有 setInterval", (await page.evaluate(() => window.__gm.log.intervals.length)) === 0);

    // F2 預設速度：注入時 loadedmetadata 已發生（document-idle），由 playing 套用 1.5
    check(
      "F2 注入前已載入時尚未改速（只在事件時套用）",
      (await video(page, "v.playbackRate")) === 1,
      await video(page, "v.playbackRate"),
    );
    await video(page, "v.play()");
    await page.waitForFunction(() => !document.getElementById("ani_video_html5_api").paused);
    await sleep(100);
    check(
      "F2 playing 套用預設 1.5x",
      (await video(page, "v.playbackRate")) === 1.5,
      await video(page, "v.playbackRate"),
    );
    await video(page, "(v.pause(), true)");
    await page.evaluate(() => window.__site.changeEpisode(1));
    await waitMeta(page);
    await video(page, "(v.playbackRate = 1, true)");
    await page.evaluate(() => window.__site.changeEpisode(1));
    await waitMeta(page);
    await sleep(50);
    check(
      "F2 loadedmetadata 套用預設 1.5x",
      (await video(page, "v.playbackRate")) === 1.5,
      await video(page, "v.playbackRate"),
    );

    // F3 預設關閉：遮罩存在但不點
    await sleep(300);
    check(
      "F3 預設關閉時不點 #adult",
      (await page.evaluate(() => window.__site.adultClicks)) === 0 &&
        (await page.evaluate(() => !!document.getElementById("adult"))),
    );

    // F1 快轉
    await page.focus("#ani_video");
    await video(page, "(v.currentTime = 10, true)");
    await page.waitForFunction(() => !document.getElementById("ani_video_html5_api").seeking);
    await page.keyboard.press("j");
    check("F1 J 快轉 +90 秒", (await video(page, "v.currentTime")) === 100, await video(page, "v.currentTime"));
    check("F1 命中時 preventDefault", (await page.evaluate(() => window.__lastPrevented)) === true);
    const t1 = await toastText(page);
    check(
      "吐司「⏩ +90 秒」、aria-live=polite、掛在 HTML",
      t1?.text === "⏩ +90 秒" && t1.show && t1.live === "polite" && t1.parent === "HTML",
      t1,
    );
    await sleep(2300);
    check("吐司約 2 秒後消失", (await toastText(page))?.show === false);

    // 大寫 J（Shift）也觸發
    await video(page, "(v.currentTime = 10, true)");
    await page.keyboard.press("Shift+J");
    check("F1 不分大小寫（Shift+J）", (await video(page, "v.currentTime")) === 100, await video(page, "v.currentTime"));

    // Ctrl+J / Alt+J / Meta+J 不觸發
    for (const mod of ["Control", "Alt", "Meta"]) {
      await video(page, "(v.currentTime = 10, true)");
      await page.keyboard.press(`${mod}+j`);
      check(`F1 ${mod}+J 不觸發`, (await video(page, "v.currentTime")) === 10, await video(page, "v.currentTime"));
    }
    // 沒命中時不 preventDefault（按 k）
    await page.keyboard.press("k");
    check("F1 非快轉鍵不 preventDefault", (await page.evaluate(() => window.__lastPrevented)) === false);

    // 輸入框內不觸發
    for (const sel of ["#danmutxt", "#editable"]) {
      await video(page, "(v.currentTime = 10, true)");
      await page.focus(sel);
      await page.keyboard.press("j");
      check(`F1 ${sel} 內不觸發`, (await video(page, "v.currentTime")) === 10, await video(page, "v.currentTime"));
    }
    await page.evaluate(() => {
      document.getElementById("danmutxt").value = "";
    });

    // isComposing 不觸發
    await video(page, "(v.currentTime = 10, true)");
    await page.evaluate(() =>
      document
        .getElementById("ani_video")
        .dispatchEvent(new KeyboardEvent("keydown", { key: "j", bubbles: true, isComposing: true })),
    );
    check("F1 isComposing 不觸發", (await video(page, "v.currentTime")) === 10);

    // 長按不連跳：第 1 次 down 觸發，之後 repeat=true 不觸發
    await page.focus("#ani_video");
    await video(page, "(v.currentTime = 10, true)");
    await page.keyboard.down("j");
    await page.keyboard.down("j");
    await page.keyboard.down("j");
    await page.keyboard.up("j");
    check(
      "F1 長按不連跳（只 +90 一次）",
      (await video(page, "v.currentTime")) === 100,
      await video(page, "v.currentTime"),
    );

    // 片尾夾住
    const dur = await video(page, "v.duration");
    await video(page, `(v.currentTime = ${dur - 30}, true)`);
    await page.keyboard.press("j");
    check("F1 片尾夾到 duration-1", Math.abs((await video(page, "v.currentTime")) - (dur - 1)) < 1e-6, {
      dur,
      t: await video(page, "v.currentTime"),
    });
    await recordDefaultPrevented(page);
    await page.keyboard.press("j");
    check(
      "F1 已在 duration-1 時不動作、不 preventDefault",
      Math.abs((await video(page, "v.currentTime")) - (dur - 1)) < 1e-6 &&
        (await page.evaluate(() => window.__lastPrevented)) === false,
    );

    // ---------------------------------------------------------------- 廣告判斷（3 個 class）
    for (const cls of ["vjs-ad-playing", "vjs-anigamer-m3u8-ad-playing", "vjs-anigamer-ad-playing"]) {
      await page.evaluate((c) => document.getElementById("ani_video").classList.add(c), cls);
      await video(page, "(v.currentTime = 10, true)");
      await page.keyboard.press("j");
      check(`F1 廣告中（${cls}）不快轉`, (await video(page, "v.currentTime")) === 10);
      await page.evaluate((c) => document.getElementById("ani_video").classList.remove(c), cls);
    }
    // 廣告 class 先加再換 src：loadedmetadata/playing 不套用
    await page.evaluate(() => document.getElementById("ani_video").classList.add("vjs-ad-playing"));
    await video(page, "(v.playbackRate = 1, true)");
    await page.evaluate(() => window.__site.changeEpisode(99));
    await waitMeta(page);
    await playAndSettle(page);
    check(
      "F2 廣告中不設定速度（維持 1x）",
      (await video(page, "v.playbackRate")) === 1,
      await video(page, "v.playbackRate"),
    );
    await video(page, "(v.pause(), true)");
    await page.evaluate(() => document.getElementById("ani_video").classList.remove("vjs-ad-playing"));

    // ---------------------------------------------------------------- 站方事件順序（審查附錄 A）
    // 重新整理後第一集：Al=1，VAST 廣告 → 正片（videoLoaded 還原 Al 再 play）
    const vast1 = await siteEpisode(page, "1");
    check("站方順序 H2：VAST 廣告維持原速 1x（未加速）", vast1.adRate === 1, vast1);
    check("站方順序 H1：第一集正片為 1.5x（站方還原 Al=1 不算手動）", vast1.mainRate === 1.5, vast1);
    // VIP（無廣告）：正片 loadedmetadata 時腳本先套用 1.5，站方再還原 Al=1（重新整理後的初始值）
    await page.evaluate(() => {
      window.__site.Al = 1;
      window.__site.playMain("vip1");
    });
    await waitMainPlaying(page, "vip1");
    check("站方順序 H1：VIP 無廣告第一集（還原 Al=1）仍為 1.5x", (await video(page, "v.playbackRate")) === 1.5);
    await video(page, "(v.pause(), true)");
    await playAndSettle(page);
    check("站方順序：暫停再播放仍為 1.5x", (await video(page, "v.playbackRate")) === 1.5);
    await video(page, "(v.pause(), true)");
    check(
      "站方順序：沒有寫入設定、沒有吐司「已存為預設」",
      (await settingsValue(page)) === undefined && !String((await toastText(page))?.text).startsWith("已存為預設"),
    );

    // VAST 廣告中按 J、按 Shift+. 都不作用
    await page.evaluate(() => window.__site.changeSrc());
    await page.evaluate(() => window.__site.playVastAd());
    await page.waitForFunction(
      () =>
        document.getElementById("ani_video").classList.contains("vjs-ad-playing") &&
        !document.getElementById("ani_video_html5_api").paused,
    );
    await page.focus("#ani_video");
    const adT0 = await video(page, "v.currentTime");
    await page.keyboard.press("j");
    check("站方順序：VAST 廣告中按 J 不快轉", (await video(page, "v.currentTime")) < adT0 + 5);
    await page.keyboard.press("Shift+Period");
    await sleep(100);
    const adRate = await video(page, "v.playbackRate");
    await page.evaluate(() => window.__site.playMain("1b"));
    await waitMainPlaying(page, "1b");
    check("站方順序：廣告中 Shift+. 不算手動（正片仍套用 1.5x）", (await video(page, "v.playbackRate")) === 1.5, {
      adRate,
    });
    await video(page, "(v.pause(), true)");

    // IMA：只有 m3u8 廣告 class
    await page.evaluate(() => window.__site.startImaAd());
    await video(page, "(v.currentTime = 0, true)");
    await page.keyboard.press("j");
    check("站方順序 M4：IMA 期間（只有 m3u8 class）按 J 不快轉", (await video(page, "v.currentTime")) === 0);
    await page.evaluate(() => window.__site.endImaAd());

    // ---------------------------------------------------------------- 手動調速（記住關）
    await playAndSettle(page);
    await page.focus("#ani_video");
    await page.keyboard.press("Shift+Period");
    await sleep(100);
    check("手動 Shift+. → 1.75x", (await video(page, "v.playbackRate")) === 1.75);
    await video(page, "(v.pause(), true)");
    await playAndSettle(page);
    check(
      "F2 手動 1.75x 後 playing 不覆蓋",
      (await video(page, "v.playbackRate")) === 1.75,
      await video(page, "v.playbackRate"),
    );
    await video(page, "(v.pause(), true)");
    check("F2 記住關閉時不寫入設定", (await settingsValue(page)) === undefined, await settingsValue(page));
    // M2：SPA 換集時站方帶入 Al=1.75，仍回到預設（調速後 1 秒內就換集；換 src 會清除意圖）
    const ep2 = await siteEpisode(page, "2");
    check("站方順序 M2：手動 1.75x 後換集（Al=1.75）回到 1.5x", ep2.mainRate === 1.5 && ep2.al === 1.75, ep2);
    // 播放器速度選單
    await page.click('.vjs-playback-rate [data-rate="2"]');
    await sleep(100);
    await video(page, "(v.pause(), true)");
    await playAndSettle(page);
    check("F2 速度選單點 2x 算手動，playing 不覆蓋", (await video(page, "v.playbackRate")) === 2);
    await video(page, "(v.pause(), true)");
    await page.evaluate(() => window.__site.changeEpisode(3));
    await waitMeta(page);
    await sleep(50);
    check(
      "F2 換 src 後回到預設 1.5x",
      (await video(page, "v.playbackRate")) === 1.5,
      await video(page, "v.playbackRate"),
    );
    // 沒有意圖的 ratechange 不算手動（先等上一個意圖超過 1 秒）
    await sleep(1100);
    await video(page, "(v.playbackRate = 1, true)");
    await sleep(50);
    await playAndSettle(page);
    check(
      "F2 沒有使用者意圖的 ratechange 不算手動（playing 重新套用 1.5x）",
      (await video(page, "v.playbackRate")) === 1.5,
    );
    await video(page, "(v.pause(), true)");
    // 意圖時間窗：輸入框內 Shift+.（站方不調速）後 1 秒內才算
    await page.focus("#danmutxt");
    await page.keyboard.press("Shift+Period");
    await sleep(1200);
    await video(page, "(v.playbackRate = 1.25, true)");
    await sleep(50);
    await playAndSettle(page);
    check("F2 意圖超過 1 秒後的 ratechange 不算手動", (await video(page, "v.playbackRate")) === 1.5);
    await video(page, "(v.pause(), true)");
    await page.keyboard.press("Shift+Period");
    await video(page, "(v.playbackRate = 1.25, true)");
    await sleep(50);
    await playAndSettle(page);
    check("F2 意圖 1 秒內的 ratechange 算手動", (await video(page, "v.playbackRate")) === 1.25);
    await video(page, "(v.pause(), true)");
    await page.evaluate(() => {
      document.getElementById("danmutxt").value = "";
    });
    // R1：鍵盤操作速度選單（Enter／Space，不產生 DOM click）算手動
    for (const [key, rate, ep] of [
      ["Enter", 1.25, "r1a"],
      ["Space", 2, "r1b"],
    ]) {
      await page.evaluate((e) => window.__site.changeEpisode(e), ep);
      await waitMeta(page);
      await playAndSettle(page);
      await page.focus(`.vjs-playback-rate [data-rate="${rate}"]`);
      await page.keyboard.press(key);
      await sleep(100);
      const afterKey = await video(page, "v.playbackRate");
      await video(page, "(v.pause(), true)");
      await playAndSettle(page);
      check(
        `R1 速度選單上按 ${key} 選 ${rate}x 算手動（playing 不覆蓋）`,
        afterKey === rate && (await video(page, "v.playbackRate")) === rate,
        { afterKey, now: await video(page, "v.playbackRate") },
      );
      await video(page, "(v.pause(), true)");
    }
    // R1：合成（isTrusted=false）的 Enter 不算意圖
    await page.evaluate(() => window.__site.changeEpisode("r1c"));
    await waitMeta(page);
    await playAndSettle(page);
    await page.evaluate(() =>
      document
        .querySelector('.vjs-playback-rate [data-rate="2"]')
        .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })),
    );
    await sleep(100);
    await video(page, "(v.pause(), true)");
    await playAndSettle(page);
    check(
      "R1 合成的 Enter（isTrusted=false）不算意圖（playing 重新套用 1.5x）",
      (await video(page, "v.playbackRate")) === 1.5,
    );
    await video(page, "(v.pause(), true)");
    // R1：非速度選單上的 Enter 不算意圖
    await page.focus("#other-control");
    await page.keyboard.press("Enter");
    await video(page, "(v.playbackRate = 1, true)");
    await sleep(50);
    await playAndSettle(page);
    check("R1 非速度選單上的 Enter 不算意圖（playing 重新套用 1.5x）", (await video(page, "v.playbackRate")) === 1.5);
    // R1：非速度選單上（控制列的其他按鈕）的 Space 長按不算意圖
    await page.focus("#other-control");
    await page.keyboard.down("Space");
    await sleep(500);
    const otherHold = await video(page, "v.playbackRate");
    await page.keyboard.up("Space");
    await sleep(100);
    await video(page, "(v.pause(), true)");
    await playAndSettle(page);
    check(
      "R1 非速度選單上的 Space 長按（2x → 還原）不算意圖，仍為 1.5x",
      otherHold === 2 && (await video(page, "v.playbackRate")) === 1.5,
      { otherHold },
    );
    await video(page, "(v.pause(), true)");
    // M1：Space 長按（記住關）不會留下本集手動速度
    await page.evaluate(() => window.__site.changeEpisode(4));
    await waitMeta(page);
    await playAndSettle(page);
    await page.focus("#ani_video");
    await page.keyboard.down("Space");
    await sleep(500);
    const holdRate = await video(page, "v.playbackRate");
    await page.keyboard.up("Space");
    await sleep(100);
    await video(page, "(v.pause(), true)");
    await playAndSettle(page);
    check(
      "站方順序 M1：Space 長按 2x、放開還原，之後仍為 1.5x",
      holdRate === 2 && (await video(page, "v.playbackRate")) === 1.5,
      { holdRate },
    );
    await video(page, "(v.pause(), true)");

    // ---------------------------------------------------------------- 手動調速（記住開）
    await page.evaluate(() => window.__gm.clickMenu("手動調速存為預設"));
    const tRem = await toastText(page);
    check("選單切換「手動調速存為預設」並顯示吐司", tRem?.text === "手動調速存為預設：開", tRem);
    check(
      "選單標題更新且仍只有 3 項",
      JSON.stringify(await page.evaluate(() => window.__gm.menuTitles())) ===
        JSON.stringify(["⚙️ 設定…", "自動同意分級提示：關", "手動調速存為預設：開"]),
      await page.evaluate(() => window.__gm.menuTitles()),
    );
    // 站方順序下（記住開）第一集仍為 1.5x，且不寫入
    const setBefore = await page.evaluate(() => window.__gm.log.setValueCalls);
    const ep5 = await siteEpisode(page, "5");
    check(
      "站方順序 H1（記住開）：廣告 1x、正片 1.5x、不把 Al 存成預設",
      ep5.adRate === 1 &&
        ep5.mainRate === 1.5 &&
        (await page.evaluate(() => window.__gm.log.setValueCalls)) === setBefore,
      ep5,
    );
    await page.evaluate(() => {
      window.__site.Al = 1;
      window.__site.playMain("vip2");
    });
    await waitMainPlaying(page, "vip2");
    check(
      "站方順序 H1（記住開）：VIP 第一集 1.5x、不把 Al=1 存成預設",
      (await video(page, "v.playbackRate")) === 1.5 &&
        (await page.evaluate(() => window.__gm.log.setValueCalls)) === setBefore,
    );
    await video(page, "(v.pause(), true)");
    // M1：Space 長按（記住開）不寫入、不出現「已存為預設」
    await page.evaluate(() => window.__site.changeEpisode(6));
    await waitMeta(page);
    await playAndSettle(page);
    await page.focus("#ani_video");
    await page.keyboard.down("Space");
    await sleep(500);
    await page.keyboard.up("Space");
    await sleep(100);
    check(
      "站方順序 M1（記住開）：Space 長按不寫入設定、沒有「已存為預設」吐司",
      (await page.evaluate(() => window.__gm.log.setValueCalls)) === setBefore &&
        !String((await toastText(page))?.text).startsWith("已存為預設"),
      await toastText(page),
    );
    await video(page, "(v.pause(), true)");
    // Shift+. 存成預設
    await page.keyboard.press("Shift+Period");
    await sleep(100);
    const sv = await settingsValue(page);
    check("F2 記住開啟：Shift+. 1.75x 存為 defaultRate", sv?.defaultRate === 1.75, sv);
    const t2 = await toastText(page);
    check("吐司「已存為預設速度 1.75x」", t2?.text === "已存為預設速度 1.75x", t2);
    await page.click('.vjs-playback-rate [data-rate="2"]');
    await sleep(100);
    check(
      "吐司「已存為預設速度 2x」（速度選單）",
      (await toastText(page))?.text === "已存為預設速度 2x" && (await settingsValue(page))?.defaultRate === 2,
    );
    await page.click('.vjs-playback-rate [data-rate="8"]');
    await sleep(100);
    check(
      "F2 記住開啟：範圍外 8x 夾到 5（並立即套用 5x）",
      (await settingsValue(page))?.defaultRate === 5 && (await video(page, "v.playbackRate")) === 5,
      { saved: await settingsValue(page), rate: await video(page, "v.playbackRate") },
    );
    const ep7 = await siteEpisode(page, "7");
    check("站方順序：換集後套用新的預設 5x（廣告仍原速）", ep7.mainRate === 5 && ep7.adRate === 1, ep7);
    await video(page, "(v.pause(), true)");

    // ---------------------------------------------------------------- M3：defaultRate 變更立即套用
    await page.evaluate(() => window.__gm.clickMenu("手動調速存為預設")); // 關
    await page.evaluate(() => window.__gm.clickMenu("⚙️ 設定"));
    await page.locator('[data-ani-player="settings"] #defaultRate').fill("2");
    await page.locator('[data-ani-player="settings"] #save').click();
    check("M3 設定視窗改預設 2x，本集立即套用", (await video(page, "v.playbackRate")) === 2);
    await page.evaluate(() => {
      const s = window.__gm.store.get("aniPlayer.settings");
      window.__gm.remoteSet("aniPlayer.settings", { ...s, defaultRate: 1.25 });
    });
    check("M3 其他分頁改預設 1.25x，本分頁立即套用", (await video(page, "v.playbackRate")) === 1.25);
    // 本集已有手動速度：不覆蓋
    await page.focus("#ani_video");
    await page.keyboard.press("Shift+Period");
    await sleep(100);
    await page.evaluate(() => {
      const s = window.__gm.store.get("aniPlayer.settings");
      window.__gm.remoteSet("aniPlayer.settings", { ...s, defaultRate: 3 });
    });
    check("M3 本集有手動速度時不立即覆蓋", (await video(page, "v.playbackRate")) === 1.5);
    // 播廣告時：不套用
    await page.evaluate(() => window.__site.startImaAd());
    await page.evaluate(() => window.__site.changeEpisode(8));
    await waitMeta(page);
    await video(page, "(v.playbackRate = 1, true)");
    await page.evaluate(() => {
      const s = window.__gm.store.get("aniPlayer.settings");
      window.__gm.remoteSet("aniPlayer.settings", { ...s, defaultRate: 4 });
    });
    check("M3 播廣告時不立即套用", (await video(page, "v.playbackRate")) === 1);
    await page.evaluate(() => window.__site.endImaAd());
    // 還原成後續測試預期的狀態：記住開、預設 5
    await page.evaluate(() => {
      const s = window.__gm.store.get("aniPlayer.settings");
      window.__gm.remoteSet("aniPlayer.settings", { ...s, defaultRate: 5, rememberManualRate: true });
    });

    // F3 開啟：點一次；遮罩重建後再點一次；關閉後不點
    await page.evaluate(() => window.__site.buildAgeGate());
    await page.evaluate(() => window.__gm.clickMenu("自動同意分級提示"));
    await sleep(50);
    check("F3 開啟時立即檢查並點擊既有遮罩", (await page.evaluate(() => window.__site.adultClicks)) === 1);
    check("F3 選單切換吐司", (await toastText(page))?.text === "自動同意分級提示：開");
    await page.evaluate(() => window.__site.changeEpisode(5));
    await sleep(100);
    check("F3 遮罩重建後再點一次", (await page.evaluate(() => window.__site.adultClicks)) === 2);
    // 同一元素不重複點：建立一個不會自行移除的遮罩
    await page.evaluate(() => {
      const r = document.createElement("div");
      r.className = "R18";
      r.innerHTML = '<button id="adult">同意</button>';
      r.firstChild.addEventListener("click", () => window.__site.adultClicks++);
      document.getElementById("ani_video").appendChild(r);
    });
    await sleep(50);
    await page.evaluate(() => document.getElementById("ani_video").appendChild(document.createElement("span")));
    await page.evaluate(() => document.getElementById("ani_video").appendChild(document.createElement("span")));
    await sleep(50);
    check("F3 同一個元素只點一次（WeakSet）", (await page.evaluate(() => window.__site.adultClicks)) === 3);
    await page.evaluate(() => document.querySelector("#ani_video .R18")?.remove());
    // 不可見的 #adult 不點
    await page.evaluate(() => {
      const r = document.createElement("div");
      r.className = "R18";
      r.style.display = "none";
      r.innerHTML = '<button id="adult">同意</button>';
      r.firstChild.addEventListener("click", () => window.__site.adultClicks++);
      document.getElementById("ani_video").appendChild(r);
    });
    await sleep(50);
    check("F3 不可見（offsetParent=null）不點", (await page.evaluate(() => window.__site.adultClicks)) === 3);
    await page.evaluate(() => document.querySelector("#ani_video .R18")?.remove());
    await page.evaluate(() => window.__gm.clickMenu("自動同意分級提示"));
    await page.evaluate(() => window.__site.buildAgeGate());
    await sleep(100);
    check("F3 關閉後中斷 observer，不再點", (await page.evaluate(() => window.__site.adultClicks)) === 3);

    // 設定視窗
    const activeId = () => page.evaluate(() => document.activeElement?.id ?? null);
    await page.focus("#ani_video");
    await page.evaluate(() => window.__gm.clickMenu("⚙️ 設定"));
    const dlg = page.locator('[data-ani-player="settings"]');
    check(
      "設定視窗掛在 documentElement 的 Shadow DOM",
      await page.evaluate(() => {
        const h = document.querySelector('[data-ani-player="settings"]');
        return h?.parentNode === document.documentElement && !!h.shadowRoot;
      }),
    );
    check(
      "設定視窗帶入目前值",
      JSON.stringify(
        await page.evaluate(() => {
          const r = document.querySelector('[data-ani-player="settings"]').shadowRoot;
          return [
            r.getElementById("skipKey").value,
            r.getElementById("skipSeconds").value,
            r.getElementById("defaultRate").value,
            r.getElementById("rememberManualRate").checked,
            r.getElementById("autoAgreeAgeGate").checked,
          ];
        }),
      ) === JSON.stringify(["j", "90", "5", true, false]),
    );
    // 視窗內按 j：不快轉，也不傳到站方 window 監聽
    await video(page, "(v.currentTime = 10, true)");
    const beforeKeys = await page.evaluate(() => window.__site.windowKeydowns.length);
    await dlg.locator("#skipKey").fill("");
    await dlg.locator("#skipKey").press("j");
    await dlg.locator("#skipSeconds").press("j");
    check("設定視窗內按 j 不快轉", (await video(page, "v.currentTime")) === 10);
    check(
      "設定視窗內鍵盤事件不傳到站方",
      (await page.evaluate(() => window.__site.windowKeydowns.length)) === beforeKeys,
    );
    // 驗證錯誤：行內提示、不用 alert
    await dlg.locator("#skipKey").fill("f");
    await dlg.locator("#skipSeconds").fill("0");
    await dlg.locator("#defaultRate").fill("9");
    await dlg.locator("#save").click();
    const errs = await page.evaluate(() => {
      const r = document.querySelector('[data-ani-player="settings"]').shadowRoot;
      return ["skipKey", "skipSeconds", "defaultRate"].map((id) => r.getElementById(`${id}-error`).textContent);
    });
    check(
      "設定驗證錯誤以行內文字顯示",
      errs.every((t) => t.length > 0) &&
        dialogs.length === 0 &&
        (await page.evaluate(() => window.__gm.log.alerts)) === 0,
      errs,
    );
    check("驗證失敗時視窗仍開著、未寫入", (await dlg.count()) === 1 && (await settingsValue(page))?.skipKey === "j");
    for (const [key, ok] of [
      ["ab", false],
      [" ", false],
      ["5", false],
      [",", false],
      ["<", false],
      [">", false],
      ["K", true],
    ]) {
      await dlg.locator("#skipKey").fill(key);
      await dlg.locator("#skipSeconds").fill("1.5");
      await dlg.locator("#save").click();
      const msg = await page.evaluate(
        () =>
          document.querySelector('[data-ani-player="settings"]')?.shadowRoot.getElementById("skipKey-error")
            .textContent,
      );
      check(`快轉鍵「${key}」${ok ? "合法" : "不合法"}`, ok ? msg === "" : msg.length > 0, msg);
    }
    // 成功儲存
    await dlg.locator("#skipKey").fill("K");
    await dlg.locator("#skipSeconds").fill("30");
    await dlg.locator("#defaultRate").fill("1.234");
    await dlg.locator("#save").click();
    const saved = await settingsValue(page);
    check(
      "儲存：快轉鍵轉小寫、速度四捨五入到 2 位",
      (await dlg.count()) === 0 && saved.skipKey === "k" && saved.skipSeconds === 30 && saved.defaultRate === 1.23,
      saved,
    );
    check("L2 儲存關閉後焦點還給 #ani_video", (await activeId()) === "ani_video", await activeId());
    await video(page, "(v.currentTime = 10, true)");
    await page.keyboard.press("k");
    check(
      "新快轉鍵 K、30 秒生效",
      (await video(page, "v.currentTime")) === 40 && (await toastText(page))?.text === "⏩ +30 秒",
    );
    // Esc 與取消
    await page.evaluate(() => window.__gm.clickMenu("⚙️ 設定"));
    await dlg.locator("#skipSeconds").press("Escape");
    check("Esc 關閉設定視窗", (await dlg.count()) === 0);
    check("L2 Esc 關閉後焦點還給 #ani_video", (await activeId()) === "ani_video", await activeId());
    await page.focus("#danmutxt");
    await page.evaluate(() => window.__gm.clickMenu("⚙️ 設定"));
    await dlg.locator("#skipSeconds").fill("77");
    await dlg.locator("#cancel").click();
    check("取消關閉且不儲存", (await dlg.count()) === 0 && (await settingsValue(page)).skipSeconds === 30);
    check("L2 取消關閉後焦點還給原本的 #danmutxt", (await activeId()) === "danmutxt", await activeId());
    await page.focus("#ani_video");

    // 其他分頁修改設定 → 同步
    const regBefore = await page.evaluate(() => window.__gm.log.registerCalls);
    const clicksBeforeRemote = await page.evaluate(() => window.__site.adultClicks);
    await page.evaluate(() =>
      window.__gm.remoteSet("aniPlayer.settings", {
        skipKey: "l",
        skipSeconds: 60,
        defaultRate: 1.25,
        rememberManualRate: false,
        autoAgreeAgeGate: true,
      }),
    );
    await video(page, "(v.currentTime = 10, true)");
    await page.keyboard.press("l");
    check("其他分頁設定同步：新快轉鍵 L 60 秒", (await video(page, "v.currentTime")) === 70);
    check(
      "其他分頁設定同步：選單重新註冊",
      JSON.stringify(await page.evaluate(() => window.__gm.menuTitles())) ===
        JSON.stringify(["⚙️ 設定…", "自動同意分級提示：開", "手動調速存為預設：關"]) &&
        (await page.evaluate(() => window.__gm.log.registerCalls)) === regBefore + 3,
    );
    await page.evaluate(() => window.__site.buildAgeGate());
    await sleep(100);
    // 關閉期間重建的遮罩仍在：啟用時先點它（+1），重建後再點新的（+1）
    check(
      "其他分頁開啟自動同意 → 本分頁開始點",
      (await page.evaluate(() => window.__site.adultClicks)) === clicksBeforeRemote + 2,
      { before: clicksBeforeRemote, after: await page.evaluate(() => window.__site.adultClicks) },
    );

    // 全螢幕：整頁（HTML）時吐司留在 HTML；只有播放器時移進 fullscreenElement
    await page.click("#fs");
    await page.waitForFunction(() => document.fullscreenElement === document.documentElement);
    await page.keyboard.press("l");
    check("整頁全螢幕時吐司留在 HTML", (await toastText(page))?.parent === "HTML", await toastText(page));
    await page.evaluate(() => document.exitFullscreen());
    await page.waitForFunction(() => !document.fullscreenElement);
    await page.click("#fs-player", { force: true });
    await page.waitForFunction(() => document.fullscreenElement?.id === "ani_video");
    await video(page, "(v.currentTime = 10, true)");
    await page.keyboard.press("l");
    check(
      "元素全螢幕時吐司移進 fullscreenElement",
      (await toastText(page))?.parent === "VIDEO-JS",
      await toastText(page),
    );
    await page.evaluate(() => document.exitFullscreen());
    await page.waitForFunction(() => !document.fullscreenElement);
    await sleep(50);
    check("離開全螢幕後吐司回到 HTML", (await toastText(page))?.parent === "HTML", await toastText(page));

    check(
      "全程無頁面錯誤、無 alert/dialog、無 setInterval",
      errors.length === 0 &&
        dialogs.length === 0 &&
        (await page.evaluate(() => window.__gm.log.intervals.length)) === 0,
      { errors, dialogs },
    );
    await context.close();
  }

  // ------------------------------------------------------------------ 不合法的儲存值改用預設
  {
    const { context, page, errors } = await openPage({
      preset: {
        "aniPlayer.settings": {
          skipKey: "f",
          skipSeconds: 1000,
          defaultRate: "2",
          rememberManualRate: 1,
          autoAgreeAgeGate: "yes",
        },
      },
    });
    await waitMeta(page);
    await video(page, "v.play()");
    await page.waitForFunction(() => !document.getElementById("ani_video_html5_api").paused);
    await sleep(200);
    await video(page, "(v.pause(), true)");
    check("不合法儲存值：速度用預設 1.5x", (await video(page, "v.playbackRate")) === 1.5);
    check(
      "不合法儲存值：autoAgreeAgeGate 視為關閉、不點",
      (await page.evaluate(() => window.__site.adultClicks)) === 0,
    );
    await page.focus("#ani_video");
    await video(page, "(v.currentTime = 10, true)");
    await page.keyboard.press("j");
    check("不合法儲存值：快轉鍵 J、90 秒", (await video(page, "v.currentTime")) === 100);
    check("不合法儲存值：無錯誤", errors.length === 0, errors);
    await context.close();
  }

  // ------------------------------------------------------------------ #ani_video 晚出現（先監看 body）
  {
    const { context, page, errors } = await openPage({
      preset: { "aniPlayer.settings": { autoAgreeAgeGate: true } },
      query: "&late=1",
      injectEarly: true,
    });
    check(
      "晚出現：注入時 #ani_video 尚不存在",
      (await page.evaluate(() => !document.getElementById("ani_video"))) === true,
    );
    await page.waitForFunction(() => window.__site.adultClicks === 1, null, { timeout: 3000 });
    check("晚出現：#ani_video 出現後自動點分級", true);
    await page.evaluate(() => document.body.appendChild(Object.assign(document.createElement("div"), { id: "noise" })));
    await page.evaluate(() => window.__site.buildAgeGate());
    await sleep(100);
    check("晚出現：之後仍可在 #ani_video 內偵測重建", (await page.evaluate(() => window.__site.adultClicks)) === 2);
    await waitMeta(page);
    await sleep(50);
    check("晚出現：速度仍套用 1.5x", (await video(page, "v.playbackRate")) === 1.5);
    check("晚出現：無錯誤", errors.length === 0, errors);
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}

const failed = results.filter((r) => !r.pass);
console.log(`\n總計 ${results.length} 項，通過 ${results.length - failed.length}，失敗 ${failed.length}`);
process.exit(failed.length ? 1 : 0);
