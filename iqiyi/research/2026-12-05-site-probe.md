# 愛奇藝國際版（www.iq.com）播放頁探查報告

- 任務：T288（ORCHESTRATION_ID=orch-iqiyi-20261205）
- 探查日期：2026-12-05（主機時鐘 UTC 2026-12-04 16:19–17:07）
- 目的：替 `src/iqiyi-tools.tsx` 改寫為原生 JS 提供站點證據（舊選擇器、掛載點、video 元素、廣告、站方快捷鍵、輸入框）
- 環境：台灣 IP（HiNet，桃園）、Playwright `playwright-core@1.65.2`（裝在 `/tmp/iqprobe`）＋本機 `~/.cache/ms-playwright/chromium-1243`（Chrome for Testing 153，headless）、`locale=zh-TW`、未登入、未關閉或略過任何廣告、未點擊付費流程。
- 證據目錄：`iqiyi/research/site-probe/`（以下 JSON 路徑皆相對此目錄）

## 結論摘要

| # | 項目 | 結論 | 狀態 |
|---|------|------|------|
| 1 | `#block-header` | 首頁與播放頁都存在，且只有 1 個 | 已驗證 |
| 2 | `.iqp-player-g.iqp-player.iqp-player-pc` | 播放頁載入約 4 秒後出現，只有 1 個，**仍有效** | 已驗證 |
| 3 | 舊選擇器 `.iqp-player-g.iqp-player.iqp-player-pc video` | `querySelector` 取得的第一個 video 是**主片 video**（播放器容器的第 1 個直接子元素）；但容器底下共 3 個 video，另 2 個是廣告 video | 已驗證 |
| 4 | 主片 video 的 src | `blob:https://www.iq.com/...`（MSE），`duration` 為有限數字（例：3379.84 秒） | 已驗證 |
| 5 | 片頭廣告 | 有，未登入約 3 分鐘（183 秒）。廣告在**另外的** video 元素播放（`#adcontainer.iqp-google-adcontainer` 內，`http://data.video.iqiyi.com/...` mp4），主片 video 廣告期間 `paused=true`、`currentTime=0` | 已驗證 |
| 6 | Shadow DOM／iframe | 播放器不在 shadow DOM（`attachShadow` 呼叫次數 0）、不在 iframe；頁面 iframe 全是廣告／reCAPTCHA，且尺寸多為 0 | 已驗證 |
| 7 | 換集 | **SPA（Next.js）換集**：URL 改變、`window` 標記存活、主片 video **是同一個元素**（沒有移除／重建），只換新的 blob src；換集後會再播片頭廣告 | 已驗證 |
| 8 | 站方快捷鍵 | Space、M、↑、↓、←、→（含長按 → 2 倍速）、Esc（關面板）、Ctrl+Alt+F8／Ctrl+Alt+P（下載日誌）、boss 鍵序 Q-I-Y-I-C-O-M | 已驗證（靜態原始碼＋動態） |
| 9 | `j`／`J` 是否被站方占用 | **未被占用**：原始碼沒有對應 keyCode 74；動態按 j、Shift+J 時 currentTime／paused／音量都沒有異常變化，事件也沒有被 `preventDefault` | 已驗證 |
| 10 | 文字輸入框 | 頂端搜尋 `input[type=text]`（placeholder 是熱門劇名，例如「兩京十五日」）＋ 3 個 `input.fix-auto-complete`；沒有找到 textarea／contenteditable | 部分驗證（留言區沒有捲動載入，未能驗證） |
| 11 | VIP 鎖片 | 「【獨家】擇日飛昇」第 1 集在未登入狀態無法播放（`vd is null`，video `readyState=0`），已改用免費的「雲之羽」第 1 集 | 已驗證（阻塞已照實記錄） |

## 測試頁面

