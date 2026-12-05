# 愛奇藝快轉 2.1.0

## 名稱與設定遷移（2026-12-05）

本版統一腳本顯示名稱與 `@namespace` 為 `https://github.com/vanisoul/tampermonkey-typescript`。Tampermonkey 可能視為另一支腳本；請先備份舊設定、停用或刪除舊版，再安裝新版並重新設定。GM Storage 不會自動跨腳本遷移；腳本內部儲存鍵不變，ANIHK 的同站 localStorage 快取也不變。以下舊版升級／沿用設定的敘述若與本節衝突，以本節為準。

油猴選單最後一項為「贊助」，點擊才會以 `GM_openInTab` 另開新分頁到 https://p.ecpay.com.tw/599195F；不會自動連線或開啟付款頁，不會自動付款。


在愛奇藝國際版（`https://www.iq.com/`）播放頁按快捷鍵快轉（預設 **J 鍵快轉 90 秒**），設定從油猴選單開啟。

- 版本：2.0.0（取代舊版「iqiyi video tools」1.0.x）
- 單一檔案：[`iqiyi-skip.user.js`](./iqiyi-skip.user.js)，手寫原生 JavaScript，不需建置、沒有外部依賴
- 規格：[`SPEC.md`](./SPEC.md)
- 只支援 `www.iq.com`；大陸站 `www.iqiyi.com` 不支援（台灣 IP 無法載入播放頁，播放器結構也不同）

## 安裝

1. 先在 Tampermonkey 停用或移除舊的 **iqiyi video tools**。新版改名後會被視為另一支腳本，兩支同時啟用時 J 鍵會被處理兩次。
2. 開啟 `iqiyi-skip.user.js` 的 Raw 網址（GitHub 檔案頁右上角「Raw」），Tampermonkey 會跳出安裝畫面，按「安裝」。
3. 重新整理 `www.iq.com` 播放頁。

舊版設定（`iqiyiSkipKey`、`iqiyiOPTime`）**不會讀取、也不會移轉**；新版從預設值（J、90 秒）開始，如有需要請重新設定。

## 設定

點 Tampermonkey 圖示 →「愛奇藝快轉」→「**開啟愛奇藝快轉設定**」，畫面上會出現設定視窗：

| 欄位 | 預設 | 規則 |
| --- | --- | --- |
| 快轉鍵 | `J` | 單一英文字母或數字，不分大小寫；不可用 `M`（站方靜音鍵） |
| 快轉秒數 | `90` | 1–600 的整數 |

- 「儲存」：驗證通過後立即生效並關閉視窗，右上角顯示「設定已儲存」；不合法時在欄位下方顯示錯誤，不關閉。
- 「取消」或 `Esc`：不儲存直接關閉。
- 設定存在 Tampermonkey 的 `iqiyi-skip:v1:settings`；其他分頁修改後會自動同步。
- 視窗開啟時，鍵盤輸入不會操作背景影片（包含站方的空白鍵、M 鍵）。

## 快捷鍵與略過規則

在播放頁按快轉鍵：主片 `currentTime` 增加設定秒數，右上角顯示「快轉 90 秒」（依設定秒數）。不需要先點播放器。

以下情況**不動作**，按鍵照常交給網頁：

- 正在輸入：搜尋框等 `input`、`textarea`、`select`、可編輯區（`contenteditable`）
- 中文輸入法組字中
- 同時按著 Ctrl、Alt、Meta（⌘）或 **Shift**（大寫鎖定下直接按 J 仍可快轉）
- 長按產生的重複按鍵
- 其他程式已攔下這次按鍵（`defaultPrevented`）
- 找不到主片（`.iqp-player-g.iqp-player.iqp-player-pc > video`），或主片尚未載入（`readyState` 0、片長未知）

設定視窗開啟中：本腳本不快轉，按鍵也不會傳給站方快捷鍵（避免在欄位輸入 M／空白時靜音或暫停影片）。

站方已占用的鍵：空白（播放／暫停）、M（靜音）、方向鍵（快轉／倒退 10 秒、音量），所以快轉鍵只能設定英數字且排除 M。

## 廣告與片尾

- **片頭廣告中**（`#adcontainer` 內有可見且尚未結束的 video，不論是否暫停；或「VIP跳廣告」按鈕 `.skipad-btn` 可見）：不快轉，顯示「廣告播放中，無法快轉」。本腳本不會略過、關閉或加速廣告；廣告結束、主片開始後再按即可。
- **快轉超過片長**：跳到片尾前 1 秒，顯示「已跳到片尾前 1 秒」；已在最後 1 秒內則不動作。
- 換集（站內 SPA 導覽）後不需重新整理，仍可使用；換集後通常會再播一次片頭廣告。
- 全螢幕時吐司會顯示在全螢幕畫面內。

## 驗證

測試檔都在 [`tests/`](./tests/)。瀏覽器測試需要 `playwright-core` 與 Chromium，裝在 `/tmp`：

