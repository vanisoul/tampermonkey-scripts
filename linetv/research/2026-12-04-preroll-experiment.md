# LINE TV preroll 處理方式實測（T261）

- 日期：2026-12-04（執行時間 UTC 15:37–16:02）
- 目的：比較 preroll 期間三種做法對播放的影響，作為之後是否處理 preroll 的依據（SPEC Q2-B；本工作**不修改**正式腳本）。
- 範圍：實站唯讀實驗。未登入（只按登入提示上的「直接觀看」）、未點擊廣告、沒有繞過付費／CAPTCHA／地區限制；每次執行都用全新 browser context，兩次執行之間間隔約 20 秒。
- 環境：Playwright ＋ Chromium 1243 headless，`--autoplay-policy=no-user-gesture-required`，1366×800、`zh-TW`。
- 影片：免費集數 `https://www.linetv.tw/drama/23569/eps/1`（DOUBT -第15年的復仇- 第1集）。

## 結論（先看這段）

| 情境 | 主片開始時間（相對按下「直接觀看」） | 廣告實際情況 | 卡住／錯誤 | 暫停後再播放 |
|---|---|---|---|---|
| **A 不處理**（3 次） | 8.2 s、10.0 s、30.6 s（第 3 次有 22 s＋4 s 兩支廣告） | 正常播放完 | 未觀察到 | 3/3 正常 |
| **B 舊 1.0.0 做法**（6 次） | **5 次卡住**：主片 60–120 秒內都沒有開始；**1 次**在 1.2 s 開始且完全沒有廣告 | 廣告請求根本沒有送出 | 卡住的 5 次，播放器停在 `vjs-ad-loading vjs-ad-playing` | 只有沒卡住的那 1 次能測，正常 |
| **BL 舊做法，但在廣告播放中才生效**（4 次） | **4/4 卡住**：廣告播放約 1 秒後被移除，主片 60–120 秒內都沒有開始 | 廣告 video 被移出 DOM 後立即暫停（停在 t≈1 s） | 卡在 `vjs-ad-playing`；控制列 `display:none`，無法點擊 | 無法用控制列恢復；在播放器上按空白鍵可以讓主片開始播放，但 class 仍停在 `vjs-ad-playing` |
| **C 只用 CSS 隱藏**（3 次） | 7.1 s、9.1 s、13.6 s | 廣告在隱藏的容器裡**照樣完整播完**（3.7–3.9 s / 4 s） | 未觀察到 | 3/3 正常 |

1. **B（舊 1.0.0 每秒 `removeChild`）沒有穩定縮短主片開始時間，反而高機率讓播放器卡住。** 6 次中有 5 次主片完全不會開始（觀察 60–120 秒）；只有 1 次因為移除時機剛好比主片載入更早，主片在 1.2 秒開始而且沒有廣告。是否卡住取決於移除時間點和播放器初始化的競態（見〈B 的時序差異〉），使用者無法預期。
2. **BL（廣告已在播放時才移除）一律卡住。** 移除容器後，廣告 video 隨即暫停，IMA 不會發出結束事件，video.js 停在廣告模式，控制列被隱藏。對使用者來說，畫面停在主片第一格、沒有控制列。
3. **C（CSS 隱藏）只是把廣告畫面藏起來，沒有縮短主片開始時間。** 廣告仍在背景完整播放，主片在廣告結束後才開始（與 A 相同量級）。播放期間使用者只看到黑畫面。未觀察到錯誤或卡住。
4. **建議（給調度者／使用者決策）：** 維持 SPEC 的現行做法，也就是**不處理 preroll、不碰 `.player_ima-ad-container`**。B/BL 會讓播放器卡住；C 沒有實際效益（只是把 4 秒廣告換成 4 秒黑畫面，還可能被使用者誤認為壞掉）。若之後要改變行為，仍須先詢問使用者（SPEC §61）。

## 情境定義

由 `preroll/run-preroll.mjs` 的 `addInitScript` 在 document-start 注入，只作用在主 frame：

- **A**：不做任何處理（對照組）。
- **B**：模擬舊 1.0.0 的 `src/line-tv-tools.tsx`：DOMContentLoaded 後延遲 3 秒掛載（對應舊碼 `setInterval(appendComponentToElement, 3000)` 的掛載延遲），接著每 1 秒以 `getElementsByClassName` 的 `while` 迴圈 `removeChild` `.player_ima-ad-container` 與 `.vjs-overlay-pause-ad-pc`。
  - 本實驗流程是頁面載入後等 6 秒才按「直接觀看」，所以在 preroll 開始**之前**，容器就已經被移除。
