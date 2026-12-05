# YouTube 快轉 規格 1.1.0

## 名稱與設定遷移（2026-12-05）

本版統一腳本顯示名稱與 `@namespace` 為 `https://github.com/vanisoul/tampermonkey-typescript`。Tampermonkey 可能視為另一支腳本；請先備份舊設定、停用或刪除舊版，再安裝新版並重新設定。GM Storage 不會自動跨腳本遷移；腳本內部儲存鍵不變，ANIHK 的同站 localStorage 快取也不變。以下舊版升級／沿用設定的敘述若與本節衝突，以本節為準。

油猴選單最後一項為「贊助」，點擊才會以 `GM_openInTab` 另開新分頁到 https://p.ecpay.com.tw/599195F；不會自動連線或開啟付款頁，不會自動付款。


> **狀態：已確認，已實作（`youtube-enhancer.user.js` 1.0.0）；真正 Tampermonkey／Firefox 手測待完成。**
>
> - 定案日期：2026-12-05。
> - 決策來源：使用者回答評估檔 [`2026-12-04-youtube-native-assessment.md`](2026-12-04-youtube-native-assessment.md) 的待決題，由調度者 orch-youtube-native 於 T273 轉達。決定摘要見評估檔「使用者決定」一節。
>   - Q16 改選 B：每次快轉成功都顯示吐司「+N 秒」。
>   - 其餘題目全部照建議：Q1 B＋Q19 A、Q5 A、Q6 A、Q8 B2、Q9 A、Q9a a、Q10 A、Q11 A＋Q11a a、Q12 B，以及 Q2、Q3、Q4、Q7、Q13、Q14、Q15、Q17、Q18、Q20、Q21、Q22 照 (B) 表。
> - 條文後的「（Qn X）」是追溯用的題號與選項，詳細理由見評估檔 §5。
> - 證據簡稱：舊碼＝`src/youtube-video-skip.tsx`；L＝`research/2026-12-04-legacy-behavior.md`；P＝`research/2026-12-04-site-probe.md`；R＝`research/site-probe/results.json`；TM＝Tampermonkey 官方文件（Context7）。

## 1. 目標與範圍

- 目標：按觸發鍵（預設 `h`），讓 YouTube 影片往後跳固定秒數（預設 90 秒），用於跳過片頭。觸發鍵與秒數可在 Tampermonkey 選單修改。保留舊核心（舊碼 `:17-66`）。
- 交付物：單一可直接安裝的 `youtube/youtube-enhancer.user.js`，原生 JS，不使用 build、不使用框架。
- 這是**新腳本**，不是舊腳本的升級版（Q1 B＋Q19 A）。安裝前必須在 Tampermonkey 停用或刪除舊的 `youtube Video Skip`，否則兩支都會在按鍵時快轉（見 README 與驗收 #33）。
- 不做：
  - 不沿用 Bilibili／LINE TV 的特殊規格。
  - 不用 YouTube 未公開 API 改變播放狀態（Q21 A）。`unsafeWindow` 只用來讀取直播狀態（Q11a a）。
  - 沒有倒轉鍵（Q4 A）。
  - 不處理廣告略過，廣告中按鍵不動作（Q12 B）。
  - 不支援 Shorts（Q9 A）。

## 2. Metadata

```js
// ==UserScript==
// @name         YouTube 快轉
// @namespace    https://github.com/vanisoul/tampermonkey-typescript
// @version      1.1.0
// @description  按觸發鍵（預設 h）讓 YouTube 影片往後跳指定秒數（預設 90 秒），可在 Tampermonkey 選單修改
// @author       Vanisoul
// @license      MIT
// @match        https://www.youtube.com/*
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        GM_addValueChangeListener
// @grant        unsafeWindow
// ==/UserScript==
```

