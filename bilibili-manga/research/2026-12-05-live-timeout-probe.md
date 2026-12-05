# Bilibili 漫畫閱讀器請求 timeout 實站探測（T287）

- 日期：2026-12-05（JSON 中的 `date` 欄位為 UTC 2026-12-04T16:2x–16:4x）
- 目的：改寫舊腳本 `dist/src/bilibili-manga-timeout-fix.js` 為原生 JS 新版之前，先確認它在現行網站是否仍然有效，以及還漏了哪些情況。
- 範圍：唯讀探測，不登入、不輸入帳密、不保存 Cookie。證據放在 `bilibili-manga/research/evidence/2026-12-05/`。

## 結論摘要

1. **舊腳本仍然有效，而且確實修好了主要症狀。** 閱讀器的 twirp API（`GetImageIndex`、`ImageToken`、`GetEpisode`、`ComicDetailLite/Pro` 等）都走 XHR（axios xhr adapter），`timeout` 一律是 **5000 ms**，而且都在 `send()` **之前**設定。舊腳本的 `(0,5000]` 條件全部命中，實測會改成 60000。
2. **原站逾時的表現**：`GetImageIndex` 回應慢於 5 秒時，整個閱讀器顯示「出错了：漫画阅读器初始化失败／漫画图片索引载入失败」，加上一個**需要手動點的「重试」按鈕**，畫面上沒有任何漫畫頁。注入舊腳本後，同樣延遲 8 秒也能正常載入。
3. **舊腳本漏掉的情況**：圖片 CDN `manga.hdslb.com/bfs/manga/*.avif` 也是 XHR 載入，`timeout` 是 **15000 ms**，超出 `(0,5000]` 的範圍，舊腳本不會改。圖片回應慢於 15 秒時，那一頁會顯示「载入失败了，非常抱歉，您可以再次重试一下＋重试」。在網路很慢或 CDN 卡住時，這是剩下的失敗點。
4. **其他情況都沒有觀察到**：沒有在 `send` 之後才設定的 timeout；`fetch` 都沒帶 `AbortSignal`，也沒有呼叫 `AbortSignal.timeout` 或 `AbortController.abort`；沒有 Worker、SharedWorker 或 Service Worker；iframe（`s1.hdslb.com/.../cols/iframe.html`）裡沒有攔到任何 XHR 或 fetch。
5. **附帶影響**：`api.bilibili.com/x/kv-frontend/namespace/data`（kv-sdk 設定，timeout 2000）也會被舊腳本改成 60000，看來無害。無 timeout（0）的請求不受影響。

## 環境

| 項目 | 值 |
| --- | --- |
| 瀏覽器 | Chromium 153.0.8010.12（本機快取 `~/.cache/ms-playwright/chromium-1243`，headless） |
| 自動化 | Playwright 1.64.1（`~/.npm/_npx/5c7e3b7cfdc5b0e3/node_modules/playwright`，未另外下載瀏覽器） |
| Node | 本機 node |
| 登入狀態 | 未登入（`GetInitInfo`、`AddHistory`、`HasFavorite` 回 401） |
| 地區 | 首頁與閱讀器都能開啟，沒有遇到地區限制 |
| 測試作品 | `https://manga.bilibili.com/mc26908/352109`（《小魔头暴露啦！》預告話，14P） |
| 前端版本線索 | `manga-pc/static/js/vendors.f4fc24f88d.js`、`reader.f90749a25f.js`、首頁 SSR `manga-pc-ssr/assets/chunks/chunk-SF9QJdQU.js` |

## 方法

1. 用 `context.addInitScript` 在 document 開始前注入觀察腳本（`probe.mjs` 中的 `OBSERVER`），**只記錄、不改變行為**，記錄內容如下：
   - `XMLHttpRequest.prototype.open`：method、URL
   - 包住 `XMLHttpRequest.prototype.timeout` 的 setter：記錄設定值、設定時機（`before-send` 或 `after-send`）和呼叫堆疊
   - `send`：記錄送出當下的 `timeout`，並監聽 `timeout`、`error`、`abort`、`loadend` 事件（含耗時與最後的 `timeout`）
   - `window.fetch`：記錄是否帶 `signal`，以及 signal 是否來自 `AbortSignal.timeout(ms)`
   - `AbortSignal.timeout`、`AbortController.prototype.abort`
   - `Worker`、`SharedWorker`、`navigator.serviceWorker.register`，以及 Playwright 的 `page.on("worker")`
   - 用 MutationObserver 記錄新增的 iframe；init script 也會注入所有 frame，事件中的 `frame` 欄位記錄來源 frame
   - 以 Playwright 的 `context.on("request" / "requestfailed" / "response")` 交叉核對，`ImageToken`、`GetImageIndex` 只記錄回應的結構（key 與陣列長度），不記錄內容
