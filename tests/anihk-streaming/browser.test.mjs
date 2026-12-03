import assert from "node:assert/strict";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
const temp = await mkdtemp(`${tmpdir()}/anihk-tests-`);
let checks = 0;
try {
  const bridge = `${temp}/bridge.js`;
  await writeFile(
    bridge,
    `import * as core from ${JSON.stringify(pathToFileURL(resolve("src/anihk-streaming/core.js")).pathname)};\nimport {parseAcgDetail,acgsecrets} from ${JSON.stringify(resolve("src/anihk-streaming/providers/acgsecrets.js"))};\nimport {parseLibraryDetail,animeLibrary} from ${JSON.stringify(resolve("src/anihk-streaming/providers/anime-library.js"))};\nglobalThis.testing={...core,parseAcgDetail,parseLibraryDetail,acgsecrets,animeLibrary};`,
  );
  const result = spawnSync(
    "bun",
    ["build", bridge, "--target=browser", "--format=iife", `--outfile=${temp}/bridge.bundle.js`],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  const fixture = async (name) => readFile(`tests/anihk-streaming/fixtures/${name}`, "utf8");
  const fixtures = {
    anihk: await fixture("anihk.html"),
    acg: await fixture("acg-detail.html"),
    season: await fixture("acg-season.html"),
    library: await fixture("lib-detail.html"),
    search: await fixture("library-search.json"),
  };
  const page = await browser.newPage();
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: fixtures.anihk }));
  await page.goto("https://anihk.com/anime/a-wild-last-boss-appeared-season-2");
  await page.addScriptTag({ content: await readFile(`${temp}/bridge.bundle.js`, "utf8") });
  const parsed = await page.evaluate(async (f) => {
    const t = globalThis.testing;
    const anime = t.readAnime(document, "a-wild-last-boss-appeared-season-2");
    const acg = t.parseAcgDetail(t.parseHtml(f.acg), "https://acgsecrets.hk/anime/2292/", 100);
    const library = t.parseLibraryDetail(t.parseHtml(f.library), "https://anime.kaistarstudio.me/anime/2702", 100);
    const requests = [];
    const request = async (url) => {
      requests.push(url);
      if (url.includes("/summaries?")) return f.search;
      if (url.includes("/bangumi/")) return f.season;
      return url.includes("acgsecrets") ? f.acg : f.library;
    };
    const results = await Promise.all([t.acgsecrets(anime, request), t.animeLibrary(anime, request)]);
    const titles = [...t.parseHtml(f.season).querySelectorAll(".acgs-anime-block")]
      .map((e) => e.querySelector(".entity_localized_name")?.textContent)
      .filter(Boolean);
    return {
      anime,
      acg,
      library,
      results,
      requests,
      merged: t.mergeStreams([...acg, ...library]),
      titles: titles.length,
      identityChecks: titles.every((name) => t.matchScore({ titles: [name] }, { titles: [name] }) === 100),
    };
  }, fixtures);
  assert.equal(parsed.anime.year, 2026);
  assert.equal(parsed.anime.season, "fall");
  assert.equal(parsed.acg.length, 2);
  assert.equal(parsed.library.length, 2);
  assert.equal(parsed.acg[0].licenseHolder, "智寶");
  assert.equal(parsed.merged.length, 2);
  assert.equal(parsed.merged[0].sources.length, 2);
  assert.equal(parsed.results[0].streams.length, 2);
  assert.equal(parsed.results[1].streams.length, 2);
  assert.equal(parsed.requests.length, 4);
  assert.ok(parsed.titles >= 10);
  assert.ok(parsed.identityChecks);
  checks += 12;

  await page.evaluate((f) => {
    globalThis.requestCount = 0;
    globalThis.GM_getValue = (_, fallback) => fallback;
    globalThis.GM_setValue = () => {};
    globalThis.menus = new Map();
    globalThis.GM_registerMenuCommand = (name, callback, options = {}) => {
      const id = options.id ?? globalThis.menus.size;
      globalThis.menus.set(id, { name, callback });
      return id;
    };
    globalThis.GM_xmlhttpRequest = (options) => {
      globalThis.requestCount++;
      const body = options.url.includes("/summaries?")
        ? f.search
        : options.url.includes("/bangumi/")
          ? f.season
          : options.url.includes("acgsecrets")
            ? f.acg
            : f.library;
      setTimeout(() => options.onload({ status: 200, responseText: body, finalUrl: options.url }), 10);
      return { abort() {} };
    };
  }, fixtures);
  await page.addScriptTag({ content: await readFile("dist/anihk-streaming-enhancer.user.js", "utf8") });
  const panel = page.locator("#anihk-streaming-enhancer");
  await panel.locator("[data-streams] .region").first().waitFor();
  assert.equal(await panel.getByRole("button").count(), 2);
  checks++;
  assert.equal(await panel.getByText("第三方資料庫收錄", { exact: true }).first().isVisible(), false);
  checks++;
  assert.equal(await panel.getByText("設定與快取管理", { exact: true }).count(), 0);
  checks++;
  assert.equal(await panel.getByRole("button", { name: "匯入 JSON" }).count(), 0);
  checks++;
  assert.equal(await panel.locator("[data-streams] a").count(), 2);
  checks++;
  await panel.getByRole("button", { name: "詳細", exact: true }).click();
  await panel.getByText("查詢完成；第三方資料不等於官方授權驗證。", { exact: true }).waitFor();
  assert.equal(await panel.locator("article").count(), 2);
  checks++;
  assert.equal(await page.evaluate(() => globalThis.requestCount), 4);
  checks++;
  // Replacing the target content simulates an SPA remount; cache prevents all traffic.
  await page.evaluate(() => {
    document.querySelector("#anihk-streaming-enhancer").remove();
    document.querySelector("#basic-info").append(document.createTextNode(" "));
  });
  await panel.getByRole("button", { name: "詳細", exact: true }).click();
  await panel.getByText("已讀取 localStorage 快取，未發送查詢。", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => globalThis.requestCount), 4);
  checks++;
  assert.equal(await page.locator("#anihk-streaming-enhancer").count(), 1);
  checks++;
  await panel.getByRole("button", { name: "↻ 重抓" }).click();
  await panel.getByText("查詢完成；第三方資料不等於官方授權驗證。", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => globalThis.requestCount), 8);
  checks++;
  await page.setViewportSize({ width: 375, height: 812 });
  assert.ok(await panel.evaluate((host) => host.shadowRoot.querySelector("section").scrollWidth <= host.clientWidth));
  checks++;
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await page.waitForTimeout(50);
  assert.equal(await panel.getAttribute("data-dark"), "");
  checks++;
  assert.equal(await panel.locator("[data-streams] .region").count(), 2);
  checks++;
  await panel.getByRole("button", { name: "搜尋更多平台" }).click();
  assert.equal(await page.evaluate(() => globalThis.requestCount), 8);
  checks++;
  const answers = ["https://ani.gamer.com.tw/animeRef.php?sn=999", "TW", "巴哈姆特動畫瘋"];
  const dialog = (d) => d.accept(answers.shift());
  page.on("dialog", dialog);
  await panel.getByRole("button", { name: "手動新增", exact: true }).click();
  page.off("dialog", dialog);
  assert.equal(await panel.getByText("手動設定・未驗證", { exact: true }).count(), 1);
  checks++;
  await panel.getByRole("button", { name: "↻ 重抓" }).click();
  await panel.getByText("查詢完成；第三方資料不等於官方授權驗證。", { exact: true }).waitFor();
  assert.equal(await panel.getByText("手動設定・未驗證", { exact: true }).count(), 1);
  checks++;
  await panel.getByRole("button", { name: "刪除手動連結" }).click();
  assert.equal(await panel.getByText("手動設定・未驗證", { exact: true }).count(), 0);
  checks++;
  const cache = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("anihk:stream:v1:a-wild-last-boss-appeared-season-2")),
  );
  const chooser = page.waitForEvent("filechooser");
  await page.evaluate(() => [...globalThis.menus.values()].find((m) => m.name === "ANIHK：匯入目前作品").callback());
  page.once("dialog", (d) => d.accept());
  await (await chooser).setFiles({
    name: "data.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(cache)),
  });
  await panel.getByText("已儲存於 localStorage。", { exact: true }).waitFor();
  assert.equal(await panel.getByText("手動設定・未驗證", { exact: true }).count(), 2);
  checks++;
  await page.evaluate(() => {
    history.pushState({}, "", "/");
    document.body.append(document.createElement("div"));
  });
  await panel.waitFor({ state: "detached" });
  assert.equal(await page.locator("#anihk-streaming-enhancer").count(), 0);
  checks++;
  await page.evaluate(() => {
    history.pushState({}, "", "/anime/a-wild-last-boss-appeared-season-2");
    document.body.append(document.createElement("div"));
  });
  await panel.getByRole("button", { name: "詳細", exact: true }).click();
  await panel.getByText("已讀取 localStorage 快取，未發送查詢。", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => globalThis.requestCount), 12);
  checks++;
  const pageErrors = [];
  const denied = await browser.newPage();
  denied.on("pageerror", (e) => pageErrors.push(String(e)));
  await denied.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: fixtures.anihk }));
  await denied.goto("https://anihk.com/anime/a-wild-last-boss-appeared-season-2");
  await denied.evaluate(() => {
    globalThis.GM_getValue = (_, fallback) => fallback;
    globalThis.GM_registerMenuCommand = () => {};
    globalThis.GM_xmlhttpRequest = () => {
      throw new Error("不應發送請求");
    };
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new Error("SecurityError");
      },
    });
  });
  await denied.addScriptTag({ content: await readFile("dist/anihk-streaming-enhancer.user.js", "utf8") });
  await denied.locator("#anihk-streaming-enhancer").getByRole("button", { name: "詳細", exact: true }).click();
  await denied
    .locator("#anihk-streaming-enhancer")
    .getByText("localStorage 無法讀取；已停止自動查詢，請允許儲存後再試。", { exact: true })
    .waitFor();
  assert.equal(pageErrors.length, 0);
  checks++;
  console.log(`瀏覽器檢查通過：${checks} 項；另以 ${parsed.titles} 部真實作品名稱驗證配對。`);
} finally {
  await browser.close();
  await rm(temp, { recursive: true, force: true });
}