| 欄位 | 說明 | 來源 |
| --- | --- | --- |
| `@name`／`@version` | 新腳本 `YouTube Enhancer` 從 `1.0.0` 開始 | Q19 A |
| `@namespace` | 沿用舊值（作者 Greasy Fork 頁） | Q19 A 建議、舊碼 `:8` |
| `@author`／`@license` | `Vanisoul`／`MIT` | 使用者指定、舊碼 `:5`、`:7` |
| `@match` | 只有 `https://www.youtube.com/*` | Q20 A |
| `@noframes` | 其他網站嵌入的 iframe 不執行；直接開啟的 `/embed/` 頁面（最上層）仍會執行 | Q10 A |
| `@run-at` | 不寫，用 Tampermonkey 預設 `document-idle`（P §7）；`window` capture 不受注入時機影響（Q8 B2） | 建議 |
| `GM_getValue`／`GM_setValue`／`GM_registerMenuCommand` | 設定與選單 | 舊版功能（L §2） |
| `GM_addValueChangeListener` | 跨分頁同步 | Q18 A |
| `unsafeWindow` | **只用於** `unsafeWindow.document.querySelector("#movie_player").getVideoData().isLive`，不得用於其他用途 | Q11a a |
| 不加 | `GM_unregisterMenuCommand`（改用 menu `id` 更新，Q17 A）；`@downloadURL`／`@updateURL`（不發布，Q19 A）；`@exclude`（Q10 A） | — |
| `GM_info` | 不需要 `@grant`（P §7：即使 `@grant none` 也有 `GM_info`），用於 §3.3 版本判斷 | TM |

## 3. 設定

### 3.1 設定 key 表

新 key 使用 `youtubeEnhancer.` 前綴，**不讀取**舊 key `triggerKey`／`OPTime`（Q1 B）。

| 用途 | GM key | 型別 | 預設 | 驗證 |
| --- | --- | --- | --- | --- |
| 觸發鍵 | `youtubeEnhancer.triggerKey` | string，1 個 code point，小寫 | `"h"` | §3.2 觸發鍵規則（Q2 B） |
| 快轉秒數 | `youtubeEnhancer.skipSeconds` | number，整數 | `90` | §3.2 秒數規則（Q3 A） |

**YouTube 衝突鍵集合**（觸發鍵設成這些鍵時，用吐司警告但仍儲存，Q2 B；來源 P §2.1、P §2.2）：

| 類別 | 字元 | YouTube 用途 |
| --- | --- | --- |
| 播放控制 | `k` `j` `l` | 播放／暫停、−10 秒、+10 秒 |
| 介面 | `f` `t` `i` `m` `c` | 全螢幕、劇院模式、迷你播放器、靜音、字幕 |
| 跳到百分比 | `0` `1` `2` `3` `4` `5` `6` `7` `8` `9` | 0%～90% |
| 逐格／速度 | `,` `.` `<` `>` | 逐格、播放速度 |
| 字幕字型／全景 | `+` `-` `[` `]` `w` `a` `s` `d` | 字幕字型大小、全景縮放與平移 |
| 搜尋 | `/` | 聚焦搜尋框 |
| 搭配 Shift | `n` `p` `?` | `Shift+N` 下一部、`Shift+P` 上一部、`Shift+?` 快捷鍵清單。因為 Shift 也會觸發（Q5 A），這三個也算衝突 |

`h` 不在集合內（P §0#1）。

### 3.2 驗證與讀取規則

**觸發鍵輸入規則**（Q2 B）：