2. 跑了以下幾種模式：
   - `observe`：純觀察，開首頁後進閱讀器並捲動
   - `oldfix`：觀察腳本之後再注入舊腳本邏輯（原樣複製），驗證 timeout 是否真的變成 60000
   - `delay` / `delay-oldfix`：用 `context.route` 把 `GetImageIndex|ImageToken` 的放行**延後 8 秒**（不改內容），重現逾時，並比較有沒有舊腳本的差別
   - `delay-oldfix`（`TAG=img`）：注入舊腳本，同時把圖片 CDN `manga.hdslb.com/bfs/manga/` 延後 25 秒，驗證 15000 ms 的漏網情況
   - `throttle`：用 CDP `Network.emulateNetworkConditions`（latency 6000 ms、1000 kbps）模擬慢網路
3. 遮蔽：除了 `device/platform/version/lang/mobi_app/is_teenager/nov` 之外，所有 query 值都換成 `<redacted>`（包含 `token`、`ts`、`code`、`ultra_sign`、`a`）。`data.bilibili.com` 的 log payload 整段遮蔽。沒有記錄 Cookie 和 request／response body。已用 grep 確認 JSON 中沒有未遮蔽的 `token=`、`ultra_sign=`。

## 觀察到的請求與 timeout

（取自 `observe-slow.json`，`oldfix.json` 中的「最終值」）

| 端點 | 方式 | 原 timeout | 設定時機 | 舊腳本是否涵蓋 | 注入舊腳本後 | 備註 |
| --- | --- | --- | --- | --- | --- | --- |
| `manga.bilibili.com/twirp/comic.v1.Comic/GetConf` | XHR | 5000 | send 前 | 是 | 60000 | 首頁 SSR chunk 也是 5000 |
| `twirp/comic.v1.Comic/GetEpisode` | XHR | 5000 | send 前 | 是 | 60000 | 閱讀器初始化 |
| `twirp/comic.v1.Comic/ComicDetailLite`、`ComicDetailPro` | XHR | 5000 | send 前 | 是 | 60000 | 帶 `ultra_sign` |
| `twirp/comic.v1.Comic/GetImageIndex` | XHR | 5000 | send 前 | 是 | 60000 | **逾時會讓整個閱讀器初始化失敗** |
| `twirp/comic.v1.Comic/ImageToken` | XHR | 5000 | send 前 | 是 | 60000 | 一頁或數頁一次，捲動時大量呼叫 |
| `twirp/comic.v1.Comic/AdInfoConfig`、`AppInit` | XHR | 5000 | send 前 | 是 | 60000 | |
| `twirp/search.v1.Search/GetHotSearch`、`user.v1.User/GetInitInfo` | XHR | 5000 | send 前 | 是 | 60000 | |
| `twirp/bookshelf.v1.Bookshelf/AddHistory`、`HasFavorite` | XHR | 5000 | send 前 | 是 | 60000 | 未登入時回 401 |
| **`manga.hdslb.com/bfs/manga/<hash>.jpg@1100w.avif?token=…`** | **XHR** | **15000** | send 前 | **否** | 15000 | **漫畫圖片本體；舊腳本漏掉的地方** |
| `api.bilibili.com/x/kv-frontend/namespace/data` | XHR | 2000 | send 前 | 是（附帶） | 60000 | kv-sdk 設定 |
| `api.bilibili.com/x/web-interface/nav`、`x/dm/filter/user`、`x/v2/dm/web/seg.so` | XHR | 0 | — | 不適用 | 0 | 沒有 timeout |
| `data.bilibili.com/log/web` 等埋點 | XHR / fetch | 0 / 無 signal | — | 不適用 | — | |
| `fetch`：`x/web-interface/nav`、`finger/spi`、`polaris event.cnf`、`vendors/reader.js`、兩個 `.wasm` | fetch | 無 `AbortSignal` | — | 不適用 | — | 沒有使用 `AbortSignal.timeout` |
| 其他 `i0/s1.hdslb.com` UI 圖片、CSS、JS | `<img>`、`<link>`、`<script>` | 瀏覽器預設 | — | 不適用 | — | 不是漫畫頁圖片 |

