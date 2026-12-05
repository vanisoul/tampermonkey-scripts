# Bilibili 漫畫逾時修正 規格 2.1.0

## 名稱與設定遷移（2026-12-05）

本版統一腳本顯示名稱與 `@namespace` 為 `https://github.com/vanisoul/tampermonkey-typescript`。Tampermonkey 可能視為另一支腳本；請先備份舊設定、停用或刪除舊版，再安裝新版並重新設定。GM Storage 不會自動跨腳本遷移；腳本內部儲存鍵不變，ANIHK 的同站 localStorage 快取也不變。以下舊版升級／沿用設定的敘述若與本節衝突，以本節為準。

油猴選單最後一項為「贊助」，點擊才會以 `GM_openInTab` 另開新分頁到 https://p.ecpay.com.tw/599195F；不會自動連線或開啟付款頁，不會自動付款。


## 目的

延長 `manga.bilibili.com` 漫畫閱讀器 XHR 的 `timeout`，避免慢網路或伺服器慢回應時出現「漫画阅读器初始化失败」或單頁圖片「载入失败了」。依據為 [T287 實站研究](research/2026-12-05-live-timeout-probe.md)：

- twirp API（`GetImageIndex`、`ImageToken`、`GetEpisode` 等）都是 axios XHR，`timeout = 5000`，而且都在 `send()` 之前設定；`GetImageIndex` 逾時會讓整個閱讀器初始化失敗。
- 漫畫圖片 `manga.hdslb.com/bfs/manga/*.avif` 也是 XHR，`timeout = 15000`；舊版（只改 `(0, 5000]`）沒有涵蓋。
- `kv-frontend` 是 2000；`fetch` 沒有帶 `AbortSignal`；沒有 Worker 或 iframe 發出的請求。

## 交付

- `bilibili-manga-timeout-fix.user.js` 是唯一主檔，同時是原始碼與安裝檔；原生 JS，不需建置，沒有 React、MUI 或外部依賴。
- metadata：`@name Bilibili Manga Timeout Fix`、`@namespace https://github.com/vanisoul/bilibili-manga-timeout-fix`（和 `bilibili/` 的慣例一致；和舊版的 `local` 不同，所以會裝成另一支腳本，見「重複安裝」）、`@version 2.0.0`、`@author Vanisoul`、`@match https://manga.bilibili.com/*`、`@run-at document-start`、`@sandbox raw`、`@noframes`、`@license MIT`。
- `@grant` 只列實際用到的：`unsafeWindow`、`GM_getValue`、`GM_setValue`、`GM_registerMenuCommand`、`GM_unregisterMenuCommand`。

## 延長條件

在每次 `XMLHttpRequest.prototype.send` 呼叫時，讀取記憶體中的**目前設定**與該請求的 `timeout`：

| 條件 | 行為 |
| --- | --- |
| 功能關閉 | 不改 |
| `timeout` 不是有限數值，或 `<= 0`（0 代表不限時） | 不改 |
| `0 < timeout < 目標值` | 改成目標值 |
| `timeout >= 目標值` | 不改 |

- 目標值只能是 30000、60000、120000 ms，預設 60000。例：目標 60 秒時 5000、15000、59999 → 60000；60000、120000 不動；目標 30 秒時 15000 → 30000，59999 不動。
- 不限定網址：twirp API、漫畫圖片與 `kv-frontend` 都會延長（`kv-frontend` 2000 → 目標值是已知且無害的附帶影響，舊版也一樣）。
- 不攔 `timeout` setter：研究中 72 次有 timeout 的 XHR 全部在 send 前設定，沒有 send 後才設定的情形。
- 讀設定或改 timeout 發生例外時（例如同步 XHR 不能設 timeout），照原樣呼叫原本的 `send`，不影響網站。
- 不做逾時自動重試、不處理 `fetch`、不攔 Worker／iframe。

## 設定

- 儲存在 `GM_getValue`／`GM_setValue`，key 為 `bilibili-manga-timeout-fix:v2:settings`（新 key，帶版本；舊版沒有設定，不需遷移）。
- 結構：`{ enabled: boolean, targetMs: 30000 | 60000 | 120000, debug: boolean }`，預設 `{ enabled: true, targetMs: 60000, debug: false }`。
- 正規化：非物件、陣列或任一欄位型別／值不合法時，該欄位回預設；多餘欄位丟棄。
- 啟動時讀取一次；沒有儲存值或讀取失敗時用預設。儲存失敗時本頁仍套用新設定。
- 每次點選單時，先用 `GM_getValue` 重新讀取並正規化，再套用切換；沒有儲存值（`undefined`，例如從未存過或 `GM_setValue` 一直失敗）或讀取失敗時，沿用記憶體中的設定，所以儲存失敗時選單仍可來回切換。這樣多個分頁同時開著時，不會用過期的設定蓋掉其他分頁剛存的變更。

