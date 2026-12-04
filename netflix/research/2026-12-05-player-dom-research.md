# Netflix 播放器 DOM 與選擇器研究（T291）

- 研究日期：2026-12-05（Asia/Taipei；Playwright 探查時間戳為 UTC 2026-12-04T16:35–16:40）
- 研究者：nf-dom（pane w3K:p4），ORCHESTRATION_ID `orch-netflix-20261205`
- 範圍：只做研究，不提出實作。**沒有登入、沒有建立帳號、沒有輸入任何憑證**，所以研究者**沒有親眼看到** `/watch/<id>` 播放器的 UI。播放器相關結論來自：
  1. Netflix 官方說明中心與 About Netflix；
  2. 2026 年仍在維護的公開原始碼（GitHub 擴充套件、Greasy Fork 腳本），都固定在 commit SHA；
  3. 一份公開的 2026-10 實站 probe 結果（第三方作者自己登入帳號實測）；
  4. 未登入時 netflix.com 公開頁面會載入的 Cadmium playercore 原始碼（`cadmium-playercore-6.0066.291.911.js`），在本機 grep。
- 證據目錄：`netflix/research/dom-evidence/`

| 檔案 | 內容 |
| --- | --- |
| `sources.md` | 所有第三方原始碼與議題的 URL、commit SHA、日期與摘要（下文以 S1a、S2a 這類編號引用） |
| `help-center-excerpts.md` | Netflix 說明中心、About Netflix、使用條款的原文摘錄（下文以 H1–H7 引用，對應該檔 §1–§7） |
| `cadmium-excerpts.txt` | Cadmium playercore 的 grep 摘錄，含 sha256（下文以 C[A]–C[F] 引用） |
| `probe-public.mjs` → `probe-public.json` | 未登入公開頁的唯讀 Playwright 探查腳本與結果（下文以 P 引用） |

> 可信度標示：**高** = 官方文件，或多個 2026 年仍維護的獨立來源一致，或有可重現的程式碼證據；**中** = 單一可信來源，或屬於從原始碼推論；**低** = 傳聞或間接證據；**未驗證** = 找不到直接證據，需要用登入帳號實測。
>
> 「來源」一律寫 ID，ID 會對應到 `sources.md` 中附 commit SHA 與日期的 URL。

## 結論摘要

1. **舊腳本用的三個 data-uia 在 2026 年仍然正確**：`player-skip-intro`、`next-episode-seamless-button`、`next-episode-seamless-button-draining`，2026-08 到 2026-11 都還有多個獨立專案在用（高）。舊腳本漏掉了 `player-skip-recap` 與 `player-skip-preplay`（前情提要）。
2. **data-uia 不隨語系改變**，aria-label 與按鈕文字則會隨語系改變。所以 data-uia 應作為主要選擇器，aria-label 不適合用來 fallback（高）。
3. **換集是 SPA 內切換**（Navigation API `replace` 到 `/watch/<新 id>`，不整頁重載），而且**每一集都會換一個新的 `<video>` 元素**。舊碼只抓一次 `document.querySelector("video")`，並且用 `lastSpeedApplied` 避免重設，所以換集後速度不會重新套用（中高）。
4. **Netflix 可能把 `video.playbackRate` 改回去**：Cadmium 內部有自己的 playbackRate 狀態，狀態變動時會回寫 `<video>.playbackRate`；videospeed 維護者也確認過 Netflix 會把速度強制拉回 1.0x（中）。實作時需要監聽 `ratechange`、`loadedmetadata`、`playing`，並重新套用速度。
5. **Netflix 原生速度只有 0.5／0.75／1／1.25／1.5**（官方），**含廣告方案的網頁瀏覽器不提供調速**（官方）。Cadmium API 的 `setPlaybackRate` 預設最多只能到 2x（原始碼）。
6. **直接寫 `video.playbackRate` 與呼叫 Cadmium `setPlaybackRate`**：前者不必取得頁面內部物件，但可能被 Netflix 蓋掉；後者需要 `unsafeWindow`，屬於無文件 API，上限 2x。**兩者都不涉及 DRM**。要絕對避免的是寫 `video.currentTime`（會觸發 M7375 錯誤）。
7. **官方快捷鍵**：Space、Enter、F、Esc、←、→、↑、↓、M、**S（略過片頭）**；Cadmium 還有 Ctrl+Alt+Shift+D／Q／L／E／T／B 等除錯組合鍵。日後設計快捷鍵要避開這些鍵。
8. **自動下一集**：片尾會先出現 `-draining`（倒數中），倒數結束或中斷後變成 `next-episode-seamless-button`。立即點擊會**放棄這集剩下的片尾**，官方明講選了 Watch Credits 以外的選項就不能再看片尾。這是彩蛋風險。電影和最終集沒有這兩顆按鈕。

