# Vanisoul 的 Tampermonkey 腳本

自用的 Tampermonkey 使用者腳本合集。每支腳本都是**原生 JavaScript 單一檔案，不需建置**，一站一個資料夾，裡面有安裝檔、規格與使用說明。

- 儲存庫：[vanisoul/tampermonkey-scripts](https://github.com/vanisoul/tampermonkey-scripts)
- Git remote：`git@github.com:vanisoul/tampermonkey-scripts.git`
- 主要／發佈分支：`main`

## 腳本清單

| 站點 | 腳本 | 版本 | 功能 | 說明 |
| --- | --- | --- | --- | --- |
| Crunchyroll | [Crunchyroll 播放增強](crunchyroll/crunchyroll-enhancer.user.js) | 1.0.0 | 自動跳過片頭／片尾、結尾換集、依影片與語系記住字幕時序校正 | [README](crunchyroll/README.md)／[規格](crunchyroll/SPEC.md) |
| Netflix | [Netflix 增強器](netflix/netflix-enhancer.user.js) | 2.1.0 | 自動跳過簡介、前情提要與預告，自動下一集，預設播放速度 | [README](netflix/README.md)／[規格](netflix/SPEC.md) |
| YouTube | [YouTube 快轉](youtube/youtube-enhancer.user.js) | 1.1.0 | 觸發鍵（預設 `h`）往後跳指定秒數 | [README](youtube/README.md)／[規格](youtube/SPEC.md) |
| Bilibili | [Bilibili 播放增強](bilibili/bilibili-enhancer.user.js) | 4.0.0 | 快轉、緩衝、畫質與保守 CDN 選路，預設全部停用 | [README](bilibili/README.md)／[規格](bilibili/SPEC.md) |
| Bilibili 漫畫 | [Bilibili 漫畫逾時修正](bilibili-manga/bilibili-manga-timeout-fix.user.js) | 2.1.0 | 延長漫畫閱讀器 XHR timeout，減少慢網路載入失敗 | [README](bilibili-manga/README.md)／[規格](bilibili-manga/SPEC.md) |
| 動畫瘋 | [動畫瘋播放增強](ani-gamer/ani-gamer-player.user.js) | 2.1.0 | `J` 鍵快轉、預設播放速度、可選的自動同意分級提示 | [README](ani-gamer/README.md)／[規格](ani-gamer/SPEC.md) |
| 巴哈姆特 | [巴哈動畫瘋答題](gamer-question/gamer-question.user.js) | 2.2.0 | 主站與論壇加入動畫瘋答題入口，手動作答 | [README](gamer-question/README.md)／[規格](gamer-question/SPEC.md) |
| ANIHK | [ANIHK 正版平台查詢](anihk/anihk-streaming-enhancer.user.js) | 0.3.0 | 動畫詳細頁加入正版觀看平台與地區面板 | [README](anihk/README.md)／[規格](anihk/SPEC.md) |
| Anime1 | [Anime1 播放增強](anime1/anime1-player.user.js) | 1.1.0 | 快轉／快退、自動下一集（含倒數）、自動開始、預設播放速度 | [README](anime1/README.md)／[規格](anime1/SPEC.md) |
| LINE TV | [LINE TV 快轉](linetv/linetv-enhancer.user.js) | 2.2.0 | 快捷鍵快轉 | [規格與使用](linetv/SPEC.md) |
| 愛奇藝 | [愛奇藝快轉](iqiyi/iqiyi-skip.user.js) | 2.1.0 | 快捷鍵快轉（預設 `J` 鍵 90 秒） | [README](iqiyi/README.md)／[規格](iqiyi/SPEC.md) |
| 優酷 | [優酷緩衝調整](youku/youku-buffer.user.js) | 2.1.0 | 調整播放器緩衝時間（預設 250 秒） | [README](youku/README.md)／[規格](youku/SPEC.md) |

部分腳本只通過本機模擬測試，尚未實站驗證（例如 Netflix、優酷、Anime1），詳見各自 README 的驗證界線。

## 安裝

1. 安裝 [Tampermonkey](https://www.tampermonkey.net/)。
2. 在 GitHub 開啟想要的 `.user.js`，按 **Raw**，Tampermonkey 會跳出安裝畫面；也可以在 Tampermonkey 新增腳本後貼上整份內容。
3. 設定在 Tampermonkey 選單調整；最後一項「贊助」會另開新分頁到 https://p.ecpay.com.tw/599195F。

本批已統一名稱與 `@namespace`，請備份舊設定並停用舊版，再重新安裝及設定；不保證原地升級或自動移轉 GM Storage。

若曾安裝舊版（舊的 TS 建置產物，或 `dist/` 裡的檔案），請在 Tampermonkey 停用或刪除，避免和新版同時執行。

## 測試

只需要 Node.js 20+，不需安裝任何套件：

```sh
node --check netflix/netflix-enhancer.user.js
node --test netflix/tests/*.test.mjs
```

瀏覽器測試使用本機既有的 Playwright／Chromium，各站的執行方式見其 README。

## 開發規範

新增或修改腳本前請先閱讀 [CLAUDE.md](CLAUDE.md)（給人與 AI 共用的專案規範）。

## 授權

[LICENSE](LICENSE)

Greasy Fork 原專案承接、退役對照與 GitHub 同步方式見 [GREASYFORK.md](GREASYFORK.md)。
