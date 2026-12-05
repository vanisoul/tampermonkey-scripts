// Playwright fixture 測試：GM 替身＋仿 www.iq.com 的播放器／廣告／搜尋框結構，載入正式腳本（未轉換）。
// 用法：node iqiyi/tests/run-fixture.mjs
// 需要：ffmpeg（產生 /tmp/iqiyi-skip-fixture-200s.webm）、playwright-core 與 Chromium（見 README「驗證」）。
import { execFileSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PW = process.env.PW_MODULE ?? "/tmp/iqprobe/node_modules/playwright-core/index.mjs";
const CHROME = process.env.PW_CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome`;
const { chromium } = await import(PW);

const here = dirname(fileURLToPath(import.meta.url));
const userscript = `${readFileSync(join(here, "..", "iqiyi-skip.user.js"), "utf8")}\n//# sourceURL=iqiyi-skip.user.js`;
const fixtureHtml = readFileSync(join(here, "fixture", "fixture.html"));
const gmMock = readFileSync(join(here, "fixture", "gm-mock.js"), "utf8");
const evidenceDir = join(here, "evidence");
const SETTINGS_KEY = "iqiyi-skip:v1:settings";
const MENU = "開啟愛奇藝快轉設定";

// 200 秒、160x90、5fps 的 VP8 測試影片
const videoPath = "/tmp/iqiyi-skip-fixture-200s.webm";
if (!existsSync(videoPath)) {
  execFileSync("ffmpeg", [
    ...["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=160x90:rate=5"],
    ...["-t", "200", "-c:v", "libvpx", "-b:v", "40k", videoPath],
  ]);
}

const server = createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/play/fixture") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(fixtureHtml);
    return;
  }
  if (url.pathname === "/main.webm") {
    const size = statSync(videoPath).size;
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? "");
    const start = m?.[1] ? Number(m[1]) : 0;
    const end = m?.[2] ? Number(m[2]) : size - 1;
    res.writeHead(m ? 206 : 200, {
      "content-type": "video/webm",
      "accept-ranges": "bytes",
      "content-length": end - start + 1,
      ...(m ? { "content-range": `bytes ${start}-${end}/${size}` } : {}),
    });
    createReadStream(videoPath, { start, end }).pipe(res);
    return;
  }
  res.writeHead(404).end();
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required", "--disable-dev-shm-usage", "--disable-gpu"],
});
const results = [];
const check = (name, pass, detail) => {
  results.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail === undefined ? "" : `  ${JSON.stringify(detail)}`}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function openPage(preset = {}) {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  page.on("pageerror", (error) => check("頁面沒有未捕捉錯誤", false, String(error)));
  await page.addInitScript(`globalThis.__gmPreset = ${JSON.stringify(preset)};\n${gmMock}`);
  await page.goto(`${base}/play/fixture`);
  await page.waitForFunction(() => document.querySelector("#main").readyState >= 1, null, { timeout: 15000 });
  await page.addScriptTag({ content: userscript }); // document-idle 之後才執行，等同 Tampermonkey
  return page;
}

const state = (page) =>
  page.evaluate(() => {
    const main = document.querySelector("#main");
    const toastRoot = document.querySelector("[data-iqiyi-skip=toast]")?.shadowRoot;
    const dialogRoot = document.querySelector("[data-iqiyi-skip=dialog]")?.shadowRoot;
    const dialog = dialogRoot?.querySelector("dialog");
    return {
      ct: main.currentTime,
      duration: main.duration,
      toast: toastRoot?.querySelector(".toast")?.textContent ?? null,
      dialogOpen: Boolean(dialog?.open),
      errors: dialogRoot ? [...dialogRoot.querySelectorAll(".error")].map((node) => node.textContent) : [],
      lastKey: window.__lastKey,
      site: { ...window.__site },
      active: document.activeElement?.tagName ?? null,
      activeShadow: document.activeElement?.shadowRoot?.activeElement?.getAttribute("name") ?? null,
      setValueCalls: window.__gm.log.setValueCalls,
      stored: window.__gm.get("iqiyi-skip:v1:settings") ?? null,
    };
  });

async function reset(page, { ct = 10, focus = "body" } = {}) {
  await page.evaluate(
    ({ ct, focus }) => {
      const toastRoot = document.querySelector("[data-iqiyi-skip=toast]")?.shadowRoot;
      const toast = toastRoot?.querySelector(".toast");
      if (toast) toast.textContent = "";
      document.querySelector("#main").currentTime = ct;
      window.__lastKey = null;
      document.activeElement?.blur?.();
      if (focus !== "body") document.querySelector(focus).focus();
    },
    { ct, focus },
  );
  await sleep(50);
}

