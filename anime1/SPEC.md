# Anime1 播放增強 規格 1.1.0

## 名稱與設定遷移（2026-12-05）

本版統一腳本顯示名稱與 `@namespace` 為 `https://github.com/vanisoul/tampermonkey-typescript`。Tampermonkey 可能視為另一支腳本；請先備份舊設定、停用或刪除舊版，再安裝新版並重新設定。GM Storage 不會自動跨腳本遷移；腳本內部儲存鍵不變，ANIHK 的同站 localStorage 快取也不變。以下舊版升級／沿用設定的敘述若與本節衝突，以本節為準。

油猴選單最後一項為「贊助」，點擊才會以 `GM_openInTab` 另開新分頁到 https://p.ecpay.com.tw/599195F；不會自動連線或開啟付款頁，不會自動付款。


- 日期：2026-12-05
- 依據：使用者對功能盤點的確認（調度者 pane，2026-12-05）、[舊碼行為分析](research/2026-12-05-legacy-behavior.md)、[站台結構探查](research/2026-12-05-site-probe.md)
- 取代：`src/anime-video.ts`、`dist/src/anime-video.js`（完成驗證後刪除）

## 1. 使用者決定

| # | 決定 |
| --- | --- |
| D1 | 單檔 `anime1/anime1-player.user.js`，手寫原生 JS、免建置；另附 `SPEC.md`、`README.md` |
| D2 | 保留快轉、自動下一集、結束偏移、自動開始四項，並修正盤點列出的問題 |
| D3 | 自動下一集一律跳到「該影片所屬文章」的「下一集」連結；沒有下一集就停下並以吐司提示（分類頁不改成同頁播放） |
| D4 | 新增：吐司提示、跳下一集前倒數（可取消）、快退鍵、預設播放速度。**不做**自動全螢幕 |
| D5 | 當成新腳本：新名稱、新 namespace、新設定 key；不讀取、不遷移舊設定；README 不需提醒停用舊版 |
| D6 | 刪除舊檔 `src/anime-video.ts`、`dist/src/anime-video.js`；根目錄 README 不修改（合併後另有人整理） |
| D7 | 設定方式：開關在選單顯示 ✓／○ 點選切換；數值與按鍵集中在一個小型設定視窗（調度者依 D4 新增項目較多而選定，取代多個 `prompt()`） |

## 2. Metadata

```text
@name         Anime1 播放增強
@namespace    https://github.com/vanisoul/tampermonkey-typescript
@version      1.1.0
@description  Anime1.me 快轉／快退、自動下一集（含倒數）、自動開始與預設播放速度
@author       Vanisoul
@match        https://anime1.me/*
@run-at       document-idle
@noframes
@grant        GM_getValue
@grant        GM_setValue
@grant        GM_registerMenuCommand
@grant        GM_openInTab
@grant        GM_unregisterMenuCommand
@grant        GM_addValueChangeListener
@license      MIT
```

不得使用 React、MUI、外部 `@require` 或打包工具。檔案以 IIFE + `"use strict"` 包裝，並以 `window` 上的唯一 Symbol 旗標加上共享 DOM 標記（`document.documentElement` 的 `data-` 屬性，可跨 Tampermonkey 沙箱）防止同頁重複執行。

## 3. 設定

GM key：`anime1-player:v1:settings`，值為單一物件。讀取時逐欄驗證，不合法的欄位回到預設值（不讓整份設定失效）。

| 欄位 | 預設 | 驗證 |
| --- | --- | --- |
| `skipKey` | `"j"` | 單一可見字元（不可為空白），存小寫；不可與 `rewindKey` 相同 |
| `skipSeconds` | `90` | 整數 1–600 |
| `rewindKey` | `"h"` | 同 `skipKey` |
| `rewindSeconds` | `10` | 整數 1–600 |
| `autoNext` | `true` | 布林 |
| `endOffset` | `0` | 整數 0–600；0 表示影片播完才觸發 |
| `nextCountdown` | `5` | 整數 0–30；0 表示不倒數、立即跳轉 |
| `autoStart` | `true` | 布林 |
| `defaultSpeed` | `1` | 0.25–4，間隔 0.25 |

布林欄位只接受真正的 `true`／`false`（字串 `"false"` 視為不合法 → 預設值）。設定改動立即生效，不需重新整理；以 `GM_addValueChangeListener` 同步其他分頁。

## 4. 功能

### 4.1 目標影片

不再固定取文件第一支 `<video>`。目標影片依序為：

1. 正在播放（`!paused && !ended`）的 video；有多支時取最近一次開始播放者。
2. 最近一次播放或使用者點擊過（在其播放器容器內 `pointerdown`）的 video。
3. 頁面只有一支 video 時就是它。

都沒有時（例如分類頁尚未播放任何一集）不動作，以吐司提示「請先播放一集」。頁面完全沒有 `<video>`（首頁、搜尋頁）時不提示，避免打擾。

### 4.2 快轉／快退鍵

