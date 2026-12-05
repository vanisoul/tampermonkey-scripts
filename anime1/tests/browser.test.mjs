// 瀏覽器測試：本機 Chromium 載入自製模擬頁面＋模擬 GM API，執行正式 userscript。
// 這不是 Tampermonkey 實機或 anime1.me 實站驗證。
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { findBrowser, installGmMock, pageHtml, readUserscript } from "./support.mjs";

const SETTINGS_KEY = "anime1-player:v1:settings";
const found = await findBrowser();
let skipReason = found.reason || null;
let browser = null;
if (!skipReason) {
  try {
    browser = await found.chromium.launch({
      executablePath: found.executablePath,
      headless: true,
      args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"],
    });
  } catch (error) {
    skipReason = `Chromium 無法啟動：${String(error.message).split("\n")[0]}`;
  }
}
after(() => browser && browser.close());
if (skipReason) console.log(`# 略過瀏覽器測試：${skipReason}`);
const it = (name, fn) => test(name, { skip: skipReason ? `略過瀏覽器測試：${skipReason}` : false, timeout: 60_000 }, fn);

const PAGES = {
  "/?p=101": { articles: [{ id: 101, title: "測試動畫 [1]", vid: "a", next: 102 }] },
  "/?p=102": { articles: [{ id: 102, title: "測試動畫 [2]", vid: "b", next: 103 }] },
  "/?p=103": { articles: [{ id: 103, title: "測試動畫 [3]", vid: "c" }] },
  "/category/test": {
    category: true,
    articles: [
      { id: 103, title: "測試動畫 [3]", vid: "c" },
      { id: 102, title: "測試動畫 [2]", vid: "b", next: 103 },
      { id: 101, title: "測試動畫 [1]", vid: "a", next: 102 },
    ],
  },
};

