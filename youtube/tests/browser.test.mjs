// 瀏覽器整合測試：Playwright＋Chromium，假 YouTube 頁面（page.route 攔截，不連實站）。
// 測試名稱前的 #n 對應 SPEC §7 驗收情境。
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { browserAvailable, CHROMIUM_PATH, fakePageHtml, gmShimInit, PLAYWRIGHT_MODULE } from "./helpers/fake-youtube.mjs";
import { readUserscript } from "./helpers/load-userscript.mjs";

const SKIP = browserAvailable() ? false : `找不到 Playwright 或 Chromium（${PLAYWRIGHT_MODULE}）`;
const USERSCRIPT = readUserscript();
const TM5 = { scriptHandler: "Tampermonkey", version: "5.3.3", script: { version: "1.0.0" } };
const TM4 = { scriptHandler: "Tampermonkey", version: "4.19.0", script: { version: "1.0.0" } };

let browser;

/**
 * 開一個假頁面並注入 userscript。
 * @param {object} o path、player、storage、gmInfo、live、video、promptQueue、inject（預設 true）、beforeInject
 */
async function open(o = {}) {
  const { path = "/watch?v=fake", player = true, inject = true } = o;
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await context.route("https://www.youtube.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: fakePageHtml({ player }) }),
  );
  // 任何其他網址一律擋掉，確保不連外。
  await context.route(/^(?!https:\/\/www\.youtube\.com\/).*/, (route) => route.abort());
  await page.addInitScript(gmShimInit, {
    storage: o.storage ?? {},
    gmInfo: o.gmInfo ?? TM5,
    live: o.live,
    video: o.video,
    promptQueue: o.promptQueue ?? [],
    menuRegisterFails: o.menuRegisterFails ?? 0,
  });
  // 吐司計時測試用 Playwright 假時鐘，避免機器忙碌時的計時誤差。
  if (o.clock) await page.clock.install();
  await page.goto(`https://www.youtube.com${path}`);
  if (o.beforeInject) await o.beforeInject(page);
  if (inject) await page.addScriptTag({ content: USERSCRIPT });
  const t = {
    page,
    errors,
    close: () => context.close(),
    time: () => page.evaluate(() => document.querySelector("#movie_player video")?.currentTime ?? null),
    seeks: () => page.evaluate(() => window.__seeks),
    toasts: () => page.evaluate(() => window.__toasts.map((x) => x.text)),
    ytKeys: () => page.evaluate(() => window.__ytKeys),
    store: () => page.evaluate(() => ({ ...window.__gm.store })),
    menus: () => page.evaluate(() => window.__gm.menus.map((m) => m.name)),
    menuCalls: () => page.evaluate(() => window.__gm.menuCalls),
    prompts: () => page.evaluate(() => window.__gm.prompts),
    active: () => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName),
    /** 點選單項目：queue 為 prompt 要回傳的值。 */
    menu: async (index, ...queue) =>
      page.evaluate(
        ({ index, queue }) => {
          window.__gm.promptQueue.push(...queue);
          window.__gm.menus[index].fn();
        },
        { index, queue },
      ),
  };
  return t;
}