---

## 1. 跳過簡介、前情提要、片尾與「觀看片尾字幕」按鈕

### 1.1 data-uia 對照表

| 功能 | data-uia（主要） | 2026 年狀態 | 來源 | 可信度 |
| --- | --- | --- | --- | --- |
| 跳過簡介（Skip Intro） | `player-skip-intro` | 仍在用 | S1a（2026-11-29）、S1b（2026-11-03）、S1h（2026-10-26）、S1j（2026-05-08）、S1k、S1n（2026-11-26）、S1g 的 `nativeControls` | 高 |
| 跳過前情提要（Skip Recap） | `player-skip-recap` | 仍在用 | S1a、S1h、S1j、S1k、S1n、S1g | 高 |
| 跳過前情提要（另一種型態，名稱為 preplay） | `player-skip-preplay` | 仍在用；S1a、S1h、S1k 都當作 recap 處理 | S1a、S1h、S1k；S1i 有對應 class `.watch-video--skip-preplay-button`，作者註解「不確定作用」 | 中（實際出現的時機未驗證） |
| 下一集（倒數中） | `next-episode-seamless-button-draining` | 仍在用 | S1a（名稱為 `skipCredits`）、S1b、S1h、S1i、S1j、S1n、S2a（2026-10 實測） | 高 |
| 下一集（倒數結束，或沒有倒數） | `next-episode-seamless-button` | 仍在用 | S1b、S1f（2026-09 實測）、S1h、S1i、S1n、S2a | 高 |
| 觀看片尾字幕（Watch Credits） | `watch-credits-seamless-button` | 仍在用 | S1a、S1b（`^=` 前綴比對）、S1f、S1i、S1k、S1n、S2a | 高 |
| 「您還在看嗎？」繼續播放 | `interrupt-autoplay-continue` | 仍被引用，但 S2a 實測時沒有出現 | S1a、S1b、S1h、S1n；S2a 註明「not observed」 | 中（超出舊腳本範圍，只列出供參考） |
| 控制列「下一集」按鈕 | `control-next` | 存在，但只代表控制列可見，**不是片尾訊號** | S1f、S2a | 高 |
| 電影／最終集的片尾畫面 | `postplay-player-space`、`postplay-back-to-browse`、`countdown-timer`、`postplay-preview-action` 等 | 存在 | S1f（2026-09 實測）、S2f（fixture） | 中 |
| 速度選單按鈕 | `control-speed` | 控制列可見時存在 | S1f；S1a 註解指出含廣告方案沒有這個按鈕 | 中 |
| 其他少見候選 | `next-episode-button`（S1n）、`next-episode-btn`（S2f） | 只有單一來源，未實測 | S1n、S2f | 低（未驗證） |

### 1.2 不同語系是否一致

- data-uia 不受語系影響：S1f 是在波蘭語介面（集數顯示為 `O1`，O = odcinek）擷取，仍然得到 `video-title`、`control-speed`、`next-episode-seamless-button` 等英文識別字。S1d 的回報者使用 pt-BR 介面，用同一組 data-uia 選擇器也能重現；S1a 在 `getTitle()` 的註解中舉了德文（`Flg. 1`）與英文的例子，刻意不依賴語言關鍵字。可信度：**高**。
- **aria-label／按鈕文字會隨語系改變**：S1b、S1m、S1n 的 fallback 都寫死英文 `aria-label="Skip Intro"`、`"Skip Recap"`、`"Continue Playing"`，所以在 zh-TW 介面不會命中（推論）。舊 class 名稱 `.skip-credits`、`.PlayerControls--skip-intro`、`.WatchNext-autoplay` 屬於 2018–2020 年的舊版播放器，S1e 的時間線顯示這段期間已經逐步改成 data-uia。可信度：**中**。
- zh-TW 介面的實際按鈕文字（例如「略過片頭」、「下一集」）：**未驗證**。H1 的 zh-TW 說明頁把功能稱為「略過片頭」。

