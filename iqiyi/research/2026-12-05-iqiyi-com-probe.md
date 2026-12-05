# 愛奇藝大陸站（www.iqiyi.com）播放頁探查報告

- 任務：T304（ORCHESTRATION_ID=orch-iqiyi-20261205）
- 探查日期：2026-12-05（主機時鐘 UTC 2026-12-04 17:15–17:35）
- 目的：判斷新版原生 JS 快轉腳本（J 鍵 `currentTime += 秒數`）能不能同時支援 www.iqiyi.com，並與 T288 的國際版（www.iq.com，`2026-12-05-site-probe.md`）對照
- 環境：台灣 IP（`118.165.196.79`，HiNet，桃園，AS3462）；Playwright `playwright-core@1.65.2`（`/tmp/iqprobe`）＋ `~/.cache/ms-playwright/chromium-1243`（Chrome for Testing 153，headless）；`LITE=1`（擋圖片／字型）、`--disable-dev-shm-usage`、`--disable-gpu`；`locale=zh-TW`；未登入，沒有使用 VPN／代理，沒有嘗試繞過地區限制
- 證據目錄：`iqiyi/research/iqiyi-com-probe/`（以下 JSON 路徑都相對於這個目錄）

## 結論摘要

| # | 項目 | 結論 | 狀態 |
|---|------|------|------|
| 1 | 首頁 `https://www.iqiyi.com/` | HTTP 200，**沒有**導向 www.iq.com，最終 URL 不變，簡體中文頁面（`<html lang="zh">`，標題「爱奇艺 iQIYI-热门独播剧集在线观看」），頁面上沒有播放器（`iqpPlayer=0`、`videos=0`） | 已驗證 |
| 2 | 播放頁 `www.iqiyi.com/v_*.html` | 4 支全部被 Akamai 以 **HTTP 302 導向 `https://tw.iqiyi.com/v_*.html`**（不是導向 www.iq.com） | 已驗證 |
| 3 | `tw.iqiyi.com` | DNS 的 CNAME 是 `scache.dns.iqiyi.com`，A 紀錄只有 4 個中國大陸 IP；從本機連 TCP 443 **全部逾時**（同一時間 www／static／pcw-api.iqiyi.com 都能連）。瀏覽器 `page.goto` 60 秒逾時，停在 `about:blank` | 已驗證 |
| 4 | 地區限制 | **台灣使用者實際上打不開大陸站播放頁** → 腳本在 www.iqiyi.com 播放頁沒有執行的機會。**無法實測快轉** | 已驗證（阻塞照實記錄） |
| 5 | 播放器容器 class（靜態） | 大陸站播放器 SDK `pcweb.wonder.17.121.online.js` 產生的結構是 `div.iqp-player.use-pc-bridge[data-player-hook=container]` > `div.iqp-player#outlayer`（部分廣告時是 `iqp-player roll-container`）> `div.iqp-player-videolayer` > `div[data-player-hook=videolayerwrap]` > **`video.inner-video`**。原始碼中 **沒有** `iqp-player-g`、`iqp-player-pc`（次數 0）→ 國際版選擇器 `.iqp-player-g.iqp-player.iqp-player-pc video` **不適用** | 靜態推定（未能在實際播放頁驗證） |
| 6 | video 元素（靜態） | SDK 裡只有 3 處建立 video：主片 `video.inner-video`、暫停廣告 `video.pause-video`、大暫停廣告 `video.main-video.ad-clickable[data-player-hook=pausead-videolayer]` | 靜態推定 |
| 7 | 片頭廣告（靜態） | 片頭廣告（`rollAd`）的點擊包在主片 `inner-video` 外層的 `videolayerwrap` 上，SDK 也用 `isDuringAd`／`playProxy.isAD` 判斷 → **推定片頭廣告可能與主片共用同一個 video**，國際版「廣告在 `#adcontainer` 另一個 video」的判斷方式可能不適用 | 未能驗證（只有原始碼線索） |
| 8 | Shadow DOM／iframe（靜態） | SDK 原始碼 `attachShadow` 次數 0；播放器以 Mithril（`ti()(...)`）直接渲染到頁面 DOM | 靜態推定 |
| 9 | 站方快捷鍵（靜態） | SDK 內建「播放快捷键」說明面板列出：空白鍵（播放／暫停）、↑／↓（音量 ±5%）、←（退 5 秒）、→（進 5 秒，長按倍速）、Shift+P／Shift+N（上一集／下一集）、F（全螢幕）、M（靜音）、0（重播）、Esc（離開全螢幕）。另有 Shift+L（下載 `pcw_player_logger.txt`）；文件子母畫面（Document PiP）視窗內 Space／K、←／→ | 靜態已驗證（實際綁定在播放頁程式，未能取得） |
| 10 | `j`／`J` 是否被占用 | SDK 原始碼 `"KeyJ"` 次數 0，說明面板也沒有 J → **推定未占用**（播放頁本身的 JS 無法取得，未能動態驗證） | 部分驗證 |
| 11 | 換集是否 SPA | 播放頁打不開 | 未能驗證 |
| 12 | 輸入框 | 首頁只有 1 個可見的 `input[type=text]`（沒有 class／id／placeholder 屬性；頁面文字顯示「两京十五日（古装剧）」為搜尋提示），見 `home-cn.json` → `.inputs`、`.bodyText`；沒有 textarea／contenteditable；播放頁未能驗證 | 部分驗證 |

