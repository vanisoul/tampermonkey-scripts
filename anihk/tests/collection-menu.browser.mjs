// 從 repo 根目錄執行；測試十一支正式腳本的選單與贊助行為。
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
const sites = [
  ["ani-gamer", "ani-gamer-player", "https://ani.gamer.com.tw/animeVideo.php?sn=1"],
  ["anihk", "anihk-streaming-enhancer", "https://anihk.com/"],
  ["anime1", "anime1-player", "https://anime1.me/"],
  ["bilibili", "bilibili-enhancer", "https://www.bilibili.com/"],
  ["bilibili-manga", "bilibili-manga-timeout-fix", "https://manga.bilibili.com/"],
  ["gamer-question", "gamer-question", "https://www.gamer.com.tw/"],
  ["iqiyi", "iqiyi-skip", "https://www.iq.com/"],
  ["linetv", "linetv-enhancer", "https://www.linetv.tw/"],
  ["netflix", "netflix-enhancer", "https://www.netflix.com/"],
  ["youku", "youku-buffer", "https://v.youku.com/"],
  ["youtube", "youtube-enhancer", "https://www.youtube.com/"],
];
try {
  for (const [folder, file, url] of sites) {
    const page = await browser.newPage();
    const errors = [];
    const requests = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => requests.push(r.url()));
    await page.route("**/*", (r) =>
      r.fulfill({
        contentType: "text/html",
        body: "<!doctype html><html><head></head><body><main></main></body></html>",
      }),
    );
    await page.goto(url);
    await page.evaluate(() => {
      window.unsafeWindow = window;
      window.menus = new Map();
      window.opened = [];
      window.seq = 0;
      window.watchers = [];
      window.GM_getValue = (_, v) => v;
      window.GM_setValue = () => {};
      window.GM_info = { scriptHandler: "Tampermonkey", version: "5.3.3" };
      window.GM_registerMenuCommand = (label, callback, options = {}) => {
        const id = options.id ?? ++window.seq;
        window.menus.set(id, { label, callback });
        return id;
      };
      window.GM_unregisterMenuCommand = (id) => window.menus.delete(id);
      window.GM_addValueChangeListener = (...args) => window.watchers.push(args);
      window.GM_openInTab = (url, options) => window.opened.push({ url, options });
      window.GM_xmlhttpRequest = () => {
        throw Error("測試不允許發送 GM 請求");
      };
    });
    const source = await readFile(`${folder}/${file}.user.js`, "utf8");
    assert.match(source, /@namespace\s+https:\/\/github\.com\/vanisoul\/tampermonkey-typescript/);
    assert.match(source, /@grant\s+GM_openInTab/);
    await page.addScriptTag({ content: source });
    await page.waitForTimeout(250);
    assert.deepEqual(errors, [], `${folder} 初始化錯誤`);
    assert.equal(await page.evaluate(() => opened.length), 0, `${folder} 不應自動開啟`);
    const labels = await page.evaluate(() => [...menus.values()].map((m) => m.label));
    assert.equal(labels.at(-1), "贊助", folder);
    assert.equal(labels.filter((x) => x === "贊助").length, 1, folder);
    await page.evaluate(() => [...menus.values()].at(-1).callback());
    assert.deepEqual(
      await page.evaluate(() => opened),
      [{ url: "https://p.ecpay.com.tw/599195F", options: { active: true } }],
      folder,
    );
    assert.equal(
      requests.some((u) => u.startsWith("https://p.ecpay.com.tw/")),
      false,
      `${folder} 測試不得真的連線付款站`,
    );
    // 遠端設定更新後仍只有一個贊助且排最後。
    await page.evaluate(() => {
      for (const [key, fn] of watchers) fn(key, undefined, {}, true);
    });
    const after = await page.evaluate(() => [...menus.values()].map((m) => m.label));
    assert.equal(after.at(-1), "贊助", folder);
    assert.equal(after.filter((x) => x === "贊助").length, 1, folder);
    console.log(`${folder}: 最後一項／點擊新分頁／不自動連線／更新無重複 通過`);
    await page.close();
  }
} finally {
  await browser.close();
}
