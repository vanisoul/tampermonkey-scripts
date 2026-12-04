# 動畫瘋播放增強 2.0.0：實作驗證（A1–A3）

- 所屬：T263／ani-gamer-20261204-t263；工作：T277（修正回合 2，對應審查 T278 第 1、2 輪：[`2026-12-05-code-review.md`](2026-12-05-code-review.md)）
- 規格：[`../SPEC.md`](../SPEC.md)（commit `711c137` 版本；回合 2 的 R1 由調度者另行補進 SPEC）§8 驗收 A1–A3。A4 需要使用者實測，檢查清單見 [`../README.md`](../README.md)。
- 受驗檔案：`ani-gamer/ani-gamer-player.user.js`（2.0.0）
- sha256：`8c97bcf4408b6c68f0842a9d2e78097200abbd12fd58409cfbaa43f58349828d`
- 執行時間：A1／A2 2026-12-04 16:53Z、A3 16:54Z（台灣時間 2026-12-05 00:53–00:54）
- 環境：Node v26.13.0；Playwright 模組 `/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs`；Chromium `chromium-1243`（headless，未另行安裝）；用 ffmpeg 產生測試影片
- 靜態檢查：`npx -y @biomejs/biome@1.9.4 check ani-gamer/ani-gamer-player.user.js ani-gamer/research/verify` 無錯誤（版本與專案 `package.json` 相同；worktree 沒有 `node_modules`）

## 結論

| # | 項目 | 結果 |
| --- | --- | --- |
| A1 | `node --check` 語法 | 通過（exit 0） |
| A2 | 本機 fixture（F1–F3、設定視窗、吐司、站方事件順序、速度選單鍵盤操作） | 105 項全數通過 |
| A3 | 公開頁注入（未登入、`autoAgreeAgeGate` 關閉） | 20 項全數通過 |
| 回歸測試有效性 | 把修正改回舊邏輯的三個變體 | 分別失敗 7、12、2 項（見下方「變異測試」） |

## 修正對照（回合 1：審查第 1 輪；回合 2：審查第 2 輪 R1）

| 審查項 | 修正 | 驗證（A2 測試名稱） |
| --- | --- | --- |
| H1 站方還原速度被誤判為手動 | 改用意圖判定：`window` capture 收到 `isTrusted`、`shiftKey`、`code` 為 `Comma`/`Period` 的 keydown，或 `document` capture 收到 `composedPath()` 含 `.vjs-playback-rate` 的 `isTrusted` click，之後 1 秒內的 `ratechange` 才算手動 | 「站方順序 H1：第一集正片為 1.5x」、「VIP 無廣告第一集（還原 Al=1）仍為 1.5x」、「（記住開）不把 Al 存成預設」、「沒有使用者意圖的 ratechange 不算手動」、「意圖超過 1 秒後／1 秒內」 |
| H2／M4 廣告判斷 | `isAdPlaying()` 判斷 `vjs-ad-playing`、`vjs-anigamer-m3u8-ad-playing`、`vjs-anigamer-ad-playing` 任一個 | 「站方順序 H2：VAST 廣告維持原速 1x」、「M4：IMA 期間按 J 不快轉」、「F1 廣告中（3 個 class 各自）不快轉」、「廣告中 Shift+. 不算手動」 |
| M1 Space 長按 | H1 修正後不算手動 | 「站方順序 M1：Space 長按 2x、放開還原，之後仍為 1.5x」、「（記住開）不寫入設定、沒有已存為預設吐司」 |
| M2 手動速度被帶到下一集 | H1 修正後解決；另外在 `emptied`/`loadstart` 時清除調速意圖（見下方說明） | 「站方順序 M2：手動 1.75x 後換集（Al=1.75）回到 1.5x」 |
| M3 改預設速度不立即生效 | `defaultRate` 變更（本分頁或其他分頁）時，若 `readyState >= 1`、不在播廣告、本集沒有手動速度，就立即套用 | 「M3 設定視窗改預設 2x」、「其他分頁改預設 1.25x」、「本集有手動速度時不覆蓋」、「播廣告時不立即套用」 |
| L1 `<`、`>` | 加入保留鍵 | 「快轉鍵「<」不合法」、「快轉鍵「>」不合法」 |
| L2 焦點還原 | 開啟時記下 `document.activeElement`，關閉時若仍在頁面上就還原 | 「L2 儲存／Esc／取消後焦點還給原本元素」 |
| R1（回合 2）鍵盤操作速度選單 | `window` capture 收到 `isTrusted` 的 `Enter` 或 `Space` keydown，且 `composedPath()` 含 `.vjs-playback-rate` 時，也記下調速意圖（video.js 選單用自己的事件系統觸發選項，不會產生 DOM click） | 「R1 速度選單上按 Enter／Space 算手動」、「合成的 Enter 不算意圖」、「非速度選單上的 Enter 不算意圖」、「非速度選單上的 Space 長按不算意圖」 |
| D1 文件 | README 功能說明、快捷鍵（`↑`/`↓`、Space 長按）、檢查清單（重新整理後第一集、記住開啟時長按 Space）更新；本文件補限制說明 | — |