### 1.3 S1f 的 data-uia 全清單（2026-09，實際播放中擷取）

- 控制列隱藏時：`player`、`video-canvas`、`watch-video`、`watch-video-player-view-minimized`、`notification-manager-toast-group`、`botLink`、`loc`
- 控制列可見時新增：`controls-standard`、`controls-time-remaining`、`video-title`、`timeline`、`timeline-bar`、`timeline-knob`、`control-play-pause-pause`、`control-next`、`control-episodes`、`control-back10`、`control-forward10`、`control-speed`、`control-volume-off`、`control-audio-subtitle`、`control-fullscreen-enter`、`control-nav-back`、`control-flag`
- 集數片尾：`next-episode-seamless-button`、`watch-credits-seamless-button`、`nfplayer-exit`、`control-nav-back`

注意：`video-title`、`controls-standard` 只有在控制列可見時才會掛載，大約幾秒沒有移動滑鼠就會卸載（S1f）。所以不能把它們當成「正在播放」的訊號。

### 1.4 近期變動時間線

| 時間 | 變動 | 來源 |
| --- | --- | --- |
| 2020-01 | 開始出現 `[data-uia^="next-episode-seamless-button"]` 與 `.draining` | S1e `da0631f0` |
| 2021-10 | 跳過簡介改用 `[data-uia="player-skip-intro"]`、`.watch-video--skip-content > button`（新版 `watch-video` 播放器） | S1e `70703943` |
| 2022-05 | 新增 `interrupt-autoplay-continue`、`watch-credits-seamless-button` | S1e `d8fd4167`、`17f2dc93` |
| 2025-03 | 使用者要求腳本支援 `-draining` 變體 | S2g |
| 2026-08～11 | 多個專案仍沿用同一組 data-uia，沒有看到改名；變動的是「點擊方式」與「防止重複換集」（見 1.5） | S1a、S1b、S1d、S1n |

結論：從 2022 年到 2026-11，主要 data-uia 都沒有改名（**高**）。但 Netflix 沒有承諾這些值是 API（S2b：「The `data-uia` selectors are UI hooks, not an API」），還是要保留 fallback 和失效偵測。

### 1.5 點擊方式（`.click()` 是否有效）

- 多數腳本直接呼叫 `element.click()`，例如 S1a、S1j、S1n。
- S1c（2026-11）在 MAIN world 檢查 React props：如果某些 Netflix 控制項用的是 `onPointerDown`，就送 `pointerdown`，否則用 `click()`。S1i 則直接呼叫 React fiber 的 `memoizedProps.onClick()`。
- S1f 指出 `control-episodes` 能正常回應合成的 `.click()`，但滑鼠移動只認 `pointermove`。
- 推論：`.click()` 對跳過與下一集按鈕**大致可用**，但部分控制項可能只綁了 pointerdown。可信度：**中**。zh-TW 實站上 `.click()` 是否觸發每一顆按鈕：**未驗證**。
- **重複點擊會連跳兩集**（S1d，2026-11）：同一個動作命中多個選擇器、各點一次，或點擊後重試，在下一集掛載後就會點到新一集的按鈕。S1b 的修正方式是每次掃描只執行一個動作、記住已點過的元素、設 2 秒 action lock 與 4 秒 advance lock，並且只在 `duration - currentTime <= 10` 時才點下一集。

---

## 2. 換集、video 元素與 playbackRate 重設

### 2.1 換集是否為 SPA

