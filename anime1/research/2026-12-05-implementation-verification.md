# Anime1 播放增強 1.0.0 實作驗證紀錄（T319）

- 日期：2026-12-05
- 範圍：`anime1/anime1-player.user.js`、`anime1/tests/`、`anime1/README.md`；依據 [SPEC.md](../SPEC.md)
- 環境：Node v26.13.0；`playwright-core` 1.64.1（`~/.npm/_npx/*/node_modules/playwright-core`，既有）；Chromium `~/.cache/ms-playwright/chromium-1243`（既有，未下載）

## 執行的指令與結果

| 指令 | 結果 |
| --- | --- |
| `node --check anime1/anime1-player.user.js` | 通過 |
| `node --test anime1/tests/` | tests 27／pass 27／fail 0／skipped 0（約 25 秒；連續執行 3 次皆通過） |
| `HOME=/tmp/a1home node --test anime1/tests/browser.test.mjs` | 8 項全部 skip，原因「找不到本機 Chromium（可設定 CHROMIUM_PATH）；依規定不下載瀏覽器」（確認 skip 路徑不會假通過） |
| `CHROMIUM_PATH=/bin/false node --test anime1/tests/browser.test.mjs` | 8 項全部 skip，原因「Chromium 無法啟動：…」 |
| `curl -sS -m 20 https://anime1.me/`（2026-12-05T02:24Z） | 20 秒逾時、無回應（站台仍未恢復） |

## 測試對照

| 驗收項目 | 測試 |
| --- | --- |
| Metadata 與 SPEC 第 2 節逐行一致、IIFE、`"use strict"`、Symbol 旗標、無外部依賴 | core「檔案與 Metadata」 |
| 設定逐欄驗證（字串 `"false"`、越界、小數、非數字、skipKey==rewindKey 含大小寫） | core「設定逐欄驗證」 |
| 按鍵過濾（input／textarea／select／contenteditable／composedPath／isComposing／keyCode 229／repeat／Ctrl／Alt／Meta、大小寫） | core「按鍵過濾」；browser「快轉／快退鍵」 |
| duration NaN 不丟例外 | core「跳轉計算」；browser「快轉／快退鍵」（未載入來源時按 J，且無 pageerror） |
| 多集頁目標影片選擇 | core「目標影片選擇」；browser「多集分類頁」 |
| 下一集只在所屬 article 內找、最新集「沒有下一集」 | core「下一集連結搜尋」；browser「多集分類頁」「下一集倒數」 |
| 倒數與取消（按鈕、Esc）、拖回區間外重新啟用與自動取消 | browser「下一集倒數」 |
| 自動開始只嘗試一次、暫停後不重播、被擋提示 | browser「自動開始…」「自動播放被擋時提示」 |
| 預設速度只套一次、換來源重套、設定改動（含其他分頁）立即套用 | browser「自動開始…」「設定視窗」 |
| 選單 ✓／○ 切換不重複註冊、關閉自動下一集後不跳轉 | browser「選單」 |
| 設定視窗儲存／取消／Esc／背景／還原預設／驗證錯誤／焦點還原／按鍵不外洩 | browser「設定視窗」 |
| 重複執行防護、全螢幕時吐司移入全螢幕元素 | browser「重複執行防護與全螢幕吐司」 |

## 界線

- GM API、video.js 大播放鍵與影片來源（本機產生的 WAV）都是模擬；Chromium 以 `--autoplay-policy=no-user-gesture-required` 啟動。未在 Tampermonkey 實機與 anime1.me 實站驗收，待實站項目列在 [README](../README.md#待實站驗證)。
- 頁面完全沒有 `<video>` 時（例如首頁）按快轉不提示「請先播放一集」；SPEC 4.1 已於 0ca4d76 補上此例外。

## 審查修正（依 [code-review](2026-12-05-code-review.md) R1–R9，基準 HEAD 0ca4d76）

| 項目 | 修改 | 測試 |
| --- | --- | --- |
| R1 倒數按鈕每秒重建 | `ui.toast()` 回傳 handle（`isCurrent`／`setText`）；`startCountdown()` 只建立一次按鈕，每秒只更新文字，被其他吐司取代時才重建 | browser「下一集倒數」：按下與放開跨換秒仍取消；聚焦「取消」跨秒保留後按 Enter 取消。暫時還原舊邏輯時此測試失敗（TimeoutError），確認測試有效 |
| R2 同網址重新載入 | document capture `loadstart` → `onLoadStart()` 刪除該 video 紀錄並取消其倒數；`recordFor()` 不再比對 `currentSrc` | browser「自動開始…預設速度」：`load()` 同網址後速度重新套用 |
| R3 等待期間關閉自動開始 | `attempt()` 開頭重讀 `autoStart`，關閉就 `finish()` | browser「自動開始等待播放器期間關閉設定就不再點擊」 |
| R4 拖曳選字放開在背景 | overlay 記錄 `pointerdown` 是否落在背景，`click` 也落在背景才關閉 | browser「設定視窗」 |
| R5 焦點限制 | overlay `keydown` 的 Tab／Shift+Tab 在第一個與最後一個 input／button 間循環；form 加 `tabindex="-1"` | browser「設定視窗」：Shift+Tab 到「儲存」、Tab 回第一欄、連按 15 次仍在視窗內 |
| R6 數字格式 | `NUMBER_FORMATS`（整數 `^\d+$`、速度 `^\d+(?:\.\d+)?$`）＋`parseFormNumber()` | core「表單數字格式」；browser「設定視窗」（`0x10`、`1e1`、` 30` 顯示錯誤） |
| R7 自動開始誤報 | 4 秒檢查時若 `networkState === LOADING` 或尚無 `currentSrc` 且無 `error`，每 2 秒再查，最多約 12 秒；文字改為「尚未開始播放，若被瀏覽器擋下請手動點擊播放」 | browser「自動開始：有來源但被擋…」：有來源被擋約 4 秒提示；無來源約 12 秒提示；來源 6 秒後才到但會播放時不提示 |
| R8 跨沙箱重複執行 | 啟動時檢查並設定 `document.documentElement[data-anime1-player]` | core 檢查常數；browser「共享 DOM 標記已存在時不啟動」及重複執行測試檢查標記；README 待實站驗證加「Tampermonkey 實機重複安裝」 |
| R9 README 措辭 | 「video.js 播放器全螢幕時也看得到」，註明全螢幕時第一次 Esc 先離開全螢幕；待實站驗證加 Esc 一項 | — |

修正後結果：`node --check` 通過；`node --test anime1/tests/` 連續 3 次 tests 31／pass 31／fail 0／skipped 0（約 41 秒）。

## 第 2 輪 N1 修正（基準 HEAD 9d3d4b0）

- 修改：自動開始的 `check()` 中，若該 video 已觸發過 `play`（`activity.startedAt.has(video)`；`playing` 一定在 `play` 之後）就不提示，使用者開播後 4 秒內暫停不再誤報。
- 測試：browser 新增「自動開始：開播後 4 秒內使用者暫停，不提示「尚未開始播放」」。暫時移除修正時此測試失敗（實際吐司為提示文字），恢復後通過。
- 結果：`node --check` 通過；`node --test anime1/tests/` 連續 3 次 tests 32／pass 32／fail 0／skipped 0（約 45 秒）。
