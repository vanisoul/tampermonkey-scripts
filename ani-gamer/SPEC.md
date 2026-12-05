# 動畫瘋播放增強 規格 2.1.0

## 名稱與設定遷移（2026-12-05）

本版統一腳本顯示名稱與 `@namespace` 為 `https://github.com/vanisoul/tampermonkey-typescript`。Tampermonkey 可能視為另一支腳本；請先備份舊設定、停用或刪除舊版，再安裝新版並重新設定。GM Storage 不會自動跨腳本遷移；腳本內部儲存鍵不變，ANIHK 的同站 localStorage 快取也不變。以下舊版升級／沿用設定的敘述若與本節衝突，以本節為準。

油猴選單最後一項為「贊助」，點擊才會以 `GM_openInTab` 另開新分頁到 https://p.ecpay.com.tw/599195F；不會自動連線或開啟付款頁，不會自動付款。


> 依據：`2026-12-04-ani-gamer-native-assessment.md`（含 §4.1 使用者決定）及兩份研究：`research/2026-12-04-legacy-code-review.md`、`research/2026-12-04-public-page-observation.md`。
> 2026-12-04 經使用者確認。取代舊版 `src/ani-gamer-tools.tsx`（ani gamer video 1.1.3）。

## 1. 交付

| 檔案 | 內容 |
| --- | --- |
| `ani-gamer/ani-gamer-player.user.js` | 唯一正式腳本，原生 JS，不需建置，不依賴 jQuery、React 或站方全域物件 |
| `ani-gamer/SPEC.md` | 本規格 |
| `ani-gamer/README.md` | 安裝、從舊版移轉、設定、快捷鍵、變更紀錄 |

## 2. Metadata

```
// @name         動畫瘋播放增強
// @namespace    https://github.com/vanisoul/tampermonkey-typescript
// @version      2.1.0
// @description  動畫瘋播放頁：J 鍵快轉、預設播放速度、可選的自動同意分級提示
// @author       Vanisoul
// @license      MIT
// @match        https://ani.gamer.com.tw/animeVideo.php*
// @noframes
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        GM_unregisterMenuCommand
// @grant        GM_addValueChangeListener
```

改名後，Tampermonkey 會把新版視為另一支腳本。使用者需要停用或移除舊的「ani gamer video」，否則兩支腳本會同時處理 J 鍵。舊版的設定值不會移轉。

## 3. 設定

所有設定都以 GM 值儲存，鍵名為 `aniPlayer.settings`，內容是一個物件。讀取時逐欄驗證，不合法的欄位改用預設值。

| 欄位 | 預設 | 規則 |
| --- | --- | --- |
| `skipKey` | `"j"` | 單一可列印字元，不分大小寫，一律存成小寫。不可使用站方已占用的鍵：空白、`0`–`9`、`m`、`t`、`f`、`d`、`,`、`.`、`<`、`>`，也不可使用方向鍵 |
| `skipSeconds` | `90` | 整數，範圍 1–600 |
| `defaultRate` | `1.5` | 數字，範圍 0.5–5，四捨五入到小數 2 位 |
| `rememberManualRate` | `false` | 開啟後，手動調速會存成新的預設速度 |
| `autoAgreeAgeGate` | `false` | 開啟後，分級提示出現時自動按「同意」 |

其他分頁修改設定時，透過 `GM_addValueChangeListener` 同步到本分頁。

## 4. 功能

### F1. 快轉鍵（預設 J，90 秒）

- 在 `window` 以 capture 階段監聽 `keydown`。
- 以下情況直接略過：
  - 按鍵事件源（以 `composedPath()[0]` 判斷）是 `input`、`textarea`、`select` 或 `contenteditable` 元素，或位於腳本自己的設定視窗內
  - `e.isComposing` 為 true
  - 按著 Ctrl、Meta 或 Alt
  - `e.repeat` 為 true（長按不連跳）
- 比對方式：`e.key.toLowerCase() === skipKey`。
- 目標元素為 `#ani_video_html5_api`。若 `duration` 不是有限值，或正在播廣告（判斷方式見下方「廣告判斷」），就不動作。

**廣告判斷**（2026-12-05 審查修正）：`#ani_video` 帶有 `vjs-ad-playing`、`vjs-anigamer-m3u8-ad-playing`、`vjs-anigamer-ad-playing` 任一個 class，就視為播廣告。站方在送出廣告 src 前，就會加上 `vjs-anigamer-m3u8-ad-playing`，正片 `loadedmetadata` 後才移除；VAST 廣告要等 `loadedmetadata` 之後才加上 `vjs-ad-playing`。
- 新時間為 `min(currentTime + skipSeconds, duration - 1)`；若新時間不大於目前時間，就不動作。
- 只有真的執行快轉時才 `preventDefault()`，並顯示吐司「⏩ +90 秒」。

### F2. 預設播放速度