| 結論 | 來源 | 可信度 |
| --- | --- | --- |
| 整個 netflix.com 是 SPA；`/watch/<數字 id>` 每集一個 id | S1f、S2b | 高 |
| 自動播放下一集、點擊下一集、手選集數時，都是 **Navigation API `replace`** 到 `/watch/<next>?trackId=…`，**不會整頁載入**；包裝 `history.pushState/replaceState` **偵測不到** | S2a（2026-10-23 實測） | 中高（單一實測，但有方法說明） |
| 換集後按瀏覽器「上一頁」會直接離開 `/watch`，`history.length` 不變 | S2a | 中 |
| 未登入時開啟 `/watch/80077209`，會依序 301 → `/title/80077209` → `/title/80057281` → `/tw/title/80057281`，看不到播放器 | P（`probe-public.json` → `pages[2].mainDocs`） | 高（只代表未登入的情況） |

實作含意：油猴腳本只會在第一次載入文件時執行。偵測換集要靠輪詢 `location.pathname`、監聽 `navigation` 的 `navigate`／`currententrychange`，或監看 DOM／`<video>` 被替換；不能只靠包裝 `history`。`@match` 必須涵蓋 `https://www.netflix.com/*`（從瀏覽頁進入播放頁時不會重新載入），不能只寫 `/watch/*`。

### 2.2 `<video>` 元素是否被替換

| 結論 | 來源 | 可信度 |
| --- | --- | --- |
| **每一集都是新的 `<video>` 元素**，舊元素觸發 `emptied`；`ended` 沒有觸發 | S2a（實測） | 中高 |
| 換集空窗：自動播放約 0.1 秒、手選集數最長約 2.3 秒，期間沒有 `<video>` | S2a | 中 |
| 電影片尾的 `video.ended` 也不會觸發，影片會在 post-play 畫面背後繼續播放 | S1f | 中 |
| 瀏覽頁、標題頁也有預告片 `<video>`（未登入的標題頁實測有 2 個 `<video>`） | P（`pages[1].dom.videoCount = 2`）、S1f、S1p（忽略 `.preview-video`、`.billboard-row`） | 高 |
| 主要影片可以用 `.watch-video video`、`[data-uia="video-canvas"] video` 縮小範圍 | S1b、S1n、S1h | 中高 |

實作含意：舊碼的 `document.querySelector("video")` 在瀏覽頁可能抓到預告片，在換集後也可能抓到即將移除的舊元素。需要限定在 `/watch/` 路徑與 `.watch-video` 範圍內，並在元素替換時重新綁定事件。

### 2.3 Netflix 會不會重設 playbackRate

| 結論 | 來源 | 可信度 |
| --- | --- | --- |
| Cadmium 內部有自己的 `playbackRate` 狀態（預設 1）；狀態一變動就**回寫 `videoElement.playbackRate`** | C[C]（`segmentData.playbackRate.addListener(e=>{this.videoElement.playbackRate=e.newValue…})`、`updatePlaybackRate()`） | 高（原始碼） |
| 換 segment 或套用 `playbackParams.playbackState.playbackRate` 時，會把 rate 帶進新的 segment | C[D] | 中（原始碼可見，但觸發時機要實測） |
| 直接寫 `video.playbackRate` 不會更新 Cadmium 內部狀態。Netflix 之後只要因為任何原因重新同步（選單操作、segment 切換、廣告切換），就會把影片改回內部值 | 由 C[C]、C[D] 推論 | 中 |
| videospeed 維護者（2026-03）：Netflix 會監聽 `ratechange` 並強制拉回 1.0x，部分使用者每次都會遇到，可能和 A/B 分組或 Chrome 版本有關 | S2c | 中 |
| 「Netflix resetting to 1x during ad transitions」 | S2d | 中 |
| Netflix Helper Pro+（2026-11）會在 `loadstart`（延遲 600 ms）、`loadedmetadata`、`playing`、`seeked` 重新套用速度，顯示作者有遇到速度被重設 | S1n | 中（間接證據） |
| 換集後新的 `<video>` 預設 `playbackRate = 1`，Cadmium 是否沿用上一集使用者在選單選的速度 | — | **未驗證** |
| 使用者在 Netflix 速度選單選擇速度後，是否會蓋掉腳本設的值 | 由 C[C] 推論「會」 | **未驗證** |

### 2.4 Netflix 原生速度選項

