# YouTube 快轉 1.1.0

## 名稱與設定遷移（2026-12-05）

本版統一腳本顯示名稱與 `@namespace` 為 `https://github.com/vanisoul/tampermonkey-scripts`。Tampermonkey 可能視為另一支腳本；請先備份舊設定、停用或刪除舊版，再安裝新版並重新設定。GM Storage 不會自動跨腳本遷移；腳本內部儲存鍵不變，ANIHK 的同站 localStorage 快取也不變。以下舊版升級／沿用設定的敘述若與本節衝突，以本節為準。

油猴選單最後一項為「贊助」，點擊才會以 `GM_openInTab` 另開新分頁到 https://p.ecpay.com.tw/599195F；不會自動連線或開啟付款頁，不會自動付款。


## 現況

- **規格已確認（2026-12-05）；`youtube-enhancer.user.js` 已實作，通過 89 項自動測試、兩輪獨立程式審查，以及 Playwright 在公開 YouTube 頁的注入驗收（30 條 pass、0 fail）。**
- 使用者已在真正的 Tampermonkey 手測通過（2026-12-05）。
- 新版是單檔原生 JS：`youtube/youtube-enhancer.user.js`（`@name YouTube 快轉`、1.1.0、author Vanisoul）。
- 已於 2026-12-06 上架 [Greasy Fork：YouTube 快轉](https://greasyfork.org/zh-TW/scripts/609307)，並設定 GitHub `main` Raw 自動同步；公開安裝檔移除站方更新網址後與正式檔逐字一致。本次重跑 89 項自動測試全數通過，未重新執行真正 Tampermonkey 手測。
- 舊版 `src/youtube-video-skip.tsx` 與 `dist/src/youtube-video-skip.js`（TypeScript＋React，Tampermonkey 名稱 `youtube Video Skip`）已在使用者手測通過後移除；原始碼可從 git 歷史 `efe7695` 取得。文件中引用的「舊碼 `src/youtube-video-skip.tsx:行號`」都指該版本。新版不讀取舊版設定。
- 功能摘要：
  - 按 `h` 讓影片往後跳 90 秒，觸發鍵與秒數都能在 Tampermonkey 選單修改，跳轉成功時顯示「+90 秒」小提示。
  - 廣告中不動作並提示；直播與 Shorts 不動作。
  - 詳細規格見 [`SPEC.md`](SPEC.md)。

## 安裝

1. 在 Tampermonkey **停用或刪除**舊的 `youtube Video Skip`。
2. 開啟 [Greasy Fork：YouTube 快轉](https://greasyfork.org/zh-TW/scripts/609307)，點「安裝腳本」，再於 Tampermonkey 確認安裝。也可在控制台新增腳本並貼上 [`youtube-enhancer.user.js`](youtube-enhancer.user.js) 的完整內容，或從檔案匯入；不需要 build，也沒有外部依賴。
3. 重新整理 YouTube 分頁。在影片頁按 `h` 會往後跳 90 秒，右下角顯示「+90 秒」。
4. 要改觸發鍵或秒數：點 Tampermonkey 圖示 → `YouTube 快轉` → 「設定觸發鍵」或「設定快轉秒數」。

注意：

- 新版是另一支腳本，使用新的設定 key，舊設定不會帶過來，觸發鍵與秒數會回到預設 `h`／90 秒。
- 安裝新版前，請先在 Tampermonkey **停用或刪除** `youtube Video Skip`。兩者觸發鍵相同時，新版會先攔下按鍵，只跳一次；但兩者觸發鍵不同時，舊版仍會獨立快轉（SPEC §7 #33）。
- 從 Greasy Fork 安裝會取得站方提供的自動更新網址；手動貼上或匯入本機檔案不會自動補上這些網址。

## 測試

```bash
node --test youtube/tests
```

- 使用 Node 內建 `node:test`，零 npm 依賴；在 repo 根目錄執行。
- `unit.test.mjs`：以 `node:vm` 載入 userscript，測試輸入驗證、讀取儲存值、按鍵判斷、seek 邊界、選單版本判斷等純函式。userscript 檔尾只有在「沒有 `GM_getValue` 且有 CommonJS `module`」時才匯出這些函式並略過初始化；Tampermonkey 一定有 `GM_getValue`，所以不影響實際執行。
- `static.test.mjs`：metadata 與 SPEC §2 逐字比對、`node --check`、禁止事項（`eval`、`focus()`、`unsafeWindow` 用途等）。
- `browser.test.mjs`：Playwright＋Chromium 開假的 YouTube 頁面（`page.route` 攔截，**不連實站**），以 shim 模擬 `GM_*`、`unsafeWindow` 與播放器，涵蓋 SPEC §7 可自動化的情境。需要本機已有的 Playwright 模組與 Chromium（路徑見 `tests/helpers/fake-youtube.mjs`）；找不到時這組測試會標記為 skip。
- 實站驗收另見 [`research/2026-12-04-live-test.md`](research/2026-12-04-live-test.md)：以 Playwright 在公開 YouTube 頁注入原文腳本，GM API 與 `unsafeWindow` 為模擬，headless、未登入。

## 待手測（真正 Tampermonkey＋Chrome，最好再加 Firefox）

1. 一般影片按 `h`：往後跳 90 秒並繼續播放，右下角顯示「+90 秒」（headless 下跳出緩衝範圍會出錯，無法代驗）。
2. 直播頁按 `h`：不動作（確認 Tampermonkey 的 `unsafeWindow` 能讀到直播狀態）。
3. 改設定後，選單名稱是否更新成目前值，且不會出現重複項目。
4. 登入後在留言框、直播聊天室打 `h`：不觸發。
5. Firefox 上重複第 1～4 點。

## 文件導覽

| 檔案 | 用途 |
| --- | --- |
| [`youtube-enhancer.user.js`](youtube-enhancer.user.js) | 可直接安裝的主要腳本。 |
| [`SPEC.md`](SPEC.md) | 定案規格：metadata、設定 key、事件流程、驗收情境。 |
| [`2026-12-04-youtube-native-assessment.md`](2026-12-04-youtube-native-assessment.md) | 評估報告。開頭「使用者決定」記錄各題的最終選擇；其餘保留評估當時的分析與選項，供追溯理由。 |
| [`research/2026-12-04-legacy-behavior.md`](research/2026-12-04-legacy-behavior.md) | T271：舊碼逐行分析、metadata、發布狀態。 |
| [`research/2026-12-04-site-probe.md`](research/2026-12-04-site-probe.md) | T272：YouTube 公開頁實測，包括快捷鍵、監聽階段、Shorts、廣告、直播、embed。 |
| `research/site-probe/` | T272 的探查腳本、原始結果 JSON 與截圖。 |
| `research/2026-12-04-spec-review-round*.md` | T274 對評估與規格草案的審查紀錄。 |
| `research/2026-12-04-live-test.md`、`research/live-test/` | T300：實站注入驗收報告與證據。 |
| `research/2026-12-05-code-review-round*.md` | T301：程式審查紀錄。 |
| `tests/` | 自動測試。 |
| `HANDOFF.md` | 調度紀錄（由調度者維護）。 |

## 重跑研究

站點觀察的重跑指令、環境需求與限制，請見 [`research/2026-12-04-site-probe.md`](research/2026-12-04-site-probe.md) §10「重跑方式」與 §1「方法與環境」。搜尋結果、廣告與 Shorts 推薦內容會隨時間變動，所以重跑後的數值不會完全相同。