## 測試頁面與導向紀錄

- 首頁：`https://www.iqiyi.com/` → 最終 URL `https://www.iqiyi.com/`，導覽紀錄只有 1 筆、回應 200（`home-cn.json` → `.navigations`、`.redirects`；截圖 `home-cn.jpg`，LITE 模式，圖片被擋）。
- 播放頁（首頁上的連結，`home-cn.json` → `.links`）：

| 播放頁 | 回應 | Location | server |
|---|---|---|---|
| `https://www.iqiyi.com/v_158oj8dlyzk.html` | 302 | `https://tw.iqiyi.com/v_158oj8dlyzk.html` | AkamaiGHost |
| `https://www.iqiyi.com/v_1dhuy1x2w78.html` | 302 | `https://tw.iqiyi.com/v_1dhuy1x2w78.html` | AkamaiGHost |
| `https://www.iqiyi.com/v_xk2c3uibdc.html` | 302 | `https://tw.iqiyi.com/v_xk2c3uibdc.html` | AkamaiGHost |
| `https://www.iqiyi.com/v_1wvr4zp2n3s.html` | 302 | `https://tw.iqiyi.com/v_1wvr4zp2n3s.html` | AkamaiGHost |

  （`static-cn.json` → `.playPages`）
- 瀏覽器實測（`play-v158oj8dlyzk.json`）：`navResponses = [{status:302, location:"https://tw.iqiyi.com/v_158oj8dlyzk.html"}]`，`gotoError = "page.goto: Timeout 60000ms exceeded."`，`finalUrl = "about:blank"`，沒有拿到任何 DOM。
- `tw.iqiyi.com`（`static-cn.json` → `.twHost`）：CNAME `scache.dns.iqiyi.com`；A：`124.237.225.4`、`110.242.72.90`、`111.63.147.5`、`116.211.202.163`；AAAA 4 筆（本機沒有 IPv6 路由）。TCP 443 四個 IPv4 都 `timeout 10s`；對照組 `www.iqiyi.com` 46ms、`static.iqiyi.com` 87ms、`pcw-api.iqiyi.com` 92ms 都能連。用 1.1.1.1／8.8.8.8 查詢得到同一組 IP。
- 專輯頁 `https://www.iqiyi.com/a_19rrhb3xvl.html` 回 200（沒有導向），但專輯頁不是播放頁，本次沒有深入。
- 判讀：Akamai 依來源 IP 把台灣使用者的播放頁導向 `tw.iqiyi.com`，而這個主機目前只指向中國大陸 IP 且從台灣連不上（舊的台灣站已整併到 www.iq.com）。無論是站方刻意或設定殘留，**實際效果就是台灣 IP 看不到大陸站播放頁**。本任務依規定不使用 VPN／代理，沒有再往下試。

## 靜態原始碼證據（播放器 SDK）

來源：首頁 `/static/js/common-channel_*.js` 內 `createPlayer` 會動態載入 `//static.iqiyi.com/js/player_v3/pcweb.wonder.17.121.online.js`（`static-cn.json` → `.home.createPlayerIn`、`.player.url`，檔案約 1.85 MB）。**前提假設**：播放頁使用同一個 SDK（版本可能不同）；因為打不開播放頁，這點未能驗證。

### 播放器容器與 video（`static-cn.json` → `.player.snippets.containerView`）

