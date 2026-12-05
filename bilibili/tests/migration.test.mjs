import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const plan = [
  ["472475", "bilibili BufferTime Change", "1.1.2"],
  ["472477", "bilibili Video CDN", "1.1.6"],
  ["472929", "bilibili Setting Video Quality", "1.1.1"],
];

for (const [id, name, version] of plan) {
  test(`${id} 導流版保留舊身分，不自動開頁且贊助置底`, () => {
    const source = readFileSync(new URL(`../migration/${id}.retired.user.js`, import.meta.url), "utf8");
    const metadata = source.slice(0, source.indexOf("// ==/UserScript=="));
    const field = (key) => metadata.match(new RegExp(`^// @${key}\\s+(.+)$`, "m"))?.[1];
    assert.equal(field("name"), name);
    assert.equal(field("version"), version);
    assert.equal(field("namespace"), "https://greasyfork.org/users/429936");
    const menus = [];
    const opened = [];
    runInNewContext(source, {
      GM_registerMenuCommand: (label, callback) => menus.push({ label, callback }),
      GM_openInTab: (url, options) => opened.push({ url, active: options.active }),
    });
    assert.deepEqual(opened, [], "不自動跳轉或連線");
    assert.deepEqual(menus.map((item) => item.label), ["已整合：安裝 Bilibili 播放增強", "贊助"]);
    menus[0].callback();
    menus[1].callback();
    assert.deepEqual(opened, [
      { url: "https://greasyfork.org/zh-TW/scripts/394445", active: true },
      { url: "https://p.ecpay.com.tw/599195F", active: true },
    ]);
  });
}