捨棄（依調度者指示，未處理）：第 1 輪 L3、L4、L5、L6；第 2 輪 R2、R3。

**實作說明**（已由調度者在 `711c137` 寫進 SPEC）：換 src（`emptied`/`loadstart`）時，除了清除本集手動速度，也一併清除調速意圖。原因是使用者調速後 1 秒內就換集時，站方的 `playbackRate(Al)` 還原會落在意圖時間窗內而被誤判為手動。這只會讓「算手動」的條件更嚴格，跟 SPEC「意圖後 1 秒內才算」不衝突。A2「站方順序 M2」就是在這種時間點換集（調速後不到 1 秒）。

## 驗證工具（`research/verify/`）

| 檔案 | 用途 |
| --- | --- |
| `gm-mock.js` | 以 `addInitScript` 注入的 GM API 模擬：`GM_getValue/SetValue`、選單註冊表、`GM_addValueChangeListener`（可用 `__gm.remoteSet` 模擬其他分頁修改）；同時記錄 `setInterval` 呼叫來源與 `alert` 次數 |
| `fixture.html` | 模擬 `#ani_video`（`<video-js>`）、`#ani_video_html5_api`、`.R18 #adult`（點擊後整個遮罩 `remove()`）、`#danmutxt`、contenteditable、`.vjs-playback-rate` 速度選單（項目可聚焦；`Enter`／`Space` 由選單自己處理並 `stopPropagation`，不產生 DOM click，模擬 video.js）、控制列上的其他按鈕 `#other-control`。另外依審查附錄 A 模擬站方事件順序：`changeSrc()` 記住 `Al`；`playVastAd()` 先加 m3u8 廣告 class，`loadedmetadata`（target 階段）後才 `play()` 並加 `vjs-ad-playing`；`playMain(ep)` 在 `loadedmetadata` 時移除廣告 class，再 `playbackRate(Al)` 和 `play()`；`startImaAd()` 期間只有 m3u8 廣告 class；`#ani_video` 上的 `Shift+Comma`/`Shift+Period` 依 0.5–2 共 7 級調速、Space 長按 300ms 暫時 2x、放開還原 |
| `run-fixture.mjs` | A2。啟動本機 HTTP 伺服器（支援 Range），以 ffmpeg 產生 200 秒 VP8 測試影片到 `/tmp`，用 Playwright 驗證。可用 `USERSCRIPT=<路徑>` 指定其他腳本（變異測試用） |
| `run-public.mjs` | A3。開啟 `https://ani.gamer.com.tw/animeVideo.php?sn=52977`，於載入 3 秒後以 `addScriptTag` 注入（`sourceURL=ani-gamer-player.user.js`），用 CDP `DOMDebugger.getEventListeners` 依 scriptId 計算腳本自己的監聽器 |

