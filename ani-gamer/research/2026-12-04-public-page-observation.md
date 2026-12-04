# 動畫瘋公開播放頁 DOM 與播放流程觀察（T265）

- 所屬：T263／ani-gamer-20261204-t263；工作：T265（只讀研究，未改程式）
- 觀察時間：2026-12-04 15:37–15:45 UTC（台灣時間 23:37–23:45）
- 工具：Playwright（`/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs`）＋既有 Chromium（`chromium-1243`），headless、未登入、全新 context、`locale=zh-TW`、viewport 1366×900
- 另以 `curl` 下載站方公開 JS 做靜態閱讀：`https://i2.bahamut.com.tw/build/js/anime_player.js?v=1795588961`（835,413 bytes）
- 觀察頁面：
  - 首頁 `https://ani.gamer.com.tw/`（HTTP 200，title「巴哈姆特動畫瘋」）
  - 播放頁 `https://ani.gamer.com.tw/animeVideo.php?sn=52977`（HTTP 200，title「冰劍的魔術師將要統一世界 2 [9] 線上看 - 巴哈姆特動畫瘋」，分級「輔12級」）
  - 由集數清單切到 `sn=52976`（第 8 集）
- 遵守事項：未登入、**未點擊 `#adult`（同意）或 `#not-adult`**、未操作帳號、未繞過廣告／地區／付費限制。唯一的互動是：點擊集數清單連結（一般導覽）、把焦點放在播放器後按 `f`／`j`、瀏覽器「上一頁」。未遇到 CAPTCHA 或地區限制。
- 證據分級：**〔實測〕**＝Playwright 在頁面上量到；**〔原始碼〕**＝讀站方 `anime_player.js` 推得（未在畫面上實際觸發）；**〔推論〕**＝依規格或程式推測，未驗證。

截圖（headless 環境缺 CJK 字型，中文顯示為方框，不影響版面判讀）：

| 檔案 | 內容 |
|---|---|
| `assets/01-home.png` | 首頁（未登入） |
| `assets/02-video-52977-8s.png` | sn=52977 載入後 8 秒：年齡分級遮罩（輔12級，「同意／不同意」按鈕）、下方集數清單 1–9 |
| `assets/02-video-52977-40s.png` | 同頁 40 秒：仍停在分級遮罩，未自動前進 |
| `assets/03-spa-sn52976-agegate.png` | 點第 8 集後（SPA 換集），分級遮罩再次出現 |
| `assets/04-player-agegate-closeup.png` | `.R18` 遮罩區域特寫 |

---

## 1. 總結（給新版設計用）

| 舊碼依賴 | 線上現況 | 對舊碼的影響 |
|---|---|---|
| `#ani_video` | 存在，是 `<video-js>` 自訂元素（video.js v8，`vjs-v8`） | 可用作播放器容器 |
| `#ani_video_html5_api` | 存在，`<video class="vjs-tech">`，**整頁只有 1 個 `<video>`**；廣告→正片、SPA 換集皆沿用同一元素 | 取得一次即可；但 src 會換（見 §3） |
| `#adult` | 存在於分級遮罩 `.R18` 內，`<button class="choose-btn-agree" id="adult">`，**無 inline style**；同意後整個遮罩 `remove()`，不是 `display:none` | 舊碼 `style.display !== "none"` 永遠成立；只要元素在就會點 |
| `#nextEpisode` | 存在，`<a id="nextEpisode" class="auto-next center-btn" role="button">`，位於 `.stop.vjs-hidden` 片尾遮罩內；平時 `offsetParent === null` | 舊碼「可見才點」判斷有效；但片尾也會出現「閒置過久→繼續播放」用同一按鈕（見 §5） |
| `.vjs-fullscreen-control` | 存在 1 個，title「進入全螢幕 (F)」 | 站方已內建 F 鍵（見 §7） |
| `.season ul li a` | 存在（此劇 9 個），`href="?sn=…"`、`data-ani-video-sn`；目前集數的 `li` 有 `class="playing"` | 站方攔截點擊改為 SPA 換集 |
| `.user-watch-list .click-area` | 未登入首頁為 **0 個** | 無法在未登入下觀察，需登入（禁止），結構未驗證 |
| `window.$`／`jQuery` | 存在，jQuery **2.2.0** | 可用，但新版原生 JS 不必依賴 |
| `requirejs`／`define`／`window.videojs` | 皆 `undefined`；video.js 打包在 `anime_player.js` 內，未曝露全域 | 無法用 `videojs('ani_video')` 取得 player 物件 |
| 換集方式 | **SPA**：`history.pushState` + `AnimeRoute.triggerPageParamChange`，無整頁重載 | userscript 不會重新執行，需自行偵測 URL／src 變化 |
| 站方快捷鍵 | 已有：Space、←/→（±5 秒）、↑/↓（音量）、0–9（跳到 n×10%）、Shift+,／Shift+.（降／升速）、M、T、F、D；**沒有 J** | `j` 不衝突；`f` 會與站方重複（見 §7） |

