# 優酷緩衝調整 規格 2.1.0

## 名稱與設定遷移（2026-12-05）

本版統一腳本顯示名稱與 `@namespace` 為 `https://github.com/vanisoul/tampermonkey-typescript`。Tampermonkey 可能視為另一支腳本；請先備份舊設定、停用或刪除舊版，再安裝新版並重新設定。GM Storage 不會自動跨腳本遷移；腳本內部儲存鍵不變，ANIHK 的同站 localStorage 快取也不變。以下舊版升級／沿用設定的敘述若與本節衝突，以本節為準。

油猴選單最後一項為「贊助」，點擊才會以 `GM_openInTab` 另開新分頁到 https://p.ecpay.com.tw/599195F；不會自動連線或開啟付款頁，不會自動付款。


> **定稿（使用者已於 2026-12-05 確認）。** 括號中的「Dn」對應 [評估文件](2026-12-05-youku-native-assessment.md) 第 4 節與「使用者決定」一節；標示「〔新增〕」的是舊版沒有的行為。
> 依據：`research/2026-12-05-legacy-behavior.md`（L）、`research/2026-12-05-site-probe.md`（SP）、`research/2026-12-05-spec-review.md`（審查）、舊碼 `src/youku-buffer-time-change.tsx`（S）。

## 交付與預設

- `youku/youku-buffer.user.js` 同時是主要原始碼與可安裝檔：單一 IIFE、手寫維護，不使用 React、MUI、打包、module import／export 或 CDN 函式庫。（D15）
- 另外提供 `youku/README.md`（安裝、使用、限制、驗證指令）。
- 這次只替換舊腳本，**不新增功能**：沒有介面、沒有開關，也沒有跨分頁同步。（D16）

## Metadata

| 欄位 | 值 | 依據 |
| --- | --- | --- |
| `@name` | `優酷緩衝調整` | S:2；D3 |
| `@namespace` | `https://github.com/vanisoul/tampermonkey-typescript` | S:8；D3 |
| `@version` | `2.1.0` | D8 |
| `@description` | `調整優酷播放器緩衝時間（預設 250 秒）；尚未實站測試，待訂閱後驗證` | L P8；D1；使用者 2026-12-05 決定先以未實站測試狀態合併 |
| `@author` | `Vanisoul` | 共同原則 |
| `@match` | `https://v.youku.com/*` | S:6；D6 |
| `@run-at` | `document-idle`（明確寫出，行為跟舊版預設相同） | L §1 |
| `@noframes` | 〔新增〕加上；播放器建立在主頁面的 `#ykPlayer` | SP S1；D17 |
| `@license` | MIT | S:7 |
| `@grant` | `unsafeWindow`、`GM_getValue`、`GM_setValue`、`GM_registerMenuCommand`、`GM_unregisterMenuCommand` | L §1（舊建置合併結果 D:9-14） |
| `@updateHistory` | 保留 1.0.0 紀錄，新增 `2.0.0 (發布日期) 改寫為原生 JS…`，日期在實作發布時填入 | S:10 |

## 設定

| GM key | 意義 | 預設 | 選單輸入驗證 |
| --- | --- | --- | --- |
| `bufferTime` | 寫入的緩衝秒數 | `250` | 去掉前後空白後必須符合 `/^\d+$/`，轉成數字後在 10–1800 之間；`0x64`、`1e2`、`250.0`、`12abc` 都拒絕（D1、D2a） |
| `key` | 顯示緩衝量的快捷鍵 | `"v"` | 〔新增〕去掉前後空白後剛好一個字元（以 code point 計算，所以 emoji 可以設定；只有空白則拒絕）；比對時不分大小寫（D17） |

