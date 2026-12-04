# LINE TV 公開頁面唯讀 DOM 探查（T253）

- 探查時間：2026-12-04 14:22–14:31（本機時間），共 3 次 headless 執行
- 環境：Playwright（`/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs`）＋既有 Chromium 1243（headless，`--autoplay-policy=no-user-gesture-required`），`locale=zh-TW`，視窗 1366×800
- 範圍：未登入；未送出任何表單；未點擊廣告；未儲存 cookie/token。唯一的 UI 互動是：站內連結點擊、登入提示的「直接觀看」、播放器的播放/暫停鈕、對播放器送出鍵盤按鍵。
- 目標頁：首頁 `https://www.linetv.tw/`；公開劇集播放頁 `https://www.linetv.tw/drama/23569/eps/1`（《DOUBT -第15年的復仇-》第 1 集，站方標示免費觀看 1 集，第 2 集起為 VIP）
- 腳本與證據：`linetv/research/site-probe/`

| 檔案 | 內容 |
| --- | --- |
| `probe-home.mjs` → `evidence/home.json`、`evidence/home.png` | 首頁根節點、script 來源、站內連結 |
| `probe-play.mjs` → `evidence/play.json`、`drama.jpg`、`play-*.jpg`、`player-dom-excerpt.html` | 首頁 → 站內點擊進劇集頁（history hook）、播放頁未播放狀態 60 秒取樣、播放器 DOM 摘錄 |
| `probe-playback.mjs` → `evidence/playback.json`、`pb-*.jpg` | 「直接觀看」→ 播放 → 每 0.5 秒取樣 45 秒 → 暫停 → 鍵盤測試 → keydown 監聽器來源 |

> 版控說明（調度者補註）：截圖（`*.png`、`*.jpg`）含劇集畫面，暫不納入版控，只保留在本機 worktree；是否保留待使用者決定（評估稿 Q9）。三支 probe 腳本寫死本機 Playwright module 與 Chromium 的絕對路徑，換機器重跑前要先修改這兩個路徑。
>
> 證據處理：`evidence/*.json` 已在事後把第三方（非 `www.linetv.tw`）URL 的 query 與 hash 去掉，避免留下追蹤 ID；探查腳本本身不會自動清理，重跑後要再處理一次。截圖每張都小於 110 KB。
>
> 原則：「未觀察到」只代表本次 headless、未登入、單一劇集、單一時段的取樣沒有看到，不代表不存在。

## 結論摘要

1. **SPA：是。** React 應用（`div#root`、`__LOADABLE_REQUIRED_CHUNKS__`），站內路由以 `history.pushState` / `replaceState` 切換，同一 document 不重載。
2. **播放器：video.js 7 ＋ videojs-ima ＋ videojs-hotkeys。** `video#player_html5_api.vjs-tech` 仍存在；video.js 被打包進站方 bundle，**`window.videojs` 為 `undefined`**（無法從全域取得 player 物件）。
3. **舊碼 selector：**`player_ima-ad-container` 與 `vjs-overlay-pause-ad-pc` 仍存在；`vjs-overlay-quality-cover` **未觀察到**。
4. **廣告：** 有 IMA preroll（本次約 4 秒）與 GPT 暫停廣告（336×280，位於 `.vjs-overlay-pause-ad-pc` 內）。
5. **站方快捷鍵：** 有（videojs-hotkeys 0.2.30）。焦點在播放器時：←/→ 約 ±10 秒、空白鍵播放/暫停；`j`、`l`、`k` 無作用。焦點在 body 時，→ 與空白鍵都無作用。
6. **限制：** 本機 IP 可正常存取，未遇到地區封鎖或 CAPTCHA；未登入時可看第 1 集，第 2 集起為 VIP；進入播放頁時會先跳出登入提示（可按「直接觀看」略過）。

## 詳細觀察

### 1. SPA 與路由

- 方法：`probe-play.mjs` 以 `context.addInitScript` 包裝 `history.pushState/replaceState`、監聽 `popstate`，並在 window 放隨機標記；同時記錄主框架 `document` 請求。
- 結果（`evidence/play.json` → `steps[name=drama-page]`）：
  - 首頁點擊 `a[href^="/drama/23569"]` 後：`sameDocument: true`、`newMainDocRequests: []`。
  - history 紀錄：先 `pushState` 到 `/drama/23569?...`，約 90 ms 後 `replaceState` 到 `/drama/23569/eps/1?...`。也就是說，**劇集頁會被直接改寫成第 1 集播放頁的 URL**。