- 在 `window` capture 階段監聽 `keydown`。
- 忽略：`event.composedPath()[0]`（或 target）為 `input`、`textarea`、`select`、`contenteditable` 元素；`isComposing` 或 `keyCode === 229`；`repeat`；Ctrl／Alt／Meta 任一按下；設定視窗開啟中。
- 比對不分大小寫（Caps Lock、Shift 都可觸發）。
- `duration` 非有限值或影片尚未可操作時不動作（不丟例外）。快轉目標上限為 `duration - 0.1`；快退下限 0；目標與目前時間相同時不動作。
- 實際動作時才 `preventDefault()` 與 `stopPropagation()`，並顯示吐司「⏩ +90 秒」「⏪ −10 秒」。

### 4.3 自動下一集與倒數

- 以 document capture 監聽 `timeupdate`／`ended`，每次觸發時讀取最新設定；`autoNext` 關閉時不動作。
- 觸發條件：`endOffset === 0` 時為 `ended`；`endOffset > 0` 時為播放中且剩餘時間 ≤ `endOffset`（`duration` 需為有限值）。
- 下一集連結：只在該 video 的 `closest("article")` 內找 `.entry-content a`，文字（trim）包含「下一集」者。找不到時改用 `document` 中唯一的 `article`（單集頁），仍不使用全頁文字比對。
- 找不到下一集：吐司「沒有下一集」，本次不再提示。
- `nextCountdown > 0`：顯示倒數吐司「N 秒後播放下一集」與「取消」按鈕；按「取消」或 `Esc` 取消。倒數結束以 `location.assign(href)` 跳轉。`nextCountdown === 0`：直接跳轉。
- 每個 video＋目前來源只觸發一次；取消或已提示後，使用者把進度拖回觸發區間之外（或重新播放）才重新啟用。倒數期間影片若被拖回區間外，自動取消倒數。

### 4.4 自動開始

- `autoStart` 開啟時，每次頁面載入只嘗試一次：對頁面第一個播放器（沿用舊版行為）點擊可見的 `.vjs-big-play-button`（站方以點擊觸發 `data-apireq` 取得影片來源，不可只呼叫 `video.play()`）。
- 播放器尚未出現時以 MutationObserver 等待，找到或逾時（15 秒）後立即 `disconnect`；不在每次 DOM 變動時重複點擊，因此使用者暫停後不會被重新播放。
- 點擊後約 4 秒內未進入播放狀態時檢查：若影片仍在載入（`networkState` 為 LOADING 或尚未取得來源、且沒有 `error`），延後再檢查，最多到點擊後約 12 秒；仍未播放才以吐司提示「尚未開始播放，若被瀏覽器擋下請手動點擊播放」。

### 4.5 預設播放速度

- 每個 video＋來源（`loadstart` 視為新來源，含同網址重新載入）在第一次 `playing` 時套用 `defaultSpeed`（`defaultSpeed === 1` 也套用以覆蓋殘留值）。
- 套用後不再覆寫：使用者在播放器內手動調整的速度保留到換來源為止。
- 設定改動時，對目前目標影片立即套用新速度。

### 4.6 吐司

- 單一 Shadow DOM host，樣式完全封裝；不搶焦點（除倒數的「取消」按鈕外不可聚焦元素）。
- 位置在畫面下方中央；`document.fullscreenElement` 存在時，host 移入全螢幕元素內以便可見。
- 一般吐司約 1.5 秒自動消失，新吐司取代舊吐司；倒數吐司持續到倒數結束或取消。

### 4.7 Tampermonkey 選單

依序：

1. `自動下一集：✓`／`自動下一集：○`（點選切換，吐司確認）
2. `自動開始：✓`／`自動開始：○`
3. `開啟設定…`

切換後以 `GM_unregisterMenuCommand` 移除舊項目再重新註冊，不重複增加。

### 4.8 設定視窗

- Shadow DOM 內的模態視窗，欄位涵蓋第 3 節全部欄位（布林用核取方塊）。
- 「儲存」時逐欄驗證，有錯就在欄位旁顯示訊息且不儲存；成功後關閉並吐司「設定已儲存」。
- 「取消」、`Esc`、點背景關閉都不儲存；關閉後焦點還原。
- 視窗開啟時快捷鍵不作用，視窗內按鍵不外洩給站方播放器。
- 提供「還原預設」按鈕（只填入表單，按儲存才生效）。

## 5. 驗證

- `node --check anime1/anime1-player.user.js`。
- 測試放在 `anime1/tests/`，以 `node --test anime1/tests/` 執行；不修改根目錄 `package.json`。
  - 純邏輯：設定驗證、按鍵過濾、目標影片選擇、下一集連結搜尋。
  - 瀏覽器：使用本機既有 Playwright／Chromium（不下載），載入自製的單集頁與多集分類頁模擬 HTML（結構比照研究文件，不複製第三方檔案），以模擬 GM API 載入正式 `.user.js`，驗證快捷鍵、倒數與取消、沒有下一集、自動開始只嘗試一次、預設速度、選單切換、設定視窗。
- anime1.me 目前回 Cloudflare 522，無法實站驗收；`README.md` 需列出「待實站驗證」清單（研究文件 site-probe 第 5 節），站台恢復後補驗。

## 6. 範圍外

自動全螢幕、上一集、同頁連續播放、舊設定遷移、根目錄 README 與 `package.json` 調整、其他站點。
