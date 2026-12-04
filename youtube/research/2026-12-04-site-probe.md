# YouTube 公開頁唯讀觀察與原生快捷鍵研究（T272）

- 日期：2026-12-04（實測時間約 15:45–16:15 UTC）
- 上層任務：T270；本文件只記錄環境事實，**不是**正式腳本規格，也沒有撰寫 `youtube/youtube-enhancer.user.js`。
- 舊腳本對照：`src/youtube-video-skip.tsx`（按 `h`，以 `#movie_player > div.html5-video-container > video` 的 `currentTime += OPTime`，預設 90 秒；`document` bubble 階段監聽 `keydown`）。
- 原始資料：`youtube/research/site-probe/`（探查腳本、`results.json`、`followup-results.json`、`initial-nav-results.json`、截圖）。

## 0. 結論摘要（給規格討論用）

| # | 事實 | 證據 | 對重寫的意涵 |
|---|---|---|---|
| 1 | YouTube 本身**沒有使用 `h` / `Shift+H`**：官方說明頁與站內 `Shift+?` 快捷鍵對話框都沒有 `h`；實測按 `h` 時間、播放狀態、音量、URL 都不變。 | 官方說明頁、`shortcuts-dialog.png`、`followup-results.json` `shortcutsDialog`／`playingKeys` | 預設觸發鍵 `h` 不會和 YouTube 衝突。若使用者改成 `j/k/l/f/t/i/m/c/0-9/,/./<,>/w/a/s/d/+/-/[/]` 等，就會撞到站內快捷鍵（見 §2）。 |
| 2 | 一般 watch 頁只有 **1 個** `#movie_player` 與 **1 個** `<video>`，舊 selector 能命中該 video。 | `results.json` `pages.watch.snap` | watch 頁沿用舊 selector 可行。 |
| 3 | **Shorts 頁有 2 個播放器、2 個 `<video>`**：`#shorts-player`（正在播放）與隱藏的 `#movie_player`（`readyState 0`、無 src）。**舊 selector 在 Shorts 會選到隱藏且未載入的 video**，不是正在播放的 Short。 | `pages.shorts.snap` | 若要支援 Shorts，必須依「目前可見／有載入的 player」選 video，不能寫死 `#movie_player`。是否支援 Shorts 需使用者決定。 |
| 4 | `window` capture 階段的 `keydown` 監聽器**一定比 YouTube 所有鍵盤監聽器先執行**；在那裡 `stopPropagation()`、`preventDefault()`、`stopImmediatePropagation()` 任一種都能讓 YouTube 不處理該鍵（以 `ArrowRight` 驗證）。 | CDP `getEventListeners`、`followup-results.json` `intercept` | 想「蓋掉」站內按鍵時，用 `window.addEventListener("keydown", fn, true)` 最穩；只處理 `h` 時不必攔截。 |
| 5 | 焦點在搜尋框時，`keydown` 只會到 `window`/`document` **capture**，到不了 `document` bubble（被搜尋框元件停止傳遞）；`event.target` 是 `input.ytSearchboxComponentInput`。YouTube 自己的快捷鍵此時不作用。 | `pages.watch.searchKeys` | 若改用 capture 監聽，**一定要自行排除可編輯目標**（`input`、`textarea`、`select`、`isContentEditable`），否則在搜尋框打 `h` 也會快轉。舊腳本是靠 bubble 階段「剛好」被擋掉。 |
| 6 | SPA 換片時 `#movie_player` 與 `<video>` **都是同一個元素（重用）**，`video.src`（blob URL）會換。事件順序：`yt-navigate` → `yt-navigate-start` → `yt-page-data-will-update` → `yt-player-updated` → `yt-page-data-fetched` → `yt-navigate-finish` → `yt-page-data-updated`。首次整頁載入**沒有** `yt-navigate-start`，但有 `yt-page-data-fetched`、`yt-navigate-finish`、`yt-page-data-updated`、`yt-player-updated`。 | `pages.watch.spa`、`pages.shorts.nextShort`、`initial-nav-results.json` | 純「按鍵時才查 video」的設計不需要追蹤換片；若要掛 UI 或快取 video，可用 `yt-navigate-finish` 重新取得。 |
| 7 | 廣告播放時，**同一個 `<video>`** 播放廣告：`video.duration` 是廣告長度（實測 10.021、14.921、15.041、38.021、94.461 秒），但 `#movie_player.getDuration()` 仍回傳正片長度；`#movie_player` 帶 `ad-showing`、`ad-interrupting` class。廣告結束後 `ad-showing` 消失，但 **`ad-created` 會留著**。 | `pages.watch.ads`、`run1`/`run2` | 若規格要「廣告時不動作」，判斷條件用 `.ad-showing`，不要用 `ad-created`。舊腳本在廣告中按 `h` 會直接改廣告 video 的 `currentTime`。 |
| 8 | 直播的 `video.currentTime`／`duration`／`seekable` 是**媒體時間軸**（例：currentTime≈46796、duration≈50390、seekable [0, 50390]），和 player API 的串流時間不同（`getCurrentTime()`≈9274506）；兩者差值等於 `getProgressState().offset`。`video.seekable.end` **不是直播即時邊緣**（API 的 `isAtLiveHead` 為 true 時，`video.seekable.end` 仍比 currentTime 大約 3600 秒）。在直播邊緣做 `currentTime += 90`：一次被拉回（46794→46790），另一次 800ms 內停在 +90（未再追蹤）。 | `pages.live`、`run1/results.json` `pages.live.skip` | 直播上「快轉 N 秒」的行為不可靠，需規格決定：直播停用、或改用「跳到即時」等其他行為。 |
| 9 | `/embed/` 頁沒有 `ytd-app`，但同樣有 1 個 `#movie_player`、1 個 video，舊 selector 能命中；iframe 內 `j/l/k` 可用、`h` 無作用。焦點在 iframe 時，外層頁面的 `document.activeElement` 是 `IFRAME`，按鍵事件只進 iframe 文件。 | `pages.embed` | `@match https://www.youtube.com/*` 會比對到 `www.youtube.com/embed/*`（含被嵌入的 iframe），除非加 `@noframes`。是否支援嵌入播放器需規格決定。`youtube-nocookie.com` 不在舊 `@match` 內，本次未測。 |
| 10 | 播放器 API（`#movie_player` 元素上的方法）在 watch、Shorts（`#shorts-player`）、embed 皆存在：`getCurrentTime`、`getDuration`、`seekTo`、`seekBy`、`getVideoData`、`getPlayerState`、`getProgressState`、`isAtLiveHead`、`seekToLiveHead` 皆為 `function`。 | `snap.player_api` | 這些是**頁面主世界**中、非公開文件化的內部方法（不是 IFrame Player API 文件內容）；使用需要 `unsafeWindow` 或 `@grant none`，且隨時可能變動。在已緩衝範圍內，直接寫 `video.currentTime` 與 `seekBy`／`seekTo` 結果一致，舊作法本身可行。 |