- 首頁的結構證據（`evidence/home.json`）：`body` 子元素以 `div#root` 開頭，後接 `script#__LOADABLE_REQUIRED_CHUNKS__`（loadable-components）；bundle 位於 `https://web-static.linetv.tw/release-fargate/public/dist/*-prod.js`；沒有 `__NEXT_DATA__` 或 `__NUXT__`。
- 未驗證：**集數之間的 SPA 切換**。在播放頁點擊集數連結 `a[href="/drama/23569/eps/1?source=DRAMA_EPISODE_MENU_LIST..."]` 時，Playwright 等候 15 秒逾時（推測被登入提示 modal 遮住），所以改用 `page.goto` 整頁載入。換集時播放器會重建還是沿用，也還不知道。
- 對實作的意涵：油猴腳本只會在第一次整頁載入時執行，所以必須靠 `MutationObserver` 或 URL 變化監聽，持續處理之後重建的播放器與廣告節點；不能假設 `@match` 命中當下播放器已經存在。

### 2. 播放器技術

- 方法：在 `probe-play.mjs` 與 `probe-playback.mjs` 中取樣 `document.querySelectorAll("video")`、`[class]` 裡的 `vjs-*` class、`typeof window.videojs`、`typeof window.google?.ima`；另外下載 `main-6ce6907a-prod.js` 一次，用 grep 搜尋字串（檢查完就刪除，沒有留在 repo）。
- 結果：
  - `video#player_html5_api`，class `vjs-tech`，`src` 為 `blob:`（MSE）。父元素 class：`video-js vjs-big-play-centered vjs-fill vjs-linetv theater-content ... vjs-v7 ... vjs-hls-quality-selector`（`play.json` → `samples[0].videos[0]`）。
  - `typeof window.videojs === "undefined"`、`typeof window.google.ima === "object"`。
  - 頁面上共有 3 個 `<video>`：主影片，以及 2 個沒有 id 的 video；其中一個位於 IMA 容器內（廣告播放時 `currentSrc` 有值、duration 約 4.0 秒）。
  - 串流：DASH `theater-kktv.cdn.hinet.net/.../*_dash.playback_p3.mpd`＋`license.kktv.com.tw`（DRM 授權）；另有 MediaTailor `index.m3u8` 請求（`play.json` → `notableRequests`）。
  - 主 bundle 內含 `window.videojs_hotkeys={version:"0.2.30"}` 與 `registerPlugin("hotkeys", ...)`，預設 `seekStep:5`、`captureDocumentHotkeys:!1`。實測步進為 10 秒，可推測站方自訂了 `seekStep`。
  - 控制列出現的 class 包含 `vjs-seek-backward-button`、`vjs-seek-forward-button`（「倒退 10 秒」、「快轉 10 秒」）、`vjs-next-episode-button`、`vjs-playback-rate`、`vjs-quality-selector`（「自動畫質」）、`vjs-snack-bar`、`vjs-player-toast` 等（`play.json` → `samples[29].vjsClasses`）。
- 對實作的意涵：舊碼用 `document.getElementById('player_html5_api')` 搭配 `currentTime += N` 仍然可行；但拿不到 video.js player API，跳轉提示只能自己繪製，或觸發站方的 toast。

### 3. 舊碼 selector 現況

| selector | 是否觀察到 | 證據與狀態 |
| --- | --- | --- |
| `#player_html5_api` | 有 | 30 次取樣全部為 `true`（`play.json`） |
| `.player_ima-ad-container`（同時帶 `ima-ad-container`） | 有，且常駐 | 頁面載入後就存在：沒有廣告時 `display:none`，preroll 播放時 `display:block`（764×430），preroll 結束後又回到 `display:none`（`playback.json` → `timeline`） |
| `.vjs-overlay-pause-ad-pc`（同時帶 `vjs-overlay vjs-overlay-center vjs-overlay-pause-ad vjs-overlay-no-background`） | 有，且常駐 | 播放中帶 `vjs-hidden`（`display:none`）；暫停後移除 `vjs-hidden`，變成 `display:block`（336×280）。內含 GPT 廣告位 `div#div-gpt-ad-*.ad-slot` → `iframe#google_ads_iframe_/342120058/(CHOCOTV)Web/(LINETV)web_drama_display_player_overlay_0`，還有一顆關閉鈕，`onclick` 會對 `vjs-overlay-pause-ad` 加上 `vjs-hidden`（`player-dom-excerpt.html`、`pb-paused.jpg`） |
| `.vjs-overlay-quality-cover` | **未觀察到** | 未播放取樣 60 秒、播放中取樣 45 秒、暫停，數量都是 0；主 bundle 中也搜不到字串 `quality-cover`（可能在其他 lazy chunk、只對特定使用者或情境出現，也可能已經下線，無法判斷） |

- 播放器 class 狀態流程（`playback.json`）：按「直接觀看」後 → `vjs-ad-loading vjs-ad-playing vjs-has-started` → 約 1.5 秒後 IMA 廣告影片開始播放（`vjs-ad-playing`）→ 約 5.6 秒時主影片開始播放（`vjs-playing`，class 中已沒有 `vjs-ad-*`）。
- 風險提醒（推論，未驗證）：`.player_ima-ad-container` 是 videojs-ima 常駐使用的容器。舊碼每秒直接 `removeChild` 這個容器，可能讓 IMA 外掛的後續流程（例如 midroll、換集）出錯，或讓播放器卡在 `vjs-ad-*` 狀態。本次沒有測試移除後的行為。