```bash
# 一次性準備（已有 /tmp/iqprobe 可略過）
mkdir -p /tmp/iqprobe && cd /tmp/iqprobe && npm init -y >/dev/null && npm i playwright-core@1.65.2
npx playwright-core install chromium   # 或沿用 ~/.cache/ms-playwright/chromium-1243
cd -   # 回到 repo 根目錄

# 語法與格式
node --check iqiyi/iqiyi-skip.user.js
npx @biomejs/biome@1.9.4 check iqiyi/iqiyi-skip.user.js iqiyi/tests/*.mjs iqiyi/tests/fixture

# 1. 純函式測試（設定正規化、按鍵過濾、目標時間、廣告判斷、Metadata、生命週期）
node --test iqiyi/tests/

# 2. Fixture 測試（需要 ffmpeg；GM 替身＋仿 www.iq.com 的播放器、廣告、搜尋框，約 15 秒）
node iqiyi/tests/run-fixture.mjs

# 3. 實站驗證（www.iq.com 雲之羽第 1、2 集；會等兩次片頭廣告，約 6–10 分鐘）
LITE=1 node iqiyi/tests/run-live.mjs

# 4. 實站補充：片頭廣告暫停中按 J、廣告期間以 300ms 取樣比對廣告判斷、廣告後不誤判（約 3–5 分鐘）
LITE=1 node iqiyi/tests/run-live-ad-pause.mjs
```

- 路徑可用 `PW_MODULE`（`playwright-core/index.mjs`）與 `PW_CHROME`（Chromium 執行檔）覆寫。
- `run-fixture.mjs` 結果寫到 `tests/evidence/fixture-results.json`；`run-live.mjs` 結果寫到 `tests/evidence/live-results.json` 與截圖 `live-*.jpg`；`run-live-ad-pause.mjs` 寫到 `tests/evidence/live-ad-pause.json`（`LITE=1` 擋圖片與字型以節省記憶體；`MAXWAIT` 為等待廣告秒數上限，預設 480）。
- 測試以 `/* TEST_EXPORTS */` 標記在記憶體中替換出內部函式（見 `tests/load-userscript.mjs`）；安裝的正式腳本不暴露任何內部 API。

### 2026-12-05 驗證結果

| 項目 | 結果 | 證據 |
| --- | --- | --- |
| `node --test iqiyi/tests/` | 22/22 通過 | — |
| `run-fixture.mjs` | 54/54 通過（含廣告暫停、交替空檔、只有跳廣告鈕、已 ended 廣告） | `tests/evidence/fixture-results.json` |
| 實站：第 1 集廣告中按 J | 主片不動、吐司「廣告播放中，無法快轉」 | `live-results.json`、`live-ep1-ad-toast.jpg` |
| 實站：聚焦搜尋框打 j | 不觸發，搜尋框正常輸入 | `live-results.json` |
| 實站：廣告後按 J | `currentTime` +90 秒、吐司「快轉 90 秒」 | `live-results.json`、`live-ep1-skip-toast.jpg` |
| 實站：片尾（設定 600 秒） | 跳到 `duration - 1`（3378.84／3379.84） | `live-results.json` |
| 實站：片頭廣告暫停中按 J | 廣告 video 仍可見（880×495）、跳廣告鈕可見；主片不動、吐司 | `live-ad-pause.json` |
| 實站：廣告期間 300ms 取樣 436 筆 | 全部判為廣告；廣告結束後廣告 video 皆 0×0、按鈕不可見，按 J +90.43 秒 | `live-ad-pause.json` |
| 實站：SPA 換到第 2 集 | 同一個腳本實例；廣告中按 J 吐司不動；廣告後按 J +90.5 秒 | `live-results.json`、`live-ep2-skip-toast.jpg` |

實站驗證在 headless Chromium（未登入、台灣 IP）以 GM 替身執行，並非 Tampermonkey 實機。

## 已知限制

- 只支援 `www.iq.com`；VIP 帳號（無廣告）、其他地區、Tampermonkey 實機尚待使用者確認。
- 廣告判斷依 `#adcontainer` 內 video 的尺寸與 `.skipad-btn`；站方改版廣告結構時，可能出現廣告中仍嘗試快轉主片，或廣告前載入階段（廣告 video 已可見但尚未播放）就先顯示「廣告播放中」。
- 兩支廣告交替的空檔在本次實站 300ms 取樣中沒有出現；依 T288 探查的一筆紀錄（兩支都暫停、下一支可見、跳廣告鈕可見）判斷會被視為廣告，fixture 已模擬。
- 全螢幕時吐司的位置只在 fixture 驗證；若站方讓 `<video>` 本身全螢幕，吐司會掛回 body 而看不到（瀏覽器限制），請以 Tampermonkey 實機確認。
- 主片選擇器 `.iqp-player-g.iqp-player.iqp-player-pc > video` 失效時，按鍵不會有任何反應（也不會吐司）。
- 留言區、登入視窗的輸入框未在實站驗證；腳本以通用規則（`input`、`textarea`、`select`、`contenteditable`）略過。
- 不提供倒退、自動下一集、播放速度、片頭片尾偵測。

## 變更紀錄

- **2.0.0**（2026-12-05）改名為「愛奇藝快轉」，以原生 JavaScript 單檔重寫，不再需要 React／MUI 與建置。
  - 設定改為油猴選單「開啟愛奇藝快轉設定」→ Shadow DOM 原生設定視窗，快轉鍵與秒數一起設定並驗證。
  - 每次按鍵重新尋找主片，排除片頭廣告 video；廣告中不快轉並提示。
  - 超過片長時跳到片尾前 1 秒。
  - 輸入框、輸入法組字、修飾鍵、長按重複不再誤觸。
  - 新設定鍵 `iqiyi-skip:v1:settings`，不移轉舊設定。
- 1.0.2（2024-01-12）改為 React 版本，第三方元件使用 MUI。
- 1.0.1（2024-01-04）使用 Vue 元件製作設定視窗，引用 Tailwind CSS。
- 1.0.0（2024-01-03）增加快捷鍵功能與時間設定選項。