1. `prompt` 回傳 `null` → 取消，不改變、不提示。
2. 去掉前後空白（trim）；trim 後為空字串 → 視同取消，不改變、不提示。所以**空白鍵不能設為觸發鍵**。
3. trim 後必須剛好 1 個 Unicode code point（`[...s].length === 1`），而且不是控制字元（不符合 `/\p{C}/u`）；否則用吐司提示「觸發鍵只能是 1 個字元」，保留原值。
4. 通過後用 `toLowerCase()` 轉小寫再儲存（不用 `toLocaleLowerCase()`，避免 L §5 的 `İ` 問題）。以轉小寫後的結果判斷長度：轉小寫後若不是剛好 1 個非控制字元 code point（例如 `İ` 轉小寫後是 2 個 code point），視同第 3 點無效，提示「觸發鍵只能是 1 個字元」並保留原值。
5. 屬於 §3.1 衝突鍵集合 → 照存，並顯示警告吐司（§3.4）；否則顯示成功吐司。

**秒數輸入規則**（Q3 A）：

1. `prompt` 回傳 `null` 或 trim 後為空字串 → 取消，不改變、不提示。
2. 去掉前後空白 → 全形數字 `０`～`９` 轉成半形 → 必須整串符合 `^[0-9]+$` → 轉成整數 → 必須在 1～3600 之間。
3. 任一步失敗 → 吐司提示「快轉秒數須為 1～3600 的整數」，保留原值；成功 → 儲存 number 並顯示成功吐司。

**讀取儲存值**（啟動時與收到同步通知時）：

- 觸發鍵：必須是 string → trim → 不可為空 → 剛好 1 個非控制字元 code point → 轉小寫後使用。任一步不符合，本次使用 `"h"`，**不覆寫**儲存值。
- 秒數：必須是 `typeof === "number"`、整數、在 1～3600 之間。不符合（包括字串 `"90"`）時，本次使用 `90`，不覆寫儲存值。
- 依據：修正舊版字串串接與 NaN TypeError（L §4、L §7）。

**同步**（Q18 A）：

- 啟動時讀取一次，存在記憶體中。
- 對兩個 key 各註冊 `GM_addValueChangeListener`。收到變更（包括其他分頁）時，依上面的讀取規則更新記憶體中的值，並更新選單名稱（§3.3）。同步**不顯示吐司**。
- 本分頁經由選單修改時，`GM_setValue` 後直接更新記憶體中的值。

### 3.3 選單（Q17 A、Q15 A）

| 項目 | 名稱（可更新時） | 固定名稱（退路） | 行為 |
| --- | --- | --- | --- |
| 設定觸發鍵 | `設定觸發鍵（目前 h）` | `設定觸發鍵` | `prompt("請輸入觸發鍵（1 個字元）", 目前值)`，規則見 §3.2 |
| 設定快轉秒數 | `設定快轉秒數（目前 90 秒）` | `設定快轉秒數` | `prompt("請輸入快轉秒數（1～3600 的整數）", 目前值)`，規則見 §3.2 |

只有這兩項，沒有啟用／停用或恢復預設。

註冊與更新：

1. 啟動時對每個項目呼叫一次 `GM_registerMenuCommand`，保存回傳的 id。
2. 判斷是否「可更新」：`GM_info.scriptHandler === "Tampermonkey"`，而且 `GM_info.version` 的主版本 ≥ 5。TM 文件說 `id` 選項是 v5.0+，找不到 id 時會新建項目（TM `GM_registerMenuCommand`；P §7）。〔推論〕5.0 以前帶 `{ id }` 重新註冊，可能產生重複的選單項目。
3. 可更新：啟動時用「可更新時」名稱註冊；設定變更（含同步）後，以 `{ id }` 選項再呼叫 `GM_registerMenuCommand` 更新名稱。
4. 不可更新（版本低於 5、欄位不存在或無法解析）：用固定名稱，只註冊一次，之後不再呼叫。
5. 不呼叫 `GM_unregisterMenuCommand`。
6. 〔實作時必測〕TM 文件把 `GM_info.version` 描述為「the script version」。實作時要確認它是不是 Tampermonkey 版本；若不是，第 2 點改用能取得 Tampermonkey 版本的欄位；找不到可靠欄位就一律用固定名稱。

### 3.4 吐司（非阻塞提示）

