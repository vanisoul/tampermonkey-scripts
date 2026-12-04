import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { chromium } from "/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs";
import { browserSource } from "./load-userscript.mjs";

const browserPath =
  process.env.CHROMIUM_PATH || "/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome";

test("原生設定介面、候選分離、驗證、焦點與非同步生命週期", async () => {
  const source = browserSource({ autoStart: false, exports: ["createUI"] });
  const server = createServer((_req, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end('<!doctype html><button id="menu">設定選單</button><input id="outside">');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const browser = await chromium.launch({ executablePath: browserPath, headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.addScriptTag({ content: source });
    await page.evaluate(() => {
      const { createUI } = globalThis.BILIBILI_TEST_EXPORTS;
      window.saved = {};
      window.probes = [];
      window.ui = createUI({
        document,
        getSettings: () => window.saved,
        toastDuration: 80,
        onSave: (value) => {
          if (window.saveMode === "reject") throw new Error("儲存失敗");
          if (window.saveMode === "defer")
            return new Promise((resolve) => {
              window.resolveSave = resolve;
            });
          window.saved = value;
        },
        onTestCandidates: (hosts, { signal }) =>
          new Promise((resolve) => {
            window.probes.push({ hosts, signal, resolve });
          }),
      });
      document.querySelector("#menu").onclick = () => window.ui.open();
    });
    const host = page.locator("[data-bilibili-native-ui]");
    assert.equal(await host.locator("dialog").count(), 0, "平時只有吐司 host");
    await page.locator("#menu").click();
    assert.equal(await host.getByRole("switch").count(), 4);
    for (const toggle of await host.getByRole("switch").all())
      assert.equal(await toggle.getAttribute("aria-checked"), "false");
    await page.evaluate(() => {
      window.ui.open();
      window.ui.open();
    });
    assert.equal(await page.locator("[data-bilibili-native-ui]").count(), 1);
    assert.equal(await host.locator("dialog").count(), 1);
    const newHost = host.getByLabel("新增 CDN host", { exact: true });
    await newHost.fill("evil.example.com");
    await host.getByRole("button", { name: "新增候選", exact: true }).click();
    assert.match(await host.locator(".error").textContent(), /可信任/);
    await newHost.fill("upos-sz-mirrorcos.bilivideo.com");
    await host.getByRole("button", { name: "新增候選", exact: true }).click();
    await host.getByLabel("選取 upos-sz-mirrorcos.bilivideo.com", { exact: true }).check();
    assert.equal(await host.getByRole("switch", { name: "CDN", exact: true }).getAttribute("aria-checked"), "false");
    await host.getByRole("button", { name: "無權重輪詢", exact: true }).click();
    assert.equal(
      await host.getByRole("button", { name: "無權重輪詢", exact: true }).getAttribute("aria-pressed"),
      "true",
    );
    for (const name of ["快轉", "緩衝", "畫質"]) await host.getByRole("switch", { name, exact: true }).click();
    await host.getByLabel("快轉快捷鍵", { exact: true }).fill("xy");
    await host.getByRole("button", { name: "儲存設定", exact: true }).click();
    assert.match(await host.locator(".error").textContent(), /單一/);
    await host.getByLabel("快轉快捷鍵", { exact: true }).fill("k");
    await host.getByLabel("快轉秒數", { exact: true }).fill("0");
    await host.getByRole("button", { name: "儲存設定", exact: true }).click();
    assert.match(await host.locator(".error").textContent(), /1–3600/);
    await host.getByLabel("快轉秒數", { exact: true }).fill("45");
    await host.getByLabel("畫質優先序（逗號分隔）", { exact: true }).fill("1080,nope");
    await host.getByRole("button", { name: "儲存設定", exact: true }).click();
    assert.match(await host.locator(".error").textContent(), /畫質/);
    await host.getByLabel("畫質優先序（逗號分隔）", { exact: true }).fill("720,480");
    await host.getByRole("button", { name: "儲存設定", exact: true }).click();
    await page.waitForFunction(
      () => !document.querySelector("[data-bilibili-native-ui]").shadowRoot.querySelector("dialog"),
    );
    const saved = await page.evaluate(() => window.saved);
    assert.equal(saved.skipEnabled, true);
    assert.equal(saved.bufferEnabled, true);
    assert.equal(saved.qualityEnabled, true);
    assert.equal(saved.cdnEnabled, false);
    assert.equal(saved.skipSeconds, 45);
    assert.equal(saved.skipKey, "k");
    assert.deepEqual(saved.qualityOrder, [720, 480]);
    assert.equal(saved.cdnMode, "round-robin");
    assert.deepEqual(saved.selectedCdns, ["upos-sz-mirrorcos.bilivideo.com"]);
    assert.equal(await page.evaluate(() => document.activeElement.id), "menu", "關閉還原焦點");
    await page.locator("#outside").focus();
    await page.evaluate(() => window.ui.toast("<img src=x onerror=alert(1)>"));
    assert.equal(await host.locator(".toast img").count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement.id), "outside");
    await page.waitForTimeout(120);
    assert.equal(await host.locator(".toast").textContent(), "");
    await page.locator("#menu").click();
    await host.getByRole("button", { name: "測試候選", exact: true }).click();
    assert.equal(await host.getByRole("button", { name: "測試候選", exact: true }).isDisabled(), true);
    await host.getByRole("button", { name: "取消測試", exact: true }).click();
    assert.equal(await page.evaluate(() => window.probes[0].signal.aborted), true);
    await page.evaluate(() =>
      window.probes[0].resolve([{ host: "upos-sz-mirrorcos.bilivideo.com", status: "available", method: "range" }]),
    );
    assert.match(await host.locator(".result").textContent(), /未知/);
    await host.getByRole("button", { name: "測試候選", exact: true }).click();
    await page.evaluate(() =>
      window.probes[1].resolve([
        {
          host: "upos-sz-mirrorcos.bilivideo.com",
          status: "available",
          method: "dns",
          checkedAt: Date.now(),
          latencyMs: 2,
        },
      ]),
    );
    await page.waitForTimeout(20);
    assert.match(await host.locator(".result").textContent(), /未知/);
    assert.doesNotMatch(await host.locator(".result").textContent(), /可用/);
    await host.getByRole("button", { name: "測試候選", exact: true }).click();
    await page.evaluate(() =>
      window.probes[2].resolve([
        {
          host: "upos-sz-mirrorcos.bilivideo.com",
          status: "available",
          method: "range",
          checkedAt: Date.now(),
          latencyMs: 42,
        },
      ]),
    );
    await page.waitForTimeout(20);
    assert.match(await host.locator(".result").textContent(), /可用.*Range 延遲 42 ms/);
    await page.evaluate(() =>
      window.ui.updateProbeResults([
        {
          host: "upos-sz-mirrorcos.bilivideo.com",
          status: "failed",
          method: "range",
          checkedAt: Date.now(),
          reason: "HTTP 403",
        },
      ]),
    );
    assert.match(await host.locator(".result").textContent(), /失敗.*HTTP 403/);
    await host.getByRole("button", { name: "測試候選", exact: true }).click();
    // Like Bilibili: a page listener prevents the default action of Escape.
    await page.evaluate(() => {
      document.addEventListener("keydown", (event) => { if (event.key === "Escape") event.preventDefault(); });
    });
    await page.keyboard.press("Escape");
    assert.equal(await host.locator("dialog[open]").count(), 0, "Escape closes even when the site prevents its default");
    assert.equal(await page.evaluate(() => window.probes[3].signal.aborted), true);
    await page.evaluate(() => window.probes[3].resolve([]));
    await page.locator("#menu").click();
    await host.getByRole("button", { name: "移除 upos-sz-mirrorcos.bilivideo.com", exact: true }).click();
    await host.getByRole("button", { name: "儲存設定", exact: true }).click();
    await page.waitForTimeout(20);
    assert.deepEqual(await page.evaluate(() => window.saved.selectedCdns), []);
    await page.locator("#menu").click();
    await page.evaluate(() => {
      window.saveMode = "reject";
    });
    await host.getByRole("button", { name: "儲存設定", exact: true }).click();
    assert.match(await host.locator(".error").textContent(), /儲存失敗/);
    assert.equal(await host.getByRole("button", { name: "儲存設定", exact: true }).isEnabled(), true);
    await page.evaluate(() => {
      window.saveMode = "defer";
    });
    await host.getByRole("button", { name: "儲存設定", exact: true }).click();
    await host.getByRole("button", { name: "關閉", exact: true }).click();
    await page.locator("#menu").click();
    await page.evaluate(() => {
      window.resolveSave();
      window.saveMode = undefined;
    });
    await page.waitForTimeout(20);
    assert.equal(await host.locator("dialog").count(), 1, "舊儲存回應不能關閉重開的新視窗");
    await newHost.fill("upos-sz-mirrorcos.bilivideo.com");
    await host.getByRole("button", { name: "新增候選", exact: true }).click();
    await host.getByRole("button", { name: "測試候選", exact: true }).click();
    await page.evaluate(() => {
      window.ui.toast("即將銷毀");
      window.ui.destroy();
      window.ui.destroy();
      window.ui.open();
      window.ui.close();
      window.probes.at(-1).resolve([{ host: "upos-sz-mirrorcos.bilivideo.com", status: "available", method: "range" }]);
      window.ui.toast("不應顯示");
      window.ui.updateProbeResults([]);
    });
    await page.waitForTimeout(120);
    assert.equal(await host.count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