## 1. 方法與環境

- 瀏覽器：既有 Playwright 1.64.1 + Chromium 153.0.8010.12（`/home/ansible/.cache/ms-playwright/chromium-1243/...`），**headless**、Linux x86_64，UA 含 `HeadlessChrome`。未下載瀏覽器、未登入、每次使用全新 context，結束時直接關閉，不保存 storageState／cookie。
- 地區／語系：`locale zh-TW`、`timezoneId Asia/Taipei`；YouTube 介面顯示 TW。未出現同意頁或 CAPTCHA／「確認你不是機器人」頁。
- 為觀察自動播放加了 `--autoplay-policy=no-user-gesture-required`（與一般使用者瀏覽器不同）。
- 觀察碼以 `context.addInitScript` 注入（等同極早的 `document-start`），只加 `keydown` 監聽與 `yt-*` 事件記錄，不改站內行為（除 §3 的攔截實驗，用完即移除）。
- 監聽器清單以 CDP `DOMDebugger.getEventListeners` 取得；清單中 script id `4`／`672` 與行 16 是本探查注入的監聽器，不是 YouTube 的。
- 影片來源：由搜尋結果頁（`/results?search_query=lofi+music`）實際取得的公開影片，不猜 ID。
  - 一般 watch：`n61ULEU7CO0`（約 6 小時的 VOD；第 1 輪用 `BCxTQq0UiFs`）
  - 直播：`rFZHOHl-L8A`（搜尋結果標示「直播」，`getVideoData().isLive === true`）
  - Shorts：開 `https://www.youtube.com/shorts`，由站方導到隨機 Short（各輪不同，例 `mRZVhiEwQb4` → `KMFv7n4Me9Q`）
  - embed：`/embed/n61ULEU7CO0`（直接開；以及用 Playwright `route` 偽造 `https://example.com/host` 宿主頁，iframe 嵌入，未連線 example.com）