- 沿用舊 key 名稱，保留既有使用者的設定。（D3）
- 只在**啟動時**用 `GM_getValue` 讀一次，存在記憶體中；之後只有本分頁的選單會更新這份記憶體值。其他分頁改了設定，要重新整理才會生效（與舊版相同，L §4）。（D16）
- **已存的舊值**（舊版接受任何非 NaN 的 `parseInt` 結果，L P10）（D2b）：
  - 原樣沿用，**不靜默改寫**，也不夾到範圍內；範圍檢查只在使用者經選單輸入新值時進行。
  - 例外：已存的值不是大於 0 的有限數（例如 0、負數、非數字）時，不寫入播放器（維持網站原值），也不改動已存資料；按快捷鍵時的吐司會說明「目前設定值無效，未套用」。
  - 選單文字與 `prompt` 預設值都顯示實際已存的值；已存的值無效時，選單文字標示「（無效，未套用）」。
- **已存的 `key` 舊值**（D17④）：不是字串，或去掉空白後不是剛好一個字元（例如舊版允許存入的單一空白）時，這次執行改用 `v`，**不改寫**已存資料；選單文字顯示實際生效的值（`目前 v（已存的值無效）`），`prompt` 預設值也帶入 `v`。

## 播放器存取

- 每次都從 `unsafeWindow.videoPlayer` 重新取值，不快取播放器物件（SP S2：換集時沿用同一個實例，但 timeline 可能被 `replaceManifest` 重建，SP S12）。
- 播放核心候選：`core = videoPlayer?.context?.core`，候選為 `core?._core` 與 `core?._proxy?.player`（SP S3、S4、S6-S8）。
  - **寫入**：兩者中存在的物件去重（`===`）後，**全部**套用。依 SP S8 兩者應是同一個物件，但 R2 尚未實測；兩者都寫可避免比舊版（只寫 `_proxy.player`）少寫。
  - **讀取緩衝量**：`_core` 優先，取不到才用 `_proxy.player`。
- timeline：`player?.mainController?.timelineList`，必須是陣列才處理。
- 緩衝量：`player?.mediaEngine?.lastBufferInfo?.video?.bufferLength`，必須是有限數值（SP S14）。
- 所有讀寫都包在 try／catch 裡；任何例外都不能中斷輪詢、選單或快捷鍵。

## 緩衝套用

- 啟動時立即執行一次，之後每 1 秒輪詢一次。（D14）
- 每一輪對每個候選播放核心的每個 timeline：
  - `config` 必須是非空物件（沿用 S:67）；
  - `maxBufferLength`、`maxDecodeBufferLength` 只在屬性已存在時處理，**不新增屬性**（S:69-74）；
  - 目前值跟目標值不同才寫入；兩者都寫入同一個值（D9）。
- 下列情況都會在下一輪自動補回，而且不論是否正在播放：timeline 陣列被 `replaceManifest` 換成新的、config 被重設回預設 90／30、播放器晚出現。舊版只在播放中靠 `onPlaying` 迴圈約每 3 秒補回，暫停時或 `_proxy.player` 不存在時不會補回（SP S9、S12；L P1、P3；審查 M1）。
- 不包裝、不替換，也不主動呼叫 `onPlaying` 或其他網站方法（SP S15；L P1、P5）。（D5）
- 不修改 `BufferRemoveController`、MSE 或網路請求。
- 找不到播放器時安靜等待，不跳提示、不在 console 洗版。

## 快捷鍵

- 在 `document` 上監聽 `keydown`；〔新增〕改用 capture 階段（舊版是 bubble，S:171），網站在下層停止事件傳遞時仍能收到。（D17）
- 符合下列**任一**情況就忽略，不做任何處理：
  - `event.key` 不是字串（L P6）；
  - `isComposing`、`keyCode === 229`、`repeat`；
  - 帶 `ctrlKey`、`altKey` 或 `metaKey`；Shift 狀態不影響比對（D13）；
  - 事件目標或 `composedPath()` 中有 `input`、`textarea`、`contenteditable` 的元素；〔新增〕另外也排除 `select` 與 `role="textbox"`（D17）。