| 時機 | 文字 | 來源 |
| --- | --- | --- |
| 快轉成功 | `+N 秒`（N 為目前設定的秒數，例如 `+90 秒`；即使被夾到片尾，也顯示設定值） | Q16 B |
| 廣告中按觸發鍵 | `廣告中，略過` | Q12 B |
| 觸發鍵設定成功 | `觸發鍵已設為 X` | Q15 A |
| 觸發鍵設定成功但屬於衝突鍵 | `觸發鍵已設為 X（YouTube 也使用此鍵，將由本腳本優先）` | Q2 B、Q8 B2 |
| 觸發鍵輸入無效 | `觸發鍵只能是 1 個字元` | Q15 A |
| 秒數設定成功 | `快轉秒數已設為 N 秒` | Q15 A |
| 秒數輸入無效 | `快轉秒數須為 1～3600 的整數` | Q15 A、Q3 A |

不顯示吐司的情況：直播（Q11 A）、Shorts（Q9 A）、找不到影片（Q13 A）、長按連發、跨分頁同步。

形式：

- 掛載位置：每次顯示時取 `document.fullscreenElement ?? document.body`，全螢幕時也看得到。
- 固定在視窗角落，約 2 秒後自動消失。同時只顯示一則，新的取代舊的並重新計時。
- 樣式用 inline style，不注入全站 CSS。
- 不可聚焦、不接收輸入：`pointer-events: none`，不設 `tabindex`，不含可聚焦子元素，設定 `aria-live="polite"`，不呼叫 `focus()`。
- 不使用 `alert`（Q15 A）。

### 3.5 不搶焦點

腳本在任何路徑（按鍵處理、seek、吐司、選單 callback）都不呼叫 `focus()`、`blur()`，也不改變 `document.activeElement`。依據：〔推論〕YouTube 原生鍵的作用和焦點位置有關（P §2.3）。

## 4. 事件處理流程

- 監聽：`window.addEventListener("keydown", handler, true)`（capture；Q8 B2），腳本注入時立即綁定，沒有延遲。
- 整個 handler 包在 `try/catch` 中，例外只寫入 `console.debug`，不往外丟。

**階段一：判斷是否「符合觸發鍵」**。任一步不符合就直接 return，不呼叫 `preventDefault`，事件照常交給 YouTube：

1. `typeof event.key !== "string"` → return（防護沒有 `key` 的合成事件）。
2. `event.isComposing` 為真，或 `event.key === "Process"` → return（Q7 A）。
3. `ctrlKey`、`altKey`、`metaKey` 任一為真 → return。`shiftKey` 不檢查（Q5 A）。
4. 取 `event.composedPath()[0]`（取不到時用 `event.target`）；若是 `input`、`textarea`、`select`，或 `isContentEditable` 為真 → return（Q7 A）。
5. `event.key.toLowerCase() !== 觸發鍵` → return（Q22 A）。

**符合觸發鍵**：立即 `event.preventDefault()`＋`event.stopPropagation()`（Q8 B2）。之後不論階段二結果如何，這個事件都不會交給 YouTube。

**階段二：決定是否 seek**。任一步不符合就 return：

6. `event.repeat` 為真 → return，不提示（Q6 A）。
7. `location.pathname` 以 `/shorts/` 開頭 → return，不提示（Q9 A）。
8. 取得 video（§5）；找不到或無效 → return，不提示（Q13 A）。
9. `#movie_player` 有 `ad-showing` class → 顯示吐司「廣告中，略過」，return（Q12 B；判斷依據 P §0#7，不使用 `ad-created`）。
10. 直播判斷（Q11 A＋Q11a a）：`const p = unsafeWindow.document.querySelector("#movie_player")`；若 `typeof p?.getVideoData === "function"` 且 `p.getVideoData()?.isLive === true` → return，不提示。取不到元素、方法不存在或丟出例外，都視為「不是直播」，繼續執行。
    - 〔推論〕必須經由 `unsafeWindow.document` 取得元素，從沙盒的 `document` 取得的元素通常看不到頁面掛上的方法（評估檔 §7 第 1 點）。
    - 不可用 `.ytp-live-badge` 是否存在來判斷：一般影片頁也有這個元素（R `pages.watch.snap.live_badge`、`pages.live.snap.live_badge`）。