- 執行輪次：
  - `run1/results.json`：第 1 輪。**watch 測試時正在播廣告，按鍵結果無效**；且當時探查腳本對廣告中的 video 做了 `pause`／設定 `currentTime`（含 `+= 90` 與設到結尾），等於在未登入狀態下意外快轉了廣告。發現後已修正腳本：之後所有操作前都先檢查 `.ad-showing`，有廣告就等它自然播完，不操作。
  - `run2/results.json`：第 2 輪；按鍵前以直接寫 `video.currentTime` 重設位置，導致播放器狀態異常（見 §6 限制），按鍵數據改看 API 時間。
  - `results.json`（最終輪）與 `followup-results.json`、`initial-nav-results.json`：本文主要依據。
  - 截圖只保留最終輪（`watch.png`、`shorts.png`、`live.png`、`embed-direct.png`、`embed-iframe.png`、`shortcuts-dialog.png`），截圖中無登入帳號資訊。

## 2. YouTube 官方快捷鍵

### 2.1 官方說明頁（一手來源）

來源：<https://support.google.com/youtube/answer/7631406?hl=en>（以 SearXNG 搜尋、Crawl4AI 擷取，2026-12-04）。

重點節錄：
- 「If you're using the new computer experience, you must click the video player before using keyboard shortcuts.」
- `k` 播放／暫停；`m` 靜音；`j` 倒退 10 秒；`l` 快轉 10 秒；「Left/Right arrow on the seek bar」±5 秒；「Up/Down arrow on the seek bar」音量 ±5%；`Ctrl+←/→` 章節；`.` `,` 暫停時逐格；`Home/End`；`1`–`9` 跳到 10%–90%；`0` 回開頭；`/` 搜尋框；`f` 全螢幕；`c` 字幕；`Shift+N`／`Shift+P` 下一部／上一部；`i` 迷你播放器；`Shift+?` 顯示快捷鍵清單。
- 擷取出的表格有兩列文字遺失按鍵符號（「Speed up / Slow down the video playback rate」），由站內對話框補足為 `Shift+.`（`>`）與 `Shift+,`（`<`）。

### 2.2 站內 `Shift+?` 對話框（zh-TW，實測）

`followup-results.json` → `shortcutsDialog`，截圖 `shortcuts-dialog.png`。列出：`k`、`j`、`l`、`Shift+p`、`Shift+n`、`,`、`.`、`Shift+,`、`Shift+.`、`0..9`、`Ctrl+←/→`、`f`、`t`（劇院模式）、`i`、`Esc`、`m`、`c`、`+`、`-`（字幕字型）、`w/a/s/d`（全景影片平移）、數字鍵盤 `+`／`]`、`-`／`[`（全景縮放）。**沒有 `h`。** 官方說明頁未列 `t` 與全景鍵，站內對話框有。

### 2.3 實測按鍵行為（未登入、headless）