- `event.key` 不分大小寫等於設定鍵時，顯示吐司；**不呼叫** `preventDefault`／`stopPropagation`，跟舊版一樣不攔截網站本身的按鍵。（D4）
- 吐司內容（緩衝量四捨五入到小數 1 位）：
  - 讀得到緩衝量：`目前緩衝：42.5 秒（設定 250 秒）`；
  - 找不到播放器：`找不到優酷播放器`；
  - 找得到播放器但讀不到緩衝量：`讀不到緩衝資訊（播放器結構可能已改版）`；
  - 已存設定值無效時，括號改為顯示已存的原值，並在訊息後加上 `；目前設定值無效，未套用`，例如 `目前緩衝：42.5 秒（已存的設定值 0）；目前設定值無效，未套用`；字串值加引號，例如 `（已存的設定值 "300"）`。（D2b、D11；T324 審查 N1 同步實作）

## 選單

- 啟動時依固定順序註冊兩項，並保存 `GM_registerMenuCommand` 回傳的兩個 id；不會每秒重新註冊（L P9）。
- 任一設定改變後，用保存的 id 把兩項都 `GM_unregisterMenuCommand`，再依同樣順序重新註冊，選單順序不變；每次改值正好 2 次取消、2 次註冊。不依賴 `options.id` 原地更新（各管理器支援程度不一）。
- 選單文字（顯示實際生效的值；舊值無效時的標示見「設定」一節）（D12）：
  1. `設定Buffer時間（目前 250 秒）`
  2. `設定查看目前 video buffer 按鈕（目前 v）`
- 輸入仍使用 `prompt`，預設值帶入目前已存的值：
  - 取消或空字串：不變更，也不提示；
  - 不合法：吐司 `請輸入 10–1800 的整數`／`只能輸入一個字`，不存檔；
  - 合法：存檔，更新記憶體值，立即執行一次緩衝套用，並用吐司顯示 `已設定Buffer時間為 N 秒`／`已設定觸發鍵為 X`。

## 吐司

- 放在 Shadow DOM 裡，樣式不受網站影響；需要時才建立 host。
- host 使用 `position: fixed` 與最大 z-index（`2147483647`），`role="status"`、`aria-live="polite"`、`pointer-events: none`，不搶焦點；只用 `textContent` 寫入文字。
- 掛載位置：`document.fullscreenElement` 存在且不是 `<video>` 時掛到它裡面，否則掛到 `body`。正在顯示時發生 `fullscreenchange`，依同樣規則把 host 搬過去。（kuplayer 的全螢幕是 `requestFullscreen(document.documentElement)`，網頁全螢幕用 CSS 實作，見審查 L7。）
- 約 3 秒後消失；同時只顯示一則，新的取代舊的。

## 生命週期與錯誤處理

- 〔新增〕防止重複執行：在 `unsafeWindow` 上以不可列舉的 `Symbol.for("vanisoul.youku-buffer")` 作旗標；已存在就直接結束，確保頁面上只有一個實例（沙盒 `window` 每次注入都不同，放在那裡防不住）。（D17）
- Timer 限制：
  - 輪詢從頭到尾只有一個 `setInterval`；
  - 吐司只用一個 `setTimeout`，新吐司出現前先 `clearTimeout` 舊的；
  - 監聽器只有 `keydown` 與 `fullscreenchange` 各一個；不建立 observer，也不在 `body` 留下空元素。
- 不使用 `alert`。除了 `prompt` 以外，所有提示都用吐司（L P7）。

## 測試策略

- `node --check youku/youku-buffer.user.js`。
- 自動化測試放在 `youku/tests/`，使用 `node --test` 和 `node:vm`，以假的 `unsafeWindow`、GM API、`document` 執行**正式腳本本身**；不需要新增依賴（目前 repo 沒有安裝 jsdom）。（D15）
  - 如果需要匯出內部函式，比照 Bilibili 的做法：只在測試的記憶體副本替換單一 `/* TEST_EXPORTS */` 標記，正式腳本不暴露測試 API。
