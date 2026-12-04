# 優酷播放頁播放器緩衝設定探查（T293）

- 日期：2026-12-05（腳本時間戳記為 UTC 2026-12-04T16:2x）
- 執行者：yk-probe（w3N:p4），ORCHESTRATION_ID=orch-youku-20261205
- 範圍：唯讀；未登入、未操作帳號，也未繞過驗證碼、機器人偵測或地區限制（調度者已確認不改 UA）
- 對照舊腳本：`src/youku-buffer-time-change.tsx`（base 4653af4）
- 證據目錄：`youku/research/site-probe/`

## 0. 探查方式與阻擋

- **實站 runtime：被阻擋。** headless Chromium（未登入、TW IP）開啟 `https://www.youku.com/` 和 `https://v.youku.com/` 時，都被導向 `/_____tmd_____/punish?x5secdata=…&x5step=1`。
  - 證據：`site-probe/v-root.json`（`title: "请验证后继续"`、`bodyText: "为确认您是真人，请按照页面提示完成验证 / 请按住滑块，拖动到最右边"`、`ua: …HeadlessChrome/153…`、`hasVideoPlayer: "undefined"`）、`site-probe/find-links.out.json`、截圖 `site-probe/v-root.png`。主機缺少 CJK 字型，截圖中的文字會顯示成方框，請以 JSON 內容為準。
  - Playwright MCP 需要 `chromium-1255`，但主機尚未安裝，因此沒有使用；主機也沒有 DISPLAY，不能開有頭瀏覽器。
  - 沒有改成一般 UA，也沒有隱藏 webdriver，因為這些作法屬於規避偵測。
- **改用公開靜態資源分析。** 以 `curl -A 'Mozilla/5.0'` 取得一個公開 v_show 頁面，回應 HTTP 200，內容是正常影片頁，沒有驗證牆。頁面引用的播放器 JS 都從 `g.alicdn.com` 下載：
  - `site-probe/curl-vshow-sample.html`（`id_XNTk2NjE1NjM2MA==`，遊戲類 UGC）
  - `site-probe/js/kplayer__kuplayer__4.25.1-xmedia__index.js`：定義 `window.YoukuPlayer` 與播放核心
  - `site-probe/js/youku-node__pc-playpage-v2__4.3.11__v2__static__js__Play.chunk.js`：建立 `window.videoPlayer`
  - 其餘 `playersdk.js`、`index-player`、`ykplayer`、`mds` 都不含舊腳本使用的路徑；`index-player` 用於推薦小播放器
  - 檔案雜湊：`site-probe/sha256sums.txt`；第三方 JS 不進 Git，下載網址見 `site-probe/js-sources.txt`
- 重現：`bash youku/research/site-probe/static-evidence.sh > youku/research/site-probe/static-evidence.txt`，23 個樣式全部命中。JS 都是單行壓縮碼，所以下文用「檔案 @字元 offset」標示位置，對應 static-evidence.txt。

## 1. 靜態碼確認的結論

以下結論可直接在程式碼中看到，不依賴推測。