| 按鍵 | watch（焦點 body） | watch（焦點 `#movie_player`） | Shorts（焦點 body） | 直播 | embed iframe |
|---|---|---|---|---|---|
| `h` / `Shift+H` | 無變化 | 無變化 | 無變化 | 無變化 | 無變化 |
| `j` | −10 秒 | −10 秒 | −10 秒（從 3 秒夾到 0） | 約 −10 秒（實測 −12.46） | −10 秒 |
| `l` | +10 秒 | +10 秒 | +10 秒 | +10 秒 | +10 秒 |
| `k` | 播放／暫停切換 | — | 播放／暫停切換 | — | 播放／暫停切換 |
| `←` / `→` | −5／+5 秒 | `→` +5 秒 | −5（夾到 0）／+5 秒 | — | — |
| `↑` / `↓` | **不改音量**，頁面捲動（`↓` scrollY 0→40） | 音量 100→95→100 | — | — | — |
| `5` | 跳到 50%（API 時間 60→11128.93，片長 22257.86） | 跳到 50% | **無作用** | — | — |
| `0` | 回到 0 | — | — | — | — |

註：
- 「焦點 body」是以 `document.activeElement.blur()` 達成，沒有點擊播放器；左右方向鍵與數字鍵在 body 焦點下仍生效，與官方說明「must click the video player」不完全一致。上下方向鍵在 body 焦點下會捲動頁面而非調音量。
- 焦點在 `#movie_player` 時，`j/l/→/5` 的事件到 `document` bubble 時已是 `defaultPrevented === true`（播放器在 `#movie_player` 自身 bubble 監聽並 `preventDefault`）；焦點在 body 時 watch 頁不會 `preventDefault`，Shorts 頁 `j/l/←/→` 則在 `window` bubble 時才看到 `defaultPrevented`。

## 3. `keydown` 監聽階段與攔截

### 3.1 YouTube 掛的鍵盤監聽器（watch 頁，CDP）

| 目標 | 類型／階段 | 來源 |
|---|---|---|
| `window` | `keydown`/`keyup` bubble | YouTube 主程式 `kevlar_base_sync_mod_chunk` |
| `document` | `keydown` **capture** | YouTube 主程式 |
| `document` | `keydown` bubble ×3、`keyup` bubble ×2 | `player_ias.vflset/zh_TW/base.js`（2 個）、YouTube 主程式 |
| `body` | `keydown`/`keypress`/`keyup` capture、passive | 匿名 script（id 411/417，非 youtube.com URL） |
| `#movie_player` | `keydown`/`keyup` bubble | `player_ias.vflset/.../base.js` |
| `<video>`、`html`、`ytd-app` | 無 | — |

- 不同輪次拿到的 bundle 檔名不同（player `4478f82b` vs `fa94eaa9`；主程式 `ytmainappweb...m=late,app` vs `r_main_module,kevlar_base_sync_mod_chunk`），表示站方會換版或做實驗分流，不應依賴特定 script 或行號。
- Shorts 的 `#movie_player` 與 watch 相同；`document` 層多一個主程式 bubble 監聽。

### 3.2 事件到達順序（`results.json` 的 `reached`）

body 焦點按一般鍵時，四個觀察點都收得到：`window-capture` → `document-capture` → `document-bubble` → `window-bubble`，YouTube 沒有 `stopPropagation`（watch、Shorts、直播、embed 皆同）。

### 3.3 攔截實驗（`followup-results.json` → `intercept`，`ArrowRight`，暫停在 4 秒）

| 我方監聽方式 | YouTube 是否快轉 5 秒 |
|---|---|
| 不攔截 | 是（4→9） |
| `window` capture + `stopPropagation()` | 否 |
| `window` capture + `preventDefault()` | 否（YouTube 會略過已 `defaultPrevented` 的事件） |
| `window` capture + `stopImmediatePropagation()` | 否 |
| `document` capture（在 YouTube 自己的 document capture 監聽**之後**才註冊）+ `stopPropagation()` | 否 |