- 媒體事件以 `document` 的 capture 階段監聽，只處理 `target.id === "ani_video_html5_api"` 的事件。這樣不需要綁在 video 元素上，元素被替換時也能正常運作。
- **套用時機**：`loadedmetadata` 與 `playing` 時，若同時滿足「不在播廣告」與「本集沒有手動速度」，就把 `playbackRate` 設為 `defaultRate`。
- **本集的界定**：發生 `emptied` 或 `loadstart` 時（換 src，例如廣告切到正片、SPA 換集），清除「本集手動速度」。
- **手動調速判定**（2026-12-05 審查修正，以使用者的調速意圖為準）：
  - 以下兩種情況記下調速意圖的時間：
    - `window` capture 階段收到 `isTrusted` 的 keydown，且 `shiftKey` 為 true、`code` 為 `Comma` 或 `Period`
    - `document` capture 階段收到 `isTrusted` 的 click，且 `composedPath()` 含有 `.vjs-playback-rate`（播放器速度選單）
    - `window` capture 階段收到 `isTrusted` 的 Enter 或 Space keydown，且 `composedPath()` 含有 `.vjs-playback-rate`（用鍵盤操作速度選單）
  - 只有 `ratechange` 發生在意圖之後約 1 秒內、不在播廣告，而且新速度不等於腳本剛套用的值時，才視為手動調速。
  - 換 src（`emptied`／`loadstart`）時，同時清除調速意圖，避免換集前 1 秒內的調速，讓站方換集時的速度還原被誤判。
  - 站方載入正片時的 `playbackRate(Al)` 還原、Space 長按時暫時的 2 倍速及放開後的還原，都不算手動調速。
- **設定變更立即套用**：`defaultRate` 變更（不論是本分頁或其他分頁）時，若影片 `readyState >= 1`、不在播廣告，而且本集沒有手動速度，就立即套用新的預設速度。
  - `rememberManualRate` 關閉：記為本集手動速度，本集不再覆蓋，換 src 後回到預設值。
  - `rememberManualRate` 開啟：把新速度（範圍外則夾到 0.5–5）存成 `defaultRate`，並顯示吐司「已存為預設速度 2x」。
- 播廣告時不設定速度，不加速廣告。

### F3. 自動同意分級提示（預設關閉）

- 只在 `autoAgreeAgeGate` 為 true 時啟用。
- 用一個 `MutationObserver` 監看 `#ani_video` 子樹（`childList` + `subtree`）；`#ani_video` 還沒出現前，先監看 `document.body`，找到後改為只監看 `#ani_video`。
- 發現 `#adult` 且可見（`offsetParent !== null`）時點擊一次。已點過的元素記在 `WeakSet`，同一個元素不重複點。點集數清單換集時遮罩會重新出現，新的元素會再點一次。
- 啟用時先檢查一次頁面上是否已有遮罩。關閉時中斷 observer。
- 不使用 `setInterval`。

## 5. 介面

- **Tampermonkey 選單**：啟動時註冊，設定變更後全部重新註冊，以更新標題。
  1. `⚙️ 設定…`：開啟設定視窗
  2. `自動同意分級提示：開／關`：點一下切換，並顯示吐司
  3. `手動調速存為預設：開／關`：點一下切換，並顯示吐司
- **設定視窗**：建在掛於 `document.documentElement` 的 Shadow DOM 中，不受站方 CSS 影響。
  - 欄位：快轉鍵、快轉秒數、預設速度，以及兩個開關。
  - 開啟視窗時記下 `document.activeElement`，關閉時若該元素仍在頁面上，就把焦點還給它，避免站方快捷鍵因焦點遺失而失效。
  - 「儲存」前逐欄驗證，錯誤以行內文字提示，不使用 `alert`。
  - `Esc` 或「取消」關閉視窗。
  - 視窗內的鍵盤事件不觸發快轉，也不傳到站方快捷鍵（在 shadow host 上 `stopPropagation`）。
- **吐司**：同樣使用 Shadow DOM，顯示在右下角，約 2 秒後消失，設有 `aria-live="polite"`，不阻擋操作。
  - 全螢幕時，若 `document.fullscreenElement` 不是 `documentElement`，就把 host 移進 `fullscreenElement`，否則吐司會看不到。站方的 F 鍵是整頁全螢幕，fullscreenElement 為 `HTML`。

## 6. 已刪除的舊功能（使用者決定）

- 全螢幕鍵：站方已內建 F 鍵。
- 自動下一集：交給站方的「自動播放」5 秒倒數；也避免替使用者略過閒置確認。
- 隱藏觀看紀錄。

## 7. 限制與不做的事

- 不加速、不跳過廣告；不呼叫站方的私有方法（例如 `agreeAgeGate`）。
- 不使用任何 `setInterval` 輪詢，不在主控台輸出例行 log。
- 不處理登入、付費或年齡驗證錯誤頁（錯誤碼 1009、1016、1017）。

## 8. 驗收

| # | 項目 | 方法 |
| --- | --- | --- |
| A1 | 語法 | `node --check ani-gamer/ani-gamer-player.user.js` |
| A2 | 本機 fixture | 用本機 HTML 模擬 `#ani_video`、`#ani_video_html5_api`、`.R18 #adult`、`#danmutxt`，並模擬 GM API，以 Playwright 驗證 F1–F3、設定視窗與吐司：輸入框內不觸發、Ctrl+J 不觸發、長按不連跳、片尾夾住、手動調速兩種模式、廣告 class 存在時不動作、遮罩重建後再點一次、設定預設關閉時不點。另外 fixture 要模擬站方的事件順序：VAST 廣告先加 `vjs-anigamer-m3u8-ad-playing`，`loadedmetadata` 後才加 `vjs-ad-playing`；正片 `loadedmetadata` 時移除廣告 class，再執行 `playbackRate(Al)` 與 `play()`；Space 長按暫時 2 倍速；IMA 期間只有 m3u8 廣告 class |
| A3 | 公開頁注入 | 未登入，用 Playwright 在 `animeVideo.php` 注入腳本，**`autoAgreeAgeGate` 維持關閉**：確認沒有錯誤、選單只註冊一次、沒有輪詢計時器、SPA 換集後監聽器沒有重複 |
| A4 | 使用者實測 | 正片、廣告、換集後的速度、分級自動同意，需由使用者在已登入的瀏覽器確認，README 附檢查清單 |