async function press(page, key, wait = 150) {
  const before = await state(page);
  await page.keyboard.press(key);
  await sleep(wait);
  const after = await state(page);
  return { before, after, delta: Math.round((after.ct - before.ct) * 100) / 100 };
}

// 廣告狀態（依 site-probe 與 evidence/live-ad-pause.json 的實站觀察）：
// playing：廣告 video 可見且播放（按鈕可見）；paused：可見但暫停；gap：交替空檔（播完的那支已 0×0、下一支可見但尚未播放）；
// skipOnly：廣告 video 都是 0×0，只有「VIP跳廣告」鈕可見；ended：可見但已 ended；off：全部 0×0、按鈕隱藏。
async function setAd(page, mode) {
  await page.evaluate(async (mode) => {
    const container = document.querySelector("#adcontainer");
    const ad = document.querySelector("#ad");
    const ad2 = document.querySelector("#ad2");
    const visible = ["playing", "paused", "ended"].includes(mode);
    container.classList.toggle("playing", visible);
    ad2.classList.toggle("shown", mode === "gap");
    // paused／gap 刻意隱藏按鈕，只靠廣告 video 規則判斷（實站兩者同時成立，見 live-ad-pause.json）
    document.querySelector(".skipad-btn").hidden = !["playing", "skipOnly"].includes(mode);
    if (mode === "ended") Object.defineProperty(ad, "ended", { configurable: true, get: () => true });
    else Reflect.deleteProperty(ad, "ended");
    if (mode === "playing") await ad.play();
    else ad.pause();
    ad2.pause();
  }, mode);
  await sleep(100);
}