---

## 2. `#ani_video` 與 `#ani_video_html5_api` 〔實測〕

URL：`animeVideo.php?sn=52977`，15:38:15Z（載入後 3 秒）起每次取樣皆相同：

```html
<video-js class="video-js vjs-default-skin vjs-paused vjs-fluid ani_video-dimensions vjs-controls-enabled
  vjs-workinghover vjs-v8 vjs-user-active vjs-sprite-thumbnails" id="ani_video" tabindex="-1" lang="zh-tw"
  translate="no" role="region" aria-label="Video Player">
  <video poster="https://p2.bahamut.com.tw/B/2KU/89/4cc0ee000b661f17ae3b357b1521c9p5.JPG" tabindex="-1"
    id="ani_video_html5_api" class="vjs-tech" preload="auto" src="blob:https://ani.gamer.com.tw/4ec07c60-…">
    <source src="//bahamut.akamaized.net/ad/welcome_to_anigamer/playlist.m3u8" type="app…
```

- `#ani_video` 的 tagName 為 `VIDEO-JS`（不是 `div`）。
- 載入後 3 秒內 `#ani_video_html5_api` 已存在（舊碼每秒輪詢可取得）。
- 未同意分級前：`paused=true`、`currentTime=0`、`duration≈7.04`、`playbackRate=1`；來源是 `welcome_to_anigamer` 的 HLS（站方歡迎片頭），經 MSE 以 `blob:` URL 播放。
- 在 3s／8s／15s／25s／40s／60s 六次取樣中，`document.querySelectorAll('video')` 恆為 1 個，且同一元素（以 `data-t265` 標記驗證）。

## 3. 廣告／正片是否替換 `<video>` 元素

- 〔實測〕未同意分級前，只能看到上述歡迎片頭載入；正片與前置廣告**未能觀察**（需點「同意」，屬禁止事項）。
- 〔實測〕SPA 換到 sn=52976 後，`<video>` 仍是同一元素（標記 `before` 保留），只有 `src` 換成新的 `blob:` URL。
- 〔原始碼〕自家 VAST 廣告在同一個 player tech 播放：載入時 `player.addClass("vjs-ad-playing")`，結束時移除；另有 Google IMA 廣告走 `new google.ima.AdDisplayContainer(...)`，容器為 `#ani_video` 內的 `.video-google-AD .video-google-AD-ima-content`（IMA 自己管理廣告畫面）。正片載入後觸發 `videoLoaded` 並 `setState({playingAd:false, playingVideo:true})`。
- 〔推論〕依 HTML 規格，media element 每次重新 load（換 src）會把 `playbackRate` 重設為 `defaultPlaybackRate`。舊碼只在取得 video 時設一次 `playbackRate`，廣告→正片、換集後很可能被重設回 1。新版應在 `loadedmetadata`／`play`／`ratechange` 時重套，或改設 `defaultPlaybackRate`。此點未實測。

## 4. `#adult`（年齡分級同意按鈕）〔實測＋原始碼〕

DOM 片段（sn=52977，15:38:15Z）：

```html
<div class="ncc-choose-btn"><button class="choose-btn-agree" id="adult">同意</button><button class="choose-btn-disagree" id="not-adult">不同意</button></div>
```