- **BL**：與 B 的移除動作相同，但等到 IMA 廣告 video 觸發 `playing` 後才開始每 1 秒移除。用來模擬「廣告已在播放時舊碼才生效」的時序，例如自動播放比舊碼 3 秒掛載延遲更早開始。任務要求的情境只有 A/B/C，BL 是額外補測，用來釐清 B 的另一種實際時序。
- **C**：在 document-start 插入 `<style>.player_ima-ad-container{display:none !important}</style>`。

## 量測方式

- t0 為按下「直接觀看」前一刻（頁面 `performance.now()`）；以下時間都是相對於 t0 的毫秒數。
- 頁內每 250 ms 檢查 `.video-js` 上的 `vjs-ad-*`／`vjs-playing`／`vjs-paused`／`vjs-has-started` 等 class，只在變化時記錄；每約 1 秒記錄一筆完整樣本：主片 `paused`／`currentTime`／`muted`／`volume`／`readyState`，`.player_ima-ad-container` 的 computed display，廣告 video 的 `paused`／`currentTime`／`duration`／`muted`／`volume`／`isConnected`，以及暫停廣告狀態。
- 主片（`#player_html5_api`）與廣告 video（容器內的 `<video>`）都掛上 `play/playing/pause/ended/waiting/stalled/error/volumechange/loadedmetadata/emptied` 事件。廣告 video 即使被移出 DOM，也保留參照繼續觀察。
- 收集 console error/warning、`pageerror`，以及廣告相關請求與失敗請求（只記 host＋path，去掉 query）。
- 主片開始後再觀察 12 秒，接著按控制列暫停 3 秒、再按播放，確認 4 秒後 `currentTime` 有前進。
- 主片一直沒開始時，模擬使用者先點一次控制列播放鈕；仍未開始時，再把焦點放在播放器上按空白鍵（BL-4 起加入），看能否恢復。

## 詳細結果

完整數據：`preroll/runs/<情境>-<n>.json`；彙整表：`preroll/runs-summary.json`（`node linetv/research/preroll/summarize.mjs` 產生）。

| run | ad-loading 開始 | 廣告開始播 | 廣告長度 (s) | 廣告最大 t (s) | 主片開始播 | 結束時主片 | 最後 vjs class | 暫停廣告 | 暫停後恢復 |
|---|---|---|---|---|---|---|---|---|---|
| A-1 | 409 | 5402 | 4 | 3.9 | 10003 | playing | `vjs-has-started vjs-playing` | 顯示 | 正常 |
| A-2 | 327 | 3441 | 4 | 3.3 | 8164 | playing | `vjs-has-started vjs-playing` | 顯示 | 正常 |
| A-3 | 191 | 3561 | 22 + 4 | 21.4 | 30555 | playing | `vjs-has-started vjs-playing` | 顯示 | 正常 |
| B-1 | 90 | — | — | 0 | — | paused t=0 | `vjs-ad-loading vjs-ad-playing …vjs-paused` | （已移除） | 未測（卡住） |
| B-2 | 216 | — | — | 0 | — | paused t=0 | 同上 | — | 未測（卡住） |
| B-3 | 327 | — | — | 0 | — | paused t=0 | 同上 | — | 未測（卡住） |
| B-4 | 201 | — | — | 0 | — | paused t=0 | 同上 | — | 未測（卡住） |
| B-5 | 199 | — | — | 0 | **1190** | playing | `vjs-has-started vjs-playing` | 不存在（已移除） | 正常 |
| B-6（觀察 120 s） | 201 | — | — | 0 | 123759（點播放鈕後） | playing | `vjs-ad-loading vjs-ad-playing … vjs-playing` | — | 點控制列播放鈕可恢復 |
| BL-1 | 2468 | 4767 | 4 | 1.0 | — | paused t=0 | `vjs-ad-playing …vjs-paused` | — | 未測（卡住） |
| BL-2 | 462 | 3921 | 4 | 0.9 | — | paused t=0 | 同上 | — | 未測（卡住） |
| BL-3（觀察 120 s） | 205 | 5047 | 4 | 0.9 | — | paused t=0 | 同上 | — | 控制列不可點，無法恢復 |
| BL-4 | 214 | 5778 | 4 | 1.0 | 73785（按空白鍵後） | playing | `vjs-ad-playing … vjs-playing` | — | 空白鍵可恢復 |
| C-1 | 161 | 3179 | 4 | 3.9 | 9117 | playing | `vjs-has-started vjs-playing` | 顯示 | 正常 |
| C-2 | 176 | 9218 | 4 | 3.9 | 13596 | playing | `vjs-has-started vjs-playing` | 顯示 | 正常 |
| C-3 | 201 | 2713 | 4 | 3.7 | 7057 | playing | `vjs-has-started vjs-playing` | 顯示 | 正常 |