- 首頁：`https://www.iq.com/` → 最終 URL 仍為 `https://www.iq.com/`，`<html lang="zh">`（`home.json`）
- 主要播放頁（免費，可播放）：雲之羽 第 1 集
  `https://www.iq.com/play/%E9%9B%B2%E4%B9%8B%E7%BE%BD-%E7%AC%AC1%E9%9B%86-2d9r925j7po`（最終 URL 相同，沒有重新導向）
- 換集目標：雲之羽 第 2 集 `https://www.iq.com/play/%E9%9B%B2%E4%B9%8B%E7%BE%BD-%E7%AC%AC2%E9%9B%86-199a222l7wo?lang=zh_tw`
- 無法播放的頁面：擇日飛昇 第 1 集 `.../play/%E7%8D%A8%E5%AE%B6-%E6%93%87%E6%97%A5%E9%A3%9B%E6%98%87-%E7%AC%AC1%E9%9B%86-1acbd8ffba0`（`vip-zeri-ep1.json`）
- 候選篩選：航海王（專輯第一個連結是第 1045 集，20 秒內沒有載入 src）、雲之羽、兩京十五日（`candidates.json`）

## 詳細證據

### 1. `#block-header` 與播放器容器

- `home.json` → `.blockHeader = 1`、`.iqpPlayer = 0`、`.videos = 0`（首頁沒有播放器）。
- `yzy-ep1.json` → `.timeline[0]`（頁面載入後 2 秒）`iqpPlayer = 0`；`.timeline[1]` 起 `iqpPlayer = 1`、`iqpPlayerVideo = true`、`blockHeader = 1`。
- 播放頁 id 列表（`yzy-ep1.json` → `.dom.ids`）：`block-header`、`intl-video-wrap`、`block-album_information`、`block-video_information`、`block-play_recommend`、`block-play`、`playerSubtitles` 等。
- 主片 video 的祖先鏈（`yzy-ep1.json` → `.episodeSwitch.after.videos[0].chain`）：
  `IQPDIV.iqp-player-g.iqp-player.iqp-player-pc` → `DIV#flashbox` → `DIV.intl-video-area` → `DIV#intl-video-wrap.intl-video-wrap` → `DIV.intl-play-left` → `DIV.intl-play-area`
- 播放器子樹（`yzy-ep1-postad.json` → `.dom.playerTree`）：第 1 個子元素就是 `VIDEO`，後面是 `iqp-barrage`、`iqp-subtitle`、`iqp-pop-keyboard`（快捷鍵動畫）、`iqp-gpt-pause-ad-wrap`、`iqp-gpt-overlay-ad-wrap` 等自訂元素（`IQPDIV`／`IQYDIV` 標籤）。

### 2. video 元素（數量、主播放器、src、duration）

播放器出現後，頁面上固定有 3 個 video（`yzy-ep1.json` → `.timeline[*].videos`）：

| probe id | 位置 | src | 說明 |
|---|---|---|---|
| 1 | `.iqp-player-g.iqp-player.iqp-player-pc > video`（直接子元素） | `blob:https://www.iq.com/...` | 主片，966×543，`duration=3379.84`（第 1 集）、`3703.84`（第 2 集） |
| 2、3 | `.iqp-player ... #adcontainer.iqp-google-adcontainer > div > div > video` | `http://data.video.iqiyi.com/videos/other/...` 或 `https://re...`（廣告結束後） | Google IMA 片頭廣告，兩個交替播放；不播放時尺寸 0×0 |

- 主片 `srcObject=false`，以 blob URL（MediaSource）播放；`readyState=4`。
- 對快轉腳本的意義：`document.querySelector(".iqp-player-g.iqp-player.iqp-player-pc video")` 目前取得主片（文件順序第一個）。建議改用 `:scope > video` 或排除 `#adcontainer video`，避免日後 DOM 順序變動時取到廣告 video。

### 3. 片頭廣告與辨識方式