| 結論 | 來源 | 可信度 |
| --- | --- | --- |
| 原生檔位：0.5x、0.75x、1x（正常）、1.25x、1.5x | H2（About Netflix「Player Control Tests」2020-07-31 更新）；S1h 註解「up to 1.5×」 | 高 |
| 操作方式：暫停 → 點速度圖示 → 選速度 | H2（help node 116584） | 高 |
| **含廣告方案的網頁瀏覽器沒有調速功能**；投放／鏡像也沒有 | H2（en 與 zh-TW 頁一致） | 高 |
| Cadmium `maxPlaybackRate` 設定預設為 2，允許範圍 0–16；`setPlaybackRate()` 會被 clamp 在 `[0, maxPlaybackRate]` | C[B] | 高（原始碼）；實際下發的設定值未驗證 |
| 2026 年網頁版 UI 是否已新增其他檔位 | — | **未驗證** |

舊碼的 `PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5]` 和官方檔位一致。

---

## 3. 直接寫 `video.playbackRate` 與 Cadmium player API 的比較

只研究控制方式，不涉及 DRM、廣告或其他限制。

| 面向 | 直接寫 `video.playbackRate` | `netflix.appContext.state.playerApp.getAPI().videoPlayer` → `getVideoPlayerBySessionId(id).setPlaybackRate(r)` |
| --- | --- | --- |
| 取得方式 | 一般 DOM，油猴預設沙箱即可使用 | 必須拿到頁面的 `window.netflix`：油猴需要 `@grant unsafeWindow`（S1n 的做法），或用 `@grant none` 在頁面環境執行 |
| 與 Netflix 狀態同步 | **不同步**：Cadmium 內部 rate 不變，之後同步時會被蓋回去（C[C]，S2c） | **同步**：走 Netflix 自己的狀態，UI 與 `ratechange` 事件一致（C[A]、C[C]） |
| 速度上限 | 瀏覽器允許的範圍 | 預設 clamp 在 2x（C[B]） |
| 穩定性 | `<video>` 是 Web 標準；Netflix 每集換元素，需要重新套用 | API 沒有文件，但從 2018 年到 2026-10 呼叫鏈一直沒變（S2b）；session 處理有變過，Netflix 可能預載下一集 session，不能用 `getAllPlayerSessionIds()[0]`，應比對 `getMovieId()` 與 URL id（S1g、S2b） |
| 社群做法 | videospeed（S1p）、Global Speed（S1q）、Netflix Helper Pro+（S1n）、S1a 都直接寫 `<video>` 調速；seek 則走 API | VideoTogether、syncwatch、netflix-nomad（S1g）用 API 調速（S2b 表格、S1g） |
| 風險 | 速度被拉回，造成忽快忽慢的拉鋸；若和 Netflix 互相覆寫，需要退避機制（S2d 用指數退避，5 次後放棄） | API 改版時會直接失效，必須 try/catch 並 fallback；`unsafeWindow` 讓頁面更有機會接觸腳本物件 |
| 未登入時能否觀察 | — | 未登入的標題頁有 `window.netflix.appContext`，但 `state.playerApp` 不存在（P：`hasPlayerApp: false`）；未登入的 bundle 內有 `getAPI().videoPlayer.getAllPlayerSessionIds()` 的用法（P：needleHits） |

**共同禁忌（高）**：**不要寫 `video.currentTime`**。Netflix 會以 M7375 錯誤終止播放，2016–2026 年在多個專案都有回報（S2b）。本專案三項功能都不需要 seek。

**條款面（中）**：使用條款 1.8 的 (iv) 禁止「automated means to access」，(vi) 禁止「insert any code … or manipulate the content」（H7）。任何油猴腳本都落在灰色地帶，本研究不做法律判斷。在**含廣告方案**上強制調速，等於做出官方刻意不提供的功能，和 (iii)「thwart … advertising features」的距離更近；S1a 甚至在廣告時用 8x 快轉並靜音。**建議不在廣告期間調速**，含廣告方案是否停用調速功能，則交由使用者決定（見 §8）。

---

## 4. Netflix 內建鍵盤快捷鍵