- 位置：`#ani_video > .R18 > .video-cover-ncc > .ncc-choosearea > .ncc-choosebar > .ncc-choose-btn > #adult`（實測 `closest('.R18').parentElement.id === "ani_video"`）。
- 樣式：`getAttribute('style') === null`、computed `display: inline-block`、`offsetParent` 非 null。60 秒內持續顯示，不會自動消失。
- 出現條件〔原始碼〕：播放器 `m3u8` plugin 的 `state.enableAgeGate` 為 true 時建立遮罩；文字依分級 1–6（普遍級到限制級）切換，**普遍級也會顯示**。
- 同意後〔原始碼〕：`#u.onclick` 會把整個 `.R18` 遮罩 `remove()`，並對 `.top_sky` 加 `fullwindow-unlock`。所以按鈕是被移除，不是改成 `display:none`。
- 不同意〔原始碼〕：500 ms 後導回 `http://ani.gamer.com.tw/index.php`。
- 換集時的差異〔原始碼〕：
  - 從片尾「下一集」或倒數自動換集：`setState({enableAgeGate:false})` → **不再出現**分級遮罩。
  - 點集數清單／`videoChange`／`popstate`：`setState({enableAgeGate:true})` → **會再次出現**。〔實測〕點第 8 集後 `#adult` 與 `.R18` 再度存在（`assets/03-spa-sn52976-agegate.png`）。
- 分級遮罩期間，站方會停用大部分快捷鍵（`SHOW_AGE_GATE` 時 `enablePlayPause/Numbers/ForwardRewindKey/PlaybackRateKey/DanmuToggle/Mute/VolumeChange` 全設 false），但**未停用 `enableFullscreen`**。〔實測〕遮罩期間按 `f` 仍會進入全螢幕。
- 站方另有 `agreeAgeGate()` 方法（內部 `this.#u.click()`），但 player 未曝露為全域，外部無法直接呼叫。

## 5. `#nextEpisode` 與片尾遮罩

DOM 片段（sn=52977，15:38:15Z，節錄）：

```html
<div class="stop vjs-hidden"> …
  <h5 id="countDownTitle" class="title">倒數<span>3</span>秒繼續播放</h5>
  <div class="icon-list">
    <a id="replay" class="auto-next" role="button"><i class="material-icons-round">replay</i><p>重播</p></a>
    <a id="nextEpisode" class="auto-next center-btn" role="button">
      <i class="material-icons-round next-episode">skip_next</i>
      <svg …><circle id="countDownCircle" class="is-countdown" …/></svg> …
```

- 〔實測〕`.stop` 的 class 為 `stop vjs-hidden`，父元素為 `#ani_video`；`#nextEpisode` 的 `offsetParent === null`（computed display 本身是 `block`，被祖先隱藏）。
- 〔原始碼〕影片 `ended` 時：
  - 若累計觀看達門檻，先顯示「動漫通」問答（`.video-cover-wrapper .anime-quiz`），關閉或答完才顯示片尾遮罩。
  - 一般情況：`stopMask().show(title, hasNext, autoPlayEnabled)` 移除 `.stop` 的 `vjs-hidden`；若有下一集且頁面 `#autoPlay` checkbox 勾選，**站方自己會倒數 5 秒後自動觸發 `nextEpisode`**；沒有下一集時 `#nextEpisode` 會加上 `vjs-hidden`。
  - 閒置偵測（`idleDetector`：`window` 上的 `keydown/mousemove/click` 重置，預設 `idleSecond = 80*60`、`episodeCount: 4`）判定閒置時改呼叫 `showBreak()`：`#countDownTitle` 變成「畫面閒置過久，是否要繼續播放？」，**`#nextEpisode` 文字改為「繼續播放」**，不倒數。
  - 點 `#nextEpisode`：`preventDefault()` 後觸發 `nextEpisode` → `pushState("?sn=<nextVideoSn>")` 並關閉分級遮罩（SPA）。
  - 遮罩在 `seeked/seeking/playing` 時自動隱藏。
- 〔實測〕頁面上的自動播放開關：`<input id="autoPlay" type="checkbox" name="ani-checkbox" checked="">`（未登入預設勾選；值存於 localStorage 類儲存）。
- 對舊碼的意義：
  1. 站方已有「片尾自動下一集」，舊碼每秒點 `#nextEpisode` 與站方功能重疊，只是把 5 秒倒數縮短成 ≤1 秒。
  2. 閒置提示時，舊碼會點到「繼續播放」，等於繞過站方的閒置確認。這是否可接受，需使用者決定。
  3. 問答顯示時 `.stop` 仍是隱藏，舊碼不會誤點。
