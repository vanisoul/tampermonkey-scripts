// ==UserScript==
// @name         bilibili Setting Video Quality
// @namespace    https://greasyfork.org/users/429936
// @version      1.1.1
// @description  本腳本已整合至「Bilibili 播放增強」（394445）；本版不再修改播放器，請從油猴選單前往新版。
// @author       Vanisoul
// @match        https://www.bilibili.com/*
// @run-at       document-idle
// @noframes
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @license      MIT
// ==/UserScript==

// 只發佈到 Greasy Fork 原專案 472929，不是新的獨立功能腳本。
// 刻意沿用舊 name／namespace，讓既有安裝能更新成無播放器副作用的導流版。
// 不自動跳轉、不修改播放器、不請求媒體、不遷移設定。
(() => {
  "use strict";
  GM_registerMenuCommand("已整合：安裝 Bilibili 播放增強", () =>
    GM_openInTab("https://greasyfork.org/zh-TW/scripts/394445", { active: true }),
  );
  GM_registerMenuCommand("贊助", () => GM_openInTab("https://p.ecpay.com.tw/599195F", { active: true }));
})();
