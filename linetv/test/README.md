# LINE TV 增強功能 2.0.0 實站測試

對應 [`../SPEC.md`](../SPEC.md) §9 自動測試 1–16。測試直接連到 `https://www.linetv.tw/`，用 GM shim 把 [`../linetv-enhancer.user.js`](../linetv-enhancer.user.js) 注入頁面執行。

## 重跑方式

```bash
# 在 repo 根目錄執行；不需要 package.json，也不會下載瀏覽器
node --check linetv/linetv-enhancer.user.js
node linetv/test/run-live.mjs
```

| 環境變數 | 預設值 | 說明 |
|---|---|---|
| `PLAYWRIGHT_MODULE` | `/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs` | Playwright 模組路徑 |
| `CHROMIUM_PATH` | `/home/ansible/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome` | Chromium 執行檔 |
| `LINETV_EPISODE` | `/drama/23569/eps/1` | 未登入可看的免費集數；首頁要有連到同一劇集的連結，#12 才會用真正的站內點擊換頁 |
| `HEADLESS` | `1` | 設為 `0` 會開啟有畫面的瀏覽器 |

- 執行時間約 5–8 分鐘（會開 3 次播放頁；preroll 組合有時長達 40 秒以上，起播最多等 240 秒）；需要能連上 LINE TV（台灣 IP）。
- 輸出：`results/latest.json`（每項的 `status` 為 `PASS`／`FAIL`／`BLOCKED`，並附 `evidence`）。寫檔前會去掉所有 URL 的 query 與 hash（含劇集 URL 和第三方 URL），以及本機絕對路徑；`environment` 會記錄執行開始和結束時的 load average。
- 截圖：`results/screenshots/*.jpg`，內含劇集畫面，已用 `linetv/test/.gitignore` 排除，不進版控。
- 測試只會按登入提示的「直接觀看」；不登入、不點廣告、不繞過付費或 CAPTCHA。
- 吐司壽命（#1）、片尾保護（#14）等斷言對計時很敏感。主機負載很高時（例如 load average 數十、swap 用滿），可能因計時器被拉長或 renderer crash 而 FAIL，請等負載下降後再跑。

## 注入方式（GM shim，保守行為）

- 用 `context.addInitScript` 在每次整頁載入時建立 GM API，並在 `DOMContentLoaded` 後執行一次 user.js，對應 `@run-at document-idle`。站內 SPA 換頁不會重新執行，與 Tampermonkey 相同。只在頂層框架、`www.linetv.tw` 執行，對應 `@noframes` 與 `@match`。
- 為了不依賴官方文件中說法不一致的行為，shim 刻意採用最保守的實作（SPEC §9 #16）：
  - `GM_registerMenuCommand`：第一次註冊即使帶自訂 `id` 也會忽略，一律產生新的數字 id；只有傳入「先前回傳的 id」時才原地更新。
  - `GM_addStyle`：會插入 `<style>`，但回傳 `undefined`。
  - `GM_setValue`：非同步觸發本分頁的 listener（`remote=false`），與 Tampermonkey 相同。
- 測試透過 `window.__gmShim.clickMenu(id)` 點選單，透過 `window.__gmShim.simulateChange(key, value, true)` 模擬其他分頁改值。
- 判斷 `preventDefault` 的方式：在 `document` capture 階段記錄 keydown 事件物件，事件結束後再讀最終的 `defaultPrevented`。
- 和真正 Tampermonkey 的差異：shim 在頁面主世界執行，不是 Tampermonkey 的 sandbox。腳本不依賴站方全域物件，元素判斷也改用 `tagName`，所以不影響這些測試的結論；但是否被視為 1.0.0 的升級、選單的實際外觀，仍要靠 SPEC §9 的手動驗收。

## 最新結果（2026-12-04 17:07–17:11 UTC，headless Chromium 1243，1366×800，zh-TW，開始時 load average 4.8）

**16 項全部 PASS**（`results/latest.json`）。更早 16:24–16:31 UTC 的一次完整執行也是 16/16。