| # | 結論 | 證據（檔案 @offset） |
|---|------|------|
| S1 | `window.videoPlayer` 仍存在，由 `window.videoPlayer=new window.YoukuPlayer(document.querySelector("#ykPlayer"),u)` 建立 | Play.chunk @1744859 |
| S2 | 換集或 SPA 導覽會呼叫既有實例的 `window.videoPlayer.playByVid(...)`；頁面程式碼沒有其他 `new YoukuPlayer` 讓 `videoPlayer` 重建 | Play.chunk @1735544；`videoPlayer.*` 方法統計中沒有 destroy |
| S3 | `window.YoukuPlayer=sb`；`sb` 建構式執行 `this._player=new ob(t,e),this.context=this._player.context`，所以 `videoPlayer._player` 與 `videoPlayer.context` 存在 | kuplayer @2133419、@2122976 |
| S4 | `ob.initCore` 執行 `this.core=new Bg(this.context)`，而 `Bg` 建構式有 `t.core=this`，所以 `videoPlayer.context.core` 就是 `Bg` 實例 | kuplayer @2094542、@1884700 |
| S5 | `Bg.state` 的值來自列舉 `notstart/start/playing/seeking/paused/error/playend/trialend`，舊腳本比對 `"playing"` 是正確的 | kuplayer @988189 |
| S6 | `context.core._proxy` 是 P2P／PCDN 代理，只在 HLS 且 `context.config.p2p` 為真時建立；預設 `p2p:1`，播放錯誤進入 ReloadSource 時會設成 `p2p=!1` | kuplayer @1892622、@974638、@2074481 |
| S7 | `_proxy.player` 只在 `window.PCDNDataManager.isSupported()` 為真時才由 `setPlayer` 設定，因此舊路徑 `context.core._proxy.player` **有條件才存在** | kuplayer @1828082 |
| S8 | 真正的播放核心是 `context.core._core`（`this._core=new Mf(i)`），而且 `_proxy.setPlayer(this._core)` 傳入的是同一個物件 | kuplayer @1894182 附近（同段可見 `this._proxy&&this._proxy.setPlayer(this._core)`） |
| S9 | Timeline 預設 `yh={maxBufferLength:90,checkTimeout:3e3,maxDecodeBufferLength:30,mergeChunk:!0,autoCleanupChunk:!1,…}`，每個 timeline 用 `a.config=fh(fh({},yh),n)` 合併出各自的 config 物件 | kuplayer @1646301、@1647062 |
| S10 | 播放核心只在 CarWeb 時覆寫 `timeline={maxBufferLength:10}`，在 Win7＋PCWeb 時覆寫 `20`；一般 PC 沒有覆寫 | kuplayer @1894182 |
| S11 | Timeline 每次排程都會讀 `this.config`：`c.start-e<this.config.maxBufferLength` 和 `o.bufferLength<this.config.maxDecodeBufferLength` | kuplayer @1655746、@1656372 |
| S12 | `timelineList` 在 `initManifest` 中依 track `push` 建立；`replaceManifest` 會 destroy 全部 timeline 後重建，destroy 時也會設成 `this.timelineList=[]` | kuplayer @1669354、@1671886 |
| S13 | `BufferRemoveController` 會在 BUFFER_CHANGE（500ms debounce）和 BUFFER_FULL 時執行 `cleanBuffer`。它的 `maxBufferLength` 只在建立時從 `timeline.maxBufferLength` 複製；沒有設定時，程式內以 `\|\|90` 補值 | kuplayer @1730735、@1733835、@1740251 |
| S14 | `mediaEngine.lastBufferInfo[type]={bufferLength,bufferEnd,rangeLength}` 由 checkBufferChange 更新，`video` 鍵存在 | kuplayer @1767317 |
| S15 | `ob.onPlaying` 是實例上的箭頭函式屬性；`initCore` 以 `this.core.on(fi.PlayerEvent.PLAYING,this.onPlaying)` 註冊，當下就保存了原函式參考。舊腳本之後替換 `videoPlayer._player.onPlaying`，播放器事件**不會**呼叫替換後的函式 | kuplayer @2092060、@2094542 |

舊腳本對照（file:line）：

- `src/youku-buffer-time-change.tsx:58`：讀取 `context.core._proxy.player.mediaEngine.lastBufferInfo.video.bufferLength`，依賴 S6、S7 的條件；路徑不存在時顯示 `-1`
- `src/youku-buffer-time-change.tsx:63-74`：寫入 `context.core._proxy.player.mainController.timelineList[].config`；路徑不存在時不做任何事，也沒有提示
- `src/youku-buffer-time-change.tsx:84-117`：包裝 `_player.onPlaying`，依 S15 不會被事件觸發；實際上是靠 L110-111 每 3 秒在 `state==="playing"` 時主動呼叫 `_player.onPlaying()`，連帶執行原生 `onPlaying`（含 `updateDuration()`、debug log）
- `src/youku-buffer-time-change.tsx:141`：預設 250；但 `@description`（L4）寫 800s，前後不一致（詳見 legacy-behavior 報告）

## 2. 需要實站 runtime 驗證的項目（目前僅推論）