- 片尾實際畫面**未觀察**（需先同意分級並播完正片）。

## 6. `.season ul li a`（集數清單）〔實測＋原始碼〕

```html
<section class="season">
<ul><li class=""><a href="?sn=51914" data-ani-video-sn="51914">1</a></li> … <li class="playing"><a href="?sn=52977" data-ani-video-sn="52977">9</a></li></ul>
</section>
```

- sn=52977 時共 9 個連結；`href` 是相對路徑 `?sn=…`（舊 TS 版用 `href.split("=")[1]` 取 sn 仍可行，但建議用 `data-ani-video-sn` 或 `URLSearchParams`）。
- 目前播放集數：`li.playing`。
- 〔原始碼〕站方對 `document.querySelectorAll(".season a")` 綁 click，`preventDefault()` 後呼叫 `onVideoChange(dataset.aniVideoSn)` → SPA 換集。`anime_route.js` 也以 jQuery 代理 `#w-post-box` 內 `a[data-ani-video-sn]` 的 click。
- 〔實測〕點第 8 集後：`li.playing` 變成 `52976`。

## 7. 換集：SPA 還是整頁導覽 〔實測〕

點擊 `.season ul li a[data-ani-video-sn="52976"]`（15:42:52Z）後：

| 指標 | 結果 |
|---|---|
| `location.href` | 變為 `…animeVideo.php?sn=52976` |
| `document.title` | 變為「…[8] 線上看 - 巴哈姆特動畫瘋」 |
| 頁面 `load` 事件次數 | 仍為 1（未重新載入） |
| 先前設定的 `window.__t265marker` | 仍存在 |
| `<video>` 元素 | 同一個，src 換新 blob |
| `#adult`／`.R18` | 再次出現 |

- 結論：**換集是 SPA**（`history.pushState` + `window.AnimeRoute.triggerPageParamChange("animeVideo",{sn})`），userscript 不會重新執行。
- 〔實測〕按瀏覽器「上一頁」：URL 回到 `sn=52977`、仍無重新載入；但 5 秒後 `li.playing` 仍標示 `52976`（站方 `popstate` 只呼叫 `changeSrc`，集數清單高亮未同步）。新版判斷目前集數時，以 `location.search` 為準較可靠，不宜依賴 `li.playing`。
- 新版若要在換集後重套設定（例如速率），應監聽 `<video>` 的 `loadedmetadata`／`emptied` 或 `popstate`／URL 變化，而不是只在頁面載入時處理一次。

## 8. 站方原生快捷鍵 〔實測＋原始碼〕

鍵盤監聽（以 CDP `DOMDebugger.getEventListeners` 實測）：

| 目標 | 事件 | 來源 |
|---|---|---|
| `#ani_video` | `keydown`、`keyup` | `anime_player.js`（video.js 事件派送） |
| `window` | `keydown` | `anime_player.js` 的 `idleDetector`（只用來重置閒置計時） |
| `document` | 無 | — |

站方 `hotkeys` plugin（`player.hotkeys({volumeStep:.1, seekStep:5, enableMute:true, enableFullscreen:true, enableNumbers:true, alwaysCaptureHotkeys:true})`）的按鍵對應〔原始碼〕：

| 按鍵（`event.code`／`key`） | 動作 |
|---|---|
| `Space` | 播放／暫停；長按暫時 2 倍速 |
| `ArrowLeft`／`ArrowRight` | 倒退／快轉 5 秒 |
| `ArrowUp`／`ArrowDown` | 音量 ±10% |
| `0`–`9` | 跳到影片 0%–90% |
| `Shift+Comma`／`Shift+Period` | 播放速率降一級／升一級（速率清單：0.5、0.75、1、1.25、1.5、1.75、2） |
| `KeyM` | 靜音 |
| `KeyT` | 劇院模式（`vjs-indent-button`，title「劇院模式 (T)」） |
| `KeyF` | 點 `pageFullscreenToggle`（DOM 上即 `.vjs-fullscreen-control`，title「進入全螢幕 (F)」） |
| `KeyD` | 彈幕開關（title「關閉彈幕 (D)」） |