重跑指令（於 worktree 根目錄）：

```bash
node --check ani-gamer/ani-gamer-player.user.js
node ani-gamer/research/verify/run-fixture.mjs
node ani-gamer/research/verify/run-public.mjs        # 可加 sn 參數，預設 52977
```

## 變異測試

為了確認新增的站方事件順序測試真的能抓到審查指出的問題，把正式腳本的修正改回舊邏輯，用 `USERSCRIPT` 跑 A2（變體只存在 `/tmp`，不進 repo）：

- 變體 ad：`AD_CLASSES` 只留 `vjs-ad-playing`（等於修正前的廣告判斷）
- 變體 intent：意圖判定改回「`readyState < 1` 才略過」（等於修正前的「速度不等於最後套用值就算手動」）
- 變體 r1：拿掉速度選單的 `Enter`／`Space` 意圖（等於回合 2 修正前）

```text
== 變體 ad
FAIL  F1 廣告中（vjs-anigamer-m3u8-ad-playing）不快轉
FAIL  F1 廣告中（vjs-anigamer-ad-playing）不快轉
FAIL  站方順序 H2：VAST 廣告維持原速 1x（未加速）  {"al":1,"adRate":1.5,"mainRate":1.5}
FAIL  站方順序 M4：IMA 期間（只有 m3u8 class）按 J 不快轉
FAIL  站方順序 H1（記住開）：廣告 1x、正片 1.5x、不把 Al 存成預設  {"al":1.5,"adRate":1.5,"mainRate":1.5}
FAIL  站方順序：換集後套用新的預設 5x（廣告仍原速）  {"al":5,"adRate":5,"mainRate":5}
FAIL  M3 播廣告時不立即套用
總計 105 項，通過 98，失敗 7
== 變體 intent
FAIL  站方順序 H1：VIP 無廣告第一集（還原 Al=1）仍為 1.5x
FAIL  站方順序：暫停再播放仍為 1.5x
FAIL  站方順序 M2：手動 1.75x 後換集（Al=1.75）回到 1.5x  {"al":1.75,"adRate":1,"mainRate":1.75}
FAIL  F2 沒有使用者意圖的 ratechange 不算手動（playing 重新套用 1.5x）
FAIL  F2 意圖超過 1 秒後的 ratechange 不算手動
FAIL  R1 合成的 Enter（isTrusted=false）不算意圖（playing 重新套用 1.5x）
FAIL  R1 非速度選單上的 Enter 不算意圖（playing 重新套用 1.5x）
FAIL  R1 非速度選單上的 Space 長按（2x → 還原）不算意圖，仍為 1.5x  {"otherHold":2}
FAIL  站方順序 H1（記住開）：VIP 第一集 1.5x、不把 Al=1 存成預設
FAIL  站方順序 M1（記住開）：Space 長按不寫入設定、沒有「已存為預設」吐司  {"text":"已存為預設速度 1x","show":true,"live":"polite","parent":"HTML"}
FAIL  F2 記住開啟：Shift+. 1.75x 存為 defaultRate  {"skipKey":"j","skipSeconds":90,"defaultRate":1.25,"rememberManualRate":true,"autoAgreeAgeGate":false}
FAIL  吐司「已存為預設速度 1.75x」  {"text":"已存為預設速度 1.25x","show":true,"live":"polite","parent":"HTML"}
總計 105 項，通過 93，失敗 12
== 變體 r1
FAIL  R1 速度選單上按 Enter 選 1.25x 算手動（playing 不覆蓋）  {"afterKey":1.25,"now":1.5}
FAIL  R1 速度選單上按 Space 選 2x 算手動（playing 不覆蓋）  {"afterKey":2,"now":1.5}
總計 105 項，通過 103，失敗 2
```

## A3 遵守事項