- `yzy-ep1-postad.json` → `.adWait`：載入後約 183 秒（`.adEndedAfterSec = 183.28`）廣告才結束；廣告期間每筆都是 `mainCt=0, mainPaused=true, adPlaying=true, adVisibleVideos=1, skipBtnVisible=true`。
- `yzy-ep1.json` → `.timeline[*].videos`：廣告期間 video 2／3 輪流播放（每支 10–30 秒），主片 video 1 一直 `paused=true`、`currentTime=0`。**廣告與主片不是同一個 video 元素。**
- 可用來辨識廣告的 DOM（`yzy-ep1.json` → `.timeline[*].adHints`）：
  - `#adcontainer.iqp-google-adcontainer` 內有可見（寬度 > 0）且正在播放的 video
  - `.skipad-btn`，文字「VIP跳廣告」（可見即廣告中）
  - `.ad-bar`、`.iqp-adbar-left`、`.iqp-ad-control`、`.iqp-adbar-voice`、`.iqp-adbar-right`
- 廣告結束後（`yzy-ep1-postad.json` → `.timelineAfterAds[0]`）：廣告 video 都是 0×0、`paused=true`，`.skipad-btn` 不再可見，主片開始播放。
- 站方原始碼也有 `engine.isAd()` 判斷（`hotkeys-skin-pc.snippet.js`），廣告期間 → 鍵不會加速。
- 截圖：`yzy-play-early.jpg`、`yzy-play-after-timeline.jpg`（廣告期間）、`yzy3-play-after-ads.jpg`（廣告結束後主片開始，畫面上有「長按 → 2 倍速」提示）。

### 4. Shadow DOM／iframe

- `yzy-ep1.json` → `.timeline[*].shadowRoots = 0`（以 init script 包裝 `Element.prototype.attachShadow` 計數）。
- `yzy-ep1.json` → `.timeline[-1].iframes`：13 個 iframe，來源是 `imasdk.googleapis.com`、`googleads.g.doubleclick.net`、`google.com/recaptcha`、`moloco` 等，播放器不在 iframe 內。

### 5. 換集行為（SPA）

`yzy-ep1.json` 與 `yzy-ep1-postad.json` → `.episodeSwitch`（兩次結果一致）：

- 點擊選集列表的第 2 集連結後，`url` 變成第 2 集並帶上 `?lang=zh_tw`。
- `.markerSurvived = true`：換集前設定的 `window.__marker` 仍存在 → 沒有整頁重新載入（Next.js client-side routing；頁面也有 `NEXT-ROUTE-ANNOUNCER`）。
- `.before.videoIds` 與 `.after.videoIds` 都是 `["1","2","3"]`，MutationObserver 的 `.videoEvents` 沒有任何 `removed` → **主片 video 元素沿用**，只換新的 blob src 與 duration。
- 換集後再次播放片頭廣告（`.after.videos[1].paused=false`、位於 `#adcontainer`）。
- 截圖：`yzy-play-ep2.jpg`、`yzy3-play-ep2.jpg`。
- 對腳本的意義：舊腳本「找到一次 video 就停止輪詢」在本次觀察下仍可用，因為 video 元素沒有重建；但為了防禦未來改版，建議在按鍵當下才查詢 video（成本很低）。

### 6. 站方原生快捷鍵

#### 6.1 靜態證據（站方原始碼）

`scripts-keydown.json`（播放頁載入的 71 支 JS 之中，含 `_keydown`／`keyCode` 的片段）與 `hotkeys-skin-pc.snippet.js`（從 `https://stc.iqiyipic.com/_next/static/chunks/lib-ibd-skin-pc.1b4c590ece37d4f8.js` 擷取的 hotkeys 外掛原始碼）：

- 綁定方式：`document` 上的 `keydown`／`keyup`（非 capture）。在 `yzy-ep1-postad.json` → `.listenersEarly` 也看得到 `keydown document false function(t){i._keydown(t)}`。
- 排除條件：`event.target.tagName` 是 `input`、`select`、`textarea` 時不處理（**不排除 contenteditable**）。
- `_keydown` 處理的 keyCode：