| # | 項目 | 結果 | 主要證據 |
|---|---|---|---|
| 1 | 播放中按 `j` | PASS | `currentTime` +90；吐司「⏭️ 快轉 90 秒」掛在 `BODY`，`position: fixed`、`z-index: 2147483647`、`pointer-events: none`，約 2.3 秒後移除；連按兩次時頁面上只有 1 個吐司 |
| 2 | 焦點在 `.video-js` | PASS | `document.activeElement` 是 `.video-js`，+90 秒 |
| 3 | 暫停時按 `j` | PASS | `currentTime` 不變、未 `preventDefault`，吐司「影片暫停中，未快轉」 |
| 4 | preroll 期間按 `j` | PASS | `.video-js` 帶 `vjs-ad-playing` 時按下，主片不變、未 `preventDefault`，吐司「廣告播放中，未快轉」（本次有觀察到 preroll） |
| 5 | `Ctrl+J`、`Shift+J`、repeat | PASS | 三種情況都沒有快轉、沒有 `preventDefault`、沒有吐司 |
| 6 | 輸入框 | PASS | `input`、`textarea`、`select`、`contenteditable`、`[role="textbox"]` 內都不處理，`input` 正常輸入 `j` |
| 7 | 暫停廣告 | PASS | 開啟時 `<html>` 有 `data-linetv-enhancer-hide-pause-ad`，`.vjs-overlay-pause-ad-pc` 為 `display: none`；選單關閉後屬性移除，容器回到由站方 `vjs-hidden` 控制（`display: block`）；再開啟又變回 `none`。樣式始終只注入 1 次 |
| 8 | 選單 | PASS | 三項文字與吐司符合 §6；關閉快轉後按 `j` 立即無效；秒數 90→120→30→60→90，改成 30 後按 `j` 立即只跳 30 秒；第一次註冊不帶 id，之後每次都用先前回傳的 id 更新，id 始終是同樣 3 個 |
| 9 | 正規化 | PASS | `500`→90、`"abc"`→90、`" "`→`j`、`"m"`→`j`、`"K"`→`k`；讀取時沒有寫回 GM |
| 10 | 跨分頁同步 | PASS | 四個 key 都有 listener；模擬改值後，選單文字與 `<html>` 屬性立即更新；不合法值（999）正規化為 90；全程不顯示吐司 |
| 11 | 全螢幕 | PASS | `.video-js` 進入全螢幕後，吐司掛在全螢幕元素底下且為 `position: absolute`；`fullscreenchange` 時立即移除。補充：`<video>` 本身全螢幕時仍會快轉，但不顯示吐司 |
| 12 | 站內換頁 | PASS | 首頁點擊 `a[href^="/drama/23569"]`，在同一個 document（標記不變）換到 `/drama/23569/eps/1`，按 `j` +90 秒 |
| 13 | 首頁按 `j` | PASS | 沒有 `video#player_html5_api`，未 `preventDefault`，沒有吐司 |
| 14 | 片尾保護 | PASS | 以 0.1 倍速播放避免自然播到片尾。距片尾約 30 秒按 `j`：跳到 `duration - 1`，吐司「⏭️ 快轉 29 秒」；距片尾 1.3 秒：實際只跳 0.3 秒，吐司「⏭️ 快轉 1 秒」（最少 1）；已在最後 1 秒內：不快轉、未 `preventDefault`，吐司「已接近片尾，未快轉」 |
| 15 | 按鍵設定生效 | PASS | 預設 `lineTvSkipHotkey="K"`：選單顯示「✅ 快轉快捷鍵 K」，按 `j` 沒有反應、未 `preventDefault`；按 `k` +90 秒 |
| 16 | 保守 GM shim | PASS | 初始 3 次註冊都不帶 id；點廣告 3 次後屬性依序為 關／開／關；連點秒數 5 次、快轉 2 次後選單仍是同樣 3 項；`GM_addStyle` 只呼叫 1 次且回傳 `undefined`；shim 自我檢查確認第一次帶自訂 id 會被忽略 |

診斷：`pageerror` 裡沒有和本腳本相關的錯誤；shim 沒有捕捉到 listener 例外；主流程起播不需要手動 `play()`。

### 附註與限制

- **#7 廣告位尺寸不列入驗收**（SPEC §3 已知限制）：同一頁先在隱藏狀態下暫停過，之後才關閉隱藏，容器會恢復 `display: block`，但 GPT 廣告位是 0×0，下一次暫停也一樣。對照組（`diagnostics.pauseAdBaseline`，一開始就關閉隱藏）暫停後是 336×280，且有 GPT iframe。
- **主機負載**：兩次 16/16 之間有兩次複跑失敗。當時主機 load average 約 67、swap 用滿（同機有其他專案的瀏覽器測試）。第一次 renderer crash，吐司壽命被拉長到約 3.1 秒，#1、#8、#14 FAIL；第二次在起播時就 crash。這屬於環境問題。harness 已改成：crash 的測試記為 `BLOCKED`；主流程中斷時仍會繼續其他測試並寫出結果；另外記錄 load average。
- **preroll 長度會變**：本輪觀察到 4 秒＋40 秒的組合（早先是單支約 4 秒），所以起播等待放寬到 240 秒。主片在廣告後停在暫停狀態時，harness 會呼叫 `play()`，並在 `diagnostics.mainStart`／#15 `start.manualPlay` 記錄次數。
- 結果只代表本次 headless、未登入、單一劇集、單一時段的狀況。#4 如果沒有觀察到 preroll，會記錄為 `BLOCKED`。
- 測試會實際快轉影片多次，也會跳到片尾附近；只發生在本次瀏覽器 context 內，不會留下登入或觀看紀錄。