- 全程未登入（頁面上有 `user.gamer.com.tw/login` 連結）；GM 模擬未預設任何設定，`autoAgreeAgeGate` 維持預設 `false`。
- 在 `document` capture 階段記錄 `#adult`／`#not-adult` 的點擊：全程 0 次；另包裝 `MutationObserver`，確認腳本在關閉狀態下沒有建立任何 observer。
- 唯一互動是點集數清單的另一集（一般 SPA 導覽，`sn=52977` → `51914`）。沒有播放、沒有同意分級，未接觸廣告、地區或付費限制。
- `#danmutxt` 的檢查是對輸入框派送合成 `keydown`，確認腳本沒有 `preventDefault`；沒有對播放器按 J。
- 回合 1 新增 `document` 的 `click`（capture）監聽器（速度選單意圖），所以腳本在 `document` 上的監聽器從 6 個變成 7 個；換集前後數量相同。回合 2 的 R1 判斷放在原本的 `window` keydown 監聽器裡，監聽器數量沒有變。
- 回合 2 第一次跑 A3 時，機器負載很高（load 約 60、可用記憶體約 1.4 GB），`waitForSelector` 在 30 秒逾時（元素其實已經找到）。把 `goto` 與 `waitForSelector` 的逾時放寬到 90 秒後重跑通過，與腳本無關。

## 限制

- **站方事件順序是模擬的，不是真實播放器。** fixture 依審查者閱讀站方 `anime_player.js`（`v=1795588961`）推得的順序撰寫（審查附錄 A）。真實的 video.js、HLS（MSE `blob:`）、VAST／IMA 實際時序沒有在自動化中跑過，因為要同意分級才能播放。站方改版後順序也可能改變。
- **重新整理後第一次 `changeSrc` 時 `Al=1`** 是依原始碼推論。fixture 用 VIP（無廣告）與 VAST 兩種流程都驗證了 `Al=1` 的還原不會被當成手動。實際結果請以 README 檢查清單第 4 項（重新整理後的第一集是 1.5x）確認。
- **IMA 廣告**：fixture 只模擬「IMA 期間只有 m3u8 廣告 class、內容 video 暫停」。IMA 在自己的 `<video>` 播放、因此不會被加速，這點是依 IMA 一般行為推論，請以檢查清單第 3 項確認。
- **調速意圖的時間窗**：使用者按調速鍵後 1 秒內，如果站方或其他程式又改了速度（同一個 src），也會被當成手動。換 src 時會清除意圖，因此不影響換集。
- 注入時（相當於 `document-idle`）`loadedmetadata` 可能已經發生；依 SPEC F2，要到下一次 `playing`、換 src 或設定變更才會套用速度。A2「注入前已載入時尚未改速」→「playing 套用 1.5x」驗證這個行為。
- 速度選單的鍵盤操作：fixture 的選單在 `Enter`／`Space` 時直接設定速度並 `stopPropagation`，這是依審查描述的 video.js 行為模擬，真實選單的焦點移動與按鍵處理沒有實測。
- Fixture 的 Space 長按、速度選單、調速級距都是簡化版（例如速度選單多一個 8x 用來測試夾到 5），只用來產生「有使用者意圖」和「沒有使用者意圖」的速度變化。

## A1 輸出

```text
$ node --check ani-gamer/ani-gamer-player.user.js
exit=0
```

## A2 輸出

