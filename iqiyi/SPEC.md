# 愛奇藝快轉 規格 2.1.0

## 名稱與設定遷移（2026-12-05）

本版統一腳本顯示名稱與 `@namespace` 為 `https://github.com/vanisoul/tampermonkey-typescript`。Tampermonkey 可能視為另一支腳本；請先備份舊設定、停用或刪除舊版，再安裝新版並重新設定。GM Storage 不會自動跨腳本遷移；腳本內部儲存鍵不變，ANIHK 的同站 localStorage 快取也不變。以下舊版升級／沿用設定的敘述若與本節衝突，以本節為準。

油猴選單最後一項為「贊助」，點擊才會以 `GM_openInTab` 另開新分頁到 https://p.ecpay.com.tw/599195F；不會自動連線或開啟付款頁，不會自動付款。


> 依據：`2026-12-05-iqiyi-native-assessment.md`（含 §4.1 使用者決定）、`research/2026-12-05-site-probe.md`（T288，www.iq.com）、`research/2026-12-05-iqiyi-com-probe.md`（T304，www.iqiyi.com）。
> 取代舊版 `src/iqiyi-tools.tsx`（iqiyi video tools 1.0.2）與 `dist/src/iqiyi-tools.js`（1.0.1）。
> 狀態：定稿（2026-12-05）。T304 確認台灣 IP 無法載入大陸站播放頁（導向 tw.iqiyi.com 後連線逾時），且其播放器結構不同，依使用者「兩站都有用才都加」的條件，只支援 www.iq.com。

## 1. 交付

| 檔案 | 內容 |
| --- | --- |
| `iqiyi/iqiyi-skip.user.js` | 唯一正式腳本，也是可安裝檔；原生 JS，手寫、不需建置，不依賴 React／MUI／站方全域物件 |
| `iqiyi/SPEC.md` | 本規格 |
| `iqiyi/README.md` | 安裝、從舊版移轉、設定、快捷鍵、驗證方式、變更紀錄 |
| `iqiyi/tests/` | 自動測試（Node 純函式＋Playwright fixture）、實站驗證腳本；不改根目錄 `package.json` |

## 2. Metadata

```
// @name         愛奇藝快轉
// @namespace    https://github.com/vanisoul/tampermonkey-typescript
// @version      2.1.0
// @description  愛奇藝播放頁：快捷鍵快轉（預設 J 鍵 90 秒），設定走油猴選單
// @author       Vanisoul
// @license      MIT
// @match        https://www.iq.com/*
// @noframes
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        GM_unregisterMenuCommand
// @grant        GM_addValueChangeListener
```

改名後 Tampermonkey 視為另一支腳本：使用者需停用或移除舊的「iqiyi video tools」，否則兩支腳本會同時處理 J 鍵。舊設定（`iqiyiSkipKey`、`iqiyiOPTime`）不讀取、不移轉。

`@match` 涵蓋全站，因為換集與從首頁進入播放頁都是 SPA 導覽；腳本只在找得到主片時才動作。

## 3. 設定

GM 鍵 `iqiyi-skip:v1:settings`，內容為物件；讀取時逐欄驗證，不合法欄位改用預設值。

| 欄位 | 預設 | 規則 |
| --- | --- | --- |
| `skipKey` | `"j"` | 單一英文字母或數字，不分大小寫，存小寫；不可為站方占用鍵 `m`、空白，也不可為方向鍵 |
| `skipSeconds` | `90` | 整數 1–600 |

其他分頁修改設定時，透過 `GM_addValueChangeListener` 同步到本分頁。

## 4. 功能

### F1. 快轉鍵

- 在 `window` capture 階段監聽 `keydown`。
- 以下情況略過（不動作、不 `preventDefault`）：
  - 事件源（`composedPath()[0]`）是 `input`、`textarea`、`select`、`contenteditable`，或在本腳本 Shadow DOM（設定視窗）內
  - `isComposing` 或 `keyCode === 229`
  - 按著 Ctrl、Alt、Meta 或 Shift（Shift 與 Bilibili 新版一致；大寫鎖定仍可觸發）
  - `repeat` 為 true
  - `defaultPrevented` 為 true
- 比對：`event.key.toLowerCase() === skipKey`。
- 每次按鍵重新尋找主片，不快取（SPA 換集沿用或重建 video 都適用）：
  1. `.iqp-player-g.iqp-player.iqp-player-pc > video`
  2. 找不到時不動作、不吐司
- 不動作並吐司的情況：
  - 片頭廣告中：`#adcontainer` 內有可見（寬高 > 0）且尚未 `ended` 的 video（不論是否暫停，涵蓋使用者暫停與兩支廣告交替的空檔），或 `.skipad-btn`（VIP 跳廣告）可見 →「廣告播放中，無法快轉」（2026-12-05 依審查 T310 S1 修訂）
  - 主片 `duration` 不是有限值，或 `readyState === 0` → 不動作、不吐司
- 目標時間 `t = currentTime + skipSeconds`：
  - `t < duration - 1` → `currentTime = t`，吐司「快轉 90 秒」
  - 否則若 `currentTime < duration - 1` → `currentTime = duration - 1`，吐司「已跳到片尾前 1 秒」
  - 否則（已在最後 1 秒內）不動作
- 成功操作才 `preventDefault()`；吐司不搶焦點。

### F2. 設定視窗（比照 main 的 Bilibili Native Enhancer）

- 油猴選單只有一項「開啟愛奇藝快轉設定」。
- 開啟 Shadow DOM 內的原生 `<dialog>`（`showModal()`），欄位：快轉鍵（文字框，maxlength 1）、快轉秒數（number，1–600）。按鈕：儲存、取消。
- 儲存時驗證；不合法顯示欄位內錯誤訊息、不關閉。合法則寫入 GM、立即生效、關閉並吐司「設定已儲存」。
- `Esc` 或取消：不儲存直接關閉；站方若攔下 Esc 預設行為，仍以 capture 階段處理以確保關閉。
- 視窗開啟時，快捷鍵不作用於背景影片。

### F3. 吐司

- Shadow DOM 內固定位置（右上），`role="status"`、`aria-live="polite"`、`pointer-events:none`，約 2.6 秒消失；全螢幕時掛在 `document.fullscreenElement` 內以便可見。

### F4. 生命週期

- `Symbol.for("iqiyi-skip:v1:instance")` guard 防止重複啟動。
- 非 persisted 的 `pagehide` 時清理 listener、選單、UI。

## 5. 範圍外

倒退鍵、自動下一集、播放速度、跳過片頭片尾偵測、繞過廣告。

## 6. 驗收

1. Node 測試：設定正規化、快捷鍵過濾、目標時間計算（含片尾前 1 秒）。
2. Playwright fixture（GM 替身）：主片／廣告 video 結構、輸入框不觸發、Esc 關閉設定視窗、吐司。
3. 實站（www.iq.com 免費集，LITE 模式）：廣告中（含廣告暫停中）按 J 吐司不動作；廣告後按 J 前進約 90 秒；搜尋框打 j 不觸發；SPA 換集後仍可用。
4. 獨立程式審查（規格符合度、輸入干擾、選擇器穩健性）。
5. 使用者以 Tampermonkey 實裝確認。