- 必測情境：
  1. 只有 `_core`、只有 `_proxy.player`、兩者是同一物件（只寫一次）、兩者是不同物件（兩邊都寫入）、兩者都沒有；讀緩衝量時 `_core` 優先；
  2. `videoPlayer` 在第 N 秒才出現（L P3 的 late 情境）→ 不丟例外，之後會套用；
  3. timeline 陣列被換掉、config 被重設成 90／30 → 下一輪補回；暫停狀態下也會補回；
  4. 屬性不存在時不新增；值已相同時不寫入（用 setter 計數驗證）；
  5. `onPlaying` 不被替換，也不被呼叫；
  6. 快捷鍵：`input`／`textarea`／`select`／`contenteditable`／`role="textbox"` 內、`Ctrl+V`、IME、`repeat`、沒有 `key` 的事件都忽略；`V`、`Shift+V` 會觸發；緩衝量顯示小數 1 位；
  7. 選單：
     - bufferTime：`250`、` 250 `、`10`、`1800` 接受；`9`、`1801`、`0x64`、`1e2`、`250.0`、`12abc`、`-5` 拒絕；取消、空字串不變更；
     - key：`v`、emoji 接受；`ab`、純空白拒絕；已存的 `" "` 或非字串：這次執行改用 `v`、已存資料不變、選單顯示「目前 v（已存的值無效）」；
     - 舊 GM 值能讀取；已存的 3600、5 原樣套用且不被改寫；已存的 0、負數不套用、不改寫，按快捷鍵時有說明；
     - 改值後正好 2 次取消、2 次註冊，順序不變；
  8. 長時間模擬（例如 180 個輪詢週期，期間連續顯示多則吐司）：interval 只有 1 個、未清除的 timeout 最多 1 個，選單註冊數與 listener 數都不會增加（L P1、P9 的反面驗證）；
  9. 重複注入：第二次執行時直接結束，沒有第二個 interval 或 listener。
- **實站驗收**（D10）：使用者在一般瀏覽器開啟劇集頁並播放：
  1. 安裝前、安裝後各執行一次 `research/site-probe/devtools-readonly-check.js`，確認 timeline 值變成設定值；
  2. 換集後再執行一次，確認值仍是設定值；
  3. 播放超過 2 分鐘後，確認 `videoBufferedAhead` 超過 90 秒（R4）；
  4. 按 `v` 顯示吐司（含全螢幕時）；在留言框輸入或貼上時不會觸發。

## 驗收條件

1. 單檔原生 JS，metadata 符合上表，`node --check` 通過。
2. 上述自動化必測情境全部通過。
3. 舊版的使用者設定（`key`、`bufferTime`）能直接沿用，已存的值不被改寫。
4. 原始碼沒有 `alert`，沒有包裝或呼叫 `onPlaying`，沒有 React／MUI／打包產物。
5. 實站驗收（D10）：由使用者在自己的瀏覽器完成「測試策略」中實站驗收的四個步驟。
   - **備案**：只有在使用者事後明確接受時，才能改成只做模擬測試，以第 1、2 點的結果驗收；README 與交付報告都要註明「未經實站驗證」，R1、R2、R4、R5 也仍屬推論。
   - **實際採用（2026-12-05）**：使用者明確接受備案，先以「尚未實站測試，待訂閱後驗證」狀態合併；實站驗收延後到訂閱後。
6. 經過獨立審查，且符合第 5 點之後，才移除舊程式：只刪除 `src/youku-buffer-time-change.tsx`、`dist/src/youku-buffer-time-change.js`；共用模組 `src/composable/use-value.ts`、`src/composable/use-menu.ts`、`src/lib/react-mount-after.tsx` 保留（D7）。

## 已知限制

- 設定值只是播放器的上限，實際緩衝仍受 MSE 配額、BUFFER_FULL 清理、CDN 與網路限制（SP R4、R6、S13）。
- 播放器內部路徑沒有公開 API 保證，網站改版後可能失效（SP §5）。
- 如果全螢幕元素本身是 `<video>`，吐司無法顯示在畫面上。
- 維持 `@name`、`@namespace` 不變就能沿用舊 GM 設定，是根據「Tampermonkey 以 name＋namespace 辨識腳本」的推測〔推測〕，需要實機確認。
- Firefox 的 Xray 包裝下，可能看不到另一次注入在 `unsafeWindow` 上設定的 Symbol 旗標，導致防重複注入失效〔推測〕；最壞情況是重複執行，等同舊版（舊版沒有任何防護）。