```js
l = (r?.isZxOrYlhAd && !r?.midReward) ? "iqp-player roll-container" : "iqp-player",
c = "iqp-player-videolayer" + (… ? " ad-clickable" : "");
ti()("div", {"data-player-hook":"container", className:"iqp-player use-pc-bridge", …},
  ti()("div", {className:l, "data-player-hook":"outlayer", id:"outlayer"}, …,
    ti()("div", {className:c, "data-player-hook":"videolayer", tabindex:"-1", …},
      ti()("div", {onclick: e => i.handleAdClick("roll", i.store.rollAd, "videoRoll", null, e), "data-player-hook":"videolayerwrap"},
        ti()("video", {className:"inner-video", autoplay:!0, …})))))
```

- 次數（`.player.counts`）：`iqp-player` 410、`iqp-player-g` 0、`iqp-player-pc` 0、`inner-video` 9、`ti()("video"` 3、`attachShadow` 0。
- 對照國際版（T288）：主片是 `IQPDIV.iqp-player-g.iqp-player.iqp-player-pc > video`（skin 外掛 `lib-ibd-skin-pc`），廣告在 `#adcontainer.iqp-google-adcontainer` 內的另外 2 個 video。**兩站播放器實作不同**。
- 其他 video（`.player.snippets.pauseAdVideos`）：`video.pause-video`（`.common-pause.ad-clickable` 內）、`video.main-video.ad-clickable[data-player-hook=pausead-videolayer]`（`.maxPauseAd-container` 內），兩者都是暫停廣告。

### 站方快捷鍵（`.player.snippets.shortcutPanel`、`docPipHotkey`、`shiftLLogger`、`editableCheck`）

| 鍵 | 行為（說明面板原文） | 備註 |
|---|---|---|
| 空格 | 播放 / 暂停 | |
| ↑／↓ | 音量提高5%／音量降低5% | |
| ← | 快退5秒 | 國際版是 10 秒 |
| → | 单次快进5秒  长按倍速播放 | 國際版是 10 秒 |
| Shift+P／Shift+N | 播放上一集／播放下一集 | 國際版沒有 |
| F | 进入全屏 / 退出全屏 | 國際版沒有 |
| M | 开启静音 / 取消静音 | |
| 0 | 重播 | 國際版沒有 |
| Esc | 退出全屏 | |
| Shift+L | 下載 `pcw_player_logger.txt`（`document` keyup） | 國際版是 Ctrl+Alt+F8／Ctrl+Alt+P |
| Space／K、←、→ | 只在 Document PiP 視窗內（capture listener） | 有 Ctrl／Alt／Meta、可編輯目標時略過 |

- 可編輯目標判斷：`input`、`textarea`、`select`、`isContentEditable`、`closest('[contenteditable="true"]')`。
- SDK 中沒有 `keyCode`、`_keydown`、`"KeyJ"`；主頁面的空白鍵／方向鍵綁定推定在播放頁本身的程式（透過 `PCBridge` 的 `setDisableHotKey`／`disabledShortcuts`：`playPause`、`forward`、`rewind`、`longPressSpeed`、`mute`、`fullscreen`），**這部分原始碼拿不到，未能驗證**。

## 已驗證／未能驗證

### 已驗證

- 台灣 IP 下 www.iqiyi.com 首頁可開、沒有導向 www.iq.com。
- 台灣 IP 下 www.iqiyi.com 播放頁一律 302 到 `tw.iqiyi.com`，而 `tw.iqiyi.com` 連不上 → 播放頁打不開（curl、Node `fetch`／`net`、Chromium 三種方式結果一致）。
- 大陸站播放器 SDK（`pcweb.wonder.17.121.online.js`）的容器 class、video class、說明面板中的快捷鍵清單（靜態原始碼）。

### 未能驗證

- **無法實測快轉**：沒有任何可播放的大陸站播放頁。
- 播放頁實際 DOM（是否真的用 `pcweb.wonder`、容器是否還會被頁面另外加上 class）、video 數量、片頭廣告是否與主片共用 video、廣告期間的 DOM 標記。
- 換集是否 SPA、主片 video 是否重建。
- 播放頁本身 JS 的快捷鍵綁定與 `j` 是否被占用（只能從 SDK 推定未占用）。
- 播放頁輸入框（留言、彈幕輸入等）。
- 中國大陸 IP 的使用者實際情況（本任務不使用 VPN／代理）。

### 資源使用