try {
  const page = await openPage();

  // ── 啟動、選單、guard ──
  let titles = await page.evaluate(() => window.__gm.menuTitles());
  check("選單依序為設定、贊助", titles.length === 2 && titles[0] === MENU && titles[1] === "贊助", titles);
  await page.addScriptTag({ content: userscript });
  titles = await page.evaluate(() => window.__gm.menuTitles());
  check("重複注入：guard 防止重複啟動（選單仍 2 項）", titles.length === 2 && titles[1] === "贊助", titles);
  check(
    "正式腳本不暴露測試 API",
    await page.evaluate(
      () => typeof window.IQIYI_SKIP_TEST_EXPORTS === "undefined" && typeof window.bootstrap === "undefined",
    ),
  );

  // ── 廣告中 ──
  await setAd(page, "playing");
  await reset(page, { ct: 0 });
  let r = await press(page, "j");
  check("廣告中按 J：主片不動作", r.delta === 0, { delta: r.delta });
  check("廣告中按 J：吐司「廣告播放中，無法快轉」", r.after.toast === "廣告播放中，無法快轉", r.after.toast);
  check("廣告中按 J：不 preventDefault", r.after.lastKey?.defaultPrevented === false, r.after.lastKey);
  for (const [mode, label] of [
    ["paused", "廣告暫停中（廣告 video 可見但 paused，按鈕隱藏）"],
    ["gap", "兩支廣告交替空檔（皆 paused，下一支可見，按鈕隱藏）"],
    ["skipOnly", "廣告 video 皆 0×0、只有「VIP跳廣告」鈕可見"],
  ]) {
    await setAd(page, mode);
    await reset(page, { ct: 0 });
    r = await press(page, "j");
    check(`${label}：主片不動作且吐司`, r.delta === 0 && r.after.toast === "廣告播放中，無法快轉", {
      delta: r.delta,
      toast: r.after.toast,
    });
  }
  await setAd(page, "ended");
  await reset(page, { ct: 0 });
  r = await press(page, "j");
  check("廣告 video 可見但已 ended、按鈕隱藏：不視為廣告（+90）", r.delta === 90, {
    delta: r.delta,
    toast: r.after.toast,
  });
  await setAd(page, "off");

  // ── 正常快轉（單次啟動：重複注入後仍只 +90） ──
  await reset(page);
  r = await press(page, "j");
  check("廣告結束後按 J：+90 秒（重複注入也只觸發一次）", r.delta === 90, { delta: r.delta });
  check("吐司「快轉 90 秒」", r.after.toast === "快轉 90 秒", r.after.toast);
  check("成功時 preventDefault", r.after.lastKey?.defaultPrevented === true, r.after.lastKey);
  check("吐司不搶焦點（activeElement 仍為 BODY）", r.after.active === "BODY", r.after.active);
  const toastStyle = await page.evaluate(() => {
    const toast = document.querySelector("[data-iqiyi-skip=toast]").shadowRoot.querySelector(".toast");
    const style = getComputedStyle(toast);
    return {
      role: toast.getAttribute("role"),
      live: toast.getAttribute("aria-live"),
      pointer: style.pointerEvents,
      position: style.position,
      top: style.top,
      right: style.right,
    };
  });
  check(
    "吐司屬性：role=status、aria-live=polite、pointer-events:none、固定右上",
    toastStyle.role === "status" &&
      toastStyle.live === "polite" &&
      toastStyle.pointer === "none" &&
      toastStyle.position === "fixed" &&
      toastStyle.top === "24px" &&
      toastStyle.right === "24px",
    toastStyle,
  );
  await sleep(2800);
  check("吐司約 2.6 秒後消失", (await state(page)).toast === "", (await state(page)).toast);

  await reset(page, { focus: ".iqp-player" });
  r = await press(page, "j");
  check("焦點在播放器上按 J：+90 秒", r.delta === 90, { delta: r.delta });
  await reset(page);
  await page.keyboard.down("CapsLock");
  r = await press(page, "J");
  await page.keyboard.up("CapsLock");
  check("大寫 J（無 Shift）：+90 秒", r.delta === 90, { delta: r.delta, key: r.after.lastKey });

  // ── 略過條件 ──
  for (const combo of ["Shift+J", "Alt+j", "Control+j", "Meta+j"]) {
    await reset(page);
    r = await press(page, combo);
    check(`${combo}：不動作`, r.delta === 0 && r.after.toast === "", { delta: r.delta, toast: r.after.toast });
  }
  await reset(page, { focus: "#block-header input[placeholder]" });
  r = await press(page, "j");
  const searchValue = await page.evaluate(() => document.querySelector("#block-header input[placeholder]").value);
  check("聚焦搜尋框打 j：不觸發且字元正常輸入", r.delta === 0 && searchValue === "j", { delta: r.delta, searchValue });
  await reset(page, { focus: "#comment" });
  r = await press(page, "j");
  check("contenteditable 打 j：不觸發", r.delta === 0, { delta: r.delta });
  await reset(page);
  r = await page.evaluate(() => {
    // 先前的 listener（例如更早註冊的其他腳本）已 preventDefault 的事件
    const main = document.querySelector("#main");
    const before = main.currentTime;
    const event = new KeyboardEvent("keydown", { key: "j", bubbles: true, cancelable: true });
    event.preventDefault();
    document.body.dispatchEvent(event);
    return { delta: main.currentTime - before, prevented: event.defaultPrevented };
  });
  check("defaultPrevented 的事件：不觸發", r.delta === 0 && r.prevented, r);
  await reset(page);
  r = await page.evaluate(async () => {
    const main = document.querySelector("#main");
    const before = main.currentTime;
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "j", repeat: true, bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "j", keyCode: 229, bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "j", isComposing: true, bubbles: true }));
    return { delta: main.currentTime - before };
  });
  check("repeat／keyCode 229／isComposing：不觸發", r.delta === 0, r);

  // ── 片尾 ──
  await reset(page, { ct: 150 });
  r = await press(page, "j");
  check("片尾：跳到 duration-1", Math.abs(r.after.ct - (r.after.duration - 1)) < 0.05, {
    ct: r.after.ct,
    duration: r.after.duration,
  });
  check("片尾吐司「已跳到片尾前 1 秒」", r.after.toast === "已跳到片尾前 1 秒", r.after.toast);
  await page.evaluate(() => {
    document.querySelector("[data-iqiyi-skip=toast]").shadowRoot.querySelector(".toast").textContent = "";
  });
  r = await press(page, "j");
  check("已在最後 1 秒內：不動作、不吐司", r.delta === 0 && r.after.toast === "", {
    delta: r.delta,
    toast: r.after.toast,
  });

  // ── 設定視窗 ──
  await reset(page);
  await page.evaluate((menu) => window.__gm.clickMenu(menu), MENU);
  await sleep(100);
  let s = await state(page);
  check("選單開啟 Shadow DOM 原生 dialog（showModal）", s.dialogOpen, s);
  const modal = await page.evaluate(() =>
    document.querySelector("[data-iqiyi-skip=dialog]").shadowRoot.querySelector("dialog").matches(":modal"),
  );
  check("dialog 為 modal", modal);
  check("開啟時焦點在快轉鍵欄位", s.activeShadow === "skipKey", s.activeShadow);
  r = await press(page, "j");
  check("視窗開啟時在欄位按 J：不作用於背景影片", r.delta === 0, { delta: r.delta });
  r = await page.evaluate(() => {
    // 焦點不在輸入框、事件路徑也不經過本腳本宿主：只剩「視窗開啟中」這條規則能擋
    const main = document.querySelector("#main");
    const before = main.currentTime;
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "j", bubbles: true, cancelable: true }));
    return { delta: main.currentTime - before };
  });
  check("視窗開啟時在 body 上的 J：不作用於背景影片（isOpen）", r.delta === 0, r);
  await page.keyboard.press("Backspace");
  r = await press(page, "m");
  check("視窗內輸入 m：站方 document hotkey 不會收到（不會靜音）", r.after.site.muted === 0, r.after.site);
  await page.keyboard.press("Escape");
  await sleep(100);
  s = await state(page);
  check("Esc 關閉且不儲存", !s.dialogOpen && s.setValueCalls === 0, { dialogOpen: s.dialogOpen, set: s.setValueCalls });

  // 站方在 window capture 階段攔下 Esc 預設行為時，仍需關閉
  await page.evaluate((menu) => window.__gm.clickMenu(menu), MENU);
  await sleep(100);
  await page.evaluate(() =>
    window.addEventListener("keydown", (e) => e.key === "Escape" && e.preventDefault(), { capture: true, once: true }),
  );
  await page.keyboard.press("Escape");
  await sleep(100);
  check("站方攔下 Esc 預設行為時仍關閉", !(await state(page)).dialogOpen);

  await page.evaluate((menu) => window.__gm.clickMenu(menu), MENU);
  await sleep(100);
  const shadow = (selector) => page.locator("[data-iqiyi-skip=dialog]").locator(selector);
  await shadow("input[name=skipKey]").fill("m");
  await shadow("input[name=skipSeconds]").fill("0");
  await shadow("button[type=submit]").click();
  await sleep(100);
  s = await state(page);
  check(
    "儲存驗證：不合法顯示欄位錯誤、不關閉、不寫入",
    s.dialogOpen && /靜音/.test(s.errors[0]) && /1–600/.test(s.errors[1]) && s.setValueCalls === 0,
    { errors: s.errors, open: s.dialogOpen },
  );
  await shadow("input[name=skipKey]").fill("Q");
  await shadow("input[name=skipSeconds]").fill("12.5");
  await shadow("button[type=submit]").click();
  await sleep(100);
  s = await state(page);
  check("小數秒數不接受", s.dialogOpen && s.errors[0] === "" && /整數/.test(s.errors[1]), s.errors);
  await shadow("button[type=button]").click();
  await sleep(100);
  s = await state(page);
  check("取消：關閉且不儲存", !s.dialogOpen && s.setValueCalls === 0, s);

  await page.evaluate((menu) => window.__gm.clickMenu(menu), MENU);
  await sleep(100);
  await shadow("input[name=skipKey]").fill("K");
  await shadow("input[name=skipSeconds]").fill("30");
  await shadow("button[type=submit]").click();
  await sleep(150);
  s = await state(page);
  check(
    "儲存：寫入 GM（小寫）、關閉、吐司「設定已儲存」",
    !s.dialogOpen && s.toast === "設定已儲存" && s.stored?.skipKey === "k" && s.stored?.skipSeconds === 30,
    { stored: s.stored, toast: s.toast },
  );
  await reset(page);
  r = await press(page, "k");
  check("儲存後立即生效：K +30 秒", r.delta === 30 && r.after.toast === "快轉 30 秒", {
    delta: r.delta,
    toast: r.after.toast,
  });
  await reset(page);
  r = await press(page, "j");
  check("舊鍵 J 不再作用", r.delta === 0, { delta: r.delta });

  // ── 其他分頁同步 ──
  await page.evaluate((key) => window.__gm.remoteSet(key, { skipKey: "L", skipSeconds: 60 }), SETTINGS_KEY);
  await reset(page);
  r = await press(page, "l");
  check("GM_addValueChangeListener：其他分頁設定同步（L +60）", r.delta === 60, { delta: r.delta });
  await page.evaluate((key) => window.__gm.remoteSet(key, { skipKey: "m", skipSeconds: 9999 }), SETTINGS_KEY);
  await reset(page);
  r = await press(page, "j");
  check("同步到不合法值時逐欄回到預設（J +90）", r.delta === 90, { delta: r.delta });

  // ── 全螢幕吐司 ──
  const fullscreen = await page.evaluate(async () => {
    try {
      await document.querySelector(".iqp-player").requestFullscreen();
      return Boolean(document.fullscreenElement);
    } catch (error) {
      return String(error);
    }
  });
  if (fullscreen === true) {
    await reset(page);
    await press(page, "j");
    const placed = await page.evaluate(() =>
      document.fullscreenElement.contains(document.querySelector("[data-iqiyi-skip=toast]")),
    );
    check("全螢幕時吐司掛在 fullscreenElement 內", placed);
    await page.evaluate(() => document.exitFullscreen());
    await sleep(200);
    await reset(page);
    await press(page, "j");
    const back = await page.evaluate(
      () => document.querySelector("[data-iqiyi-skip=toast]").parentElement === document.body,
    );
    check("離開全螢幕後吐司回到 body", back);
  } else {
    check("全螢幕吐司（headless 無法進入全螢幕，略過）", true, { fullscreen });
  }

  // ── 找不到主片（主片已載入，只是不再是播放器直接子元素） ──
  await reset(page);
  await page.evaluate(() => {
    const main = document.querySelector("#main");
    const wrap = document.createElement("div");
    main.replaceWith(wrap);
    wrap.append(main);
  });
  r = await press(page, "j");
  check("找不到 `.iqp-player… > video`（主片已就緒）：不動作、不吐司", r.delta === 0 && r.after.toast === "", {
    delta: r.delta,
    toast: r.after.toast,
    duration: r.after.duration,
  });
  await page.evaluate(() => {
    const main = document.querySelector("#main");
    const wrap = main.parentElement;
    wrap.replaceWith(main);
  });

  // ── 主片未就緒：readyState 0（片長仍為有限值，只靠 readyState 規則擋） ──
  await reset(page);
  await page.evaluate(() => {
    Object.defineProperty(document.querySelector("#main"), "readyState", { configurable: true, get: () => 0 });
  });
  r = await press(page, "j");
  check(
    "readyState 0（片長有限）：不動作、不吐司、不 preventDefault",
    r.delta === 0 && r.after.toast === "" && r.after.lastKey?.defaultPrevented === false,
    {
      delta: r.delta,
      toast: r.after.toast,
      duration: r.after.duration,
    },
  );
  await page.evaluate(() => {
    const main = document.querySelector("#main");
    Reflect.deleteProperty(main, "readyState");
    main.removeAttribute("src");
    main.load();
  });
  await reset(page, { ct: 0 });
  r = await press(page, "j");
  check(
    "未載入（readyState 0、片長 NaN）：不動作、不吐司",
    r.after.toast === "" && r.after.lastKey?.defaultPrevented === false,
    {
      toast: r.after.toast,
      duration: r.after.duration,
    },
  );

  // ── pagehide ──
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  check("persisted pagehide：不清理", (await page.evaluate(() => window.__gm.menuTitles().length)) === 2);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false })));
  const cleaned = await page.evaluate(() => ({
    menus: window.__gm.menuTitles().length,
    hosts: document.querySelectorAll("[data-iqiyi-skip]").length,
    guard: Boolean(window[Symbol.for("iqiyi-skip:v1:instance")]),
  }));
  check(
    "非 persisted pagehide：清理選單、UI、guard",
    cleaned.menus === 0 && cleaned.hosts === 0 && !cleaned.guard,
    cleaned,
  );
  await page.close();

  // ── 預設設定與舊設定不移轉 ──
  const legacy = await openPage({ iqiyiSkipKey: "k", iqiyiOPTime: 30 });
  await reset(legacy);
  r = await press(legacy, "k");
  const r2 = await press(legacy, "j");
  check("舊設定（iqiyiSkipKey／iqiyiOPTime）不讀取：K 無作用、J +90", r.delta === 0 && r2.delta === 90, {
    k: r.delta,
    j: r2.delta,
  });
  await legacy.close();

  const stored = await openPage({ [SETTINGS_KEY]: { skipKey: "N", skipSeconds: 45 } });
  await reset(stored);
  r = await press(stored, "n");
  check("讀取已存設定：N +45", r.delta === 45, { delta: r.delta });
  await stored.close();
} catch (error) {
  check("執行未拋出例外", false, String(error?.stack ?? error));
} finally {
  await browser.close();
  server.close();
}

const failed = results.filter((item) => !item.pass);
mkdirSync(evidenceDir, { recursive: true });
writeFileSync(
  join(evidenceDir, "fixture-results.json"),
  `${JSON.stringify({ when: new Date().toISOString(), total: results.length, failed: failed.length, results }, null, 2)}\n`,
);
console.log(`\n${results.length - failed.length}/${results.length} 通過`);
process.exit(failed.length ? 1 : 0);