11. 計算目標時間（§6）；目標無效（非有限數，或夾值後不晚於目前時間）→ return，不顯示吐司。
12. 寫入 `video.currentTime = target`。
13. 顯示吐司「+N 秒」（Q16 B）。

全程不改變焦點（§3.5）。

## 5. video 選擇

- 每次按鍵都重新查詢，不快取（舊碼 `:55-57`；SPA 換片時 video 元素會重用，P §5）。
- selector：`#movie_player > div.html5-video-container > video`（舊碼 `:56`；P §0#2）。適用於：
  - watch 頁；
  - 迷你播放器（Q9a a，〔推論〕仍是同一個 `#movie_player`，需手測）；
  - 直接開啟的 `/embed/` 頁（Q10 A；P §0#9）。
- Shorts：在 §4 第 7 步就已略過，不會走到這裡（舊 selector 在 Shorts 會選到隱藏的 video，P §0#3）。
- 有效條件：找得到元素，而且 `Number.isFinite(video.duration)`；否則視為找不到（P §6：embed 未播放時 `duration` 是 NaN）。這個條件不能排除直播，直播由 §4 第 10 步處理。

## 6. seek 邊界

- 方式：`video.currentTime = target`（Q21 A）。
- `target = video.currentTime + 秒數`（舊碼 `:58`）；秒數一定是 1～3600 的整數（§3.2）。
- `target` 不是有限數 → 不 seek（避免 TypeError，L §7）。
- `video.seekable.length > 0` 且 `target` 超過最後一段的結尾 → 夾到該段結尾。
- 夾值後 `target` 不晚於目前時間（例如已在片尾，或 seekable 結尾早於目前時間）→ 不 seek、不顯示吐司，避免倒退（T301 審查後補定）。
- 超過片尾：交給瀏覽器夾到片尾，可能觸發影片結束與自動播放下一部（Q14 A；HTML 規格行為，L §7）。
- 沒有倒轉，不會產生負值（Q4 A）。

## 7. 驗收情境

前提（除非另外註明）：只安裝新腳本、舊 `youtube Video Skip` 已停用；觸發鍵 `h`、秒數 90；Chrome＋Tampermonkey 5 以上；未登入。每條都只有一種預期結果。