- 生效條件：`player.controls()` 為 true，且焦點在 `#ani_video`／`.vjs-tech`／`.vjs-control-bar`（`alwaysCaptureHotkeys:true` 時不限焦點，但事件仍需送到 `#ani_video` 才會收到）；焦點在 input／textarea 時不處理。`alwaysCaptureHotkeys` 會在第一次 `play` 時把焦點移到播放器。
- 〔實測〕頁面載入後 `document.activeElement` 即為 `VIDEO-JS#ani_video`。焦點在播放器時按 `f`：`document.fullscreenElement` 為 `HTML`（整頁全螢幕，不是只有播放器）；再按一次 `f` 會離開全螢幕。
- 〔實測〕按 `j`：`currentTime` 不變（站方沒有 J 鍵；當時在分級遮罩，舊碼也未載入）。
- 對新版的意義：
  - 舊 TS 版（commit `88aafa7` 之前）用 F 觸發 `.vjs-fullscreen-control` 點擊，監聽在 `document`。焦點在播放器時，`keydown` 會先由 `#ani_video` 處理再冒泡到 `document`，可能造成**站方切一次、腳本再切一次**而互相抵銷（未實測腳本，依事件冒泡推論）。目前 `src/ani-gamer-tools.tsx` 雖有「設定全螢幕切換鍵」選單與 `fullScanKey` 值，但**沒有任何實際處理程式**。
  - 站方已有速率鍵、快轉鍵；J 跳過 90 秒是站方沒有的功能。
  - 自訂按鍵處理應略過 input／textarea／contentEditable（例如彈幕輸入框 `#danmutxt`；站方對它的 keydown 有 `stopPropagation`）。

## 9. `.user-watch-list .click-area`（觀看紀錄）

- 〔實測〕首頁未登入：`.user-watch-list` 0 個、`.click-area` 0 個，頁面有登入連結（`a[href*="user.gamer.com.tw/login"]`）。
- **無法觀察**：需登入才會出現，登入為禁止事項。舊碼假設的「`href` 的 query string 只有 `sn=`」以及「`.user-watch-list` 為單筆紀錄容器」皆未驗證，需由使用者在已登入瀏覽器中提供 DOM 片段後再確認。

## 10. 全域物件 〔實測〕

| 項目 | 首頁 | 播放頁 |
|---|---|---|
| `typeof window.$` | `function` | `function` |
| `jQuery.fn.jquery` | `2.2.0` | `2.2.0` |
| `typeof window.requirejs` | `undefined` | `undefined` |
| `typeof window.define` | — | `undefined` |
| `typeof window.videojs` | `undefined` | `undefined` |
| `typeof window.animefun` | — | `object` |
| `window.AnimeRoute` | — | 存在（`anime_route.js`，程式碼中使用） |

播放器相關 script：`https://i2.bahamut.com.tw/build/js/anime_player.js?v=1795588961`、`https://imasdk.googleapis.com/js/sdkloader/ima3.js`、`https://i2.bahamut.com.tw/js/anime_route.js?v=1710236713`、`https://i2.bahamut.com.tw/js/anime.js?v=1766560921`。

## 11. 未能觀察／限制

| 項目 | 原因 |
|---|---|
| 正片播放、前置廣告實際畫面與 video 切換 | 需點 `#adult`（禁止） |
| 片尾遮罩、倒數、閒置提示實際畫面 | 同上，需播完正片 |
| 觀看紀錄 `.user-watch-list` | 需登入（禁止） |
| 付費／會員（`showCharge`）、需年齡驗證（`showAgeValidateOnly`，錯誤碼 1017）、需登入（1009／1016） | 原始碼可見這些分支，但未遇到對應影片 |
| 速率在換 src 後是否被重設 | 只依規格推論，未實測 |
| 截圖中文字 | headless 環境缺 CJK 字型，顯示為方框 |

站方 JS 版本參數（`v=2026120423`、`v=1795588961` 等）會變動，上述內部實作細節可能隨改版失效；新版應以 DOM／`<video>` 標準事件為主，不依賴站方私有方法。