### 4. 廣告型態

- **Preroll（IMA）**：載入 `imasdk.googleapis.com/js/sdkloader/ima3.js` 和 bridge iframe；播放前插入一支約 4.0 秒的廣告（headless 取樣結果，實際長度與支數會隨投放而變）。
- **暫停廣告（GPT）**：主影片暫停後約 0.5 秒內，`.vjs-overlay-pause-ad-pc` 就從 `vjs-hidden` 變成可見；GPT 廣告單元為 `web_drama_display_player_overlay`。
- **頁面其他廣告**：首頁與播放頁都有 GPT（`securepubads.g.doubleclick.net/gpt.js`）、Criteo、PubMatic 等；播放頁右下角有浮動 banner；集數列表上方有活動 banner。這些不屬於舊碼處理範圍。
- 未觀察到：midroll（只取樣 45 秒，看不出來）。

### 5. 站方既有快捷鍵

- 方法：`probe-playback.mjs` 先 focus `.video-js`，依序送出按鍵，比對 `currentTime/paused`；接著 blur 再測一次。用 CDP `DOMDebugger.getEventListeners` 對應 `Debugger.scriptParsed` 的 URL，找出監聽器來源。
- 結果（`playback.json` → `keyResults`，播放中，每次按鍵後等待 1.2 秒；ΔT 包含自然播放的約 1.2 秒）：

| 焦點 | 按鍵 | ΔT（秒） | paused 變化 | 判讀 |
| --- | --- | --- | --- | --- |
| `.video-js` | ArrowRight | +11.1 | 否 | 快轉約 10 秒 |
| `.video-js` | ArrowLeft | −8.9 | 否 | 倒退約 10 秒 |
| `.video-js` | j / l / k | +1.2 | 否 | 無作用（只有自然播放） |
| `.video-js` | 空白鍵 | 0 | 變成暫停 | 播放/暫停切換 |
| body | ArrowRight / 空白鍵 | +1.2 | 否 | 無作用 |

- 監聽器：`.video-js` 上有多組 keydown/keyup/keypress（capture 與 bubble 都有），來源都是 `main-6ce6907a-prod.js`；`document` 上的 keydown 只來自 Clarity（capture）和 `ima3.js`；`window` 上沒有 key 監聽器。
- 依照 bundle 內容推定（未逐一實測）：hotkeys 外掛的預設鍵還包括 ↑/↓ 音量、`m` 靜音、`f` 全螢幕、數字鍵跳到百分比位置（`enableNumbers:!0`）。
- 對實作的意涵：舊碼預設的 `j` 沒有和站方衝突。若使用者把熱鍵改成方向鍵、空白、`m`、`f` 或數字，而且焦點在播放器上，就會和站方行為重疊。另外，焦點不在播放器時，站方快捷鍵不會作用，所以 document 層級的熱鍵仍然有價值。

### 6. 地區限制、登入與其他阻礙

- 本機 IP 下首頁與播放頁都回應 HTTP 200，主影片能取得 DASH 與 license 並播放，沒有看到地區限制訊息。（若從台灣以外的 IP 存取，結果可能不同，本次沒有測試。）
- 進入播放頁時會出現登入提示 modal（`.ReactModal__Overlay--after-open`），可按「直接觀看」略過；這個 modal 也會擋住對頁面其他元素的點擊（集數連結點擊逾時的原因之一，屬推測）。
- 未登入時播放器 snack bar 顯示「您可以免費觀看 1 集，完整觀看請升級 VIP 會員」；第 2–10 集標示 VIP，本次沒有嘗試播放。
- 頁面上有 reCAPTCHA iframe（`www.google.com/recaptcha/api2/aframe`），但沒有跳出挑戰。
- headless 播放時主影片 `muted:true`，可能是自動播放政策造成，不代表一般使用情境。

## 未觀察到／未驗證清單

- `vjs-overlay-quality-cover`：未觀察到（見第 3 節）。
- 集數之間的 SPA 換集，以及播放器在換集時是否重建。
- midroll 廣告、多支 preroll、VIP 或登入後的情境。
- 移除 `.player_ima-ad-container` 後播放器的實際行為。
- 數字鍵、`m`、`f`、↑/↓ 的實際效果（只有 bundle 內容的推定）。
- 非桌機版型（例如 `vjs-overlay-pause-ad-mobile` 之類的變體），本次只測試 1366×800 桌機版。

## 重跑方式

```bash
cd linetv/research/site-probe
node probe-home.mjs
node probe-play.mjs 23569
node probe-playback.mjs /drama/23569/eps/1
```

輸出會覆寫 `evidence/` 內的同名檔案。網路與廣告投放每次都可能不同，請以重跑時間點的結果為準。
