# Bilibili 漫畫逾時修正 2.1.0

## 名稱與設定遷移（2026-12-05）

本版統一腳本顯示名稱與 `@namespace` 為 `https://github.com/vanisoul/tampermonkey-typescript`。Tampermonkey 可能視為另一支腳本；請先備份舊設定、停用或刪除舊版，再安裝新版並重新設定。GM Storage 不會自動跨腳本遷移；腳本內部儲存鍵不變，ANIHK 的同站 localStorage 快取也不變。以下舊版升級／沿用設定的敘述若與本節衝突，以本節為準。

油猴選單最後一項為「贊助」，點擊才會以 `GM_openInTab` 另開新分頁到 https://p.ecpay.com.tw/599195F；不會自動連線或開啟付款頁，不會自動付款。


延長 [Bilibili 漫畫](https://manga.bilibili.com/)閱讀器 XHR 的逾時時間（timeout），減少網路慢的時候出現「漫画阅读器初始化失败」或單頁圖片「载入失败了」的情況。

原生 JavaScript userscript，主檔 [`bilibili-manga-timeout-fix.user.js`](bilibili-manga-timeout-fix.user.js) 就是安裝檔，不需要建置。行為規格見 [SPEC.md](SPEC.md)。

## 和舊版的差別

| | 舊版 1.0（[`bilibili-manga-timeout-fix.legacy.user.js`](bilibili-manga-timeout-fix.legacy.user.js)） | 新版 2.0.0 |
| --- | --- | --- |
| 延長範圍 | 只有 timeout 在 0～5000 ms 的請求 | timeout 大於 0 且小於目標值的請求，**包含 15000 ms 的漫畫圖片** |
| 目標值 | 固定 60 秒 | 30／60／120 秒可選，預設 60 秒 |
| console 輸出 | 每次都印 | 預設不印；開啟除錯紀錄才印，網址的 query 會遮蔽 |
| 設定 | 無 | 油猴選單，立即生效 |

## 安裝

1. 安裝 Tampermonkey。
2. 開啟本儲存庫 `bilibili-manga/bilibili-manga-timeout-fix.user.js` 的 **Raw** 版本交給 Tampermonkey 安裝，或在 Tampermonkey 新增腳本後貼上整份檔案並儲存。
3. **到 Tampermonkey 的「已安裝腳本」停用或刪除舊的「Bilibili Manga Timeout Fix」1.0。**
   - 新版名稱為「Bilibili 漫畫逾時修正」，namespace 為 `https://github.com/vanisoul/tampermonkey-typescript`。請停用舊的「Bilibili Manga Timeout Fix」，避免同時攔截 XHR。
   - **新舊版不要同時啟用**：兩者都會攔截 `XMLHttpRequest.prototype.send`，同時啟用會互相干擾（例如新版關閉或目標設 30 秒時，舊版仍可能把 5 秒以下的改成 60 秒），舊版也會一直在 console 輸出。
4. 重新整理 `https://manga.bilibili.com/` 的頁面。

## 保留的舊版

新版還沒在真正的 Tampermonkey 上實測，所以暫時保留舊版 1.0：[`bilibili-manga-timeout-fix.legacy.user.js`](bilibili-manga-timeout-fix.legacy.user.js)。內容和原本的 `dist/src/bilibili-manga-timeout-fix.js` 完全相同（只改檔名），已安裝舊版的人不受影響。

- 新版有問題時，停用新版、重新啟用（或用上述檔案重新安裝）舊版即可回退。
- 新舊版一次只啟用一支。
- 新版實測穩定後，再移除這個舊版檔案。

## 使用

安裝後預設就會生效，不需要任何操作。在漫畫頁點 Tampermonkey 圖示，可以看到三個選單項目，標題會顯示目前狀態：

| 選單 | 預設 | 說明 |
| --- | --- | --- |
| 逾時延長：開啟／關閉 | 開啟 | 整個功能的開關 |
| 目標逾時：60 秒 | 60 秒 | 每點一次依 30 → 60 → 120 → 30 秒切換 |
| 除錯紀錄：開啟／關閉 | 關閉 | 開啟後，每次延長都會在開發者工具的 console 印出 `[BiliManga] timeout 原值 → 新值 網址`，網址的 query 會顯示成 `?<redacted>` |

- 變更設定後畫面右上角會短暫顯示提示（約 2.5 秒），不會搶走輸入焦點，也不會擋住下方的點擊。平常延長時不會有任何提示。
- 設定在**目前分頁立即生效**，下一個請求就會套用，不需要重新整理；已經送出的請求不受影響。
- 同時開多個分頁時，其他分頁要重新整理或下次點選單時才會讀到新設定。點選單時會先讀取最新的儲存值再切換，所以不會用舊設定蓋掉其他分頁剛改的值；但在那之前，其他分頁的選單標題和延長行為仍是舊設定。
- 設定存在 Tampermonkey 的腳本儲存空間（key：`bilibili-manga-timeout-fix:v2:settings`）。

延長規則：請求原本的 timeout 大於 0 且小於目標值時，改成目標值；timeout 為 0（不限時）或已經大於等於目標值時不動。不處理 `fetch`，也不會在逾時後自動重試。

## 驗證

在 repo 根目錄執行：

```sh
node --check bilibili-manga/bilibili-manga-timeout-fix.user.js
node --test bilibili-manga/tests/*.test.mjs
```

- `tests/core.test.mjs`：單元測試，用 `node:vm` 載入主檔，測延長條件、設定正規化、選單、除錯紀錄、網址遮蔽、重複安裝。
- `tests/browser.test.mjs`：瀏覽器模擬測試，使用本機已有的 Playwright 與 Chromium（不會下載瀏覽器），開本機 HTTP 測試頁並模擬 GM API。包含 timeout 5000／延遲 8 秒與 timeout 15000／延遲 20 秒的比較，所以大約要跑 25 秒。可用環境變數覆寫路徑：
  - `PLAYWRIGHT_MODULE`：Playwright 套件目錄，預設 `~/.npm/_npx/5c7e3b7cfdc5b0e3/node_modules/playwright`
  - `CHROMIUM_PATH`：Chromium 執行檔，預設 `~/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome`
  - 找不到時這 3 個測試會**失敗**，並列出找不到的變數與路徑。只有設定 `SKIP_BROWSER=1` 時才會跳過（顯示為 skipped），例如 `SKIP_BROWSER=1 node --test bilibili-manga/tests/*.test.mjs`。完整驗證要看到 `skipped 0`。
- `tests/live-probe.mjs`：選用的實站驗證工具，不會被上面的指令執行。結果見 [research/2026-12-05-v2-live-verification.md](research/2026-12-05-v2-live-verification.md)。

## 限制與驗證界線

- **尚未在真正的 Tampermonkey 擴充功能上驗證。** 自動測試與實站驗證都是用 Playwright 在頁面主世界注入，並以替身模擬 GM API 與 `unsafeWindow`；Tampermonkey 選單和提示沒有在實際擴充功能中點過。
- 執行環境是 `@sandbox raw`，會注入頁面本身的 context（MAIN_WORLD）。2026-12-05（台灣時間，UTC 2026-12-04 17:39）用 `curl -D -` 檢查 `https://manga.bilibili.com/` 與閱讀頁 `https://manga.bilibili.com/mc26908/352109`：回應沒有 `Content-Security-Policy`（也沒有 `-Report-Only`）標頭，HTML 也沒有 `<meta http-equiv="Content-Security-Policy">`。官方文件寫明 raw 只有在「無法注入 MAIN_WORLD（例如因為 CSP）」時才會退到其他 sandbox，所以目前預期 raw 會在 MAIN_WORLD 執行。網站之後如果加上 CSP，這個前提就要重新確認。
- 只在 Chromium 驗證過。Firefox 上如果 Tampermonkey 沒有把腳本注入頁面 context（例如網站日後加上 CSP，導致退到 sandbox），延長可能不生效，細節見 [SPEC.md](SPEC.md) 的「Firefox／Chrome 差異風險」。
- 實站只測了未登入、一部作品的預告話；登入後的付費章節與行動版沒有測。
- 延長逾時只是讓網站等久一點，無法讓網路變快；伺服器真的沒有回應時，最後仍會逾時。
- `api.bilibili.com/x/kv-frontend`（原本 2 秒）也會一起延長，目前看來無害。
