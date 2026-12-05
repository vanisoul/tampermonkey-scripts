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
- 實作上的詮釋：頁面完全沒有 `<video>` 時（例如首頁）按快轉不提示「請先播放一集」，避免在無影片頁面打擾；有影片但無法決定目標時才提示。