```text
$ node ani-gamer/research/verify/run-fixture.mjs
PASS  載入無錯誤  []
PASS  選單註冊 3 項  ["⚙️ 設定…","自動同意分級提示：關","手動調速存為預設：關"]
PASS  沒有 setInterval
PASS  F2 注入前已載入時尚未改速（只在事件時套用）  1
PASS  F2 playing 套用預設 1.5x  1.5
PASS  F2 loadedmetadata 套用預設 1.5x  1.5
PASS  F3 預設關閉時不點 #adult
PASS  F1 J 快轉 +90 秒  100
PASS  F1 命中時 preventDefault
PASS  吐司「⏩ +90 秒」、aria-live=polite、掛在 HTML  {"text":"⏩ +90 秒","show":true,"live":"polite","parent":"HTML"}
PASS  吐司約 2 秒後消失
PASS  F1 不分大小寫（Shift+J）  100
PASS  F1 Control+J 不觸發  10
PASS  F1 Alt+J 不觸發  10
PASS  F1 Meta+J 不觸發  10
PASS  F1 非快轉鍵不 preventDefault
PASS  F1 #danmutxt 內不觸發  10
PASS  F1 #editable 內不觸發  10
PASS  F1 isComposing 不觸發
PASS  F1 長按不連跳（只 +90 一次）  100
PASS  F1 片尾夾到 duration-1  {"dur":200,"t":199}
PASS  F1 已在 duration-1 時不動作、不 preventDefault
PASS  F1 廣告中（vjs-ad-playing）不快轉
PASS  F1 廣告中（vjs-anigamer-m3u8-ad-playing）不快轉
PASS  F1 廣告中（vjs-anigamer-ad-playing）不快轉
PASS  F2 廣告中不設定速度（維持 1x）  1
PASS  站方順序 H2：VAST 廣告維持原速 1x（未加速）  {"al":1,"adRate":1,"mainRate":1.5}
PASS  站方順序 H1：第一集正片為 1.5x（站方還原 Al=1 不算手動）  {"al":1,"adRate":1,"mainRate":1.5}
PASS  站方順序 H1：VIP 無廣告第一集（還原 Al=1）仍為 1.5x
PASS  站方順序：暫停再播放仍為 1.5x
PASS  站方順序：沒有寫入設定、沒有吐司「已存為預設」
PASS  站方順序：VAST 廣告中按 J 不快轉
PASS  站方順序：廣告中 Shift+. 不算手動（正片仍套用 1.5x）  {"adRate":1.25}
PASS  站方順序 M4：IMA 期間（只有 m3u8 class）按 J 不快轉
PASS  手動 Shift+. → 1.75x
PASS  F2 手動 1.75x 後 playing 不覆蓋  1.75
PASS  F2 記住關閉時不寫入設定
PASS  站方順序 M2：手動 1.75x 後換集（Al=1.75）回到 1.5x  {"al":1.75,"adRate":1,"mainRate":1.5}
PASS  F2 速度選單點 2x 算手動，playing 不覆蓋
PASS  F2 換 src 後回到預設 1.5x  1.5
PASS  F2 沒有使用者意圖的 ratechange 不算手動（playing 重新套用 1.5x）
PASS  F2 意圖超過 1 秒後的 ratechange 不算手動
PASS  F2 意圖 1 秒內的 ratechange 算手動
PASS  R1 速度選單上按 Enter 選 1.25x 算手動（playing 不覆蓋）  {"afterKey":1.25,"now":1.25}
PASS  R1 速度選單上按 Space 選 2x 算手動（playing 不覆蓋）  {"afterKey":2,"now":2}
PASS  R1 合成的 Enter（isTrusted=false）不算意圖（playing 重新套用 1.5x）
PASS  R1 非速度選單上的 Enter 不算意圖（playing 重新套用 1.5x）
PASS  R1 非速度選單上的 Space 長按（2x → 還原）不算意圖，仍為 1.5x  {"otherHold":2}
PASS  站方順序 M1：Space 長按 2x、放開還原，之後仍為 1.5x  {"holdRate":2}
PASS  選單切換「手動調速存為預設」並顯示吐司  {"text":"手動調速存為預設：開","show":true,"live":"polite","parent":"HTML"}
PASS  選單標題更新且仍只有 3 項  ["⚙️ 設定…","自動同意分級提示：關","手動調速存為預設：開"]
PASS  站方順序 H1（記住開）：廣告 1x、正片 1.5x、不把 Al 存成預設  {"al":1.5,"adRate":1,"mainRate":1.5}
PASS  站方順序 H1（記住開）：VIP 第一集 1.5x、不把 Al=1 存成預設
PASS  站方順序 M1（記住開）：Space 長按不寫入設定、沒有「已存為預設」吐司  {"text":"手動調速存為預設：開","show":true,"live":"polite","parent":"HTML"}
PASS  F2 記住開啟：Shift+. 1.75x 存為 defaultRate  {"skipKey":"j","skipSeconds":90,"defaultRate":1.75,"rememberManualRate":true,"autoAgreeAgeGate":false}
PASS  吐司「已存為預設速度 1.75x」  {"text":"已存為預設速度 1.75x","show":true,"live":"polite","parent":"HTML"}
PASS  吐司「已存為預設速度 2x」（速度選單）
PASS  F2 記住開啟：範圍外 8x 夾到 5（並立即套用 5x）  {"saved":{"skipKey":"j","skipSeconds":90,"defaultRate":5,"rememberManualRate":true,"autoAgreeAgeGate":false},"rate":5}
PASS  站方順序：換集後套用新的預設 5x（廣告仍原速）  {"al":5,"adRate":1,"mainRate":5}
PASS  M3 設定視窗改預設 2x，本集立即套用
PASS  M3 其他分頁改預設 1.25x，本分頁立即套用
PASS  M3 本集有手動速度時不立即覆蓋
PASS  M3 播廣告時不立即套用
PASS  F3 開啟時立即檢查並點擊既有遮罩
PASS  F3 選單切換吐司
PASS  F3 遮罩重建後再點一次
PASS  F3 同一個元素只點一次（WeakSet）
PASS  F3 不可見（offsetParent=null）不點
PASS  F3 關閉後中斷 observer，不再點
PASS  設定視窗掛在 documentElement 的 Shadow DOM
PASS  設定視窗帶入目前值
PASS  設定視窗內按 j 不快轉
PASS  設定視窗內鍵盤事件不傳到站方
PASS  設定驗證錯誤以行內文字顯示  ["此鍵已被站方快捷鍵占用（空白、0–9、M、T、F、D、逗號、句號、<、>）","請輸入 1–600 的整數","請輸入 0.5–5 的數字"]
PASS  驗證失敗時視窗仍開著、未寫入
PASS  快轉鍵「ab」不合法  "請輸入單一字元"
PASS  快轉鍵「 」不合法  "請輸入單一字元"
PASS  快轉鍵「5」不合法  "此鍵已被站方快捷鍵占用（空白、0–9、M、T、F、D、逗號、句號、<、>）"
PASS  快轉鍵「,」不合法  "此鍵已被站方快捷鍵占用（空白、0–9、M、T、F、D、逗號、句號、<、>）"
PASS  快轉鍵「<」不合法  "此鍵已被站方快捷鍵占用（空白、0–9、M、T、F、D、逗號、句號、<、>）"
PASS  快轉鍵「>」不合法  "此鍵已被站方快捷鍵占用（空白、0–9、M、T、F、D、逗號、句號、<、>）"
PASS  快轉鍵「K」合法  ""
PASS  儲存：快轉鍵轉小寫、速度四捨五入到 2 位  {"skipKey":"k","skipSeconds":30,"defaultRate":1.23,"rememberManualRate":true,"autoAgreeAgeGate":false}
PASS  L2 儲存關閉後焦點還給 #ani_video  "ani_video"
PASS  新快轉鍵 K、30 秒生效
PASS  Esc 關閉設定視窗
PASS  L2 Esc 關閉後焦點還給 #ani_video  "ani_video"
PASS  取消關閉且不儲存
PASS  L2 取消關閉後焦點還給原本的 #danmutxt  "danmutxt"
PASS  其他分頁設定同步：新快轉鍵 L 60 秒
PASS  其他分頁設定同步：選單重新註冊
PASS  其他分頁開啟自動同意 → 本分頁開始點  {"before":3,"after":5}
PASS  整頁全螢幕時吐司留在 HTML  {"text":"⏩ +60 秒","show":true,"live":"polite","parent":"HTML"}
PASS  元素全螢幕時吐司移進 fullscreenElement  {"text":"⏩ +60 秒","show":true,"live":"polite","parent":"VIDEO-JS"}
PASS  離開全螢幕後吐司回到 HTML  {"text":"⏩ +60 秒","show":true,"live":"polite","parent":"HTML"}
PASS  全程無頁面錯誤、無 alert/dialog、無 setInterval  {"errors":[],"dialogs":[]}
PASS  不合法儲存值：速度用預設 1.5x
PASS  不合法儲存值：autoAgreeAgeGate 視為關閉、不點
PASS  不合法儲存值：快轉鍵 J、90 秒
PASS  不合法儲存值：無錯誤  []
PASS  晚出現：注入時 #ani_video 尚不存在
PASS  晚出現：#ani_video 出現後自動點分級
PASS  晚出現：之後仍可在 #ani_video 內偵測重建
PASS  晚出現：速度仍套用 1.5x
PASS  晚出現：無錯誤  []

總計 105 項，通過 105，失敗 0
exit=0
```