| 按鍵 | 功能 | 來源 | 可信度 |
| --- | --- | --- | --- |
| Space、Enter | 播放／暫停 | H1 | 高 |
| F | 全螢幕 | H1 | 高 |
| Esc | 退出全螢幕 | H1 | 高 |
| ← / → | 倒退／快轉 10 秒 | H1 | 高 |
| ↑ / ↓ | 音量加／減 | H1 | 高 |
| M | 靜音 | H1 | 高 |
| **S** | **略過片頭** | H1 | 高 |
| Ctrl+Alt+Shift+D 或 Q | Cadmium 播放診斷面板 | C[E] | 高（原始碼） |
| Ctrl+Alt+Shift+L | Cadmium 日誌面板 | C[E] | 高（原始碼） |
| Ctrl+Alt+Shift+E | 複製 ESN 到剪貼簿 | C[E] | 高（原始碼） |
| Ctrl+Alt+Shift+T | 載入自訂字幕檔 | C[E] | 高（原始碼） |
| Ctrl+Alt+Shift+B | 只有測試帳號才有作用 | C[E] | 高（原始碼） |
| 其他未公開鍵（例如 Shift+方向鍵） | — | — | **未驗證**（播放頁 UI bundle 需要登入才拿得到） |

應避開的按鍵：**S**（官方略過片頭；S2e 也記錄過 S 鍵和 Prime Video 的字幕快捷鍵衝突）、F、M、Space、Enter、方向鍵、Esc，以及 Ctrl+Alt+Shift 組合。S1a 用 `d`／`s` 調速，其中 `s` 會和 Netflix 官方的 S 衝突（推論）。另外，S2e 修正了「輸入文字時忽略速度鍵」的問題，代表快捷鍵處理必須排除 `input`、`textarea`、`contenteditable`（Netflix 頁面上有搜尋框）。

---

## 5. 自動下一集

### 5.1 draining 按鈕的倒數行為

| 結論 | 來源 | 可信度 |
| --- | --- | --- |
| 片尾先出現 `next-episode-seamless-button-draining`（倒數動畫），之後變成 `next-episode-seamless-button`；同時出現 `watch-credits-seamless-button` | S2a（實測）、S1f | 高 |
| 倒數結束時 Netflix 自己會換到下一集（Navigation `replace`，新的 `<video>`） | S2a（「two credits-countdown autoplays」） | 中高 |
| 倒數秒數 | S1g 自製 HUD 註解「AUTO_NEXT_MS = 5000，como na Netflix」 | 低（**未驗證**） |
| 倒數出現的時間點與 Netflix 標記的「片尾」時間碼（`getTimeCodes()` 的 `ending`）有關 | S1g `creditsStart()` 用 `ending` 決定提示時間點；S1b 註解「Credits controls appear well before the final ten seconds」 | 中 |
| `-draining` 是否只在帳號開啟「自動播放下一集」時出現；關閉時是否只剩不倒數的 `next-episode-seamless-button` | 由 H3、H4 推論 | **未驗證** |

### 5.2 與帳號「自動播放下一集」設定的關係

- 官方設定位置在「帳戶 → 設定檔 → 播放設定 → Autoplay Next Episode」，修改後可能要重新整理或切換設定檔才會生效（H3）。
- 「下一集沒有自動播放」的官方解法就是打開這個設定（H4），所以倒數自動換集是帳號層級的功能。
- 「您還在看嗎？」會在連續看 3 集且沒有操作播放器時出現（H6）。如果腳本自動點下一集，是否算「操作播放器」並因此避開提示：**未驗證**。
- 推論：帳號已開啟自動播放時，腳本只是**提早**按下 Netflix 本來就會做的動作；帳號關閉時，腳本等於**代替**這個設定。這兩種情況下按鈕的實際長相要實測。

### 5.3 立即點擊會跳過片尾彩蛋

- 官方：「If you select an option other than Watch Credits, the option to watch credits will no longer be available」（H5）。只要點了下一集，這集剩下的片尾（包含片尾彩蛋）就不能再從播放器直接看，必須重新開啟並拉到最後。可信度：**高**。
- 舊碼在 `-draining` **一出現就點擊**，等於每集都放棄片尾。S1a 把這個行為稱為「skipCredits」，與「watchCredits」是兩個獨立選項。S1b 則**只在影片剩 ≤10 秒時才點下一集**，並且在 `watchCredits` 開啟時完全不自動換集。
- Netflix 會不會為有彩蛋的作品延後或取消 seamless 倒數：**未驗證**，找不到公開來源。
- 電影與最終集：沒有 seamless 按鈕，改成縮小的 post-play 畫面（H5、S1f）。舊碼的選擇器在這兩種情況不會命中，結果無害；但如果要支援「下一部推薦」就屬於擴充範圍，本研究不建議。