| # | 待驗證項目 | 靜態推論 | 建議驗證方式 |
|---|------|------|------|
| R1 | 一般 PC 頁面上 `_proxy.player` 是否存在（舊路徑命中率） | 需同時符合 HLS、p2p 和 PCDN 支援，未必成立 | 片段欄位 `hasProxy`／`proxyHasPlayer`／`hasPCDNDataManager` |
| R2 | `_proxy.player === _core` | 依 S8 應相同 | `proxyPlayerIsCoreCore` |
| R3 | 實際預設值為 90／30 | 依 S9、S10 應為 90／30，Win7 例外 | `viaCore.timelines[]` |
| R4 | 執行期改大 `maxBufferLength` 後，`bufferLength` 能否超過 90 秒持續成長 | 依 S11 應會生效；但 MSE quota、BUFFER_FULL、CDN 節流或 P2P 可能限制上限 | 需修改設定，**不在唯讀片段內**，必須另外取得授權 |
| R5 | 換集或切換畫質後 timeline 是否重建、設定是否回到預設值 | 依 S12，`replaceManifest` 會重建；換集很可能走這條路徑 | 換集前後各執行一次片段，比較 `sameTimelineListAsLastRun` 與預設值 |
| R6 | `BufferRemoveController` 是否截掉大量前向緩衝 | 依 S13 推論，右側只清除不連續區段之後的資料，連續前向緩衝應該保留；但 BUFFER_FULL 時會清理 | 搭配 R4 觀察 |
| R7 | 每 3 秒主動呼叫原生 `onPlaying` 的副作用 | 可能重複觸發 updateDuration 或 SourcePlayReady，程度不明 | 執行舊腳本時觀察 console 與播放狀態 |
| R8 | 廣告、登入牆、地區限制、VIP 試看對播放器物件的影響 | HTML 載入廣告 SDK（`ylh-pc-ad-sdk`、`kplayer/adreport`）與 VIP 付費元件；從 TW IP 以 curl 存取 HTML 時沒有看到地區阻擋 | 使用者以一般瀏覽器開啟劇集頁觀察 |
| R9 | 一般瀏覽器（非 headless）是否也會遇到滑塊驗證 | 推測主要是對 HeadlessChrome 指紋觸發 | 使用者實際開啟頁面 |

## 3. 給使用者的唯讀 DevTools 檢查片段

- 檔案：`youku/research/site-probe/devtools-readonly-check.js`（`node --check` 已通過）
- 用法：在自己的瀏覽器開啟 v_show 頁並開始播放，按 F12 開啟 Console，貼上全部內容後執行；換集後再執行一次。
- 讀取內容：`videoPlayer`、`_player.onPlaying` 型別、`core.state`、`_proxy`／`_proxy.player`／`_core` 是否存在與是否相同、`context.config.p2p`、`PCDNDataManager`、兩條路徑上的 `timelineList[].config.maxBufferLength/maxDecodeBufferLength`、`lastBufferInfo`、`<video>.buffered` 計算出的前向緩衝秒數。
- 副作用：不修改播放器設定，不送出請求。唯一寫入是在頁面記憶體中設定 `window.__ykProbeLastTl`，用來比較換集前後的陣列參考；重新整理頁面就會消失。另外會嘗試用 DevTools 的 `copy()` 把 JSON 複製到剪貼簿。
- R4（改值後觀察成長）需要修改設定，因此不放進這份唯讀片段；是否進行由調度者或使用者決定。

## 4. 建議（供規格討論，未實作）

1. 取得播放核心時，優先使用 `context.core._core`；若取不到，再退回 `context.core._proxy?.player`。兩者都沒有時，用吐司明確提示「找不到播放器核心」，不要靜默顯示 -1。
2. 不再包裝 `_player.onPlaying`（S15）。可改用 `videoPlayer.on(...)`（Play.chunk 中出現 22 次），或監聽 `<video>` 的 `playing`、`loadedmetadata` 事件，再搭配低頻輪詢；當 timeline 陣列參考改變，或 config 被重設為預設值時，重新套用設定。
3. `maxDecodeBufferLength` 是否要和 `maxBufferLength` 設成同一個大值，以及上限多少，需要等 R4、R6 實測後再決定。

## 5. 風險

- 第 2 節的 runtime 項目都未實測，結論可能受 A/B 實驗、畫質、DRM 或 VIP 狀態影響。
- 播放器 JS 版本會更新；本報告的 offset 只適用於 sha256sums.txt 中的檔案。
- 樣本頁是任意 UGC 影片，劇集頁的播放流程可能不同。
