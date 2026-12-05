# T301 YouTube Enhancer 程式審查（第 1 輪）

T301 審查完成，沒有必須修改的 P1 問題，有 1 項建議修改（P2）和 8 項可略的小問題（P3）。範圍是 `c505c8d..5e4a62a` 加上 `a80dc4d` 的 #33 修正，全程只讀，沒改任何檔案。`node --test youtube/tests` 跑出 83/83 pass，沒有任何 skip。

## P1 必改
無。

## P2 應改
**觸發鍵設成 `İ` 一類字元時，提示和實際結果不一致**（觸發鍵會悄悄變回 `h`）
- `youtube/youtube-enhancer.user.js:84-91`：輸入 `İ` 先驗證為 1 個字元，`toLowerCase()` 後卻變成 2 個 code point 的 `i̇`，照樣存下並顯示「觸發鍵已設為 i̇」。
- 存完後，本分頁的 `GM_addValueChangeListener`（`:352-355`）會收到通知。依 TM 文件，同一實例改的值也會通知，只是 `remote=false`。
- 通知裡的值經 `normalizeStoredTriggerKey`（`:114-119`）檢查不是 1 個字元，觸發鍵就回到預設 `h`。重新整理後也一樣。
- 我用 node 驗證過：`parseTriggerKeyInput("İ")` 得到 `i̇`（2 個 code point），再讀回來變成 `"h"`。
- `unit.test.mjs:39-44` 把這個行為當成正確結果，等於鎖住了錯誤。
- 建議：轉小寫後再檢查一次是不是 1 個 code point，不是就當成無效輸入。SPEC §3.2 也要補上這句。這屬於規格沒寫到的地方，應由調度者決定。

## P3 可略
1. `:327-341`：如果啟動時註冊選單失敗，選單 id 會是 `undefined`，之後每次改設定都會**新增**一個選單項目，造成重複。
2. `:148-156`：如果 `seekable` 的結尾比目前時間早，夾值後反而會往回跳。可以加上「目標不超過目前時間就不 seek」。
3. `:250-261`：吐司每次都新建一個 `aria-live` 節點並先填好文字，螢幕閱讀器通常不會朗讀這種節點。
4. `:301-325`：兩個選單 callback 沒有 `try/catch` 保護。
5. `:164-176`：TM 文件說 `GM_info.version` 是「the script version」，和實作的假設不同。目前的備援判斷合理，但要等 T300 實站確認（SPEC §8 第 2 點）。
6. `browser.test.mjs:679-686`：吐司計時測試只留 300ms 和 500ms 的餘裕，機器忙時可能偶爾失敗。
7. `browser.test.mjs:313`：#16 迷你播放器測試的假頁面和 watch 頁完全相同，沒有真的驗到迷你播放器，需靠實站測試。
8. `fake-youtube.mjs:6`：Playwright 路徑寫死成本機的 npx 快取。換一台機器整組瀏覽器測試會被 skip，結果仍顯示通過。README 有寫這件事。

## 符合項目
- **Metadata 與權限**：metadata 和 SPEC §2 逐字相同；grant 只有必要的幾項；`unsafeWindow` 只用在 `isLive`（直播判斷）。
- **TM API 用法**：`GM_registerMenuCommand` 的 `{id}` 選項、`GM_addValueChangeListener` 的 callback 參數，都對照過 Context7 的 Tampermonkey 文件，寫法相符。
- **按鍵過濾**：SPEC §4 第 1～5 步的順序正確，包含 key 型別防護、輸入法組字、Ctrl／Alt／Meta、可編輯目標和 `composedPath`。Shift 不檢查也符合規格。符合觸發鍵才 `preventDefault`／`stopPropagation`，之後才進入第二階段處理長按。
- **焦點與吐司**：完全不呼叫 `focus()`／`blur()`；吐司不可聚焦（`pointer-events: none`、沒有 `tabindex`）；全螢幕時掛在全螢幕元素裡，同時只有一則。
- **例外與 seek 邊界**：例外防護到位；目標時間是 NaN 或 Infinity 時不 seek；`seekable` 的處理符合規格。
- **測試出口**：Tampermonkey 已授權 `GM_getValue`，所以一定會執行 `init()`，不會走到匯出分支，不影響油猴執行。
- **原始需求**：單一主要檔、原生 JS、author 是 Vanisoul；只改了 `youtube/` 目錄，根目錄和其他網站的腳本都沒動。
- **測試品質**：大部分情境比對的是「有注入腳本」和「沒注入腳本」的差異，沒有看到假陽性。

tsk T301 已設為 review（`--on orch-youtube-native`），也已回報到 w3J:p1，現在留在 pane 待命。