---

## 6. 舊碼選擇器與做法的檢核

| 舊碼項目 | 2026 年狀態 | 問題 |
| --- | --- | --- |
| `button[data-uia="player-skip-intro"]` | 有效（§1.1） | 限定 `button` 標籤：大多數來源用 `[data-uia=…]`，不限定元素類型（S1a、S1b、S1h），所以標籤是否一直是 `<button>` **未驗證** |
| `button[data-uia="next-episode-seamless-button-draining"]` | 有效 | 一出現就點，會放棄片尾（§5.3） |
| `button[data-uia="next-episode-seamless-button"]` | 有效 | 和上面那顆在同一次掃描中**都會被點**（`forEach`），符合 S1d 描述的連跳兩集條件 |
| 沒有處理 recap／preplay | 缺漏 | `player-skip-recap`、`player-skip-preplay` 都還在用（§1.1）。要不要補上屬於範圍決策，由 T290 與使用者決定 |
| `document.querySelector("video").playbackRate` | 有效但不可靠 | 會抓到預告片；換集後是新元素；`lastSpeedApplied` 讓換集後與被 Netflix 拉回時都不會重新套用（§2.2、§2.3） |
| `MutationObserver(document.body, {childList, subtree})` 每次變動都重新查詢 | 可行 | 屬性變化（例如 class 或 hidden 切換）不會觸發；S1b 另外監看 `attributes`，並在 capture 階段監聽 media 事件 |
| 沒有冷卻或去重 | 有風險 | 可能多次點擊、連跳集數（S1d） |

---

## 7. 建議選擇器集合與 fallback（供實作參考）

### 7.1 選擇器

```text
// 主影片（第一個命中、且在 /watch/ 路徑下才使用）
.watch-video video
[data-uia="video-canvas"] video
[data-uia="watch-video"] video
// 最後才用 video，並排除 .preview-video 與 .billboard-row 內的 video

// 跳過簡介
[data-uia="player-skip-intro"]
// 跳過前情提要（如果使用者同意納入範圍）
[data-uia="player-skip-recap"]
[data-uia="player-skip-preplay"]
// 次要 fallback（結構性 class，不依賴語系；可信度中）
.watch-video--skip-content button
.watch-video--skip-content-button

// 自動下一集（一次掃描只點一顆）
[data-uia="next-episode-seamless-button-draining"]
[data-uia="next-episode-seamless-button"]
// 不建議用 aria-label 或英文文字當 fallback（zh-TW 不會命中）

// 參考訊號（不點擊）
[data-uia="watch-credits-seamless-button"]   // 片尾倒數期間存在
[data-uia="control-speed"]                   // 只在控制列可見時存在；含廣告方案沒有
```

### 7.2 訊號與防護

1. **可點擊判定**：元素存在、沒有 `disabled`／`hidden`／`aria-hidden="true"`、`getClientRects()` 有面積，並且祖先元素沒有 `display:none`、`visibility:hidden`、`opacity:0`（S1b `isClickable`）。只用 `offsetParent !== null` 會誤判 fixed 定位的元素（S1b 註解）。
2. **去重**：記住最後一次點擊的元素與時間，同一元素不重點，同一動作 2 秒內不重做（S1b、S1j）。
3. **下一集鎖**：點下一集之後，在路徑或 `<video>` 改變、而且新影片已正常播放到片尾範圍外之前，不要再點（S1b 的 `advanced` latch 與 4 秒 lock）。
4. **換集偵測**：輪詢 `location.pathname` 中的 `/watch/(\d+)`，或監聽 `navigation` 事件；同時偵測 `<video>` 元素是否被替換（S2a）。
5. **速度套用**：在新 `<video>` 的 `loadedmetadata`、`playing` 時套用；監聽 `ratechange`，被拉回時用有上限的退避重新套用（S2d：200 ms 起跳、倍增、最多 5 次），並且**不在廣告期間套用**（廣告偵測要另外研究，S1h 用 `ads-info-time-remaining`，可信度低）。
6. **Cadmium API 選項**：如果使用者接受 `unsafeWindow`，可以先試 `videoPlayer.getVideoPlayerBySessionId(id).setPlaybackRate(r)`，挑 `getMovieId()` 等於 URL id 的 session；失敗時退回直接寫 `<video>`。**不寫 `currentTime`**。
7. **快捷鍵**：避開 §4 列出的按鍵，並排除可輸入元素。