| 鍵 | keyCode | 行為 | 條件 |
|---|---|---|---|
| Space | 32 | 播放／暫停，`preventDefault` | 不需要焦點在播放器內；有 Ctrl／Alt／Shift 時只 `preventDefault` |
| M | 77 | 靜音切換，`preventDefault` | 同上 |
| ↑／↓ | 38／40 | 音量 ±0.05，`preventDefault` | **焦點必須在播放器 wrapper 內**（`_isInnerDom`） |
| ←／→ | 37／39 | ← 退 10 秒；→ 在 keyup 時進 10 秒，長按 > 400ms 改成 2 倍速，`preventDefault` | 不需要焦點在播放器內；→ 在廣告中不加速 |
| Ctrl+Alt+F8／Ctrl+Alt+P | 119／80 | 下載 `pcw_player_logger.txt` | 焦點在播放器內 |
| Q,I,Y,I,C,O,M 依序 | 81,73,89,73,67,79,77 | boss 鍵序，設定 cookie `QC004=0` | — |
| Esc | 27 | 關閉播放器面板（另一個 document listener） | 面板開啟時 |

- 原始碼沒有 J（74）、K（75）、L（76）、F（70）、N（78）、P（80，不含 Ctrl+Alt）的處理。

#### 6.2 動態證據（廣告結束後實測）

`yzy-ep1-postad.json` → `.keys[*]`（每個鍵按下後等 1.2 秒，比較 `before`／`after`；正常播放下 currentTime 自然增加約 1.2 秒）。焦點：以 `tabIndex=-1` 讓 `.iqp-player` 取得焦點（`.focusAttempt = "IQPDIV.iqp-player-g iqp-player iqp-player-pc"`）。

| 鍵 | currentTime 變化 | 其他變化 | window 冒泡端 `defaultPrevented` | 判定 |
|---|---|---|---|---|
| j | 0.69 → 1.90 | 無 | false | 未占用 |
| J（Shift+J） | 2.40 → 3.61 | 無 | false | 未占用 |
| l | 4.11 → 5.32 | 無 | false | 未占用 |
| k | 5.83 → 7.04 | 無 | false | 未占用 |
| → | 7.55 → 18.57（+10） | — | true | 站方占用 |
| ← | 19.08 → 10.16（−10） | — | true | 站方占用 |
| ↑ | 自然前進 | 音量 0.60 → 0.65 | true | 站方占用 |
| ↓ | 自然前進 | 音量 0.65 → 0.60 | true | 站方占用 |
| Space | 14.11 → 14.13 | `paused` false → true | true | 站方占用 |
| f | 自然前進 | 沒有進入全螢幕 | false | 未占用（headless 中全螢幕本身也可能受限，但原始碼也沒有 F） |
| m | 自然前進 | `muted` false → true、volume 0 | true | 站方占用 |
| n、p | 自然前進 | 無 | false | 未占用 |
| Escape | 自然前進 | 無（沒有開啟面板） | false | 未觀察到效果 |

- 廣告期間的對照（`yzy-ep1.json` → `.keys`，第一版腳本，片頭廣告尚未結束）：→、←、↑、↓、Space、m 都**沒有作用**（例如 → 7.05 → 8.39 只是自然前進），推定站方在廣告期間停用 hotkeys（原始碼有 `enable`／`disable`）。注意：這一版的 `restore()` 在廣告期間對主片呼叫了 `play()`，所以主片 currentTime 有在增加，這是探查腳本造成的副作用，不是站方行為；第二版已修正（廣告中不呼叫 `play()`）。對快轉腳本的意義：廣告中對主片 `currentTime += 90` 沒有意義，建議略過。

### 7. 文字輸入框

`yzy-ep1-postad.json` → `.dom.inputs` 與 `home.json` → `.inputs`：