呼叫堆疊（`stack` 欄位）都是 `vendors.f4fc24f88d.js:2:1259667 ← new Promise ← t.exports`，也就是 axios 的 xhr adapter。throttle 模式下的錯誤字串 `timeout of 5000ms exceeded` 也是 axios 的格式。axios 在 `send` 之前設定 `request.timeout = config.timeout`，所以以 `send` 為攔截點是可行的。

### 計數（`observe-slow.json`，捲動 14 次）

- 共 97 次 XHR，其中 72 次有設定 timeout，**72 次都在 send 之前**，沒有任何一次在 send 之後才設定。
- 16 次 fetch，`hasSignal` 全部是 `false`。
- Worker、SharedWorker、Service Worker：0。iframe 3 個（`cols/iframe.html`、`about:blank`、無 src），沒有發出被攔到的請求。

## 逾時情境實測

| 情境 | 舊腳本 | 結果 | 證據 |
| --- | --- | --- | --- |
| `GetImageIndex` 延後 8 秒 | 無 | 5032 ms 時觸發 `timeout` 事件，頁面顯示「出错了：漫画阅读器初始化失败 漫画图片索引载入失败 … 重试」，沒有自動重試，沒有漫畫頁 | `delay.json`、`delay-reader.png` |
| `GetImageIndex` 和 `ImageToken` 延後 8 秒 | 有 | timeout 為 60000，`GetImageIndex` 約 8.3 秒後回 200，`ImageToken` 約 8.4 到 9.0 秒後回 200，圖片正常載入；console 出現 `[BiliManga] Timeout: 5000 → 60000` | `delay-oldfix.json`、`delay-oldfix-reader.png` |
| CDP 節流：latency 6000 ms、1000 kbps | 無 | `GetHotSearch`、`GetInitInfo`、`GetEpisode` 在約 5 秒時逾時，kv-sdk 在 2 秒時逾時；頁面顯示「出错了：漫画阅读器初始化失败 timeout of 5000ms exceeded … 重试」 | `throttle.json`、`throttle-reader.png` |
| 圖片 CDN 延後 25 秒 | 有 | 圖片 XHR 的 timeout 仍是 15000，約 15.1 秒逾時，**網站自動重試一次**（重新 open/send，timeout 一樣是 15000），重試又逾時；之後再次請求仍逾時，該頁顯示「载入失败了，非常抱歉，您可以再次重试一下 … 重试」 | `delay-oldfix-img.json`、`delay-oldfix-img-reader-scrolled.png` |
| 一般網路 | 無 | 回應時間約 0.1 到 2 秒，沒有逾時 | `observe-slow.json`、`observe-slow-reader.png` |

> 截圖中的中文顯示為方框，原因是本機 headless Chromium 沒有安裝 CJK 字型；實際畫面文字請看 JSON 中 `readerInfo.bodyText`。

## 對舊腳本有效性的結論

- **有效**：舊腳本 `@run-at document-start` 加上 `@sandbox raw` 在頁面 context 包住 `XMLHttpRequest.prototype.send`。現行 axios 在 send 之前設定 timeout=5000，所以 twirp 這一層全部會被延長，可以修好「漫画阅读器初始化失败」和 ImageToken 逾時。本次用 `addInitScript` 在主世界注入，相當於 raw sandbox，已實測證明有效。
- **遺漏**：
  1. 漫畫圖片 XHR 的 timeout 是 15000，超出舊腳本的範圍。慢網路或 CDN 卡住時，單頁仍會失敗（網站會自動重試一次，之後要手動按「重试」）。
  2. 附帶延長 `kv-frontend`（2000→60000），雖然看來無害，但範圍比必要的大。
- **沒有發現的風險**：沒有 send 之後才設定的 timeout，沒有 fetch 搭配 AbortSignal 的逾時，沒有 Worker 或 iframe 發出的請求，所以不需要額外攔 fetch 或 Worker。

### 給新版實作的建議（僅供調度者評估）

