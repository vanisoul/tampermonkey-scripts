# Bilibili 漫畫 timeout 修正 2.0.0 實站驗證（T305）

- 日期：2026-12-05（JSON 中的 `date` 欄位為 UTC 2026-12-04T17:2x）
- 目的：確認新版 `bilibili-manga/bilibili-manga-timeout-fix.user.js` 在現行 `manga.bilibili.com` 上，能修好 [T287 研究](2026-12-05-live-timeout-probe.md)中觀察到的兩個逾時失敗點：`GetImageIndex`（5000 ms）與漫畫圖片 XHR（15000 ms）。
- 範圍：唯讀驗證，不登入、不輸入帳密、不保存 Cookie。證據放在 `evidence/2026-12-05-v2/`。

## 結論

| 情境 | 沒有腳本 | 有新版腳本（預設目標 60 秒） |
| --- | --- | --- |
| `GetImageIndex` 延後 8 秒 | timeout 5000，約 5.0 秒觸發 `timeout`；畫面顯示「出错了：漫画阅读器初始化失败 漫画图片索引载入失败 … 重试」，沒有漫畫頁 | timeout 改成 60000，約 8.3 秒回應，14P 正常顯示 |
| 漫畫圖片 `manga.hdslb.com/bfs/manga/` 延後 20 秒 | 圖片 XHR timeout 15000，約 15.0 秒逾時（2 次），該頁顯示「载入失败了，非常抱歉，您可以再次重试一下 … 重试」 | 圖片 XHR timeout 改成 60000，3 張圖片都在約 20.1 秒後載入成功，沒有錯誤畫面 |

- 其他 twirp API（`GetInitInfo`、`GetEpisode`、`GetHotSearch`、`ComicDetailPro` 等）在 send 時都是 60000；`kv-frontend` 的 2000 也被延長到 60000（與舊版相同的附帶影響）。
- 除錯紀錄開啟時（驗證時以模擬 GM 預設 `debug: true`），console 每次延長輸出一行，例如 `[BiliManga] timeout 5000 → 60000 https://manga.bilibili.com/twirp/comic.v1.Comic/GetImageIndex?<redacted>`，query 已遮蔽；`leakedSecrets` 檢查為 `false`。
- 頁面沒有 `pageerror`。

### 驗證中發現並修正的問題

第一次實站驗證時，除錯紀錄開啟卻完全沒有輸出：網站在載入後覆寫了 `console.log`。已改為在 document-start 時先綁定原生 `console.log`（`console.log.bind(console)`），並在瀏覽器模擬測試加上「網站之後覆寫 console.log 仍能輸出」的案例。上表與證據檔都是修正後重跑的結果。

## 方法

- 工具：`bilibili-manga/tests/live-probe.mjs`。Chromium 153.0.8010.12（本機 `~/.cache/ms-playwright/chromium-1243`，headless），Playwright 1.64.1（npx 快取，未另外下載瀏覽器）。
- 注入順序（`context.addInitScript`，都在主世界、頁面腳本之前）：
  1. 只記錄、不改行為的觀察腳本：包住 `XMLHttpRequest.prototype.send`，記錄送出時的 timeout 與 `load`／`timeout`／`error` 結果和耗時。因為它先注入，正式腳本的 send 包在外層，觀察腳本看到的是延長後的值。
  2. `script` 模式才注入：模擬 GM API（`GM_getValue` 回傳 `{ enabled: true, targetMs: 60000, debug: true }`）與 `unsafeWindow = window`，接著注入**正式主檔原文**（沒有經過測試轉換）。
- 延遲：`context.route` 只延後放行，不改內容。
- 測試作品：`https://manga.bilibili.com/mc26908/352109`（與 T287 相同的預告話，14P）。
- 遮蔽：所有 query 值換成 `<redacted>`，不記錄 Cookie、request／response body。

## 重跑指令

```bash
# 在 repo 根目錄執行；可用 PLAYWRIGHT_MODULE、CHROMIUM_PATH、OUT_DIR 覆寫路徑
for c in index img; do for m in plain script; do
  node bilibili-manga/tests/live-probe.mjs $c $m &
done; done; wait
```

## 證據檔案（`evidence/2026-12-05-v2/`）

| 檔案 | 內容 |
| --- | --- |
| `live-index-plain.json`、`.png` | 沒有腳本，`GetImageIndex` 延後 8 秒：初始化失敗 |
| `live-index-script.json`、`.png` | 有腳本，同樣延遲：正常載入 |
| `live-img-plain.json`、`.png` | 沒有腳本，圖片延後 20 秒：圖片 15000 逾時 |
| `live-img-script.json` | 有腳本，同樣延遲：圖片 60000，約 20 秒載入成功。截圖和 `live-index-script.png` 完全相同（md5 `de9b2e47…`，兩者最後都是正常顯示的同一畫面），所以只保留後者 |

> `live-probe.mjs` 重跑時仍會產生 `live-img-script.png`；提交證據時，和其他截圖內容相同的只保留一份。
>
> 截圖中的中文可能顯示為方框（本機 headless Chromium 沒有 CJK 字型），文字請看 JSON 的 `reader.bodyText`。

## 限制

- **沒有在真正的 Tampermonkey 上執行。** `@sandbox raw`、`unsafeWindow` 與 GM API 都是用 Playwright 主世界注入加上替身模擬的；選單與吐司也沒有在實站點過。
- 只測 Chromium、未登入、一部作品的預告話；Firefox、登入後的付費章節、行動版沒有測。
- `route` 延遲只模擬伺服器慢回應，沒有模擬封包遺失或真正的慢網路。