- 頂端搜尋：`input[type=text]`，沒有 class／id，placeholder 在首頁是 `search`、在播放頁是熱門劇名（例如「兩京十五日」）；站方 `_app-*.js` 的 `handleKeyDown` 會在 Enter／↑／↓ 時處理搜尋建議（`scripts-keydown.json`）。
- 另外 3 個 `input.fix-auto-complete[type=text]`（沒有 placeholder，用途應是防止瀏覽器自動填入，`offsetParent` 不為 null）。
- 登入元件（`vendors-*.js` 內的 Vue passport 元件）有輸入框，但只在開啟登入視窗時才會出現（未登入、未開啟，未驗證實際 DOM）。
- 沒有找到 `textarea` 或 `contenteditable`。留言區需要往下捲動才會載入，本次未捲動 → **未能驗證**。
- 建議的排除條件：`input`、`textarea`、`select`、`[contenteditable]`（`isContentEditable`）、以及 `event.isComposing`，並略過 Ctrl／Alt／Meta 組合鍵。

## 已驗證／未能驗證

### 已驗證

- `#block-header`、`.iqp-player-g.iqp-player.iqp-player-pc` 仍存在；舊選擇器 `querySelector(... video)` 目前取得主片 video。
- 主片 video 為 blob（MSE），duration 有限；不在 shadow DOM 或 iframe。
- 片頭廣告存在、使用不同的 video 元素，可用 `#adcontainer` 內可見且播放中的 video 或 `.skipad-btn` 可見與否判斷。
- 換集為 SPA，主片 video 元素沿用。
- 站方快捷鍵清單（靜態原始碼＋動態實測一致）；`j`／`J` 沒有被站方使用。

### 未能驗證／限制

- 留言區輸入框（未捲動載入）、登入視窗輸入框。
- `f` 是否會在一般（有畫面）瀏覽器觸發全螢幕：原始碼中沒有 F 鍵處理，headless 實測沒有全螢幕；推定未占用。
- 只測試未登入的台灣 IP；VIP 帳號（無廣告）與其他地區未測。
- 換集只測了「點選選集列表連結」，沒有測試播放器內「下一集」按鈕與自動連播（推定同樣走 SPA）。
- 測試在 headless Chromium 進行，非 Tampermonkey 實機；站方可能依 UA／瀏覽器能力提供不同版本播放器。
- `yzy3-*.jpg` 以擋圖片／字型模式（`LITE=1`）拍攝，中文字顯示為方塊，僅供版面參考。

### 執行過程中的穩定性問題

- 主機記憶體吃緊（swap 滿），前兩次「等待廣告結束」的執行在片頭廣告約 3 分鐘時 renderer crash（`crash-run2.log`、`crash-run3.log`：`page.evaluate: Target crashed`）。
- 第 3 次加上 `LITE=1`（擋圖片與字型，不擋腳本與廣告）、`--disable-dev-shm-usage`、`--disable-gpu` 後成功完成（`run4-success.log`、`yzy-ep1-postad.json`，`.phase = "finished"`）。
- 探查結束後已確認本任務沒有殘留的 node／chromium 行程（主機上由 `node review-selftest.mjs`、`node linetv/test/run-live.mjs` 啟動的 chromium 不屬於本任務，未處理）。

## 對原生 JS 腳本的設計建議（供調度者參考）

1. 掛載點：原生 JS 不需要 `#block-header`；只要 `document`（或 `window`）keydown listener 加上 `GM_registerMenuCommand` 即可。若仍需要 UI，`#block-header` 目前存在。
2. 取得 video：在按鍵當下以 `document.querySelector(".iqp-player-g.iqp-player.iqp-player-pc > video")`（或排除 `#adcontainer`）查詢，不必用 setInterval 輪詢，也能處理 SPA 換集。
3. 廣告判斷：`#adcontainer video` 有任何一個 `!paused && offsetWidth > 0`，或 `.skipad-btn` 可見，就不快轉。
4. 鍵位：預設 `j` 安全；不要使用 Space、M、方向鍵；若允許使用者自訂，應提示這些鍵與站方衝突。
5. 站方 listener 掛在 `document` 冒泡階段；腳本若選擇與站方衝突的鍵，需要在 `window` capture 階段攔截並 `stopImmediatePropagation()`。
6. 快轉時用 `Math.min(video.currentTime + n, video.duration - 1)`（duration 有限）。直接設定 MSE video 的 `currentTime`：本次沒有直接測試 `+= 90`，但站方 → 鍵也是透過 seek 實現，建議在實作後實機驗證。