## A3 輸出

```text
$ node ani-gamer/research/verify/run-public.mjs
PASS  公開頁載入  {"status":200,"title":"冰劍的魔術師將要統一世界 2 [9] 線上看 - 巴哈姆特動畫瘋"}
PASS  未登入（頁面有登入連結）
PASS  注入後沒有腳本錯誤  {"scriptErrors":[],"siteErrorsAfterInject":[]}
PASS  選單只註冊一次（3 項、registerCalls=3）  ["⚙️ 設定…","自動同意分級提示：關","手動調速存為預設：關"]
PASS  autoAgreeAgeGate 維持關閉（未寫入設定、選單顯示關）
PASS  腳本沒有 setInterval  {"fromScript":0,"siteTotal":4}
PASS  autoAgreeAgeGate 關閉時沒有建立 MutationObserver
腳本監聽器（換集前） {
  window: [ 'keydown(capture)' ],
  document: [
    'click(capture)',
    'emptied(capture)',
    'fullscreenchange',
    'loadedmetadata(capture)',
    'loadstart(capture)',
    'playing(capture)',
    'ratechange(capture)'
  ]
}
PASS  window 只有 1 個 keydown(capture)  ["keydown(capture)"]
PASS  document 監聽器為媒體事件 5 個 + click(capture) + fullscreenchange  ["click(capture)","emptied(capture)","fullscreenchange","loadedmetadata(capture)","loadstart(capture)","playing(capture)","ratechange(capture)"]
PASS  分級遮罩仍在（未自動同意）  {"adult":true,"r18":true}
PASS  #danmutxt 內 J 不被攔截  {"prevented":false,"tag":"INPUT"}
PASS  找到另一集可換  {"target":"51914"}
PASS  換集為 SPA（未重新載入）  {"url":"https://ani.gamer.com.tw/animeVideo.php?sn=51914"}
PASS  換集後選單仍只註冊一次  {"titles":["⚙️ 設定…","自動同意分級提示：關","手動調速存為預設：關"],"registerCalls":3}
腳本監聽器（換集後） {
  window: [ 'keydown(capture)' ],
  document: [
    'click(capture)',
    'emptied(capture)',
    'fullscreenchange',
    'loadedmetadata(capture)',
    'loadstart(capture)',
    'playing(capture)',
    'ratechange(capture)'
  ]
}
PASS  換集後監聽器沒有重複
PASS  換集後仍沒有 setInterval
PASS  換集後分級遮罩重新出現且未被點  {"adult":true}
PASS  全程未點 #adult / #not-adult  {"adultClicks":0,"notAdultClicks":0,"observersFromScript":0}
PASS  全程沒有腳本錯誤  []
PASS  腳本沒有輸出 console log  []

總計 20 項，通過 20，失敗 0
exit=0
```