（單位：ms，除非另外標註。「—」表示沒有發生。）

### A（對照）

- class 時間線（A-1）：`vjs-paused` → 409 ms `vjs-ad-loading vjs-ad-playing vjs-has-started vjs-paused` → 5659 ms `vjs-ad-playing …`（廣告開始播放後 `vjs-ad-loading` 消失）→ 10060 ms `vjs-has-started vjs-playing`。
- 廣告 video `ended` 後 0.4–0.6 s，主片觸發 `playing`（A-1：9485 → 10003；A-2：7546 → 8164；A-3：30141 → 30555）。
- 主片開始時間約等於「廣告載入時間＋廣告長度」，廣告支數與長度每次不同：A-3 連播 22 s 與 4 s 兩支，主片到 30.6 s 才開始。

### B（舊 1.0.0 做法）

- 每次都在按「直接觀看」前約 1–2 秒，就把 `.player_ima-ad-container` 和 `.vjs-overlay-pause-ad-pc` 各移除 1 次。之後兩者都不會再出現（`removals` 各 1）。
- 按下後，播放器進入 `vjs-ad-loading vjs-ad-playing`，但**完全沒有送出 IMA 廣告請求**：t0 之後沒有任何 `pubads.g.doubleclick.net/gampad/ads` 請求；A/C 在 t0 之後都有一串請求。
- 5/6 次播放器停在 `vjs-ad-loading vjs-ad-playing … vjs-paused`，主片 `paused=true, t=0`，直到觀察結束（60 s；B-6 為 120 s）都沒有自動恢復。B-6 在 123 s 點一次控制列播放鈕後，主片可以播放，但 class 仍殘留 `vjs-ad-loading vjs-ad-playing`。
- 1/6 次（B-5）在 1.2 s 就開始播主片，沒有任何廣告，之後暫停與恢復都正常。
- console 沒有新增 `pageerror`；與 A 相比，B 少了 `VIDEOJS: WARN: Unexpected startLinearAdMode invocation (Preroll)`，因為根本沒有走到廣告開始那一步。也就是說，卡住時**沒有任何錯誤訊息**。

#### B 的時序差異（推論）

| run | 主片 `loadedmetadata` | 舊碼移除容器 | 結果 |
|---|---|---|---|
| B-1 | −2297 | −1829 | 卡住 |
| B-2 | −1681 | −1731 | 卡住 |
| B-3 | −2580 | −2080 | 卡住 |
| B-4 | −2503 | −1977 | 卡住 |
| B-5 | **−346** | **−921** | 1.2 s 開始播主片，沒有廣告 |
| B-6 | −3209 | −1997 | 卡住 |

- 【推論】B-5 是唯一一次在主片 `loadedmetadata` **之前**就移除容器的執行，也是唯一沒有卡住的一次。B-2 雖然移除時間只比 `loadedmetadata` 早 50 ms，仍然卡住，因此邊界不明確。
- 【推論】舊碼的結果取決於頁面載入速度與 IMA 初始化之間的競態，不是可靠的「跳過廣告」。正式環境由 Tampermonkey 在 document-idle 注入，時序可能和這裡不同，但同樣存在這個競態。
- 試跑（pilot，正式資料收集前的第一版腳本，JSON 已被覆寫，只保留終端輸出）也觀察到同樣兩種結果：1 次卡住，1 次在 1.2 s 開始播主片。

### BL（廣告播放中才移除）

- 廣告 video 播到 t≈1 s 時，容器被移除；廣告 video 隨即觸發 `pause`（`isConnected=false`），停在 t≈0.9–1.0 s，不會觸發 `ended`。
- 播放器停在 `vjs-ad-playing vjs-has-started vjs-paused`；之後沒有新的廣告請求，主片也沒有開始。
- 在 `vjs-ad-playing` 狀態下，`.vjs-control-bar` 是 `display:none`，所以控制列播放鈕無法點擊（Playwright 回報 `element is not visible`，BL-3、BL-4）。對使用者來說，畫面停在主片第一格，沒有控制列（`runs/BL-3-recovery.jpg`）。
- BL-4：把焦點放在 `.video-js` 上按空白鍵後，主片會開始播放（5 秒後 t=4.9 s），但 class 仍殘留 `vjs-ad-playing`。
- console 沒有 `pageerror`。