async function openSite(path, { settings, config = {} } = {}) {
  const context = await browser.newContext();
  const userscript = readUserscript();
  await context.addInitScript(installGmMock);
  await context.route("https://anime1.me/**", (route) => {
    const url = new URL(route.request().url());
    const def = PAGES[url.pathname + url.search];
    if (url.pathname === "/__setup") return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>setup</title>" });
    if (!def) return route.fulfill({ status: 404, contentType: "text/html", body: "<!doctype html><title>404</title>" });
    return route.fulfill({ contentType: "text/html; charset=utf-8", body: pageHtml({ ...def, userscript, config }) });
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  if (settings) {
    await page.goto("https://anime1.me/__setup");
    await page.evaluate(([key, value]) => localStorage.setItem("__gm_store", JSON.stringify({ [key]: value })), [SETTINGS_KEY, settings]);
  }
  await page.goto(`https://anime1.me${path}`);
  if (!config.marked) await page.waitForFunction(() => window.__menus && window.__menus.size > 0);
  return { page, errors, close: () => context.close() };
}

// ── 頁面操作小工具 ──
const videoSelector = (vid) => `#vjs-${vid}_html5_api`;
const media = (page, vid, expression) => page.$eval(videoSelector(vid), new Function("v", `return ${expression}`));
const playByButton = async (page, vid) => {
  await page.click(`#vjs-${vid} .vjs-big-play-button`);
  await waitPlaying(page, vid);
};
const waitPlaying = (page, vid) => page.waitForFunction((s) => {
  const v = document.querySelector(s);
  return v && !v.paused && v.readyState >= 1 && Number.isFinite(v.duration);
}, videoSelector(vid));
const pause = (page, vid) => page.$eval(videoSelector(vid), (v) => v.pause());
const seek = (page, vid, time) => page.$eval(videoSelector(vid), (v, t) => new Promise((resolve) => {
  v.addEventListener("seeked", resolve, { once: true });
  v.currentTime = t;
}), time);
const toastText = (page) => page.evaluate(() => {
  const toast = document.querySelector("[data-anime1-player-ui]")?.shadowRoot.querySelector(".toast");
  return !toast || toast.hidden ? null : toast.textContent;
});
const waitToast = (page, text, timeout = 5000) => page.waitForFunction((t) => {
  const toast = document.querySelector("[data-anime1-player-ui]")?.shadowRoot.querySelector(".toast");
  return toast && !toast.hidden && toast.textContent.includes(t);
}, text, { timeout });
const menuLabels = (page) => page.evaluate(() => [...window.__menus.values()].map((m) => m.label));
const clickMenu = (page, label) => page.evaluate((l) => [...window.__menus.values()].find((m) => m.label === l).callback(), label);
const stored = (page) => page.evaluate((key) => window.GM_getValue(key), SETTINGS_KEY);
const ui = (page) => page.locator("[data-anime1-player-ui]");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe("瀏覽器（模擬頁面）", () => {
  it("自動開始只嘗試一次、暫停後不重播；預設速度每個來源只套一次並隨其他分頁設定更新", async () => {
    const { page, errors, close } = await openSite("/?p=101", { settings: { defaultSpeed: 1.5 }, config: { initDelay: 400 } });
    try {
      await waitPlaying(page, "a");
      assert.equal(await page.evaluate(() => window.__bigPlayClicks), 1);
      await page.waitForFunction((s) => document.querySelector(s).playbackRate === 1.5, videoSelector("a"));
      // 使用者手動改速度、暫停，且站方重新顯示大播放鍵並觸發 DOM 變動
      await page.$eval(videoSelector("a"), (v) => { v.playbackRate = 1; v.pause(); });
      await page.evaluate(() => {
        document.querySelector("#vjs-a").classList.remove("vjs-has-started");
        document.body.append(document.createElement("div"));
      });
      await sleep(600);
      assert.equal(await page.evaluate(() => window.__bigPlayClicks), 1, "不可再次點擊");
      assert.equal(await media(page, "a", "v.paused"), true, "暫停後不可被重新播放");
      await page.$eval(videoSelector("a"), (v) => v.play());
      await waitPlaying(page, "a");
      assert.equal(await media(page, "a", "v.playbackRate"), 1, "同一來源不再覆寫使用者速度");
      // 換來源後重新套用
      await page.$eval(videoSelector("a"), (v) => { v.src = window.__wav(60); return v.play(); });
      await page.waitForFunction((s) => document.querySelector(s).playbackRate === 1.5, videoSelector("a"));
      // 同網址重新載入（loadstart）也視為新來源，重新套用
      await page.$eval(videoSelector("a"), (v) => { v.playbackRate = 1.25; v.load(); return v.play(); });
      await page.waitForFunction((s) => document.querySelector(s).playbackRate === 1.5, videoSelector("a"));
      // 其他分頁改設定（remote = true）：立即套用新速度、選單同步
      await page.evaluate((key) => {
        const next = { defaultSpeed: 2, autoStart: false };
        localStorage.setItem("__gm_store", JSON.stringify({ [key]: next }));
        for (const [name, callback] of window.__gmListeners) {
          if (name === key) callback(key, { defaultSpeed: 1.5 }, next, true);
        }
      }, SETTINGS_KEY);
      assert.equal(await media(page, "a", "v.playbackRate"), 2);
      assert.deepEqual(await menuLabels(page), ["自動下一集：✓", "自動開始：○", "開啟設定…", "贊助"]);
      assert.deepEqual(errors, []);
    } finally { await close(); }
  });

  it("自動開始：有來源但被擋約 4 秒提示；仍在載入時延後，最多約 12 秒；載入慢但會播放時不提示", async () => {
    const TEXT = "尚未開始播放，若被瀏覽器擋下請手動點擊播放";
    const [blocked, noSource, slow] = await Promise.all([
      openSite("/?p=101", { config: { blockPlay: true } }),
      openSite("/?p=101", { config: { block: true } }),
      openSite("/?p=101", { config: { playDelay: 6000 } }),
    ]);
    try {
      const sinceClick = (page) => page.evaluate(() => performance.now() - window.__bigPlayClickedAt);
      await waitToast(blocked.page, TEXT, 7000);
      const blockedAfter = await sinceClick(blocked.page);
      assert.ok(blockedAfter >= 3900 && blockedAfter < 6000, `有來源但被擋：約 4 秒提示（${blockedAfter} ms）`);
      assert.equal(await noSource.page.evaluate(() => window.__bigPlayClicks), 1);
      assert.equal(await toastText(noSource.page), null, "尚未取得來源，延後檢查");
      await waitPlaying(slow.page, "a");
      await waitToast(noSource.page, TEXT, 9000);
      const noSourceAfter = await sinceClick(noSource.page);
      assert.ok(noSourceAfter >= 11900 && noSourceAfter < 14000, `尚未取得來源：約 12 秒才放棄（${noSourceAfter} ms）`);
      assert.notEqual(await toastText(slow.page), TEXT, "最後有播放就不提示");
      for (const site of [blocked, noSource, slow]) assert.deepEqual(site.errors, []);
    } finally { await Promise.all([blocked, noSource, slow].map((site) => site.close())); }
  });

  it("自動開始：開播後 4 秒內使用者暫停，不提示「尚未開始播放」", async () => {
    const { page, errors, close } = await openSite("/?p=101");
    try {
      await waitPlaying(page, "a");
      await pause(page, "a");
      // 4 秒檢查之後、一般吐司 1.5 秒消失之前觀察
      await page.waitForFunction(() => performance.now() - window.__bigPlayClickedAt >= 4500, null, { timeout: 7000 });
      assert.equal(await media(page, "a", "v.paused"), true);
      assert.equal(await toastText(page), null, "已觸發 play／playing 就不提示");
      assert.deepEqual(errors, []);
    } finally { await close(); }
  });

  it("自動開始等待播放器期間關閉設定就不再點擊", async () => {
    const { page, errors, close } = await openSite("/?p=101", { config: { initDelay: 1200 } });
    try {
      await clickMenu(page, "自動開始：✓");
      await page.waitForSelector("#vjs-a .vjs-big-play-button");
      await sleep(800);
      assert.equal(await page.evaluate(() => window.__bigPlayClicks), 0);
      assert.equal(await media(page, "a", "v.paused"), true);
      assert.deepEqual(errors, []);
    } finally { await close(); }
  });

  it("快轉／快退鍵：大小寫、過濾、duration NaN 不丟例外、只在動作時攔截", async () => {
    const { page, errors, close } = await openSite("/?p=101", { settings: { autoStart: false }, config: { duration: 300 } });
    try {
      await page.keyboard.press("j"); // 尚未載入來源，duration 為 NaN
      assert.equal(await media(page, "a", "v.currentTime"), 0);
      await playByButton(page, "a");
      await pause(page, "a");
      await seek(page, "a", 0);
      const keydowns = () => page.evaluate(() => window.__docKeys.filter((key) => /^[jk]$/i.test(key)).length);
      const before = await keydowns();
      await page.keyboard.press("j");
      assert.equal(await media(page, "a", "v.currentTime"), 90);
      await waitToast(page, "⏩ +90 秒");
      assert.equal(await keydowns(), before, "實際動作時 stopPropagation");
      await page.keyboard.press("Shift+J");
      assert.equal(await media(page, "a", "v.currentTime"), 180);
      await page.keyboard.press("h");
      assert.equal(await media(page, "a", "v.currentTime"), 170);
      await waitToast(page, "⏪ −10 秒");
      await page.keyboard.press("Control+j");
      await page.keyboard.press("Alt+j");
      await page.keyboard.press("k");
      assert.equal(await media(page, "a", "v.currentTime"), 170);
      assert.equal(await keydowns(), before + 3, "未動作的按鍵（Ctrl+J、Alt+J、K）不攔截");
      await page.keyboard.down("j");
      await page.keyboard.down("j"); // repeat
      await page.keyboard.up("j");
      assert.equal(await media(page, "a", "v.currentTime"), 260);
      await page.focus("#search");
      await page.keyboard.type("jh");
      await page.focus("#editable");
      await page.keyboard.press("j");
      assert.equal(await media(page, "a", "v.currentTime"), 260);
      assert.equal(await page.inputValue("#search"), "jh");
      await page.focus("#focus");
      await page.keyboard.press("j");
      assert.equal(await media(page, "a", "v.currentTime"), 299.9);
      await page.keyboard.press("j"); // 已到上限，不動作
      assert.equal(await media(page, "a", "v.currentTime"), 299.9);
      assert.deepEqual(errors, []);
    } finally { await close(); }
  });

  it("多集分類頁：目標影片選擇、最新集沒有下一集、下一集只在所屬 article 內找", async () => {
    const { page, errors, close } = await openSite("/category/test", {
      settings: { autoStart: false, nextCountdown: 1 }, config: { duration: 300 },
    });
    try {
      await page.keyboard.press("j");
      await waitToast(page, "請先播放一集");
      await playByButton(page, "b");
      await pause(page, "b");
      await seek(page, "b", 0);
      await page.keyboard.press("j");
      assert.equal(await media(page, "b", "v.currentTime"), 90);
      await playByButton(page, "c");
      await page.keyboard.press("j");
      assert.ok(await media(page, "c", "v.currentTime") >= 90, "正在播放的 c 優先");
      assert.equal(await media(page, "b", "v.currentTime"), 90);
      await pause(page, "c");
      await page.dispatchEvent("#vjs-b", "pointerdown"); // 使用者點擊 b 的播放器
      await page.keyboard.press("h");
      assert.equal(await media(page, "b", "v.currentTime"), 80);
      assert.equal(await media(page, "a", "v.currentTime"), 0, "第一支影片不受影響");
      // 最新集（c）播完：提示沒有下一集，不借用其他 article 的連結
      await seek(page, "c", 299.5);
      await page.$eval(videoSelector("c"), (v) => v.play());
      await waitToast(page, "沒有下一集");
      await sleep(1500);
      assert.equal(page.url(), "https://anime1.me/category/test");
      // b 播完：跳到 b 所屬 article 的下一集
      await seek(page, "b", 299.5);
      await page.$eval(videoSelector("b"), (v) => v.play());
      await page.waitForURL("https://anime1.me/?p=103", { timeout: 6000 });
      assert.deepEqual(errors, []);
    } finally { await close(); }
  });

  it("下一集倒數：取消按鈕、Esc、拖回區間外重新啟用與自動取消，倒數結束跳轉；最新集提示沒有下一集", async () => {
    const { page, errors, close } = await openSite("/?p=101", { settings: { endOffset: 5, nextCountdown: 3 } });
    try {
      await waitPlaying(page, "a");
      const cancel = ui(page).getByRole("button", { name: "取消" });
      await seek(page, "a", 55);
      await waitToast(page, "3 秒後播放下一集");
      // 按下與放開跨過換秒，仍可取消（按鈕不重建）
      const box = await cancel.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await waitToast(page, "2 秒後播放下一集");
      await page.mouse.up();
      await waitToast(page, "已取消自動下一集");
      await sleep(3000);
      assert.equal(page.url(), "https://anime1.me/?p=101", "取消後不跳轉，也不在區間內重新觸發");

      await seek(page, "a", 10); // 拖回區間外重新啟用
      await seek(page, "a", 55);
      await waitToast(page, "3 秒後播放下一集");
      // 鍵盤聚焦「取消」跨秒仍保留，Enter 可取消
      await cancel.focus();
      await waitToast(page, "2 秒後播放下一集");
      assert.equal(await ui(page).evaluate((host) => host.shadowRoot.activeElement?.textContent), "取消");
      await page.keyboard.press("Enter");
      await waitToast(page, "已取消自動下一集");

      await seek(page, "a", 10);
      await seek(page, "a", 55);
      await waitToast(page, "秒後播放下一集");
      await page.keyboard.press("Escape");
      await waitToast(page, "已取消自動下一集");

      await seek(page, "a", 10);
      await seek(page, "a", 56);
      await waitToast(page, "秒後播放下一集");
      await seek(page, "a", 20); // 倒數期間拖回區間外 → 自動取消
      await waitToast(page, "已取消自動下一集");
      await sleep(2500);
      assert.equal(page.url(), "https://anime1.me/?p=101");

      await seek(page, "a", 55);
      await waitToast(page, "3 秒後播放下一集");
      await page.waitForURL("https://anime1.me/?p=102", { timeout: 6000 });
      await waitPlaying(page, "b"); // 新頁面自動開始
      await page.goto("https://anime1.me/?p=103");
      await waitPlaying(page, "c");
      await seek(page, "c", 57);
      await waitToast(page, "沒有下一集");
      await sleep(2500);
      assert.equal(page.url(), "https://anime1.me/?p=103");
      assert.deepEqual(errors, []);
    } finally { await close(); }
  });

  it("選單 ✓／○ 切換不重複註冊，關閉自動下一集後播完不跳轉", async () => {
    const { page, errors, close } = await openSite("/?p=101", { settings: { autoStart: false, nextCountdown: 0 } });
    try {
      assert.deepEqual(await menuLabels(page), ["自動下一集：✓", "自動開始：○", "開啟設定…", "贊助"]);
      await clickMenu(page, "自動下一集：✓");
      await waitToast(page, "自動下一集：關閉");
      assert.deepEqual(await menuLabels(page), ["自動下一集：○", "自動開始：○", "開啟設定…", "贊助"]);
      assert.deepEqual(await page.evaluate(() => window.__unregistered), [1, 2, 3, 4]);
      assert.equal((await stored(page)).autoNext, false);
      await playByButton(page, "a");
      await seek(page, "a", 59.5);
      await page.waitForFunction((s) => document.querySelector(s).ended, videoSelector("a"));
      await sleep(800);
      assert.equal(page.url(), "https://anime1.me/?p=101");
      assert.notEqual(await toastText(page), "沒有下一集");
      await clickMenu(page, "自動開始：○");
      await waitToast(page, "自動開始：開啟");
      await clickMenu(page, "自動下一集：○");
      assert.deepEqual(await menuLabels(page), ["自動下一集：✓", "自動開始：✓", "開啟設定…", "贊助"]);
      assert.equal(await page.evaluate(() => window.__menus.size), 4);
      // 重新開啟自動下一集後，重新播放（離開 ended 狀態）再播完會立即跳轉（倒數 0）
      await seek(page, "a", 59.5);
      await page.$eval(videoSelector("a"), (v) => v.play());
      await page.waitForURL("https://anime1.me/?p=102", { timeout: 6000 });
      assert.deepEqual(errors, []);
    } finally { await close(); }
  });

  it("設定視窗：Esc／取消／背景關閉不儲存、焦點還原、驗證錯誤、還原預設、儲存立即生效", async () => {
    const { page, errors, close } = await openSite("/?p=101", { settings: { autoStart: false }, config: { duration: 300 } });
    try {
      await playByButton(page, "a");
      await pause(page, "a");
      await seek(page, "a", 0);
      const dialog = ui(page).getByRole("dialog");
      const field = (name) => ui(page).locator(`[name=${name}]`);
      const open = async () => {
        await page.focus("#focus");
        await clickMenu(page, "開啟設定…");
        await dialog.waitFor();
      };

      await open();
      assert.equal(await field("skipKey").evaluate((el) => el.getRootNode().activeElement === el), true);
      assert.equal(await field("skipKey").inputValue(), "j");
      const keydowns = await page.evaluate(() => window.__docKeys.length);
      await field("skipKey").press("j");
      await ui(page).getByRole("button", { name: "取消" }).focus();
      await page.keyboard.press("j");
      assert.equal(await media(page, "a", "v.currentTime"), 0, "視窗開啟時快捷鍵不作用");
      assert.equal(await page.evaluate(() => window.__docKeys.length), keydowns, "視窗內按鍵不外洩");
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
      assert.equal(await page.evaluate(() => document.activeElement.id), "focus", "關閉後焦點還原");
      assert.deepEqual(await stored(page), { autoStart: false }, "Esc 不儲存");

      // Tab／Shift+Tab 在視窗內循環
      await open();
      const focusedInDialog = () => ui(page).evaluate((host) => {
        const active = host.shadowRoot.activeElement;
        return active && active.closest(".overlay") ? (active.name || active.textContent) : null;
      });
      await page.keyboard.press("Shift+Tab");
      assert.equal(await focusedInDialog(), "儲存");
      await page.keyboard.press("Tab");
      assert.equal(await focusedInDialog(), "skipKey");
      for (let i = 0; i < 15; i += 1) await page.keyboard.press("Tab");
      assert.ok(await focusedInDialog(), "焦點不離開視窗");
      // 在輸入框按下、拖到背景放開（選字）不關閉
      const box = await field("skipSeconds").boundingBox();
      await page.mouse.move(box.x + 5, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(5, 5, { steps: 5 });
      await page.mouse.up();
      assert.equal(await dialog.count(), 1, "拖曳放開在背景不關閉");
      // 數字格式：0x10、1e1、前後空白不合法，速度可小數
      await field("skipSeconds").fill("0x10");
      await field("endOffset").fill("1e1");
      await field("rewindSeconds").fill(" 30");
      await field("defaultSpeed").fill("1.5");
      await ui(page).getByRole("button", { name: "儲存" }).click();
      for (const name of ["skipSeconds", "endOffset", "rewindSeconds"]) {
        assert.equal(await ui(page).locator(`#a1-error-${name}`).isVisible(), true, name);
      }
      assert.equal(await ui(page).locator("#a1-error-defaultSpeed").isHidden(), true);
      assert.deepEqual(await stored(page), { autoStart: false });
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });

      await open();
      await field("skipSeconds").fill("abc");
      await field("defaultSpeed").fill("1.3");
      await ui(page).getByRole("button", { name: "儲存" }).click();
      assert.equal(await ui(page).locator("#a1-error-skipSeconds").textContent(), "請輸入 1–600 的整數");
      assert.equal(await ui(page).locator("#a1-error-defaultSpeed").textContent(), "請輸入 0.25–4，間隔 0.25");
      assert.equal(await field("skipSeconds").getAttribute("aria-invalid"), "true");
      await field("skipSeconds").fill("30");
      await field("defaultSpeed").fill("2");
      await field("skipKey").fill("H");
      await ui(page).getByRole("button", { name: "儲存" }).click();
      assert.equal(await ui(page).locator("#a1-error-rewindKey").textContent(), "不可與快轉鍵相同");
      assert.equal(await ui(page).locator("#a1-error-skipSeconds").isHidden(), true);
      assert.equal(await dialog.count(), 1, "驗證失敗不關閉");
      await ui(page).getByRole("button", { name: "取消" }).click();
      await dialog.waitFor({ state: "detached" });
      assert.deepEqual(await stored(page), { autoStart: false }, "取消不儲存");

      await open();
      await field("skipSeconds").fill("45");
      await ui(page).locator(".overlay").click({ position: { x: 5, y: 5 } });
      await dialog.waitFor({ state: "detached" });
      assert.deepEqual(await stored(page), { autoStart: false }, "點背景不儲存");

      await open();
      assert.equal(await field("autoStart").isChecked(), false);
      await field("skipSeconds").fill("45");
      await ui(page).getByRole("button", { name: "還原預設" }).click();
      assert.equal(await field("skipSeconds").inputValue(), "90");
      assert.equal(await field("autoStart").isChecked(), true);
      assert.deepEqual(await stored(page), { autoStart: false }, "還原預設只填入表單");
      await field("autoStart").uncheck();
      await field("skipKey").fill("K");
      await field("skipSeconds").fill("30");
      await field("defaultSpeed").fill("2");
      await field("skipKey").press("Enter");
      await dialog.waitFor({ state: "detached" });
      await waitToast(page, "設定已儲存");
      assert.deepEqual(await stored(page), {
        skipKey: "k", skipSeconds: 30, rewindKey: "h", rewindSeconds: 10, autoNext: true,
        endOffset: 0, nextCountdown: 5, autoStart: false, defaultSpeed: 2,
      });
      assert.equal(await media(page, "a", "v.playbackRate"), 2, "預設速度改動立即套用");
      await page.keyboard.press("k");
      assert.equal(await media(page, "a", "v.currentTime"), 30, "新快轉鍵立即生效");
      await page.keyboard.press("j");
      assert.equal(await media(page, "a", "v.currentTime"), 30);
      assert.deepEqual(errors, []);
    } finally { await close(); }
  });

  it("共享 DOM 標記已存在（其他沙箱已啟動）時不啟動", async () => {
    const { page, errors, close } = await openSite("/?p=101", { config: { marked: true } });
    try {
      await sleep(800);
      assert.equal(await page.evaluate(() => window.__menus.size), 0);
      assert.equal(await page.evaluate(() => window.__bigPlayClicks), 0, "自動開始也不執行");
      await page.keyboard.press("j");
      assert.equal(await page.locator("[data-anime1-player-ui]").count(), 0);
      assert.deepEqual(errors, []);
    } finally { await close(); }
  });

  it("重複執行防護與全螢幕吐司", async () => {
    const { page, errors, close } = await openSite("/?p=101", { settings: { autoStart: false }, config: { duration: 300 } });
    try {
      const source = readUserscript();
      await page.addScriptTag({ content: source });
      await page.addScriptTag({ content: source });
      assert.equal(await page.evaluate(() => window.__menus.size), 4);
      await playByButton(page, "a");
      await pause(page, "a");
      await seek(page, "a", 0);
      await page.keyboard.press("j");
      assert.equal(await media(page, "a", "v.currentTime"), 90, "只快轉一次");
      assert.equal(await page.locator("[data-anime1-player-ui]").count(), 1, "只有一個 UI host");
      assert.equal(await page.evaluate(() => document.documentElement.getAttribute("data-anime1-player")), "1.1.0");

      await page.click("#fullscreen");
      await page.waitForFunction(() => document.fullscreenElement);
      await page.keyboard.press("j");
      await waitToast(page, "⏩ +90 秒");
      assert.equal(await page.evaluate(() => document.querySelector("[data-anime1-player-ui]").parentElement.id), "vjs-a");
      await page.evaluate(() => document.exitFullscreen());
      await page.waitForFunction(() => document.querySelector("[data-anime1-player-ui]").parentElement === document.body);
      assert.deepEqual(errors, []);
    } finally { await close(); }
  });
});