---

## 8. 需要使用者用登入帳號實測的項目

以下項目都無法在未登入狀態下觀察，建議在 zh-TW 介面、非廣告方案與（如果有的話）含廣告方案各測一次。

| # | 項目 | 如何確認 |
| --- | --- | --- |
| L1 | 跳過簡介、跳過前情提要、`player-skip-preplay` 的 data-uia 與元素標籤是否仍是 `button` | DevTools：`[...document.querySelectorAll('[data-uia]')].map(e=>e.tagName+' '+e.dataset.uia)`，在對應時間點執行 |
| L2 | zh-TW 介面的按鈕文字與 aria-label（確認 data-uia 和語系無關） | 同上，並記錄 `textContent`、`aria-label` |
| L3 | 片尾倒數時的 data-uia 順序（`-draining` → 無後綴）、倒數秒數、倒數期間是否同時有 `watch-credits-seamless-button` | 在片尾每 0.5 秒記錄一次 |
| L4 | 關閉帳號的「自動播放下一集」後，片尾是否仍有 `-draining`，或只剩 `next-episode-seamless-button` | 播放設定切換後重新整理再測 |
| L5 | `.click()` 對各按鈕是否有效（或需要 `pointerdown`） | 在 Console 對各按鈕執行 `.click()` |
| L6 | 換集時 `/watch/<id>` 的變化方式，以及 `<video>` 是否換成新元素 | `navigation.addEventListener('navigate', …)` 搭配比較 `document.querySelector('.watch-video video')` 的參考 |
| L7 | 直接設 `video.playbackRate = 1.5` 後：(a) 是否被拉回；(b) 使用 Netflix 速度選單後是否被蓋掉；(c) 換集後新影片的速度 | 監聽 `ratechange` 並記錄 `playbackRate` |
| L8 | `netflix.appContext.state.playerApp.getAPI().videoPlayer` 在 `/watch` 是否可用；`setPlaybackRate(1.5)` 是否同步更新 UI；`setPlaybackRate(3)` 是否被 clamp 到 2 | Console |
| L9 | 含廣告方案：是否沒有 `control-speed`；直接設定速度在廣告和正片中的表現 | 需要含廣告方案帳號 |
| L10 | 有片尾彩蛋的作品是否仍顯示 seamless 倒數 | 選一部已知有彩蛋的影集 |
| L11 | 自動點擊下一集是否會讓「您還在看嗎？」延後出現 | 連續播放 3 集以上 |
| L12 | 播放頁上的其他未公開快捷鍵 | 實際按鍵測試，或檢查播放頁 UI bundle |

## 9. 無法驗證與限制

- 研究者沒有看過真實播放器的 DOM；§1、§2、§5 的播放器結論都屬於第二手資料（第三方實測或原始碼），已逐項標示可信度。
- S2a 是單一使用者、單一環境（Windows Chrome 156、玻利維亞）的實測結果。
- Cadmium 版本會更新（本次為 `6.0066.291.911`），C[*] 的摘錄只代表這個版本；`maxPlaybackRate` 的實際設定可能由伺服器下發。
- 播放頁專用的 UI bundle（跳過鈕、速度選單、鍵盤處理）只有登入後才會載入，所以未登入的 bundle 中找不到 `player-skip-intro` 等字串（P：`needleHits` 中沒有這些字串）。
- 搜尋引擎（SearXNG）在研究後段遇到多個引擎的 CAPTCHA 或限流，因此 Greasy Fork 改用公開 API `api.greasyfork.org`；主站的 Cloudflare 驗證頁沒有嘗試繞過。