`results.json` 的 watch 也有相同結論：`window` capture `stopPropagation` 後事件只到 `window-capture`，`l` 不再快轉；`preventDefault` 後 `l` 不快轉。

推論：YouTube 實際處理快捷鍵的是 bubble 階段監聽器，所以任何 capture 監聽都能先攔到。依 DOM 規格，`window` capture 必定早於 `document` capture；同一節點上同階段則依註冊先後，Tampermonkey 若是 `document-idle` 注入，`document` capture 會排在 YouTube 的 document capture 後面。`window` capture 不受注入時機影響。

## 4. 焦點、輸入框、contenteditable、Shadow DOM

- 搜尋框：selector `input[name="search_query"]` 與 `yt-searchbox input` 都命中（舊的 `input#search` **已不存在**）。實際元素 `input.ytSearchboxComponentInput.yt-searchbox-input.title`，外層 `yt-searchbox` → `div#center.ytd-masthead`。
  - 焦點在搜尋框按 `h/k/j/5`：輸入框值變為 `hkj5`，影片時間與播放狀態不變。
  - 事件只到 `window-capture`、`document-capture`，**沒有**到 `document-bubble`、`window-bubble`。
  - `event.target` 與 `composedPath()[0]` 都是該 `input`；`composedPath` 為一般 light DOM 祖先鏈，沒有 shadow root。
- Shadow DOM：watch、Shorts、直播、embed 頁 `document.querySelectorAll("*")` 中 `shadowRoot` 非 null 的元素數皆為 **0**（未登入、桌面版）。所以本次觀察到的 `event.target` 不會被 retarget；但無法保證登入後的元件或未來版本仍沒有 open／closed shadow root，判斷可編輯目標時建議以 `composedPath()[0]` 為準。
- 留言區：有 `ytd-comments` 與 `#simplebox-placeholder`，但未登入時**頁面上沒有任何 `[contenteditable]`**（計數 0）。按規則不點擊、不登入，所以**沒有觀察到**留言 contenteditable 的實際 `event.target`／`composedPath`。直播聊天室輸入框同樣需要登入，未觀察。

## 5. SPA 換片與 video 重用

- watch → 播放清單下一部（點擊 `#secondary` 中的 `/watch?v=` 連結）：
  - `samePlayerElement: true`、`sameVideoElement: true`、舊 video `isConnected: true`；`video.src` blob URL 換新。
  - 事件（target）：`yt-navigate`（點擊元件、`yt-playlist-manager`）→ `yt-navigate-start`（`ytd-app`，detail keys `endpoint, pageType, url, reload, noProgressBar`）→ `yt-page-data-will-update`（`ytd-watch-flexy`）→ `yt-player-updated`（`ytd-player`，detail 為 `null`；此時 `location.href` 已是新網址、video src 已換）→ `yt-page-data-fetched`（`ytd-app`，`pageData`）→ `yt-navigate-finish`（`ytd-app`，`endpoint, pageType, fromHistory, response, navigationDoneMs`）→ `yt-page-data-updated`（`ytd-page-manager`，`pageType`）。
- Shorts → 下一則（`ArrowDown`）：URL `/shorts/A` → `/shorts/B`，同一個 `#shorts-player` video 重用，事件組相同（順序為 `... yt-page-data-fetched → yt-page-data-updated → yt-navigate-finish`，後兩者先後與 watch 不同）。所以 Shorts 的 `↓` 是換下一則，不是捲動。
- 首次整頁載入（`initial-nav-results.json`）：watch 為 `DOMContentLoaded`（此時 `#movie_player video` 已存在）→ `load` → `yt-page-data-fetched` → `yt-navigate-finish` → `yt-page-data-updated` → `yt-player-updated`；首頁沒有 `yt-player-updated`。兩者都**沒有** `yt-navigate-start`。
- `History.prototype.pushState`／`replaceState` 的包裝在整個 SPA 換頁過程中**沒有記錄到任何呼叫**（原因未查明），不要依賴 hook `pushState` 來偵測換片。`window.navigation`（Navigation API）存在，但沒有完成 SPA 下 `navigate` 事件的驗證（首頁未登入時找不到可點的影片連結）。
- 未測：Tampermonkey `window.onurlchange`／`urlchange`（需 `@grant window.onurlchange`，見 §7）。