| # | 情境 | 操作 | 預期 |
| --- | --- | --- | --- |
| 1 | watch 頁正片播放中，焦點在 body | 按 `h` | 時間 +90 秒；顯示吐司「+90 秒」；YouTube 沒有其他反應 |
| 2 | 同 #1 | 按 `Shift+H`（或開 Caps Lock 按 `h`） | 同 #1 |
| 3 | 同 #1 | 分別按 Ctrl+H、Alt+H、Meta+H | 腳本不動作、不顯示吐司（瀏覽器自己的快捷鍵照常） |
| 4 | 同 #1 | 按住 `h` 1 秒 | 只 +90 一次，只顯示一次吐司 |
| 5 | 頁面剛載入（DOMContentLoaded 後 1 秒內），影片已開始播放 | 按 `h` | +90 秒，沒有 3 秒延遲 |
| 6 | 焦點在搜尋框 | 輸入 `h` | 字元正常輸入，影片不動，不顯示吐司 |
| 7 | 登入後，焦點在留言框或直播聊天室 | 輸入 `h` | 字元正常輸入，影片不動，不顯示吐司 |
| 8 | 焦點在 body，使用注音或倉頡組字中 | 按 `h` 鍵 | 腳本不動作 |
| 9 | 首頁（沒有迷你播放器）、搜尋結果頁、頻道頁 | 按 `h` | 不動作、不顯示吐司，console 沒有錯誤 |
| 10 | watch 頁點選相關影片，站內換到下一部 | 按 `h` | 新影片 +90 秒，顯示吐司 |
| 11 | 正片剩不到 90 秒 | 按 `h` | 跳到片尾，顯示吐司「+90 秒」 |
| 12 | 前置廣告播放中 | 按 `h` | 廣告時間不變，顯示吐司「廣告中，略過」 |
| 13 | 廣告結束、回到正片（`ad-created` 殘留） | 按 `h` | +90 秒，顯示吐司「+90 秒」 |
| 14 | 直播頁 | 按 `h` | 時間不變、不顯示吐司，console 沒有錯誤 |
| 15 | Shorts 頁 | 按 `h` | 時間不變、不顯示吐司，console 沒有錯誤 |
| 16 | 迷你播放器：watch 頁播放中，切到首頁讓影片縮到右下角 | 按 `h` | 迷你播放器中的影片 +90 秒，顯示吐司 |
| 17 | 其他網站嵌入的 YouTube iframe | 點進 iframe 播放後按 `h` | 時間不變（腳本不在 iframe 執行） |
| 18 | 直接在網址列開啟 `https://www.youtube.com/embed/<id>` 並開始播放 | 點播放器後按 `h` | +90 秒，顯示吐司 |
| 19 | 焦點在 `#movie_player` | 按 `h` | +90 秒，顯示吐司 |
| 20 | 原生快捷鍵回歸：觸發鍵維持 `h`，焦點在 body 與 `#movie_player` 各測一次 | 分別按 `j`、`k`、`l`、`←`、`→`、`5`、`0`、`Shift+N`、`f`、`m` | 每個鍵的效果都和停用腳本時完全相同 |
| 21 | 不搶焦點：焦點分別在 body、`#movie_player` | 記下 `document.activeElement`，按 `h`，再檢查；吐司顯示時按 Tab | `activeElement` 前後相同；Tab 不會停在吐司上 |
| 22 | 不搶焦點：焦點在 `#movie_player` | 按 `h` 後，依序按 `k`、`←`、`↑` | `k`、`←`、`↑` 的效果，和同樣焦點下沒按 `h` 時完全相同 |
| 23 | 選單把觸發鍵改成 `k` | — | 顯示吐司「觸發鍵已設為 k（YouTube 也使用此鍵，將由本腳本優先）」 |
| 24 | 接 #23，焦點在 body，影片播放中 | 按 `k` 一下 | +90 秒、顯示吐司「+90 秒」，影片**不**暫停 |
| 25 | 接 #23 | 按住 `k` 1 秒 | 只 +90 一次，影片在整個過程中都不暫停 |
| 26 | 接 #23，前置廣告播放中 | 按 `k` | 顯示吐司「廣告中，略過」，廣告不暫停、時間不變 |
| 27 | 接 #23，焦點在 body | 按 Ctrl+K | 腳本不動作，事件照常交給瀏覽器與 YouTube |
| 28 | 選單輸入觸發鍵 `H` | 之後按 `h` | 儲存為 `h`；顯示「觸發鍵已設為 h」；按 `h` 會觸發 |
| 29 | 選單輸入觸發鍵 ` h `（前後空白） | — | 儲存為 `h`，顯示成功吐司 |
| 30 | 選單輸入觸發鍵只有空白（例如按一下空白鍵） | — | 不改變、不顯示吐司 |
| 31 | 選單輸入觸發鍵 `hh` 或 `👍🏽` | — | 保留原值，顯示「觸發鍵只能是 1 個字元」 |
| 32 | 選單輸入觸發鍵 `😀` | — | 儲存為 `😀`，顯示成功吐司 |
| 33 | 新舊腳本並存：舊 `youtube Video Skip` 仍啟用，兩者觸發鍵都是 `h` | 按 `h` | 時間只 +90 秒：新腳本在 `window` capture 攔下事件（§4，Q8 B2），舊腳本在 `document` bubble 收不到。但只要兩者觸發鍵不同，舊腳本仍會獨立動作，所以安裝前仍須停用舊腳本（調度者於 T299 依實測修正本條，原預期 +180 與 §4 矛盾） |
| 34 | 選單秒數輸入 ` 15 ` | 按 `h` | 儲存為 15；顯示「快轉秒數已設為 15 秒」；按 `h` 後 +15 秒，吐司「+15 秒」 |
| 35 | 選單秒數輸入 `９０` | — | 儲存為 90，顯示成功吐司 |
| 36 | 選單秒數分別輸入 `90abc`、`-30`、`0`、`1.5`、`1e3`、`3601` | — | 每次都保留原值，顯示「快轉秒數須為 1～3600 的整數」 |
| 37 | 選單按取消，或輸入空字串 | — | 不改變、不顯示吐司 |
| 38 | 在 Tampermonkey 儲存頁把 `youtubeEnhancer.skipSeconds` 改成字串 `"90"`、`"abc"` 或 `-5`，重新整理 | 按 `h` | +90 秒，console 沒有錯誤；儲存值保持手動改過的內容 |
| 39 | 在 Tampermonkey 儲存頁把 `youtubeEnhancer.triggerKey` 改成 `" "` 或 `"H"`，重新整理 | 按 `h` | 觸發 +90；儲存值保持手動改過的內容 |
| 40 | 舊 key `triggerKey`=`"j"`、`OPTime`=`30` 仍存在於舊腳本中，新腳本首次安裝 | 按 `h` | 使用預設 `h`／90（新腳本不讀舊 key） |
| 41 | 兩個分頁，在 A 分頁把秒數改成 60 | 不重新整理，在 B 分頁按 `h` | B 分頁 +60 秒、吐司「+60 秒」；B 分頁的選單名稱顯示「目前 60 秒」；B 分頁不會因為同步而顯示吐司 |
| 42 | 選單名稱更新（Tampermonkey 5 以上） | 改秒數後開啟選單 | 名稱變成「設定快轉秒數（目前 N 秒）」，**沒有**重複的選單項目 |
| 43 | 全螢幕播放中 | 按 `h` | +90 秒，吐司「+90 秒」顯示在全螢幕畫面內，仍維持全螢幕 |
| 44 | 全螢幕播放中，前置廣告播放 | 按 `h` | 吐司「廣告中，略過」顯示在全螢幕畫面內，仍維持全螢幕 |
| 45 | Firefox＋Tampermonkey | 重跑 #1、#6、#9、#12、#14、#21 | 結果與 Chrome 相同 |

## 8. 實作時必須驗證的事項

以下在研究階段無法驗證；實作後要手測，結果若與本規格不符，回報後再修正規格，不要自行改變行為：

1. Tampermonkey 沙盒中：
   - `unsafeWindow.document.querySelector("#movie_player").getVideoData().isLive` 是否可讀（§4 第 10 步）；
   - 讀取 `ad-showing` class 與 DOM 事件是否正常（評估檔 §7 第 1 點）。
2. `GM_info.version` 的意義（§3.3 第 6 點）。
3. 迷你播放器是否仍符合 selector（驗收 #16）；首頁滑鼠預覽播放器會不會被選到（評估檔 §7 第 8 點）。
4. 登入後的留言框與聊天室是否被 Q7 規則正確排除（驗收 #7）。
5. 播放中 +90 跨出緩衝範圍、正片跨片尾的實際表現（驗收 #11；P §6 環境限制）。
6. Ctrl+H 等瀏覽器保留鍵是否會送到網頁（驗收 #3；不影響規格，因為一律略過）。
7. Firefox 行為（驗收 #45）。
