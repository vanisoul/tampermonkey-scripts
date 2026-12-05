# LINE TV 增強功能 2.1.0 規格

- 正式腳本：`linetv/linetv-enhancer.user.js`（原生 JS、免建置、單一檔案）
- 依據：[`2026-12-04-linetv-native-assessment.md`](2026-12-04-linetv-native-assessment.md)。使用者已於 2026-12-04 確認 Q1–Q9 全部照建議。
- 2.1.0 變更（使用者 2026-12-04 決定）：廣告開關改為「跳過廣告」，加入瞬間快轉片頭廣告，預設開啟。見 §3。
- 取代：`src/line-tv-tools.tsx`（1.0.0）與 `src/live-ad-skip.tsx`（0.0.1）。舊檔目前保留不刪（Q6）。

## 安裝與使用

1. 先在 Tampermonkey **停用或刪除**舊的「line tv skip ad」。它仍會每秒刪除廣告容器，實測常讓正片卡住，也會和本版行為衝突。
2. 開啟 `linetv/linetv-enhancer.user.js` 的 raw 檔案安裝，或把內容貼到 Tampermonkey 新增腳本。若已裝舊版「Line TV 增強功能」1.0.0，預期會被視為升級並沿用舊設定。
3. 進入任一 LINE TV 播放頁：
   - 播放中按 `J`：快轉 90 秒（預設），畫面顯示小提示。
   - 片頭／插播廣告：瞬間跳過，直接開始播正片（預設開啟）。
   - 暫停時：站方的暫停廣告不會出現。
4. 設定只在 Tampermonkey 選單中，點一下就切換，不需要重新整理頁面。

## 1. Metadata

```
// @name         Line TV 增強功能
// @namespace    https://greasyfork.org/users/429936
// @version      2.1.0
// @description  LINE TV 跳過廣告與快捷鍵快轉
// @author       Vanisoul
// @match        https://www.linetv.tw/*
// @license      MIT
// @noframes
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addStyle
// @grant        GM_registerMenuCommand
// @grant        GM_addValueChangeListener
```

- 不加 `@downloadURL`／`@updateURL`（Q7）。
- `@name`＋`@namespace` 與 1.0.0 相同（Q1）。

## 2. 設定（GM 儲存）

| key | 型別 | 預設 | 正規化（不合法就用預設值） | 語意 |
|---|---|---|---|---|
| `lineTvAdSkipEnabled` | boolean | `true` | 非 boolean → `true` | 是否「跳過廣告」：瞬間快轉 IMA 片頭／插播廣告，並隱藏暫停廣告（§3）。1.0.0 用同一個 key 表示「移除 IMA 容器＋暫停廣告」，2.1.0 改用不會卡住的新做法 |
| `lineTvVideoSkipEnabled` | boolean | `true` | 非 boolean → `true` | 是否啟用快捷鍵快轉 |
| `lineTvSkipHotkey` | string | `"j"` | 轉成小寫後必須是單一 `a–z` 字母，且不是保留鍵 `m`、`f`，否則用 `"j"` | 快轉按鍵；選單不提供修改 |
| `lineTvSkipSeconds` | number | `90` | 必須是 1–300 的整數，否則用 `90` | 快轉秒數 |

- 正規化只在讀取時進行。只有使用者在選單操作時才寫回 GM，正規化本身不寫入。
- 不讀取也不刪除孤兒 key `lineTvQualityUnlockEnabled`。
- 跨分頁同步（Q8）：對四個 key 都註冊 `GM_addValueChangeListener`。值變更時（不論 `remote` 為何）重新正規化，並更新記憶體中的狀態、廣告樣式和選單文字；**不顯示吐司**（吐司只在本分頁操作選單時顯示）。

## 3. 跳過廣告

`lineTvAdSkipEnabled` 為 true 時，同時啟用 §3.1 與 §3.2；為 false 時兩者都停止，不影響已經在播的廣告。

### 3.1 瞬間快轉 IMA 廣告（片頭與插播）