- 條件從 `(0,5000]` 放寬到涵蓋 15000（例如 `> 0 && < 60000`），或依 URL 判斷（`/twirp/` 和 `manga.hdslb.com/bfs/manga/`），這樣圖片 XHR 也能延長。
- 可以考慮改成包住 `timeout` setter（同時處理 send 前和 send 後的設定），對未來的前端改版較有韌性；但以目前的實況，包 `send` 就夠了。
- `console.log` 在捲動時會大量輸出（每次 ImageToken 都會印），建議加開關或改成只印一次。

## 限制與未驗證事項

- 只測了**未登入**狀態和一部作品的**預告話**。未登入時第 4 頁之後的 `ImageToken` 回傳 `data: []`（code 0），所以只看到前 3 張圖片的 XHR。登入後的付費或完整章節、更多頁數的行為沒有驗證（依規定不登入）。
- 沒有在真正的 Tampermonkey 擴充功能裡執行。`@sandbox raw` 與 `document-start` 的注入時機是用 Playwright `addInitScript` 模擬的，兩者都會在頁面腳本之前於主世界執行。
- CDP 節流的設定比較嚴苛，請求在 twirp 之前就逾時，沒有再嘗試其他節流組合。`route` 延遲只模擬「伺服器慢回應」，沒有模擬封包遺失。
- 圖片延遲測試中，第二次重試的耗時約 51.6 秒，比 15 秒長，推測是 headless 計時或 route 排隊造成，不影響「timeout 仍為 15000」的結論。
- 只觀察了 PC 版 `manga.bilibili.com`，行動版沒有測。前端 bundle 版本改變後，結果可能不同。
- `find-free-ep.mjs` 原本想從 `ComicDetail` 解析免費章節，但該 API 需要網站簽章（直接呼叫回 code 99），回應中的 `ep_list` 也是空的。最後改用作品頁 DOM 上的章節連結。

## 可重跑的探測指令

```bash
cd bilibili-manga/research/evidence/2026-12-05
export PW=~/.npm/_npx/5c7e3b7cfdc5b0e3/node_modules/playwright
export CHROME=~/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome
URL=https://manga.bilibili.com/mc26908/352109

# 找章節連結（作品頁 DOM）
node find-free-ep.mjs 26908 40535

# 純觀察（慢速捲動）
TAG=slow SCROLL_STEPS=14 SCROLL_PX=700 SCROLL_WAIT=3000 TAIL_WAIT=5000 node probe.mjs observe "$URL"
# 注入舊腳本邏輯
node probe.mjs oldfix "$URL"
# twirp 延遲 8 秒：無修正 / 有修正
DELAY_MS=8000 READER_WAIT=40000 SCROLL_STEPS=3 node probe.mjs delay "$URL"
DELAY_MS=8000 READER_WAIT=40000 SCROLL_STEPS=3 node probe.mjs delay-oldfix "$URL"
# 圖片 CDN 延遲 25 秒（有修正）
TAG=img DELAY_MS=25000 DELAY_RE='manga\.hdslb\.com/bfs/manga/' READER_WAIT=50000 SCROLL_STEPS=1 TAIL_WAIT=30000 node probe.mjs delay-oldfix "$URL"
# CDP 慢網路
LATENCY=6000 KBPS=1000 READER_WAIT=90000 SCROLL_STEPS=2 node probe.mjs throttle "$URL"
```

輸出為 `<mode>[-TAG].json` 與 `<mode>[-TAG]-{home,reader,reader-scrolled}.png`。本次只保留關鍵截圖。

## 證據檔案

| 檔案 | 內容 |
| --- | --- |
| `evidence/2026-12-05/probe.mjs` | 探測腳本（觀察 init script、舊腳本邏輯、延遲／節流模式、遮蔽） |
| `evidence/2026-12-05/find-free-ep.mjs` | 從作品頁取得章節連結 |
| `observe-slow.json`、`observe-slow-home.png`、`observe-slow-reader.png` | 純觀察 |
| `oldfix.json`、`oldfix-reader.png` | 注入舊腳本，timeout 5000→60000 |
| `delay.json`、`delay-reader.png` | GetImageIndex 逾時，閱讀器初始化失敗 |
| `delay-oldfix.json`、`delay-oldfix-reader.png` | 同樣延遲加上舊腳本，正常載入 |
| `delay-oldfix-img.json`、`delay-oldfix-img-reader-scrolled.png` | 圖片 15000 逾時，舊腳本沒有涵蓋 |
| `throttle.json`、`throttle-reader.png` | CDP 慢網路，`timeout of 5000ms exceeded` |
