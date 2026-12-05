// ==UserScript==
// @name         Bilibili Manga Timeout Fix
// @author       Vanisoul
// @namespace    local
// @version      1.0
// @description  延長漫畫閱讀器的 XHR Timeout
// @match        https://manga.bilibili.com/*
// @run-at       document-start
// @sandbox      raw
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    const originalSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.send = function (...args) {

        // 只修改原本有設定、且小於等於 5 秒的請求
        if (this.timeout > 0 && this.timeout <= 5000) {
            console.log('[BiliManga] Timeout:', this.timeout, '→ 60000');
            this.timeout = 60000;
        }

        return originalSend.apply(this, args);
    };

})();