- 瀏覽器只開過 3 次，一次一個：首頁 1 次（LITE）、播放頁 2 次（LITE；第 1 次因 `goto` 例外沒有存檔，第 2 次加上例外紀錄後存檔）。兩次播放頁都卡在導向，**沒有進入任何播放／按鍵測試**。
- 結束後 `pgrep -af "probe-(play|home|static)-cn"` 沒有結果；主機上另外的 chromium 是 `node linetv/test/run-live.mjs`（cwd `/tmp/lt-verify`）與 `node review-selftest.mjs`（gamer-question worktree）啟動的，不屬於本任務，未處理。

## 建議

**`@match` 目前不要加入 `www.iqiyi.com`**：台灣使用者打不開大陸站播放頁（302 → 連不上的 `tw.iqiyi.com`），加入也無法運作、無法驗證。只保留 `https://www.iq.com/*`。

若日後仍要加入（例如給中國大陸 IP 的使用者），主片選擇器與廣告判斷**必須與國際版不同**：

- 主片：`.iqp-player video.inner-video`（或 `[data-player-hook="videolayerwrap"] > video`），不能用 `.iqp-player-g.iqp-player.iqp-player-pc video`。
- 廣告：不能用 `#adcontainer video`；推定片頭廣告可能在同一個 video 播放，需要在可播放的環境另外找判斷依據（例如 `.iqp-player.roll-container`、略過廣告按鈕等），實作前必須先實機探查。
- 鍵位：`j` 推定安全；`f`、`0`、Shift+N／Shift+P 在大陸站被占用（國際版沒有），若之後開放自訂鍵位，需要依站點提示衝突。

## 重現指令

```bash
mkdir -p /tmp/iqprobe && cd /tmp/iqprobe && [ -d node_modules/playwright-core ] || { npm init -y >/dev/null && npm i playwright-core@1.65.2; }
R=/home/ansible/.herdr/worktrees/tampermonkey-typescript/feat-iqiyi-native/iqiyi/research/iqiyi-com-probe
cp $R/*.mjs .   # ESM 從腳本所在目錄解析 playwright-core，要複製到 /tmp/iqprobe 執行

# 1) 快速確認（不需要瀏覽器）：播放頁 302 → tw.iqiyi.com，且 tw.iqiyi.com 連不上
curl -sSI -m 15 https://www.iqiyi.com/v_158oj8dlyzk.html | grep -iE '^HTTP|^location'
curl -sS -4 -m 12 -o /dev/null -w '%{http_code}\n' https://tw.iqiyi.com/v_158oj8dlyzk.html   # 預期：逾時、000

# 2) 靜態探查（導向、TCP 可達性、播放器 SDK 原始碼片段）→ static-cn.json
node probe-static-cn.mjs $R

# 3) 首頁（LITE）→ home-cn.json、home-cn.jpg
LITE=1 node probe-home-cn.mjs $R

# 4) 播放頁（LITE；台灣 IP 預期 goto 逾時並記錄 302）→ play-v158oj8dlyzk.json
LITE=1 PREFIX=v158- OUTNAME=play-v158oj8dlyzk.json node probe-play-cn.mjs $R "https://www.iqiyi.com/v_158oj8dlyzk.html"
#   若在可播放的環境：加上 TL=6 MAXWAIT=300 會繼續做時間軸、廣告等待、按鍵（KEYS=j,J,...）與換集（EP2=<URL>）

# 讀結果
node -e 'const d=require(process.argv[1]);console.log(d.playPages,d.twHost.tcp443,d.player.counts)' $R/static-cn.json
```

## 檔案清單（`iqiyi/research/iqiyi-com-probe/`）

| 檔案 | 內容 |
|---|---|
| `probe-home-cn.mjs` | 首頁探查（最終 URL、導向、播放連結、輸入框） |
| `probe-play-cn.mjs` | 播放頁探查（由 T288 `probe-play.mjs` 改寫：導覽 302 紀錄、goto 失敗存檔、地區限制文字、通用主片／廣告判斷、`v_*.html` 換集） |
| `probe-static-cn.mjs` | 不開瀏覽器：播放頁導向、`tw.iqiyi.com` DNS／TCP、播放器 SDK 原始碼片段 |
| `home-cn.json`、`home-cn.jpg` | 首頁結果與截圖（LITE，圖片被擋） |
| `play-v158oj8dlyzk.json` | 播放頁瀏覽器實測：302 → `tw.iqiyi.com`、goto 逾時 |
| `static-cn.json` | 導向、可達性、SDK 次數統計與原始碼片段 |
