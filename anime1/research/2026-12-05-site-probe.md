# Anime1 實站唯讀探查（T286-B）

- 日期：2026-12-05（台灣時間；log 內為 UTC）
- 方式：未登入、唯讀；不提交表單、不同意任何提示、不繞過 Cloudflare
- 工具：本機 `playwright-core` 1.64.1 + 既有 Chromium（`~/.cache/ms-playwright/chromium-1243`），沒有下載瀏覽器；curl
- 標記：**【實站】** = 本次直接觀察；**【fixture】** = 第三方公開 HTML 快照，本機離線重現；**【推測】** = 需實站複驗

## 0. 結論摘要

1. **本次無法取得實站頁面**：`anime1.me` 整段探查期間都回 Cloudflare **HTTP 522**（origin 連線逾時）。沒有遇到挑戰頁、年齡確認或同意框；是站方 origin 沒有回應。
2. 改用第三方公開 fixture（2026-10 擷取的真實頁面 HTML）離線分析靜態結構。以下結構結論可信度為「近期快照」，**動態行為（video.js 初始化、大按鈕顯示、自動播放政策、`/?p=` 轉址）全部沒有驗證**。
3. 依 fixture：播放器在**主頁面**（`video.video-js`，無 iframe）；分類頁**一頁多支影片**（14 支）；只有「全集連結」和「下一集」，**沒有「上一集」**；下一集 href 為相對路徑 `/?p=<數字>`。
4. 依 fixture 離線重現舊碼：在分類頁，舊碼的 `getVideo()` 取到第 1 篇（最新一集），`findNextEpisodeLink()` 卻取到第 2 篇文章內的「下一集」，其 href 指回第 1 篇。也就是說，看完分類頁最上方那集後，會跳到**同一集**的單集頁。

## 1. 實站連線紀錄【實站】

證據：[evidence/live-attempts.log](evidence/live-attempts.log)

| 目標 | 結果 |
| --- | --- |
| `https://anime1.me/`（curl，多次，間隔約 2 分鐘） | 每次 **522**，TTFB 約 39–40 秒，`server: cloudflare`，`cf-ray …-TPE`，內容 `error code: 522` |
| `https://anime1.me/`（Playwright Chromium，45 秒逾時） | `page.goto` 逾時 |
| `https://anime1.pw/`、`https://v.anime1.me/` | 522 |
| `https://www.cloudflare.com/` | 200（排除本機網路整體故障） |
| Internet Archive CDX／Wayback | 「Temporarily Offline」，無法取得歷史快照 |
| Playwright MCP | 需要另一版 Chromium（1255），依規定不下載，未使用 |
| crawl4ai MCP | 40 秒逾時 |

TLS 憑證正常（`CN=anime1.me`，Google Trust Services），表示 Cloudflare 邊緣可達，origin 不通。是否為暫時故障或地區性封鎖，無法判斷【推測】。

## 2. 替代證據來源【fixture】

| 來源 | 版本 | 用途 |
| --- | --- | --- |
| `iamkuo/nuvio-anime1-provider` `test/fixtures/cat874.html`（分類頁「86－不存在的戰區－」第 1 頁）、`post28052.html`（單集頁「葬送的芙莉蓮 第二季 [33]」） | repo HEAD `467e410`；fixture commit `0cd8792`（2026-10-31）、`156c29a`（2026-10-27） | 靜態 DOM 結構 |
| 同 repo `providers/anime1.js` | 同上 | 影片來源流程：`data-apireq` → `POST https://v.anime1.me/api` → 簽章 mp4/HLS 與 cookie |
| `lkobnas/anime1-episode-tracker` `content.js` | 2026-10-04 `1c0a2f5` | 他人擴充功能使用的選擇器：`article`、`.video-js`、`vjs-has-started`、`vjs-playing`、`vjs-paused`、`vjs-ended`、`header h2 a` 標題的 `[集數]` |

fixture 原檔是第三方網站內容，**沒有放進 repo**；只保留重現腳本與精簡 JSON 摘錄：

- [evidence/fixture-check.cjs](evidence/fixture-check.cjs)：封鎖所有網路請求，以 `page.setContent` 載入 fixture，用舊碼原樣的 `getVideo()`／`findNextEpisodeLink()`（`dist/src/anime-video.js:30-32`、`71-74`）求值
- [evidence/fixture-check.json](evidence/fixture-check.json)：輸出結果
- [evidence/probe.cjs](evidence/probe.cjs)：實站探查腳本（本次因 522 沒有成功產出；站台恢復後可直接重跑）

## 3. 頁面結構【fixture】

### 3.1 單集頁 `/28052`

```html
<article id="post-28052" class="post-28052 post ... category-1833">
  <header class="entry-header"><h2 class="entry-title">葬送的芙莉蓮 第二季 [33]</h2> ...</header>
  <div class="entry-content">
    <div class="vjscontainer">
      <video id="vjs-JwLEu" data-apireq="…" data-vid="JwLEu" data-tserver="pt2"
             class="video-js vjs-big-play-centered" poster="https://sta.anicdn.com/playerImg/8.jpg"
             controls preload="none"></video>
    </div>
    <p><a href="/?cat=1833">全集連結</a><br><a href="/?p=28170">下一集</a></p>
  </div>
  <footer class="entry-footer">分類: <a href="https://anime1.me/category/2026年冬季/葬送的芙莉蓮-第二季">…</a></footer>
</article>
<div id="comments" class="comments-area"><div id="remark42"></div></div>
```