## 重現指令

```bash
mkdir -p /tmp/iqprobe && cd /tmp/iqprobe && npm init -y >/dev/null && npm i playwright-core@1.65.2
R=/home/ansible/.herdr/worktrees/tampermonkey-typescript/feat-iqiyi-native/iqiyi/research/site-probe
cp $R/*.mjs .   # ESM 會從腳本所在目錄解析 playwright-core，所以要複製到 /tmp/iqprobe 執行

# 首頁
node probe-home.mjs $R
# 候選播放頁是否能播放
node probe-candidates.mjs $R "https://www.iq.com/album/%E9%9B%B2%E4%B9%8B%E7%BE%BD-2023-29gizl2g5jp"
# 播放頁：DOM／廣告時間軸／快捷鍵／換集（等待廣告最多 480 秒，約 6–8 分鐘）
LITE=1 TL=3 MAXWAIT=480 PREFIX=yzy3- OUTNAME=yzy-ep1-postad.json \
  node probe-play.mjs $R "https://www.iq.com/play/%E9%9B%B2%E4%B9%8B%E7%BE%BD-%E7%AC%AC1%E9%9B%86-2d9r925j7po"
# 站方 JS 中的 keydown 處理
node probe-scripts.mjs $R "https://www.iq.com/play/%E9%9B%B2%E4%B9%8B%E7%BE%BD-%E7%AC%AC1%E9%9B%86-2d9r925j7po"

# 讀取快捷鍵結果
node -e 'for (const k of require(process.argv[1]).keys) console.log(k.key, k.before?.ct, "->", k.after?.ct, k.after?.paused, k.after?.vol, k.after?.muted)' $R/yzy-ep1-postad.json
```

環境變數：`TL`＝初始時間軸取樣次數（每 2 秒）、`MAXWAIT`＝等待廣告結束上限秒數（`yzy-ep1.json` 是舊版腳本，沒有這一步）、`LITE=1`＝擋圖片與字型、`KEYS`＝逗號分隔的測試鍵、`HEADED=1`＝有畫面模式、`CHROME`＝瀏覽器路徑。

## 檔案清單（`iqiyi/research/site-probe/`）

| 檔案 | 內容 |
|---|---|
| `probe-home.mjs`、`probe-candidates.mjs`、`probe-play.mjs`、`probe-scripts.mjs` | 探查腳本 |
| `home.json` | 首頁 DOM、輸入框、cookie 名稱 |
| `candidates.json` | 三部劇第 1 集的可播放性 |
| `vip-zeri-ep1.json` | VIP 鎖片（擇日飛昇）時間軸與 console 錯誤 |
| `yzy-ep1.json` | 雲之羽第 1 集：50 秒時間軸（廣告中）、廣告中按鍵、換集 |
| `yzy-ep1-postad.json` | 雲之羽第 1 集：廣告等待紀錄、key listener 清單、廣告結束後按鍵、換集 |
| `scripts-keydown.json` | 站方 JS 中 `_keydown`／`keyCode` 片段 |
| `hotkeys-skin-pc.snippet.js` | 站方 hotkeys 外掛原始碼節錄 |
| `crash-run2.log`、`crash-run3.log`、`run4-success.log` | 執行紀錄（crash 證據與成功紀錄） |
| `yzy-*.jpg`、`yzy3-*.jpg` | 截圖（共約 0.6 MB） |