## 6. duration／seekable／播放狀態

| 情境 | `video.duration` | `video.seekable` | player API |
|---|---|---|---|
| VOD 正片（n61ULEU7CO0） | 22257.861 | [0, 22257.861] | `getDuration()` 22257.861；`isLive false` |
| 廣告中（同一 video 元素） | 廣告長度（10.021／14.921／15.041／94.461） | 廣告範圍（例 [0, 94.461]） | `getDuration()` 仍為正片長度（6175、22258），`getCurrentTime()` 0 |
| 直播（rFZHOHl-L8A） | 50390（有限值，不是 `Infinity`） | [0, 50390] | `getCurrentTime()`≈9274506、`getDuration()`≈9278101；`getProgressState()`：`seekableStart`≈9231321、`seekableEnd`≈current、`offset`≈9227711.5、`isAtLiveHead true` |
| 直播的廣告 | 38.021 | [0, 38.021] | `isLive true` |
| Shorts | 106.361／134.721 等 | [0, duration] | `#shorts-player` 有同樣 API；`#movie_player.getDuration()` 為 0 |
| embed 未播放 | `NaN` | 空 | `getDuration()` 22258 |

舊作法（直接寫 `video.currentTime`）在已緩衝範圍內（buffered [0, 30.43]）的結果：
- `video.currentTime += 8`：video 與 API 時間都 +8。
- `seekBy(-5)`、`seekTo(getCurrentTime()+5, true)`：video 與 API 一致。
- 直接寫 `currentTime = 4` 後按 `→`：4→9，YouTube 內部時間有跟上。

**環境限制（重要）**：在這個 headless 環境中，seek 到未緩衝位置（例如 300 秒、50% 處）後，播放器長時間停在 buffering（`getPlayerState() === 3`、`readyState 1`），有時甚至重置為未開始（`state -1`、`readyState 0`、`video.currentTime 0`、`duration NaN`），而 API 的 `getCurrentTime()` 仍回報目標時間。所以**無法在本環境驗證「播放中 `currentTime += 90` 跨出緩衝範圍」是否會像真實瀏覽器一樣順利續播**；這是 headless／自動化環境下串流載入的問題，不能直接推論為 YouTube 在一般瀏覽器的行為。第 2 輪曾在這種狀態下看到 `←` 讓時間 +5 的異常，也是這個原因，數據不採用。

超過結尾（`currentTime = duration + 100`）：只在第 1 輪對**廣告** video 意外執行過（結果 `currentTime === duration`、`ended true`），正片沒有可靠數據。

## 7. Tampermonkey 相關文件（Context7：`/websites/tampermonkey_net_documentation_php`，來源 tampermonkey.net/documentation.php）

- `@run-at document-start`：盡早注入；`document-end`：`DOMContentLoaded` 時或之後；`document-idle`：`DOMContentLoaded` 之後，**未寫 `@run-at` 時的預設值**。
- `GM_registerMenuCommand(name, callback, options_or_accessKey)`：回傳 menu id；`options`（v4.20+）含 `id`（v5.0+，傳入既有 id 可更新該項）、`accessKey`、`autoClose`（預設 `true`）、`title`、`clickedFrame`。來自不同 frame 的同名同 title、同 accessKey 項目會合併；預設會在每個註冊的 frame 執行 callback。v4.14 起 callback 參數為 `MouseEvent | KeyboardEvent`。
- `GM_getValue(key, default)`／`GM_setValue(key, value)`；`GM_addValueChangeListener(key, (key, old, new, remote) => {})` 可同步其他分頁的設定變更。
- `@grant none` 會停用沙盒，此時沒有 `GM_*`（只有 `GM_info`）；要同時用 `GM_*` 與頁面主世界的 `#movie_player.seekBy` 等方法，需 `@grant unsafeWindow`。
- `@noframes`：只在最上層頁面執行，不進 iframe。
- `window.onurlchange`：需 `@grant window.onurlchange`，`window.onurlchange === null` 時代表支援，可監聽 `urlchange`（供 SPA 使用）。本次未在 Tampermonkey 中實測。