- 1 個 `article`、1 支 `video`、0 個 iframe。
- 「下一集」位在 `article .entry-content > p` 內，href 為相對路徑 `/?p=<id>`（WordPress 短連結，推測會轉址到 `/<id>`）【推測：轉址未驗證】。
- 沒有「上一集」連結。單集頁標題 `h2.entry-title` 沒有連結；分類頁標題則有 `a[rel=bookmark]`。
- 側欄「近期更新」連結的文字是「作品名 [集數]」，不含「下一集」字樣。
- 留言使用 Remark42（`comments.anime1.me/web/embed.mjs`，掛在 `#remark42`）。Remark42 通常以 iframe 嵌入，在 iframe 內打字不會把 keydown 傳到上層頁面【推測】。

### 3.2 分類頁 `/category/2021年春季/86-不存在的戰區`（第 1 頁）

- 14 個 `article`，各含 1 支 `video.video-js`（id 形如 `vjs-<vid>`），0 個 iframe。
- **新的集數在上**：第 1 篇是 [23]（最新集），沒有「下一集」；第 2 篇 [22] 的「下一集」指向 `/?p=17173`（即第 1 篇）。
- 頁尾分頁連結文字為「上一頁」（`/page/2`，指向較舊的集數），沒有「上一集」。
- 所有影片 `preload="none"`，要等使用者點擊才向 `v.anime1.me/api` 換取實際來源【推測，依 nuvio provider 程式碼】。

### 3.3 腳本與網域

- 播放器：`//sta.anicdn.com/videojs.bundle.js?ver=8`（video.js 打包檔，推測為 video.js 8）、`//anime1.me/assets/<hash>.js`（站方播放器初始化）、Google Cast sender。
- 影片 API：`v.anime1.me/api`；影片檔推測在其他網域（例如 `*.v.anime1.me` 或 CDN）。這些是 XHR／媒體請求，**不是 iframe 頁面**，所以 userscript **不需要** `@match` 其他網域。
- 留言：`comments.anime1.me`（跨網域，腳本不需要處理）。

## 4. 舊碼在 fixture 上的重現【fixture】

| 頁面 | `getVideo()` 取到 | `findNextEpisodeLink()` 取到 | 同一篇文章？ |
| --- | --- | --- | --- |
| 單集頁 post28052 | `vjs-JwLEu`（[33]） | `/?p=28170`（[33] 的下一集） | 是，行為正確 |
| 分類頁 cat874 | `vjs-G_M0P`（[23]，最新集） | `/?p=17173`，位於 [22] 文章內，指向 [23] 本身 | **否** |

由此可確認舊碼問題 V1、V3（見 legacy 文件）：分類頁中，快轉與自動下一集都綁在第 1 支影片；看完最上方的最新集後，會跳到該集的單集頁，而不是「沒有下一集」。若使用者在分類頁播放其他集，自動下一集與 `j` 快轉都不會作用在那支影片上。

## 5. 待實站複驗清單（站台恢復後執行 `node evidence/probe.cjs home`，再以 `CAT_URL`、`EP_URL` 執行 `pages`）

| 項目 | 目前狀態 |
| --- | --- |
| 首頁結構（是否為作品清單表格、是否有影片） | 未觀察 |
| video.js 初始化後的 DOM：`.vjs-big-play-button` 是否存在、暫停後是否重新顯示（影響 legacy A2「暫停又被自動播放」） | 未觀察【推測】 |
| 分類頁多支播放器是否同時初始化，或點擊後才初始化 | 未觀察 |
| 未互動時 `video.play()` 是否被拒（`NotAllowedError`）；點擊大按鈕（非使用者手勢）是否能有聲播放 | 未觀察【推測】；Chromium headless 與一般瀏覽器的政策也可能不同 |
| `/?p=<id>` 是否 301 轉址到 `/<id>` | 未觀察 |
| 是否為 SPA：fixture 是 WordPress 主題（`basic-shop`），連結為一般 `<a href>`，推測整頁跳轉 | 【推測】 |
| 是否有 Cloudflare 挑戰頁、年齡確認、同意框 | 本次只看到 522，未見上述畫面 |
| 頁面內是否有同網域 iframe（影響 `@noframes` 取捨） | fixture 中 0 個 iframe（廣告欄位 `#ad-2`、`#ad-3` 動態載入後未知） |
| 站方 video.js 是否已綁定 `j` 等熱鍵 | 未觀察 |

## 6. 對改寫的影響（摘要，詳見 legacy 文件第 5 節）

- `@match https://anime1.me/*` 即可；播放器在主頁面，不需要處理跨網域 iframe。
- 目標影片不能用「第一支 video」：分類頁一頁多支，應以「正在播放／最近互動」的 video 為準。
- 下一集連結應限定在**該影片所屬的 `article`** 內找 `.entry-content a`（文字「下一集」或 `href^="/?p="`）；找不到時（最新集）應不動作，並可用吐司提示「沒有下一集」。
- 分類頁可考慮另一種策略：不換頁，改為捲到並播放同頁的「下一篇（較新的集數）」。這需要使用者決定。
- 沒有「上一集」連結；若要新增「上一集」功能，只能在分類頁靠集數排序推得，或在單集頁另外查詢，建議列為非必要項目。