- 做法：讓 IMA 的廣告影片自己「播完」，播放器就會照正常流程收掉廣告、接著播下一支或開始播正片。**不移除任何節點、不隱藏廣告容器、不呼叫正片的 `play()`。**
- 觸發條件（同時成立才動作）：
  1. 功能開啟。
  2. 事件目標（或檢查對象）是 `.player_ima-ad-container` 之內的 `<video>`（用 `tagName` 判斷）。**絕不動 `#player_html5_api` 主片。**
  3. 所屬 `.video-js` 帶有 `vjs-ad-playing`。
  4. 廣告影片的 `duration` 是有限的正數，且 `currentTime < duration - 0.3`。
- 動作：設 `muted = true`，再設 `currentTime = duration - 0.1`。
- 偵測方式：優先用事件驅動，在 `document` 的 capture 階段監聽 `loadedmetadata`、`durationchange`、`playing`、`timeupdate`（媒體事件不冒泡，但 capture 階段會經過祖先）。若實測發現事件驅動漏掉某些情況，可改用或補上**只在 `.video-js` 帶 `vjs-ad-playing` 時才執行**的 500ms 檢查，不在正片播放時輪詢；採用哪一種要在測試報告寫明理由。
- 同一支廣告只要跳一次；跳完後若 IMA 換下一支，就重新判斷。
- 不顯示吐司，維持無感。
- 依據（2026-12-04，`/drama/23549/eps/1`，headless，各 1 輪）：
  - 不處理：6 支連播，90 秒後主片仍停在 0 秒。
  - 舊 1.0.0 每秒 removeChild：見 [`research/2026-12-04-preroll-experiment.md`](research/2026-12-04-preroll-experiment.md)，10 次中 9 次卡住。
  - 廣告期間直接 `play()` 主片：主片在廣告底下播放，畫面仍是廣告，6 支照常輪播。
  - 廣告影片跳到結尾：6 支約 3 秒內跑完，主片約 7 秒開始並正常播放。
- 已知限制：依賴 IMA 把廣告影片放在 `.player_ima-ad-container` 內的 `<video>`。若改成 iframe 內播放或不允許 seek，本功能會靜默失效，廣告照常播放，不會卡住。

### 3.2 隱藏暫停廣告

- 初始化時用 `GM_addStyle` 注入**一次**下列樣式（不依賴它的回傳值；官方文件對回傳值的說法不一致）：

  ```css
  html[data-linetv-enhancer-hide-pause-ad] .vjs-overlay-pause-ad { display: none !important; }
  ```

- 啟用或停用時，只在 `document.documentElement` 上加上或移除 `data-linetv-enhancer-hide-pause-ad` 屬性。
- 不移除任何節點，不輪詢，不使用 MutationObserver。
- 已知限制：CSS 只隱藏畫面，不阻止 GPT 廣告請求。
- 已知限制：同一頁先在隱藏狀態下暫停過、之後才關閉隱藏時，容器會恢復顯示，但站方的 GPT 廣告位尺寸可能仍是 0×0，重新整理後才會完全恢復。這是站方廣告載入邏輯造成的，本腳本不處理。

## 4. 快捷鍵快轉

在 `window` 上以 capture 階段監聽 `keydown`。腳本只初始化一次，不會在換頁時重新綁定。

處理順序：

1. 快轉功能關閉 → return。
2. `event.repeat`、`event.isComposing`、`event.key === "Process"`，或按著 `ctrlKey`／`altKey`／`metaKey`／`shiftKey` 任一修飾鍵 → return。
3. `event.key.toLowerCase() !== hotkey` → return。
4. 焦點在可輸入元素上 → return。判斷對象是 `event.composedPath()[0]`，沒有則用 `event.target`。可輸入元素指 `INPUT`、`TEXTAREA`、`SELECT`、`isContentEditable`，或位於 `[role="textbox"]` 之內。
5. 找 `video#player_html5_api`，找不到 → return，不提示、不攔截。
6. 找它最近的 `.video-js` 祖先；若該元素的 class 有 `vjs-ad-playing` 或 `vjs-ad-loading` → 顯示「廣告播放中，未快轉」，return。
7. `video.paused` 為 true → 顯示「影片暫停中，未快轉」，return。
8. `video.duration` 不是有限的正數 → return。
9. 計算 `target = min(currentTime + seconds, duration - 1)`。若 `target <= currentTime` → 顯示「已接近片尾，未快轉」，return。
10. `event.preventDefault()`，設定 `video.currentTime = target`，顯示「⏭️ 快轉 N 秒」。N 為設定的秒數；如果因片尾保護而少跳，改為顯示實際跳過的秒數，四捨五入成整數，最少顯示 1。