## 油猴選單

固定三個項目，標題顯示目前狀態：

1. `逾時延長：開啟／關閉（點選切換）`
2. `目標逾時：60 秒（點選切換 30／60／120 秒）`：依 30 → 60 → 120 → 30 循環
3. `除錯紀錄：開啟／關閉（點選切換）`

點選後：`GM_getValue` 重新讀取儲存值並正規化 → 套用這個項目的切換、更新記憶體設定 → `GM_setValue` 儲存 → 用 `GM_unregisterMenuCommand` 移除全部舊項目並重新註冊（標題更新）→ 顯示吐司。設定在**本分頁立即生效**，不需重新整理，因為 send hook 每次都讀記憶體中的目前設定（send 時不讀 GM 儲存）。其他分頁要重新整理或下次點選單時才會同步；在那之前，它們的選單標題與延長行為仍是舊設定。沒有快捷鍵，也不使用 `GM_addValueChangeListener`。

## 除錯紀錄

- 預設關閉；關閉時平常延長不輸出任何東西。
- 開啟時每次延長輸出一行：`[BiliManga] timeout <原值> → <新值> <網址>`。
- 網址以頁面網址為基準解析，只保留 origin 與 path；有 query 時以 `?<redacted>` 取代，hash 移除，避免 `token`、`ultra_sign` 等出現在 console。無法解析時顯示 `<invalid-url>`。網址來自同時包住的 `open()`，以 WeakMap 記錄，不改 `open` 的行為。
- 實站會在載入後覆寫 `console.log`，所以在 document-start 先綁定原生 `console.log`。

## 吐司

- 只在使用者透過選單變更設定時顯示，例如「目標逾時已改為 120 秒」；平常延長 timeout 不出聲。
- 原生 DOM，host 為 `<div data-bili-manga-timeout-toast>`，內容放在 open Shadow DOM 中隔離樣式；`position: fixed`、右上角、`pointer-events: none`（不阻擋點擊）、`role="status"`＋`aria-live="polite"`，不設定焦點也不可聚焦（不搶焦點）。
- 約 2.5 秒後清空並隱藏；重複變更時重設計時並重複使用同一個 host。
- 第一次顯示時才建立 host；每次顯示時才掛載：掛到 `document.body || document.documentElement`，已經在該處就不動（所以之後有 body 時會搬過去）。兩者都沒有時（Chromium 的 document-start 當下就是這樣），等 `DOMContentLoaded` 後再顯示。

## 執行環境與重複安裝

### 選擇：`@sandbox raw` ＋ `@grant unsafeWindow`，patch `unsafeWindow.XMLHttpRequest.prototype.send`