### C（CSS 隱藏）

- `.player_ima-ad-container` 在整個廣告期間都是 computed `display:none`；廣告 video 照樣從 0 播到約 4 s，然後 `ended`（`adPlayingWhileHidden=true`，3/3）。
- 主片在廣告 `ended` 後 0.07–1.6 s 開始（C-1：7489 → 9117；C-2：13496 → 13596；C-3：6990 → 7057），時間與 A 相同量級；開始時間取決於廣告載入與廣告長度，CSS 隱藏不影響。
- 廣告期間畫面是黑色播放區，沒有任何提示（`runs/C-1-during-ad.jpg`；對照 A 的廣告畫面 `runs/A-1-during-ad.jpg`）。
- 沒有新增錯誤；暫停廣告（`.vjs-overlay-pause-ad-pc`）不受影響，暫停時照常顯示；暫停與恢復都正常。

### 廣告音訊

- **未觀察到可聽見的廣告音訊**：所有執行中，主片從載入起就是 `muted=true`（站方為了自動播放而靜音，或 headless 自動播放政策所致）。廣告 video 播放期間一律是 `muted=true, volume=0`，IMA 跟隨主片的靜音狀態。
- 因此本實驗**無法判斷**使用者取消靜音時的廣告聲音行為。【推論】C 的廣告仍在背景播放，若使用者已取消靜音，可能會「聽得到廣告但看不到畫面」；B/BL 的廣告 video 已暫停或從未載入，應不會有聲音。這些都沒有驗證。

### console 錯誤

- 每個情境都會出現、與情境無關的站方錯誤：`Failed to load resource` 400/404/502、`[postABDivide] Post AB Divide Failed: Experiment is inactive`、偶發的 `Experiment initExperiment error … Request timeout after 800 milliseconds` 與 `net::ERR_NAME_NOT_RESOLVED`（第三方 sync 網域，例如 `match.sharethrough.com`）。
- 只有 A/C/BL 出現（廣告確實開始時）：`VIDEOJS: WARN: Unexpected startLinearAdMode invocation (Preroll)`。這屬於站方原本就有的行為。
- 所有情境都沒有 `pageerror`（未捕捉例外）。

## 對實作（T260）的附帶觀察

- SPEC 規定的快捷鍵廣告判斷（`.video-js` 有 `vjs-ad-playing` 或 `vjs-ad-loading` 時不快轉）在 A/C 中和實際廣告期間一致：class 只在廣告期間出現，主片開始播放時就會移除。
- 試跑的 A 曾觀察到主片播放中仍帶有 `vjs-ad-content-resuming`，暫停並恢復後才消失（JSON 已被覆寫，只保留終端輸出）。SPEC 只看 `vjs-ad-playing`／`vjs-ad-loading`，所以不受影響；**不要**改成比對 `vjs-ad-` 前綴。
- 若有人另外移除 IMA 容器（例如同時安裝舊版腳本），`vjs-ad-loading`／`vjs-ad-playing` 會永久殘留，即使主片已經在播放，快轉也會一直被擋下並顯示「廣告播放中，未快轉」。這只是環境衝突的提醒，不需要因此改 SPEC。

## 未觀察到／未涵蓋

- **midroll**：每次主片只播約 20 秒，未觀察到 midroll；本次沒有延長觀察。
- 取消靜音時的廣告音訊（見上方）。
- 真實 Tampermonkey 環境（document-idle 注入時序）、登入使用者、VIP、行動版版型。
- 換集（SPA 路由）後第二次 preroll 的行為，尤其 B/BL 移除容器後換集是否仍然卡住。
- 卡住後長時間（超過 120 秒）是否會因 IMA 逾時而自動恢復。

## 重跑方式

```bash
# 單次：情境 A|B|BL|C、執行編號；OBSERVE_MS 可延長等待主片開始的上限（預設 60000）
node linetv/research/preroll/run-preroll.mjs A 1
OBSERVE_MS=120000 node linetv/research/preroll/run-preroll.mjs B 5
# 彙整
node linetv/research/preroll/summarize.mjs
```

- 輸出會覆寫 `preroll/runs/` 裡的同名檔案。廣告投放每次都可能不同，請以重跑當下的結果為準。
- 證據檔：`runs/*.json`、`runs-summary.json` 可以進版控（第三方 URL 已去掉 query，不含 cookie/token）。
- **截圖 `runs/*.jpg`（約 1.8 MB）刻意不進版控**，只供本機檢視。