- 廣告判斷只看 `vjs-ad-playing`、`vjs-ad-loading`。不要改成比對 `vjs-ad-` 開頭的所有 class，因為實測時曾看到主片播放中還殘留 `vjs-ad-content-resuming`。
- 元素型別判斷用 `tagName`，不用 `instanceof`，避免在不同執行環境（isolated world、Firefox Xray）下判斷失準。

- 第 6–9 步不 `preventDefault`。整個流程**不呼叫** `stopPropagation`／`stopImmediatePropagation`。
- 不加倒退鍵（Q3）。

## 5. 吐司

- 同一時間只存在一個。新的吐司會取代舊的，並重設計時器。
- 掛載點：
  - `document.fullscreenElement` 存在且不是 `<video>` → 掛在它底下。
  - `document.fullscreenElement` 是 `<video>` → 不顯示（靜默）。
  - 其他情況 → 掛在 `document.body`。
- 用一個 host 元素加上 Shadow DOM（closed 或 open 都可以），樣式全部寫在 shadow 內。
- 位置與樣式：`position: absolute`（全螢幕元素內）或 `fixed`（body），定位在右上角 20px。背景 `rgba(0,0,0,.8)`、白字、14px、圓角 8px、`z-index: 2147483647`，並設 `pointer-events: none`，不攔截點擊。
- 顯示 2 秒後淡出 0.3 秒，再移除。
- 發生 `fullscreenchange` 時，立即移除現有吐司。
- 移除前先確認節點仍在 DOM 中，不能因為節點已不存在而拋錯。

## 6. Tampermonkey 選單

初始化時註冊三個項目，之後都用 `options.id` 原地更新文字（Q4 採選項 C）：

| 項目 | 文字 | 點擊 |
|---|---|---|
| 廣告 | `✅ 跳過廣告` / `⬜ 跳過廣告` | 切換 `lineTvAdSkipEnabled`，吐司顯示「已開啟跳過廣告」或「已關閉跳過廣告」 |
| 快轉開關 | `✅ 快轉快捷鍵 J` / `⬜ 快轉快捷鍵 J`（顯示目前按鍵的大寫） | 切換 `lineTvVideoSkipEnabled`，吐司顯示「已開啟快轉快捷鍵」或「已關閉快轉快捷鍵」 |
| 秒數 | `⏩ 快轉秒數：90 秒` | 依序切換為 30 → 60 → 90 → 120 → 30。目前值不在清單中時，跳到第一個大於目前值的選項，超過 120 就回到 30（例如 85 → 90、150 → 30）。吐司顯示「快轉秒數：N 秒」 |

- 第一次註冊時**不帶** `id`，保存 `GM_registerMenuCommand` 的回傳值；之後更新文字時一律傳 `{ id: 回傳值 }`。官方文件只保證「先前回傳的 id」可以拿來原地更新。
- 選單點擊後的狀態變更立即生效，不需要重新整理。
- 選單 `autoClose` 使用預設值。

## 7. 生命週期

- 在 `document-idle` 執行一次初始化：讀取設定 → 套用廣告樣式 → 註冊選單 → 註冊 keydown 與 `fullscreenchange` → 註冊值變更監聽。
- 不使用 interval、timeout 輪詢，也不使用 MutationObserver（吐司本身的計時器除外）。
- 任何 DOM 查詢找不到元素時都靜默略過，不在 console 輸出錯誤。

## 8. 不做的事

- 1080P 或畫質遮罩處理。
- 移除或隱藏 IMA 廣告容器、在廣告期間強制播放主片。
- 頁面上的設定按鈕或面板、`prompt()`、`alert()`。
- 依賴 `window.videojs` 或站方內部物件。
- 登入、VIP、地區限制等相關行為。