依據 [Tampermonkey 文件](https://www.tampermonkey.net/documentation.php)（以 Context7 查詢 `/websites/tampermonkey_net_documentation_php`，2026-12-05）：

- `@grant none` 會停用 sandbox，**沒有任何 `GM_*` 函式**。新版需要 GM 儲存與選單，所以不能再用 `@grant none`。
- `@grant unsafeWindow` 提供頁面本身的 `window`。網站的 axios 用的是頁面的 `XMLHttpRequest`，必須 patch 頁面的 prototype，而不是腳本 sandbox 的。
- `@sandbox raw`：一律注入頁面 context（`MAIN_WORLD`），是省略 `@sandbox` 時的目前預設；只有無法注入 MAIN_WORLD（例如 CSP）時才退到其他 sandbox。
- `@sandbox JavaScript`：在 Firefox 會建立 `USERSCRIPT_WORLD`，要和頁面共享物件需要 `cloneInto`／`exportFunction`，其他瀏覽器則退回 raw。
- `@sandbox DOM`：只有 DOM、沒有 `unsafeWindow`，不適用。

網站現況：2026-12-05（台灣時間，UTC 2026-12-04 17:39）用 `curl -D -` 檢查 `https://manga.bilibili.com/` 與閱讀頁 `https://manga.bilibili.com/mc26908/352109`：回應沒有 `Content-Security-Policy`（也沒有 `-Report-Only`）標頭，HTML 也沒有 `<meta http-equiv="Content-Security-Policy">`。官方文件寫明 raw 只有在「無法注入 MAIN_WORLD（例如因為 CSP）」時才會退到其他 sandbox，所以目前預期 raw 會在 MAIN_WORLD 執行。網站之後如果加上 CSP，這個前提就要重新確認。

因此選 `raw`：在 Chrome 與 Firefox 上都讓 send hook 直接以頁面函式的身分安裝在頁面 prototype，不需 `exportFunction`。程式用 `typeof unsafeWindow === "undefined" ? globalThis : unsafeWindow` 取得頁面 window。

### Firefox／Chrome 差異風險

- **Chrome**：raw 注入 MAIN_WORLD，與 T287 研究及本次驗證用的 Playwright `addInitScript`（主世界）同一種環境，風險較低。
- **Firefox**：raw 時同樣注入頁面 context；但如果 Tampermonkey 因 CSP 等原因退到 isolated／userscript world，`unsafeWindow` 是 Xray 包裝，直接指定 `prototype.send = function` 可能只寫到包裝層、頁面看不到，或需要 `exportFunction`。本版沒有實作這個退路。
- 兩者都**尚未在真正的 Tampermonkey 擴充功能中驗證**。若實際安裝後除錯紀錄沒有輸出、或延長沒有生效，請先確認 Tampermonkey 的注入模式，以及網站是否已加上 CSP。

### 重複安裝

- `bootstrap()` 在頁面 window 上設定 `Symbol.for("bilibili-manga-timeout-fix:instance")`；已存在時直接返回，不再 patch、不再註冊選單。
- `patchXhr()` 在 `XMLHttpRequest.prototype` 上設定 `Symbol.for("bilibili-manga-timeout-fix:patched")`；已存在時不再包一層。
- 加上 `@noframes`，iframe 中不執行（研究顯示 iframe 沒有相關請求），也避免選單重複。
- 新版的 `@namespace` 和舊版（`local`）不同，Tampermonkey 會把新版裝成另一支同名腳本，不會取代舊版；安裝後必須在 Tampermonkey 停用或刪除舊的「Bilibili Manga Timeout Fix」1.0。
- 與舊版 `bilibili-manga-timeout-fix.legacy.user.js`（原 `dist/src/bilibili-manga-timeout-fix.js`）沒有互相偵測；兩者同時啟用時會各包一層 send，結果取決於 Tampermonkey 的載入順序（例如新版關閉或目標設 30 秒時，舊版仍可能把 ≤5000 改成 60000），而且舊版每次都會印 console，**新舊版一次只啟用一支**。

## 程式結構與測試掛點

主檔內分成：純函式（`normalizeSettings`、`extendedTimeout`、`redactUrl`、`menuItems`）、`patchXhr`、`createToast`、`bootstrap`。檔尾的 `/* TEST_EXPORTS */` 是註解，正式執行時沒有作用；`tests/load-userscript.mjs` 只在記憶體中把它換成 `globalThis.BILI_MANGA_TEST_EXPORTS = {...}` 並停用自動 `bootstrap();`，再用 `node:vm` 載入。正式檔不暴露測試 API。

## 驗收條件

1. `node --check bilibili-manga/bilibili-manga-timeout-fix.user.js` 通過。
2. `node --test bilibili-manga/tests/*.test.mjs` 全部通過，涵蓋：
   - 條件邊界 0／5000／15000／59999／60000／120000，目標 30 秒與 120 秒，停用時不改。
   - 設定正規化（壞值回預設）、設定 key 帶版本、啟動時讀取已儲存設定。
   - 重複安裝只 patch 一次、只註冊一組選單。
   - 選單標題、切換後解除舊項目並重新註冊、儲存、吐司訊息、立即生效。
   - 多分頁：另一分頁先寫入儲存值後，本分頁點選單時以儲存值為準，不覆蓋其他欄位。
   - 除錯紀錄開關與網址遮蔽；讀設定或儲存失敗時不影響送出。
   - metadata 與 grant 只列實際用到的；正式檔不含測試匯出。
   - 瀏覽器模擬（本機 Chromium＋本機 HTTP 端點＋模擬 GM）：timeout 5000／延遲 8 秒，沒有腳本逾時、有腳本成功；timeout 15000／延遲 20 秒（目標 30 秒），沒有腳本逾時、有腳本成功；吐司出現、不搶焦點、不擋點擊、自動消失；document-start 當下沒有 documentElement 時延到 DOMContentLoaded 顯示、有 documentElement 但沒有 body 時掛在 documentElement；網站覆寫 `console.log` 後除錯紀錄仍可輸出。
3. （選用）實站驗證見 [research/2026-12-05-v2-live-verification.md](research/2026-12-05-v2-live-verification.md)：`GetImageIndex` 延後 8 秒與圖片延後 20 秒，有腳本時都正常載入。

## 驗證界線

模擬 GM 與 Playwright 主世界注入**不能代替**真正的 Tampermonkey 安裝、Firefox、登入後的付費章節或行動版。這些都尚未驗證。