## 8. 沒觀察到／限制（誠實列出）

1. 不是 Tampermonkey 環境：觀察碼是 Playwright init script，執行於頁面主世界；Tampermonkey 沙盒（isolated world）中 DOM 事件可共用，但 `CustomEvent.detail` 這類物件在沙盒內是否可讀、`#movie_player` 上的方法是否可直接呼叫（通常需 `unsafeWindow`），**都未實測**。
2. 只測 Chromium（headless），**未測 Firefox**、Safari、Edge，也未測有畫面的一般 Chrome（環境無 Xvfb）。
3. 未登入：留言／聊天室 contenteditable、登入後介面、Premium（無廣告）情境都沒有觀察到。
4. headless 下 seek 到未緩衝位置會卡住（§6），播放中 `+= 90` 的實際續播行為與「超過片長」的正片行為沒有可靠結果。
5. 廣告為隨機出現：本次觀察到前置廣告（可略過按鈕存在、`.video-ads`／`.ytp-ad-module` 各 1 個子元素、出現 `.ytp-ad-player-overlay` 系列元素），沒有觀察到片中廣告、疊加式廣告或 Shorts 廣告的 DOM。廣告的略過按鈕 selector 是以多個候選合併查詢，未逐一確認是哪一個命中。
6. 直播 `currentTime += 90` 的兩次結果不同（被拉回 vs 停在 +90），樣本太少，只能說「不可靠」。
7. `pushState` hook 沒記錄到呼叫、Navigation API `navigate` 事件未驗證。
8. `youtube-nocookie.com`、`m.youtube.com`、`music.youtube.com` 都未測。
9. 第 1 輪曾意外在廣告中改動 video 時間（§1），已修正並記錄；之後各輪皆在 `.ad-showing` 時不操作。

## 9. 待使用者／調度者決定的事項

1. 是否支援 Shorts？若支援，要選「目前可見、已載入的 `.html5-video-player` 內的 video」，並注意 Shorts 上數字鍵無作用、`↓` 是下一則。
2. 是否在 embed iframe 中運作（是否加 `@noframes`）？
3. 直播時 `h` 的行為：停用、照樣 `+N` 秒、或其他？
4. 廣告中按 `h` 的行為：建議規格明確寫「`.ad-showing` 時不動作」或另行決定；舊版會改動廣告 video 時間。
5. 監聽階段：維持舊版 `document` bubble，還是改 `window` capture＋自行排除可編輯目標與修飾鍵？若允許使用者把觸發鍵改成站內已用的鍵，是否要攔截站內行為？
6. 跳轉實作：直接寫 `video.currentTime`（舊版，免 `unsafeWindow`）或呼叫 `#movie_player.seekBy`（非公開 API，需 `unsafeWindow`）？本次在緩衝範圍內兩者結果一致。

## 10. 重跑方式

```bash
cd /home/ansible/.herdr/worktrees/tampermonkey-typescript/feat-youtube-native
node youtube/research/site-probe/probe.mjs            # 約 7–10 分鐘，產生 results.json 與截圖
node youtube/research/site-probe/probe-followup.mjs   # 約 2 分鐘，產生 followup-results.json、shortcuts-dialog.png
node youtube/research/site-probe/probe-initial-nav.mjs # 約 1 分鐘，產生 initial-nav-results.json
```

搜尋結果、廣告、Shorts 推薦都會變動，重跑的影片與數值不會完全相同。