## 9. 驗收清單

只使用未登入可觀看的免費集數。

自動測試（Playwright，用 GM shim 注入腳本，在實站執行）：

1. 播放中按 `j` → `currentTime` 約增加 90 秒，吐司出現約 2 秒後消失。
2. 焦點在 `.video-js` 上時按 `j` 仍有效（R1）。
3. 暫停時按 `j` → 不改變 `currentTime`、不 `preventDefault`，提示「影片暫停中，未快轉」。
4. **關閉跳過廣告時**，preroll 期間按 `j` → 不快轉，提示「廣告播放中，未快轉」。如果剛好沒有 preroll，記錄為未觀察到。
5. `Ctrl+J`、`Shift+J`、按住不放（repeat）→ 不處理。
6. 在輸入框中按 `j` → 不處理。
7. 暫停後 `.vjs-overlay-pause-ad-pc` 的 computed `display` 為 `none`；切換選單關閉後，樣式不再作用（容器恢復由站方的 `vjs-hidden` 控制）。廣告位尺寸是否恢復不列入驗收，見 §3 已知限制。
8. 選單：三個項目的文字和點擊效果符合第 6 節，選單 id 不變；秒數依序循環 30/60/90/120。
9. 正規化：把 `lineTvSkipSeconds` 預先設為 `500`、`"abc"`，把 `lineTvSkipHotkey` 預先設為 `" "`、`"m"`、`"K"` → 實際使用的值為 90/90/`j`/`j`/`k`。
10. 跨分頁同步：模擬值變更時觸發 listener → 狀態與選單文字立即更新。
11. 全螢幕：讓 `.video-js` 進入全螢幕後按 `j` → 吐司掛在全螢幕元素底下。若 headless 無法進入全螢幕，記錄為阻礙。
12. 站內換頁後（首頁 → 播放頁），快捷鍵仍有效。
13. 在沒有播放器的頁面（首頁）按 `j` → 不 `preventDefault`。
14. 片尾保護：在距片尾不到設定秒數時按 `j` → 跳到 `duration - 1`，吐司顯示實際跳過的秒數；已在最後 1 秒內時 → 不快轉，提示「已接近片尾，未快轉」。
15. 按鍵設定實際生效：預設 `lineTvSkipHotkey="K"` → 按 `k` 會快轉、按 `j` 不會。
16. GM shim 的選單要模擬保守行為：第一次註冊即使帶自訂 `id` 也忽略、一律產生新的數字 id；只有傳入先前回傳的 id 才原地更新。斷言多次切換後，選單項目總數仍是 3。`GM_addStyle` shim 回傳 `undefined`，斷言開關仍然有效。
17. 跳過片頭廣告（預設開啟）：在 `/drama/23549/eps/1` 與 `/drama/23569/eps/1` 各至少跑 2 次（新 context）。斷言：有出現 `vjs-ad-playing` 時，主片在按下「直接觀看」後 20 秒內開始播放（`paused=false` 且 `currentTime` 持續增加 10 秒以上），之後 `vjs-ad-playing` 消失；主片沒有被跳轉（開始後 `currentTime` 不超過經過時間＋2 秒）；整段沒有出現「卡住超過 20 秒」。記錄每次的廣告支數與跳過次數。若某次沒有廣告，記為未觀察到，不算 PASS。
18. 關閉跳過廣告時（預設 `lineTvAdSkipEnabled=false`）：廣告照常播放，廣告影片的 `currentTime` 有自然前進、沒有被跳到結尾；暫停廣告也不再隱藏。
19. 跳過後的播放：主片播放中暫停再繼續、按 `j` 快轉都正常；主片的 `muted` 狀態沒有被腳本改變。

手動驗收（使用者在自己的 Tampermonkey 進行）：從 1.0.0 安裝 2.1.0，確認被視為升級、舊設定仍在，且選單出現三個項目；實際播放有片頭廣告的集數，確認廣告瞬間跳過、正片正常播放。