describe("YouTube Enhancer 瀏覽器整合（假頁面）", { skip: SKIP }, () => {
  before(async () => {
    const { chromium } = await import(PLAYWRIGHT_MODULE);
    browser = await chromium.launch({ executablePath: CHROMIUM_PATH, headless: true });
  });
  after(async () => {
    await browser?.close();
  });

  // ---- 基本快轉 -------------------------------------------------------------

  it("#1 watch 頁焦點在 body 按 h：+90、吐司「+90 秒」、YouTube 收不到", async () => {
    const t = await open();
    try {
      assert.equal(await t.active(), "BODY");
      await t.page.keyboard.press("h");
      assert.equal(await t.time(), 100);
      assert.deepEqual(await t.toasts(), ["+90 秒"]);
      assert.deepEqual(await t.ytKeys(), []);
      assert.deepEqual(t.errors, []);
    } finally {
      await t.close();
    }
  });

  it("#2 Shift+H 與 CapsLock 下的 H 同 #1", async () => {
    const t = await open();
    try {
      await t.page.keyboard.press("Shift+H");
      assert.equal(await t.time(), 100);
      // CapsLock：key 為 "H" 但沒有 Shift，以合成事件模擬。
      await t.page.evaluate(() =>
        document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "H", bubbles: true, cancelable: true })),
      );
      assert.equal(await t.time(), 190);
      assert.deepEqual(await t.toasts(), ["+90 秒", "+90 秒"]);
      assert.deepEqual(await t.ytKeys(), []);
    } finally {
      await t.close();
    }
  });

  it("#3 Ctrl+H、Alt+H、Meta+H：不動作、不吐司，事件照常傳遞", async () => {
    const t = await open();
    try {
      for (const k of ["Control+h", "Alt+h", "Meta+h"]) await t.page.keyboard.press(k);
      assert.equal(await t.time(), 10);
      assert.deepEqual(await t.toasts(), []);
      const keys = await t.ytKeys();
      assert.equal(keys.length, 3);
      assert.ok(keys.every((k) => k.key.toLowerCase() === "h" && !k.defaultPrevented));
    } finally {
      await t.close();
    }
  });

  it("#4 按住 h（repeat）：只 +90 一次、只一則吐司，repeat 事件也被攔截", async () => {
    const t = await open();
    try {
      await t.page.keyboard.down("h");
      for (let i = 0; i < 5; i++) await t.page.keyboard.down("h"); // Playwright 對已按下的鍵送 repeat=true
      await t.page.keyboard.up("h");
      assert.equal(await t.time(), 100);
      assert.deepEqual(await t.seeks(), [100]);
      assert.deepEqual(await t.toasts(), ["+90 秒"]);
      assert.deepEqual(await t.ytKeys(), []);
    } finally {
      await t.close();
    }
  });

  it("#5 注入後立即按 h（無 3 秒延遲）", async () => {
    const t = await open();
    try {
      const started = Date.now();
      await t.page.keyboard.press("h");
      assert.equal(await t.time(), 100);
      // 注入後立即生效（舊版是 3 秒輪詢掛載）；門檻留餘裕避免機器忙碌時誤判。
      assert.ok(Date.now() - started < 2500);
    } finally {
      await t.close();
    }
  });

  // ---- 輸入框與組字 ---------------------------------------------------------

  it("#6 焦點在搜尋框輸入 h：字元正常輸入、影片不動、不吐司", async () => {
    const t = await open();
    try {
      await t.page.focus("#search");
      await t.page.keyboard.press("h");
      assert.equal(await t.page.inputValue("#search"), "h");
      assert.equal(await t.time(), 10);
      assert.deepEqual(await t.toasts(), []);
    } finally {
      await t.close();
    }
  });

  it("#7 焦點在留言框（contenteditable）與聊天室（textarea）：正常輸入", async () => {
    const t = await open();
    try {
      await t.page.focus("#comment");
      await t.page.keyboard.press("h");
      assert.equal(await t.page.textContent("#comment"), "h");
      await t.page.focus("#chat");
      await t.page.keyboard.press("h");
      assert.equal(await t.page.inputValue("#chat"), "h");
      assert.equal(await t.time(), 10);
      assert.deepEqual(await t.toasts(), []);
    } finally {
      await t.close();
    }
  });

  it("#8 組字中（isComposing／key=Process）：腳本不動作", async () => {
    const t = await open();
    try {
      const prevented = await t.page.evaluate(() => {
        const a = new KeyboardEvent("keydown", { key: "h", isComposing: true, bubbles: true, cancelable: true });
        const b = new KeyboardEvent("keydown", { key: "Process", bubbles: true, cancelable: true });
        document.body.dispatchEvent(a);
        document.body.dispatchEvent(b);
        return [a.defaultPrevented, b.defaultPrevented];
      });
      assert.deepEqual(prevented, [false, false]);
      assert.equal(await t.time(), 10);
      assert.deepEqual(await t.toasts(), []);
    } finally {
      await t.close();
    }
  });

  // ---- 頁面種類 -------------------------------------------------------------

  it("#9 首頁／搜尋結果／頻道頁（沒有 #movie_player）：不動作、不吐司、無 console 錯誤", async () => {
    for (const path of ["/", "/results?search_query=x", "/@channel"]) {
      const t = await open({ path, player: false });
      try {
        await t.page.keyboard.press("h");
        assert.deepEqual(await t.toasts(), [], path);
        assert.deepEqual(t.errors, [], path);
      } finally {
        await t.close();
      }
    }
  });

  it("#10 站內換片（video 元素被替換）：新影片 +90、吐司", async () => {
    const t = await open();
    try {
      await t.page.keyboard.press("h");
      await t.page.evaluate(() => window.mountVideo({ currentTime: 3, duration: 300, seekableEnd: 300 }));
      await t.page.keyboard.press("h");
      assert.equal(await t.time(), 93);
      assert.deepEqual(await t.toasts(), ["+90 秒", "+90 秒"]);
    } finally {
      await t.close();
    }
  });

  it("#11 剩不到 90 秒：跳到片尾（seekable 結尾），吐司仍「+90 秒」", async () => {
    const t = await open({ video: { currentTime: 100, duration: 150, seekableEnd: 150 } });
    try {
      await t.page.keyboard.press("h");
      assert.equal(await t.time(), 150);
      assert.deepEqual(await t.toasts(), ["+90 秒"]);
    } finally {
      await t.close();
    }
  });

  it("#11 補充：seekable 為空時直接寫入 current+90，交給瀏覽器夾到片尾", async () => {
    const t = await open({ video: { currentTime: 100, duration: 150, seekableEnd: null } });
    try {
      await t.page.keyboard.press("h");
      assert.deepEqual(await t.seeks(), [190]);
    } finally {
      await t.close();
    }
  });

  it("#12 廣告中（ad-showing）：時間不變、吐司「廣告中，略過」", async () => {
    const t = await open();
    try {
      await t.page.evaluate(() => document.querySelector("#movie_player").classList.add("ad-showing", "ad-created"));
      await t.page.keyboard.press("h");
      assert.equal(await t.time(), 10);
      assert.deepEqual(await t.toasts(), ["廣告中，略過"]);
      assert.deepEqual(await t.ytKeys(), []);
    } finally {
      await t.close();
    }
  });

  it("#13 廣告結束、ad-created 殘留：+90、吐司「+90 秒」", async () => {
    const t = await open();
    try {
      await t.page.evaluate(() => document.querySelector("#movie_player").classList.add("ad-created"));
      await t.page.keyboard.press("h");
      assert.equal(await t.time(), 100);
      assert.deepEqual(await t.toasts(), ["+90 秒"]);
    } finally {
      await t.close();
    }
  });

  it("#14 直播（getVideoData().isLive === true）：時間不變、不吐司、無錯誤", async () => {
    const t = await open({ path: "/watch?v=live", live: true });
    try {
      await t.page.keyboard.press("h");
      assert.equal(await t.time(), 10);
      assert.deepEqual(await t.toasts(), []);
      assert.deepEqual(t.errors, []);
    } finally {
      await t.close();
    }
  });

  it("#14 補充：isLive=false 或 getVideoData 丟例外時視為非直播", async () => {
    for (const live of [false, "throw"]) {
      const t = await open({ live });
      try {
        await t.page.keyboard.press("h");
        assert.equal(await t.time(), 100, String(live));
        assert.deepEqual(t.errors, []);
      } finally {
        await t.close();
      }
    }
  });

  it("#15 Shorts：時間不變、不吐司、無錯誤", async () => {
    const t = await open({ path: "/shorts/abc" });
    try {
      await t.page.keyboard.press("h");
      assert.equal(await t.time(), 10);
      assert.deepEqual(await t.toasts(), []);
      assert.deepEqual(t.errors, []);
    } finally {
      await t.close();
    }
  });

  it("#16 迷你播放器（首頁上仍有 #movie_player）：+90、吐司", async () => {
    const t = await open({ path: "/" });
    try {
      await t.page.keyboard.press("h");
      assert.equal(await t.time(), 100);
      assert.deepEqual(await t.toasts(), ["+90 秒"]);
    } finally {
      await t.close();
    }
  });

  it("#18 直接開啟 /embed/<id>：焦點在播放器按 h，+90、吐司", async () => {
    const t = await open({ path: "/embed/abc" });
    try {
      await t.page.focus("#movie_player");
      await t.page.keyboard.press("h");
      assert.equal(await t.time(), 100);
      assert.deepEqual(await t.toasts(), ["+90 秒"]);
    } finally {
      await t.close();
    }
  });

  it("§5 embed 未播放（duration 為 NaN）：視為找不到 video，不動作、不吐司", async () => {
    const t = await open({ path: "/embed/abc", video: { currentTime: 0, duration: Number.NaN, seekableEnd: null } });
    try {
      await t.page.keyboard.press("h");
      assert.deepEqual(await t.seeks(), []);
      assert.deepEqual(await t.toasts(), []);
    } finally {
      await t.close();
    }
  });

  it("#19 焦點在 #movie_player 按 h：+90、吐司", async () => {
    const t = await open();
    try {
      await t.page.focus("#movie_player");
      await t.page.keyboard.press("h");
      assert.equal(await t.time(), 100);
      assert.deepEqual(await t.toasts(), ["+90 秒"]);
    } finally {
      await t.close();
    }
  });

  // ---- 原生快捷鍵回歸與焦點 -------------------------------------------------

  it("#20 原生快捷鍵回歸（假 YouTube handler）：與未注入腳本時收到的事件完全相同", async () => {
    const keys = ["j", "k", "l", "ArrowLeft", "ArrowRight", "5", "0", "Shift+N", "f", "m"];
    const run = async (inject) => {
      const t = await open({ inject });
      try {
        const out = [];
        for (const focus of [null, "#movie_player"]) {
          if (focus) await t.page.focus(focus);
          for (const k of keys) await t.page.keyboard.press(k);
          out.push(await t.ytKeys());
          await t.page.evaluate(() => {
            window.__ytKeys = [];
          });
        }
        return { out, time: await t.time(), toasts: await t.toasts() };
      } finally {
        await t.close();
      }
    };
    const without = await run(false);
    const withScript = await run(true);
    assert.deepEqual(withScript.out, without.out);
    assert.equal(withScript.out[0].length, keys.length);
    assert.ok(withScript.out.flat().every((k) => !k.defaultPrevented));
    assert.deepEqual(withScript.toasts, []);
  });

  it("#21 不搶焦點：activeElement 前後相同；吐司顯示時按 Tab 不會停在吐司上", async () => {
    const t = await open();
    try {
      for (const focus of [null, "#movie_player"]) {
        if (focus) await t.page.focus(focus);
        const beforeActive = await t.active();
        await t.page.keyboard.press("h");
        assert.equal(await t.active(), beforeActive);
      }
      const toast = await t.page.evaluate(() => {
        const el = document.querySelector("[data-youtube-enhancer-toast]");
        return {
          pointer: getComputedStyle(el).pointerEvents,
          tabindexAttr: el.getAttribute("tabindex"),
          ariaLive: el.getAttribute("aria-live"),
          focusableChildren: el.querySelectorAll("a,button,input,textarea,select,[tabindex]").length,
        };
      });
      assert.deepEqual(toast, { pointer: "none", tabindexAttr: null, ariaLive: "polite", focusableChildren: 0 });
      for (let i = 0; i < 8; i++) {
        await t.page.keyboard.press("Tab");
        const onToast = await t.page.evaluate(() => !!document.activeElement?.closest?.("[data-youtube-enhancer-toast]"));
        assert.equal(onToast, false);
      }
    } finally {
      await t.close();
    }
  });

  it("#22 焦點在 #movie_player：按 h 後 k、←、↑ 與沒按 h 時收到的事件相同", async () => {
    const run = async (pressH) => {
      const t = await open();
      try {
        await t.page.focus("#movie_player");
        if (pressH) await t.page.keyboard.press("h");
        for (const k of ["k", "ArrowLeft", "ArrowUp"]) await t.page.keyboard.press(k);
        return await t.ytKeys();
      } finally {
        await t.close();
      }
    };
    assert.deepEqual(await run(true), await run(false));
  });

  // ---- 衝突鍵 k --------------------------------------------------------------

  it("#23 選單把觸發鍵改成 k：吐司為衝突警告、儲存 k", async () => {
    const t = await open();
    try {
      await t.menu(0, "k");
      assert.deepEqual(await t.toasts(), ["觸發鍵已設為 k（YouTube 也使用此鍵，將由本腳本優先）"]);
      assert.equal((await t.store())["youtubeEnhancer.triggerKey"], "k");
    } finally {
      await t.close();
    }
  });

  it("#24 #25 #27 觸發鍵 k：按 k +90 不暫停；按住只一次且不暫停；Ctrl+K 照常交給 YouTube", async () => {
    const t = await open({ storage: { "youtubeEnhancer.triggerKey": "k" } });
    const paused = () => t.page.evaluate(() => document.querySelector("#movie_player video").__paused);
    try {
      await t.page.keyboard.press("k");
      assert.equal(await t.time(), 100);
      assert.equal(await paused(), false);
      await t.page.keyboard.down("k");
      for (let i = 0; i < 5; i++) await t.page.keyboard.down("k");
      await t.page.keyboard.up("k");
      assert.equal(await t.time(), 190);
      assert.equal(await paused(), false);
      assert.deepEqual(await t.toasts(), ["+90 秒", "+90 秒"]);
      assert.deepEqual(await t.ytKeys(), []);
      await t.page.keyboard.press("Control+k");
      const keys = await t.ytKeys();
      assert.equal(keys.length, 1);
      assert.equal(keys[0].ctrl, true);
      assert.equal(keys[0].defaultPrevented, false);
      assert.equal(await t.time(), 190);
    } finally {
      await t.close();
    }
  });

  it("#26 觸發鍵 k、廣告中：吐司「廣告中，略過」，不暫停、時間不變", async () => {
    const t = await open({ storage: { "youtubeEnhancer.triggerKey": "k" } });
    try {
      await t.page.evaluate(() => document.querySelector("#movie_player").classList.add("ad-showing"));
      await t.page.keyboard.press("k");
      assert.equal(await t.time(), 10);
      assert.equal(await t.page.evaluate(() => document.querySelector("#movie_player video").__paused), false);
      assert.deepEqual(await t.toasts(), ["廣告中，略過"]);
    } finally {
      await t.close();
    }
  });

  // ---- 觸發鍵選單 ------------------------------------------------------------

  it("#28 輸入 H：儲存 h、吐司「觸發鍵已設為 h」、按 h 觸發", async () => {
    const t = await open();
    try {
      await t.menu(0, "H");
      const prompts = await t.prompts();
      assert.deepEqual(prompts[0], { msg: "請輸入觸發鍵（1 個字元）", def: "h" });
      assert.equal((await t.store())["youtubeEnhancer.triggerKey"], "h");
      await t.page.keyboard.press("h");
      assert.equal(await t.time(), 100);
      assert.deepEqual(await t.toasts(), ["觸發鍵已設為 h", "+90 秒"]);
    } finally {
      await t.close();
    }
  });

  it("#29 #30 #31 #32 觸發鍵輸入：' h '、空白、hh、👍🏽、😀", async () => {
    const t = await open();
    try {
      await t.menu(0, " h ");
      assert.equal((await t.store())["youtubeEnhancer.triggerKey"], "h");
      await t.menu(0, " ");
      await t.menu(0, "hh");
      await t.menu(0, "👍🏽");
      assert.equal((await t.store())["youtubeEnhancer.triggerKey"], "h");
      await t.menu(0, "😀");
      assert.equal((await t.store())["youtubeEnhancer.triggerKey"], "😀");
      assert.deepEqual(await t.toasts(), [
        "觸發鍵已設為 h",
        "觸發鍵只能是 1 個字元",
        "觸發鍵只能是 1 個字元",
        "觸發鍵已設為 😀",
      ]);
      await t.page.evaluate(() =>
        document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "😀", bubbles: true, cancelable: true })),
      );
      assert.equal(await t.time(), 100);
    } finally {
      await t.close();
    }
  });

  // ---- 秒數選單 --------------------------------------------------------------

  it("#34 秒數輸入 ' 15 '：儲存 15、吐司、按 h +15 吐司「+15 秒」", async () => {
    const t = await open();
    try {
      await t.menu(1, " 15 ");
      assert.deepEqual((await t.prompts())[0], { msg: "請輸入快轉秒數（1～3600 的整數）", def: "90" });
      assert.equal((await t.store())["youtubeEnhancer.skipSeconds"], 15);
      await t.page.keyboard.press("h");
      assert.equal(await t.time(), 25);
      assert.deepEqual(await t.toasts(), ["快轉秒數已設為 15 秒", "+15 秒"]);
    } finally {
      await t.close();
    }
  });

  it("#35 #36 #37 秒數輸入：９０、各種無效值、取消與空字串", async () => {
    const t = await open({ storage: { "youtubeEnhancer.skipSeconds": 30 } });
    try {
      await t.menu(1, "９０");
      assert.equal((await t.store())["youtubeEnhancer.skipSeconds"], 90);
      for (const bad of ["90abc", "-30", "0", "1.5", "1e3", "3601"]) await t.menu(1, bad);
      assert.equal((await t.store())["youtubeEnhancer.skipSeconds"], 90);
      await t.menu(1, null);
      await t.menu(1, "");
      await t.menu(0, null);
      await t.menu(0, "");
      assert.deepEqual(await t.store(), { "youtubeEnhancer.skipSeconds": 90 });
      const invalid = "快轉秒數須為 1～3600 的整數";
      assert.deepEqual(await t.toasts(), ["快轉秒數已設為 90 秒", invalid, invalid, invalid, invalid, invalid, invalid]);
    } finally {
      await t.close();
    }
  });

  // ---- 儲存值與舊 key --------------------------------------------------------

  it("#38 儲存秒數為 '90'、'abc'、-5：按 h +90、無錯誤、儲存值不被覆寫", async () => {
    for (const v of ["90", "abc", -5]) {
      const t = await open({ storage: { "youtubeEnhancer.skipSeconds": v } });
      try {
        await t.page.keyboard.press("h");
        assert.equal(await t.time(), 100, String(v));
        assert.deepEqual(t.errors, []);
        assert.deepEqual(await t.store(), { "youtubeEnhancer.skipSeconds": v });
      } finally {
        await t.close();
      }
    }
  });

  it("#39 儲存觸發鍵為 ' ' 或 'H'：按 h 觸發 +90、儲存值不被覆寫", async () => {
    for (const v of [" ", "H"]) {
      const t = await open({ storage: { "youtubeEnhancer.triggerKey": v } });
      try {
        await t.page.keyboard.press("h");
        assert.equal(await t.time(), 100, JSON.stringify(v));
        assert.deepEqual(await t.store(), { "youtubeEnhancer.triggerKey": v });
      } finally {
        await t.close();
      }
    }
  });

  it("#40 舊 key triggerKey='j'、OPTime=30 存在：使用預設 h／90", async () => {
    const t = await open({ storage: { triggerKey: "j", OPTime: 30 } });
    try {
      await t.page.keyboard.press("j");
      assert.equal(await t.time(), 10);
      await t.page.keyboard.press("h");
      assert.equal(await t.time(), 100);
      assert.deepEqual(await t.menus(), ["設定觸發鍵（目前 h）", "設定快轉秒數（目前 90 秒）", "贊助"]);
    } finally {
      await t.close();
    }
  });

  // ---- 同步與選單名稱 --------------------------------------------------------

  it("#41 其他分頁把秒數改成 60：本分頁 +60、選單「目前 60 秒」、同步不吐司", async () => {
    const t = await open();
    try {
      await t.page.evaluate(() => window.__remoteSet("youtubeEnhancer.skipSeconds", 60));
      assert.deepEqual(await t.toasts(), []);
      assert.deepEqual(await t.menus(), ["設定觸發鍵（目前 h）", "設定快轉秒數（目前 60 秒）", "贊助"]);
      await t.page.keyboard.press("h");
      assert.equal(await t.time(), 70);
      assert.deepEqual(await t.toasts(), ["+60 秒"]);
      // 同步收到不合法值時本次用預設。
      await t.page.evaluate(() => window.__remoteSet("youtubeEnhancer.triggerKey", "hh"));
      await t.page.evaluate(() => window.__remoteSet("youtubeEnhancer.triggerKey", "x"));
      await t.page.keyboard.press("x");
      assert.equal(await t.time(), 130);
      assert.deepEqual(await t.menus(), ["設定觸發鍵（目前 x）", "設定快轉秒數（目前 60 秒）", "贊助"]);
    } finally {
      await t.close();
    }
  });

  it("#42 Tampermonkey 5：改秒數後名稱更新為「目前 N 秒」，以 { id } 更新、沒有重複項目", async () => {
    const t = await open({ gmInfo: TM5 });
    try {
      await t.menu(1, "45");
      assert.deepEqual(await t.menus(), ["設定觸發鍵（目前 h）", "設定快轉秒數（目前 45 秒）", "贊助"]);
      const calls = await t.menuCalls();
      assert.ok(calls.slice(3).every((c) => c.opts && c.opts.id !== undefined));
      assert.ok(!calls.some((c) => /unregister/i.test(c.name)));
    } finally {
      await t.close();
    }
  });

  it("§3.3 Tampermonkey 4.x：固定名稱、只註冊一次、之後不再呼叫", async () => {
    const t = await open({ gmInfo: TM4 });
    try {
      await t.menu(1, "45");
      await t.page.evaluate(() => window.__remoteSet("youtubeEnhancer.triggerKey", "x"));
      assert.deepEqual(await t.menus(), ["設定觸發鍵", "設定快轉秒數", "贊助"]);
      assert.equal((await t.menuCalls()).length, 3);
    } finally {
      await t.close();
    }
  });

  // ---- 全螢幕 ----------------------------------------------------------------

  it("#43 #44 全螢幕：吐司掛在全螢幕元素內、仍維持全螢幕（快轉與廣告）", async () => {
    const t = await open();
    try {
      await t.page.click("#fs");
      await t.page.waitForFunction(() => document.fullscreenElement?.id === "movie_player");
      await t.page.keyboard.press("h");
      assert.equal(await t.time(), 100);
      await t.page.evaluate(() => document.querySelector("#movie_player").classList.add("ad-showing"));
      await t.page.keyboard.press("h");
      assert.equal(await t.time(), 100);
      const toasts = await t.page.evaluate(() => window.__toasts);
      assert.deepEqual(toasts, [
        { text: "+90 秒", parentId: "movie_player" },
        { text: "廣告中，略過", parentId: "movie_player" },
      ]);
      assert.equal(await t.page.evaluate(() => document.fullscreenElement?.id), "movie_player");
    } finally {
      await t.close();
    }
  });

  // ---- 吐司形式 --------------------------------------------------------------

  it("§3.4 吐司同時只有一則、約 2 秒後消失、新的重新計時（假時鐘）", async () => {
    const t = await open({ clock: true });
    const count = () => t.page.evaluate(() => document.querySelectorAll("[data-youtube-enhancer-toast]").length);
    try {
      await t.page.keyboard.press("h");
      await t.page.clock.runFor(1000);
      await t.page.keyboard.press("h");
      assert.equal(await count(), 1);
      await t.page.clock.runFor(1500); // 第一則原本的 2 秒已過；第二則重新計時，尚未消失
      assert.equal(await count(), 1);
      await t.page.clock.runFor(600);
      assert.equal(await count(), 0);
    } finally {
      await t.close();
    }
  });

  // ---- 第 1 輪審查修正 -------------------------------------------------------

  it("P2-1 選單輸入 İ（轉小寫後 2 個 code point）：保留原值、吐司「觸發鍵只能是 1 個字元」", async () => {
    const t = await open();
    try {
      await t.menu(0, "İ");
      assert.deepEqual(await t.store(), {});
      assert.deepEqual(await t.toasts(), ["觸發鍵只能是 1 個字元"]);
      await t.page.keyboard.press("h");
      assert.equal(await t.time(), 100);
    } finally {
      await t.close();
    }
  });

  it("P3-1 啟動時選單註冊失敗：之後改設定不會新增重複項目", async () => {
    // 兩項都失敗
    let t = await open({ menuRegisterFails: 2 });
    try {
      await t.page.evaluate(() => window.__remoteSet("youtubeEnhancer.skipSeconds", 60));
      assert.deepEqual(await t.menus(), ["贊助"]);
      assert.deepEqual(await t.menuCalls(), [{ name: "贊助", opts: null }]);
      await t.page.keyboard.press("h");
      assert.equal(await t.time(), 70);
      assert.deepEqual(t.errors, []);
    } finally {
      await t.close();
    }
    // 只有第一項（觸發鍵）失敗：第二項照常以 id 更新，不新增觸發鍵項目
    t = await open({ menuRegisterFails: 1 });
    try {
      await t.page.evaluate(() => window.__remoteSet("youtubeEnhancer.skipSeconds", 60));
      assert.deepEqual(await t.menus(), ["設定快轉秒數（目前 60 秒）", "贊助"]);
    } finally {
      await t.close();
    }
  });

  it("P3-2 seekable 結尾早於目前時間：不 seek、不吐司", async () => {
    const t = await open({ video: { currentTime: 200, duration: 600, seekableEnd: 150 } });
    try {
      await t.page.keyboard.press("h");
      assert.deepEqual(await t.seeks(), []);
      assert.deepEqual(await t.toasts(), []);
    } finally {
      await t.close();
    }
  });

  it("P3-4 選單 callback 內部例外被攔下（不往外丟、無頁面錯誤）", async () => {
    const t = await open();
    try {
      await t.page.evaluate(() => {
        window.prompt = () => {
          throw new Error("prompt blocked");
        };
        window.__gm.menus[0].fn();
        window.__gm.menus[1].fn();
      });
      assert.deepEqual(t.errors, []);
      assert.deepEqual(await t.store(), {});
    } finally {
      await t.close();
    }
  });

  // ---- 新舊並存 --------------------------------------------------------------

  it("#33 新舊並存（模擬舊腳本 document keydown +=90）：新腳本在 window capture 攔下，只 +90", async () => {
    const t = await open({
      beforeInject: (page) =>
        page.evaluate(() => {
          // 舊碼 src/youtube-video-skip.tsx:51-63 的行為
          document.addEventListener("keydown", (event) => {
            if (event.key.toLocaleLowerCase() === "h") {
              document.querySelector("#movie_player > div.html5-video-container > video").currentTime += 90;
            }
          });
        }),
    });
    try {
      await t.page.keyboard.press("h");
      // §4 在 window capture 呼叫 stopPropagation，舊腳本在 document 的監聽收不到事件。
      assert.equal(await t.time(), 100);
    } finally {
      await t.close();
    }
  });
});
