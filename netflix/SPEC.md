# Netflix 增強器 規格 2.1.0

## 名稱與設定遷移（2026-12-05）

本版統一腳本顯示名稱與 `@namespace` 為 `https://github.com/vanisoul/tampermonkey-typescript`。Tampermonkey 可能視為另一支腳本；請先備份舊設定、停用或刪除舊版，再安裝新版並重新設定。GM Storage 不會自動跨腳本遷移；腳本內部儲存鍵不變，ANIHK 的同站 localStorage 快取也不變。以下舊版升級／沿用設定的敘述若與本節衝突，以本節為準。

油猴選單最後一項為「贊助」，點擊才會以 `GM_openInTab` 另開新分頁到 https://p.ecpay.com.tw/599195F；不會自動連線或開啟付款頁，不會自動付款。


> 依據：`netflix/HANDOFF.md`「使用者決定」Q1–Q15（以此為準）；研究 `research/2026-12-05-legacy-behavior.md`（下稱〔舊碼〕，§7 缺陷 D1–D15、§10 建議）與 `research/2026-12-05-player-dom-research.md`（下稱〔DOM〕，§7 選擇器與訊號、§8 實測項 L1–L12）。
> 取代舊版 `src/netflix-enhancer.tsx`（Netflix 增強器 1.0.0，TS／React）。
> 狀態：第 3 版，使用者已於 2026-12-05 確認（21b4ef6）；2.0.0 依此實作並通過自動化測試與程式審查；**§10.3 登入實測尚未進行**（目前沒有訂閱帳號，使用者決定先合併，之後再測）。

## 1. 交付

| 檔案 | 內容 |
| --- | --- |
| `netflix/netflix-enhancer.user.js` | 唯一正式腳本，也是可安裝檔。手寫原生 JS 單檔，不需建置；沒有 React、MUI、打包、module import/export 或 CDN 函式庫（〔舊碼〕D12；Q13） |
| `netflix/SPEC.md` | 本規格 |
| `netflix/README.md` | 安裝、使用、從舊版移轉、使用者實測清單 |
| `netflix/tests/*` | 自動化測試（§10.1） |

## 2. Metadata

```
// ==UserScript==
// @name         Netflix 增強器
// @namespace    https://github.com/vanisoul/tampermonkey-typescript
// @version      2.1.0
// @description  Netflix 播放頁自動跳過簡介、前情提要與預告，自動下一集，預設播放速度
// @author       Vanisoul
// @match        https://www.netflix.com/*
// @noframes
// @run-at       document-end
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        GM_unregisterMenuCommand
// @grant        GM_addValueChangeListener
// @grant        unsafeWindow
// ==/UserScript==
```

| 欄位 | 依據與說明 |
| --- | --- |
| `@name`、`@version`、`@match`、`@noframes` | Q13。`@match` 必須涵蓋全站而非只有 `/watch/*`，因為從瀏覽頁進入播放頁是 SPA 切換、不會重新注入（〔DOM〕§2.1）。不再匹配其他 `*.netflix.com` 子網域與 iframe（〔舊碼〕D9） |
| `@run-at document-end` | 注入時 `document.body` 已存在，立即啟動，不再等 3 秒（〔舊碼〕D7） |
| `@grant` | 僅以上 6 項：GM 儲存兩項、選單兩項、多分頁同步 `GM_addValueChangeListener`（Q12）、讀取頁面播放器 API 的 `unsafeWindow`（Q15）。不需要 `GM_removeValueChangeListener`（腳本與頁面同生命週期） |
| `@author` | `Vanisoul`（共同原則） |
| 舊版未加 `@namespace`（現行已統一，見頂端） | 與舊版 1.0.0 相同（舊版沒有）。Tampermonkey 以 `@name`＋`@namespace` 識別腳本，預期會把 2.0.0 當成舊版的更新覆蓋安裝；加上 namespace 反而可能變成兩支並存。此為外部行為，未驗證，列入 L-K 實測 |

設定 GM key：**`netflix-enhancer:v2:settings`**（新 key）。不讀取、不遷移、不刪除舊 key `netflix-enhancer-settings`（Q7）。

## 3. 設定模型

key 內容為單一物件。讀取時以 `{...DEFAULT_SETTINGS, ...stored}` 合併，再逐欄驗證；不合法欄位改用預設值（〔舊碼〕D10）。stored 不是物件時整體使用預設值。

| 欄位 | 預設 | 規則 | 依據 |
| --- | --- | --- | --- |
| `skipEnabled` | `true` | boolean。同時控制跳過簡介（intro）、前情提要（recap）、預告（preplay） | Q2；舊版預設開 |
| `autoNextEnabled` | `true` | boolean | Q1；舊版預設開 |
| `speedEnabled` | `true` | boolean | Q10；舊版預設開 |
| `defaultSpeed` | `1` | 必須是 §3.1 段位之一（比對容差 0.001），否則改用 `1` | Q3；舊版預設 1 |

### 3.1 速度段位（使用者已確認，Q3）

```
SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]
```

循環順序：0.5 → 0.75 → 1 → 1.25 → 1.5 → 1.75 → 2 → 2.5 → 3 → 4 → 5 → 回到 0.5，共 11 段。`nextSpeed(s)` 回傳 `s` 在清單中的下一段，5 的下一段為 0.5；`s` 不在清單時回傳 `1`。

### 3.2 寫入與多分頁同步（Q12，〔舊碼〕D8）

- 寫入採「讀取最新值 → 合併單一欄位 → 驗證 → `GM_setValue` 整個物件」，不以本分頁快取的舊物件覆蓋其他分頁剛寫入的欄位。
- 啟動時對設定 key 註冊 `GM_addValueChangeListener`。收到 `remote === true` 的變更時，正規化新值、更新本分頁設定、重建選單，並依 §4.4 的「其他分頁」規則處理速度。其他分頁同步**不顯示吐司**（降噪，見 §7.1）。
- 本分頁自己寫入引發的 listener 回呼（`remote === false`）不重複處理。

## 4. 播放速度

### 4.1 作用範圍與主影片（〔舊碼〕D1、D2；〔DOM〕§2.2）

- 只在 `location.pathname` 符合 `^/watch/(\d+)` 時作用，`(\d+)` 稱為 **watch id**。瀏覽頁、標題頁自動播放的預覽影片一律不碰（修正 D2）。
- **主影片**：在播放頁依序取第一個命中的元素：
  1. `.watch-video video`
  2. `[data-uia="video-canvas"] video`
  3. `[data-uia="watch-video"] video`
  4. `video`：只有在前三個都沒有命中，**而且**文件中可見的 `<video>`（排除位於 `.preview-video`、`.billboard-row` 內的元素，可見性判定同 §5）恰好只有 1 個時，才使用該元素；否則視為沒有主影片。
- 離開 `/watch/` 時清除目前情境，之後不再處理任何影片事件。

### 4.2 集數情境（〔DOM〕§2.1–2.2、S2a）

Netflix 每集換新的 `<video>`，並以 Navigation API `replace` 改 URL；兩者不保證同時發生（換集空窗最長約 2.3 秒）。因此：

- **情境以主影片元素為準**：主影片元素改變（或主影片 `emptied`，見下）才建立新情境。watch id 只是情境的屬性。
- 每個情境保存：video、watch id、建立時間、是否手動改速、手動速度、目前目標速度、進行中的套用（§4.3）、上次套用是否走直接寫入備援與命中的 session movie id（§4.3）、改回計數（§4.5）、是否已放棄、本情境是否已點過下一集（§6）。情境資料以 `WeakMap`（key 為 video 元素）保存，元素移除後可被回收。
- **watch id 改變但主影片沒換**：
  - 若情境建立未滿 3 秒（先換影片、後換 URL 的順序），直接把情境的 watch id 更新為新值，不重設任何狀態。此時若本情境由腳本控制速度（`speedEnabled`、非手動、未放棄、已有目標速度），且上次套用走了直接寫入備援，或命中的 session movie id 與新 id 不同，就以新 id 再走一次 **API 同步**：目標 ≤ 2x 時 `setPlaybackRate(目標)`，> 2x 時 `setPlaybackRate(2)` 後確認影片仍為目標（流程同 §4.3）。API 同步不計入改回次數、不顯示吐司，並遵守單一進行中套用。目的：讓新一集 session 的 Cadmium 內部速度與影片一致，原生選單手動改速才會觸發事件。
  - 否則把情境標為「過渡中」：不套用速度、不顯示速度吐司、不處理該影片的 `ratechange` 改回、**不點擊下一集**，並排定 3 秒後再掃描一次。新主影片出現時照常建立新情境。3 秒後主影片仍未改變，則在同一個 video 上建立新情境（watch id 為新值）：手動標記、放棄狀態、改回計數重設，但**保留「已點過下一集」標記**（避免同一個 video 上再點一次而連跳）。
- **主影片 `emptied`**：清除目前情境並排定一次掃描；掃描時若主影片仍是同一元素，就在該元素上建立新情境。若 watch id 也沒變（可能是同一集內重建來源），新情境**保留手動標記與手動速度**及「已點過下一集」標記；watch id 改變則全部重設。同一集中途是否會觸發 `emptied` 列為觀察項 L-N。
- 「播放速度 x」吐司以「video 元素＋watch id」去重（`WeakMap<video, Set<watch id>>`）：同一個 video 在同一個 watch id 下最多顯示一次。先換影片、後換 URL 時，吐司在新影片首次套用時顯示，之後的 id 更新與 API 同步不再顯示。

### 4.3 套用方式（Q15；〔DOM〕§2.3、§3、§7.2，C[A]–C[C]）

`applyRate(context, rate)`：

**單一進行中套用**：每個情境同時只允許一個進行中的套用。進行中時收到新的套用請求，只更新目標速度，不另起流程；流程結束前會以最新目標再檢查一次。

**rate ≤ 2：先走 Cadmium API**

1. 只透過 `unsafeWindow` 讀取 `unsafeWindow.netflix?.appContext?.state?.playerApp?.getAPI?.()?.videoPlayer`。
2. 以 `getAllPlayerSessionIds()` 列出 session，逐一 `getVideoPlayerBySessionId(id)`，挑選 `String(player.getMovieId()) === 情境的 watch id` 的 player。不得使用 `getAllPlayerSessionIds()[0]`（Netflix 可能預載下一集 session，〔DOM〕§3、S2b）。
3. 呼叫 `player.setPlaybackRate(rate)`，**立即同步檢查**一次 `video.playbackRate`；與目標相差 ≤ 0.01 即成功。
4. 同步檢查未通過時，250 ms 後**再檢查一次**；仍未通過即視為 API 失敗。
5. 任一步驟拋出例外、物件或方法不存在、找不到相符 session，或第 4 步失敗：直接寫 `video.playbackRate = 最新目標`（直接寫入備援）。整個過程包在 try/catch，不讓例外中斷腳本。
6. 在情境記錄這次是否走直接寫入備援，以及命中的 session movie id（供 §4.2 的 API 同步判斷）。

**rate > 2：API 設 2，再直接寫目標**

1. 依上面 1–2 找到 player 時，先呼叫 `player.setPlaybackRate(2)`，讓 Cadmium 內部速度成為 2（`setPlaybackRate` 會 clamp 到 `maxPlaybackRate`，預設 2，C[B]）。這一步失敗不影響後續，不等待；失敗或找不到相符 session 時記為「直接寫入備援」。
2. 立即直接寫 `video.playbackRate = rate`。
3. 250 ms 後再檢查一次；若 `video.playbackRate` 不是目標（例如 Cadmium 晚一步把 2 寫回影片），再直接寫一次目標。這次補寫不計入 §4.5 的改回次數。第 3 步完成後，影片再變成 2 一律依 §4.5 視為播放器改回。
- 理由：Cadmium 只有在內部速度改變時才回寫 `<video>` 並觸發 `ratechange`（C[C]）。若內部仍是 1，使用者在原生選單選 1x 不會產生任何事件，手動改速會完全無效。內部設為 2 之後，原生選單任一選項（0.5～1.5）都和內部值不同，選了就會觸發 `ratechange`，可正確判為手動（§4.5）。
- 如此 ≤2x 與 >2x 都會先使用播放器 API，API 不可用時才只改 `video.playbackRate`，符合 Q15。

**共同規則**

- 不在 `unsafeWindow` 上新增或修改任何屬性，不把任何函式或腳本物件傳給頁面；呼叫 API 時只傳入數字。
- **絕不寫 `video.currentTime`**，也不呼叫任何 seek API（會觸發 M7375，〔DOM〕§3）。
- 每次寫入（API 或直接寫）前記錄「腳本寫入標記」：`{rates, until}`：
  - ≤2x：`rates = [目標]`，`until = now + 1000 ms`。
  - >2x 第 1 步 API 呼叫到第 3 步 250 ms 檢查完成之前：`rates = [2, 目標]`（只在這段期間接受中間值 2），`until` 為第 3 步檢查完成的時間。
  - >2x 第 3 步補寫，以及之後的重套：`rates = [目標]`，`until = now + 1000 ms`。

### 4.4 套用時機

條件「可自動套用」＝ `speedEnabled`、`video.isConnected`、`video.readyState >= 1`、情境不是過渡中、未手動改速、未放棄，且 `video.playbackRate` 與 `defaultSpeed` 相差 > 0.01。自動套用與 §4.5 的改回重套都要先滿足此條件（換集時已移除的舊影片不會被套用）。

| 時機 | 行為 | 吐司 | 依據 |
| --- | --- | --- | --- |
| 新情境出現 | 可自動套用時套用 | 該 video＋watch id 首次成功套用時「播放速度 1.5x」 | D1 |
| 主影片 `loadedmetadata`、`playing` | 可自動套用時套用；若本情境已成功套用過，這次算「改回」，走 §4.5 的退避與計數 | 同上（以 video＋watch id 去重，不會重複） | 〔DOM〕§2.3、§7.2-5 |
| 主影片 `ratechange` | 依 §4.5 分類 | 依 §4.5 | Q5 |
| 本分頁選單切換速度段位（§7.2） | `speedEnabled` 時**立即**套用新預設值到目前情境；清除本情境的手動標記、放棄狀態與改回計數（使用者明確指令） | 只顯示 §7.2 的選單吐司，並把「該 video＋watch id」記為已提示 | Q4；舊版選單即時套用 |
| 其他分頁改了 `defaultSpeed` | 目前情境可自動套用時套用新值 | 不顯示 | Q5、Q12 |
| 本分頁或其他分頁把 `speedEnabled` 關閉 | 目前情境的主影片恢復 1x（`applyRate(context, 1)`，走 API；不生效時改直接寫），之後停止所有速度處理，新情境也不再套用 | 本分頁只顯示 §7.2 的選單吐司；其他分頁不顯示 | Q10，修正 D3 |
| 本分頁或其他分頁把 `speedEnabled` 開啟 | 直接把 `defaultSpeed` 套用到目前情境，清除手動標記、放棄狀態與改回計數；腳本不先寫 1x | 同上 | 修正 D3 |

- 媒體事件以 `document` 的 **capture** 階段統一監聽（`loadedmetadata`、`playing`、`ratechange`、`emptied`、`timeupdate`），只處理 `event.target === 目前情境的 video` 的事件。元素替換時不必重新綁定，也不會重複綁定。離開 `/watch/` 或情境清除後，舊影片的事件一律忽略。

### 4.5 區分腳本、手動與播放器改回（Q5；〔舊碼〕D4、D13；〔DOM〕§2.3）

**手動意圖**：在 `window` 以 `{capture: true, passive: true}` 監聽 `pointerdown`、`click`、`keydown`。事件為 `isTrusted`，且 `composedPath()` 含有 `data-uia` 等於 `playback-speed-item` 或 `playback-speed-item-active` 的元素（Netflix 原生速度選單的選項，見舊規格附錄；L-B 實測確認），`keydown` 另須為 Enter 或 Space，才記下意圖時間。監聽器只讀取，不呼叫 `preventDefault`、`stopPropagation`，不影響 Netflix 與其快捷鍵。

主影片 `ratechange` 時（情境過渡中則忽略），依序判斷：

1. **腳本寫入**：在寫入標記期限內，且 `playbackRate` 與標記 `rates` 任一值相差 ≤ 0.01 → 忽略。>2x 流程的中間值 2 只在 §4.3 第 3 步檢查完成前接受，之後的 2 走第 3 項。
2. **使用者手動改速**：距上次手動意圖 ≤ 1500 ms → 本情境標記為「手動」，記錄手動速度，本情境不再套用預設值。換到新情境時自動清除（同一集尊重手動，換集恢復預設）。手動改速不顯示吐司。
3. **播放器改回**：其他情況，且可自動套用 → 依下列規則重新套用：
   - 情境保存一個改回計數 n（初始 0）。
   - 被改回時若 n < 5：延遲 `200 × 2^n` ms（200、400、800、1600、3200）後重新套用，並把 n 加 1。延遲期間若速度已回到目標、情境改變或已有進行中的套用，取消這次（n 仍已加 1）。
   - **歸零**：只有在最後一次重套後，速度連續維持目標 **10 秒**沒被改回，才把 n 整體歸零；否則 n 持續累加，不因個別紀錄變舊而減少。每次重套成功後重新起算 10 秒，期間任何一次改回都會取消歸零。
   - 被改回時若 n = 5（第 6 次）→ 本情境「放棄」，不再自動套用，顯示一次吐司「速度持續被改回，本集停止調整」。直到換集，或使用者從選單改速／重新開啟速度控制才恢復。
   - 間隔超過 10 秒的零星改回（例如每次 seek 或暫停恢復時被重設）每次前都已歸零，不會累積到放棄；週期性、間隔短於 10 秒的互搶則必定在第 6 次放棄。
- 退避重套不顯示吐司（降噪，見 §7.1）。
- 已知限制：其他調速擴充套件未經原生選單改速時，會被歸為「播放器改回」，重套 5 次仍被改回後放棄。

### 4.6 瀏覽器與播放器限制（屬實測項，不在規格中保證）

- 高倍速時，部分瀏覽器可能把音訊靜音或停止輸出聲音（例如超過 4x），屬瀏覽器行為，列入 L-C 實測。
- >2x 時 Cadmium 內部速度為 2、影片實際為目標速度，Netflix 原生速度選單沒有 1.75x 以上的選項，標示不會對應；Netflix 再同步時可能改回 2，由 §4.5 處理（〔舊碼〕D13、〔DOM〕C[C]）。
- ≤1.5x 時原生選單標示預期會同步，但未驗證，列入 L-C、L-D 實測。
- 播放器 API 失效、只能直接寫入影片時，Cadmium 內部速度不會跟著改變；在原生選單選的速度若剛好等於內部值，不會觸發任何事件，因此選某些速度可能沒有反應。
- 高倍速下緩衝是否跟得上、是否出現播放錯誤，列入實測。

## 5. 跳過簡介、前情提要與預告（Q2；〔DOM〕§1.1、§7.1；〔舊碼〕D5、D15）

- `skipEnabled` 時，於 `/watch/` 頁每次掃描檢查以下選擇器（只用 `data-uia`，不用 aria-label 或按鈕文字，〔DOM〕§1.2）：

| 選擇器 | 名稱 | 吐司 |
| --- | --- | --- |
| `[data-uia="player-skip-intro"]` | 簡介 | 已跳過簡介 |
| `[data-uia="player-skip-recap"]` | 前情提要 | 已跳過前情提要 |
| `[data-uia="player-skip-preplay"]` | 預告 | 已跳過預告 |

- 不限定標籤必須是 `button`（〔DOM〕§6）。
- **可點擊判定**（〔DOM〕§7.2-1）：元素已連接到文件；沒有 `disabled`、`hidden`、`aria-hidden="true"`；`getClientRects()` 至少有一個面積 > 0 的矩形；自身與祖先的 computed style 都不是 `display:none`、`visibility:hidden`、`opacity:0`。
- **同一個按鈕元素只點一次**：已點過的元素記在 `WeakSet`。
- **每個選擇器 2 秒冷卻**：某選擇器點擊後 2 秒內，即使 Netflix 重新渲染出新元素也不再點（〔DOM〕S1b action lock）；2 秒後出現的新元素可再點一次。
- 點擊方式為 `element.click()`（〔DOM〕§1.5；是否對每顆按鈕都有效列為 L5 實測）。
- 一次掃描若同時命中多顆跳過按鈕，只點第一顆可點的按鈕。
- 每次實際點擊顯示一次吐司（Q11）。

## 6. 自動下一集（Q1；〔舊碼〕D5、D6；〔DOM〕§1.5、§5）

- `autoNextEnabled` 時，於 `/watch/` 頁每次掃描依序檢查：
  1. `[data-uia="next-episode-seamless-button-draining"]`
  2. `[data-uia="next-episode-seamless-button"]`
- 按鈕一出現且可點擊（判定同 §5）就**立即**點擊，不等待片尾倒數或剩餘時間（Q1，會跳過片尾）。
- 防止連跳兩集（Q1、〔DOM〕S1d）：
  - **N1**：一次掃描最多點一顆下一集按鈕。
  - **N2**：每個情境（§4.2）最多點一次；點擊後在同一情境內不再點任何下一集按鈕，即使 draining 後又出現無後綴的按鈕。點擊沒有作用（例如沒有換集）時也不重試。
  - **N3**：任一次下一集點擊後 4 秒內，不論情境是否改變，都不再點下一集按鈕（〔DOM〕S1b advance lock；長於換集空窗約 2.3 秒）。
  - 已點過的按鈕元素同樣記入 `WeakSet`。
- 沒有主影片時（換集空窗）或情境過渡中（§4.2）不點下一集。過渡逾時後在同一個 video 上建立的新情境，保留「已點過下一集」標記。
- 每次實際點擊顯示吐司「已前往下一集」（Q11）。
- 只處理上述兩個選擇器；`watch-credits-seamless-button`、`interrupt-autoplay-continue` 等其他按鈕不點。電影或最終集沒有這兩顆按鈕，不做任何事（〔DOM〕§5.3）。

## 7. 介面

### 7.1 吐司（Q11；〔舊碼〕D14）

- 掛在 `document.documentElement` 下的 shadow host（closed 或 open 皆可，樣式全部寫在 shadow root 內），不受 Netflix CSS 影響，也不影響 Netflix。
- 顯示於右下角，每則約 2 秒後消失；同時最多 3 則，超過時移除最舊的一則。host 與吐司 `pointer-events: none`，不攔截點擊與鍵盤，不改變焦點；容器設 `aria-live="polite"` 與 `role="status"`。
- 全螢幕時，若 `document.fullscreenElement` 存在且不是 `documentElement`，把 host 移進 `fullscreenElement`；離開全螢幕後移回 `documentElement`（監聽 `fullscreenchange`）。
- 會顯示吐司的自動動作：跳過（§5）、下一集（§6）、每個 video＋watch id 首次自動套用速度「播放速度 1.5x」（§4.2、§4.4）、放棄調整（§4.5）。速度本來就等於目標時不算動作，不提示。
- 降噪（不顯示吐司）：退避重套（§4.5）、其他分頁同步引起的套用或恢復（§3.2）、使用者手動改速。
- 選單或開關觸發的套用只顯示 §7.2 的選單吐司，不再另外顯示「播放速度 x」。

### 7.2 Tampermonkey 選單（Q4；〔舊碼〕D11）

依序 4 項，文字反映目前狀態：

| # | 文字 | 點擊後 | 吐司 |
| --- | --- | --- | --- |
| 1 | `跳過簡介／前情提要／預告：開`／`關` | 切換 `skipEnabled` | `跳過簡介／前情提要／預告：開`／`關` |
| 2 | `自動下一集：開`／`關` | 切換 `autoNextEnabled` | `自動下一集：開`／`關` |
| 3 | `播放速度控制：開`／`關` | 切換 `speedEnabled`，依 §4.4 套用或恢復 1x | `播放速度控制：開`／`播放速度控制：關（已恢復 1x）`；沒有主影片時為 `播放速度控制：關` |
| 4 | `播放速度：1.5x` | `defaultSpeed` 改為 `nextSpeed(defaultSpeed)`，依 §4.4 立即套用 | `預設播放速度：1.75x`；`speedEnabled` 為關時附加 `（速度控制關閉中）` |

- 啟動時註冊一次。只有設定實際改變（本分頁或其他分頁）時，才以 `GM_unregisterMenuCommand` 取消全部 4 項並依原順序重新註冊。
- 不提供速度子選單、勾選符號或其他設定視窗。

## 8. 觀察與排程（〔舊碼〕D9；〔DOM〕§2.1、§7.2）

- 一個 `MutationObserver` 監看 `document.body`：`childList`、`subtree`，以及 `attributes` 但 `attributeFilter` 僅 `["disabled", "hidden", "aria-hidden"]`。按鈕若只靠 class 或 style 切換顯示，由下一個觸發（通常是 `timeupdate`）補掃。
- 其他掃描觸發：主影片 `timeupdate`（背景分頁也會觸發）、主影片 `emptied`、§4.2 的 3 秒過渡逾時、`window.navigation` 存在時的 `currententrychange`、`popstate`。
- 所有觸發只設定一個「待掃描」旗標並合併為一次掃描：頁面可見時用 `requestAnimationFrame`；`document.hidden` 時改用 `setTimeout(…, 0)`（背景分頁 rAF 暫停）。同一時間最多一個待執行掃描；`visibilitychange` 時若已有待執行的 rAF 掃描，改排 `setTimeout` 以免背景分頁卡住。
- 掃描流程：解析路徑 → 非 `/watch/` 立即返回並清除情境 → 找主影片並依 §4.2 更新情境 → 速度（§4.4）→ 跳過（§5）→ 下一集（§6）。
- 不使用 `setInterval` 輪詢；不在主控台輸出例行 log（只在未預期的例外時輸出 `console.warn`）。

## 9. 不做

- 快捷鍵（Q6）。
- 舊設定遷移（Q7）。
- 在 Netflix 播放器內注入按鈕或修改播放器 UI；唯一的畫面元素是 §7.1 吐司。
- 「您還在看嗎？」、觀看片尾、電影或最終集的 post-play 推薦。

## 10. 測試計畫（Q8）

### 10.1 自動化

做法參考 `feat/bilibili-native-enhancer:tests/bilibili-native/`，單元測試與瀏覽器測試分開檔案：

| 檔案 | 內容 |
| --- | --- |
| `netflix/tests/load-userscript.mjs` | 讀取正式腳本，只在記憶體中把唯一的 `/* TEST_EXPORTS */` 標記換成匯出測試函式，並可停用末端的 `bootstrap();`。正式腳本不暴露任何測試 API |
| `netflix/tests/core.test.mjs` | 純邏輯單元測試（`node:vm`，不需 DOM）：metadata、設定正規化、段位、改回視窗與退避計算、選單文字等 |
| `netflix/tests/browser.test.mjs` | Playwright 瀏覽器測試 |

執行方式（不需 `package.json`）：

```sh
node --test netflix/tests/core.test.mjs
node --test netflix/tests/browser.test.mjs
```

瀏覽器測試：

- 使用本機既有 Chromium（`CHROMIUM_PATH` 可覆寫，不下載瀏覽器）。
- 以 `page.route("https://www.netflix.com/**")` 回應本機假頁面，**不連線到 Netflix**，讓 `location.pathname` 為真實的 `/watch/<id>`。
- 假頁面提供：GM API 替身（含跨分頁 listener 模擬）、`unsafeWindow` 替身、`.watch-video video`、各 data-uia 按鈕、原生速度選單（`playback-speed-item`）、假 Cadmium `videoPlayer`（內部速度狀態；`setPlaybackRate` clamp 在 2，只有內部值改變時才寫回 `video.playbackRate` 並觸發 `ratechange`；可設定拋錯、不生效、預載第二個 session、模擬「改回」）。
- 換集以 `navigation.navigate(url, {history: "replace"})`（或 `history.replaceState`）搭配替換 `<video>` 模擬，兩者先後順序可調。
- 時間相關案例（退避、10 秒歸零、3 秒過渡、2 秒冷卻、4 秒鎖）使用 Playwright 假時鐘或可注入的時間來源。

### 10.2 驗收條件

| # | 驗收條件 | 依據 | 驗證 |
| --- | --- | --- | --- |
| A1 | `node --check netflix/netflix-enhancer.user.js` 通過；檔內沒有 `import`、`export`、`require`、React、MUI | Q13、D12 | 指令＋grep |
| A2 | Metadata 與 §2 完全一致，`@grant` 恰為 6 項 | Q13、Q15、Q12 | 單元：解析標頭 |
| A3 | `normalizeSettings`：非物件、缺欄位、錯誤型別、`defaultSpeed` 不在段位（如 `1.1`、`6`、`"2"`）都回到預設值；合法值保留 | §3、D10 | 單元 |
| A4 | `nextSpeed` 依 §3.1 循環 11 段，5 → 0.5，不在清單 → 1 | Q3、Q4 | 單元 |
| A5 | 只讀寫 `netflix-enhancer:v2:settings`，從不讀取 `netflix-enhancer-settings` | Q7 | 單元：GM 替身記錄 key |
| A6 | 非 `/watch/` 頁（如 `/browse`）上有 `<video>` 與所有按鈕時，不改速、不點擊；`/watch/` 頁有兩個可見的非主影片 `<video>` 時不使用 fallback #4 | D2、§4.1 | 瀏覽器 |
| A7 | `/watch/1` 載入後，主影片速度變成 `defaultSpeed`（1.5）；呼叫假 API 的 `setPlaybackRate(1.5)`，session 依 movie id 挑選（預載的另一個 session 不被呼叫）；套用期間連續觸發 `loadedmetadata`、`playing` 時，API 只被呼叫一次 | Q15、§4.3 | 瀏覽器 |
| A8 | 預設 3x：先呼叫 API `setPlaybackRate(2)`，最終 `video.playbackRate === 3`，中間值 2 不被判為改回；5x 同理；假 Cadmium 晚 100 ms 把 2 寫回影片時，250 ms 再檢查後回到 3；250 ms 補寫後 500 ms 假 Cadmium 再改回 2 時，視為播放器改回並依退避重套，最終回到 3 | Q3、Q15、§4.3 | 瀏覽器 |
| A9 | 假 API 拋錯、找不到相符 session、或同步與 250 ms 兩次檢查都未生效時，改為直接寫元素且結果正確 | Q15 | 瀏覽器 |
| A10 | 換集兩種順序：(a) 先換 URL、後換 `<video>`；(b) 先換 `<video>`、後換 URL。兩者新影片都套用預設速度，舊影片在過渡期間不被套用，「播放速度」吐司只出現 1 則；(b) 另斷言 URL 更新後，新 id 的假 session 收到 `setPlaybackRate`（≤2x 為目標值，>2x 為 2），且不計改回、不跳吐司；(c) 只換 URL、`<video>` 3 秒內未換時，過渡期間不點下一集，3 秒後在原 video 建立新情境並套用、顯示 1 則速度吐司，且原情境若已點過下一集，新情境不再點；(d) 舊 video 已從文件移除或 `readyState` 為 0 時，對它觸發 `ratechange` 不重套；(e) 同一 video、同一 watch id 觸發 `emptied` 後，手動改速標記保留 | D1、§4.2 | 瀏覽器 |
| A11 | 經原生速度選單元素（`data-uia="playback-speed-item"`）的 trusted 點擊改成 1x 後，本集不被改回；換集後新影片恢復預設值。點擊選單容器（`data-uia="playback-speed"`）其他位置不算手動意圖 | Q5、D4、§4.5 | 瀏覽器（Playwright 點擊為 trusted） |
| A12 | (a) 假播放器在無使用者意圖下連續把速度改回 1x：依 200／400／800／1600／3200 ms 退避重套，第 6 次改回後停止並顯示一次「速度持續被改回，本集停止調整」；不會無限互搶。(b) 每隔 11 秒改回一次、共 10 次：每次都重套，不放棄、不顯示放棄吐司。(c) 每次重套後 2 秒才改回：計數持續累加，第 6 次改回時放棄並顯示一次放棄吐司 | §4.5 | 瀏覽器（假時鐘） |
| A13 | 關閉速度控制：目前影片恢復 1x，之後換集不再改速；重新開啟：直接套用預設值，腳本不先寫入 1x 再改預設值 | Q10、D3 | 瀏覽器：記錄 `ratechange` 序列 |
| A14 | 選單點「播放速度」：設定前進一段、立即套用到目前影片（即使本集曾手動改速）、只顯示選單吐司 1 則；速度控制關閉時只存設定並附加「（速度控制關閉中）」 | Q4、§7.1 | 瀏覽器 |
| A15 | 腳本全程不寫 `currentTime`、不呼叫 seek | §4.3 | 瀏覽器：假頁面以 setter 攔截並計數為 0 |
| A16 | intro、recap、preplay 三顆按鈕各被點一次並各顯示「已跳過簡介」「已跳過前情提要」「已跳過預告」；同一元素持續存在、DOM 持續變動時點擊次數仍為 1；以 `style.display` 由 `none` 改為可見（不觸發 MutationObserver 的 attributeFilter）後，經 `timeupdate` 掃描點一次；`aria-hidden="true"` 時不點；`skipEnabled` 關閉時不點 | Q2、D5、D15、§8 | 瀏覽器 |
| A17 | draining 出現即點一次；之後同情境再出現無後綴按鈕不點；點擊後立刻換 URL 但舊 `<video>` 與按鈕仍在時不點（N3）；新情境再出現按鈕可再點一次 | Q1、N1–N3 | 瀏覽器 |
| A18 | draining 與無後綴按鈕同時存在時，一次掃描只點一顆 | Q1、N1 | 瀏覽器 |
| A19 | 每次自動跳過、下一集、首次套用速度都出現約 2 秒的吐司；吐司在 shadow root 內、`pointer-events: none`、不改變 `document.activeElement`；其下方按鈕仍可點 | Q11 | 瀏覽器 |
| A20 | 選單 4 項的文字與順序符合 §7.2；設定變更後重建一次，未變更時不重建 | Q4、D11 | 單元／瀏覽器：GM 替身記錄註冊序列 |
| A21 | 模擬其他分頁寫入（`remote: true`）：本分頁設定、選單與速度行為同步，不顯示吐司；兩分頁交錯修改不同欄位時不互相覆蓋 | Q12、D8 | 單元／瀏覽器 |
| A22 | 連續 1000 次 DOM 變動只觸發有限次掃描（同一 frame 合併為 1 次）；沒有 `setInterval` | §8、D9 | 瀏覽器：計數 |
| A23 | 移除舊程式後：(a) `git grep -n -i "netflix-enhancer"` 只命中 `netflix/` 與 `tests/netflix-native/` 內的檔案，以及 `package.json` 的 netflix scripts（若命中）；(b) `git grep -n -e "src/netflix-enhancer" -e "dist/src/netflix-enhancer" -e "specs/2025-09-05-netflix-enhancer-spec" -- ':!netflix/'` 結果為 0（`netflix/` 內的規格與研究文件會記錄舊路徑，故排除）；(c) 共用 composable 未被修改 | Q9、§11 | 指令 |
| A24 | 預設 3x 播放中，以原生速度選單 trusted 點擊 1x：假 Cadmium 內部由 2 改為 1 並觸發 `ratechange`，本集維持 1x 不被改回；換集後恢復 3x | Q5、§4.3 | 瀏覽器 |
| A25 | `watch-credits-seamless-button`、`interrupt-autoplay-continue` 存在且可見時，點擊次數為 0 | §6、§9 | 瀏覽器 |
| A26 | 執行前後 `unsafeWindow` 的 own keys 快照一致；假 API 方法收到的參數都是 number，沒有函式或物件 | §4.3 | 瀏覽器 |
| A27 | 手動意圖監聽器不呼叫 `preventDefault`、`stopPropagation`：在頁面註冊的 Space、Enter `keydown` 監聽器照常收到事件，`defaultPrevented` 為 false | §4.5、Q6 | 瀏覽器 |
| A28 | 從 `/watch/1` 以 SPA 切換到 `/browse` 後，對舊 video 觸發 `ratechange`、`playing`、`loadedmetadata` 都不會重套速度 | §4.1、D2 | 瀏覽器 |
| A29 | 3x 時關閉速度控制，且假 API 的 `setPlaybackRate(1)` 不生效：250 ms 後改走直接寫入，確實回到 1x | Q10、§4.3 | 瀏覽器 |
| A30 | `document.hidden` 為 true（模擬 `visibilityState`）時，DOM 變動仍經 `setTimeout` 路徑完成掃描並點擊跳過按鈕 | §8 | 瀏覽器 |
| A31 | 播放器容器進入全螢幕（`element.requestFullscreen()`）時，吐司 host 移進 `fullscreenElement`，離開後移回 `documentElement` | §7.1 | 瀏覽器 |
| A32 | 對原生速度選項按 Enter（trusted `keydown`）改速，也判定為手動改速 | §4.5 | 瀏覽器 |
| A33 | 一般流程（載入、套用、跳過、下一集、換集、選單操作）中主控台沒有 `console.log`／`info`／`debug` 輸出 | §8 | 瀏覽器：收集 console 事件 |

模擬 DOM 與 GM 替身不能取代實際安裝到 Tampermonkey 的驗證與 Netflix 登入實測；凡涉及真實 Netflix 行為的結論，以 §10.3 為準。

### 10.3 使用者登入實測清單

> 尚未執行：目前沒有 Netflix 訂閱帳號，2.0.0 先以自動化測試與程式審查為準合併；之後有訂閱帳號時再依本清單實測。

在 zh-TW 介面、已登入帳號、安裝 2.0.0 並確認舊版不再啟用後，依序確認（對應〔DOM〕§8）：

| # | 對應 | 項目 | 通過條件 |
| --- | --- | --- | --- |
| L-A1 | L1、L2、L5 | 播放有片頭的影集 | 片頭出現時自動跳過，吐司「已跳過簡介」，只跳一次 |
| L-A2 | L1、L5 | 播放第 2 集以後、有前情提要的影集 | 自動跳過前情提要並顯示吐司；若遇到預告按鈕，吐司為「已跳過預告」；從未出現預告按鈕則記錄即可 |
| L-A3 | L3、L4、L5、L6 | 片尾出現「下一集」倒數 | 立即換到下一集，吐司「已前往下一集」，**只前進一集**；分別在帳號「自動播放下一集」開與關時各測一次 |
| L-A4 | L6、L7c | 預設 1.5x 播放，連續換集 3 次（自動、手動點下一集、從集數清單選） | 每集開頭都回到 1.5x，「播放速度」吐司每集只出現 1 則 |
| L-B | L7b | 預設 1.5x，播放中用 Netflix 原生速度選單改成 1x | 本集維持 1x 不被改回；下一集恢復 1.5x |
| L-C | L7a、L8 | 選單循環到 1.5x、2x、3x、5x 各播放 1 分鐘以上 | 速度維持；沒有忽快忽慢；記錄聲音是否靜音、是否卡頓或出現錯誤碼；1.5x 時原生選單標示是否同步 |
| L-D | L8 | 在 DevTools 確認 `netflix.appContext.state.playerApp.getAPI().videoPlayer` 可用、`getMovieId()` 等於網址 id、`setPlaybackRate(3)` 後 `getPlaybackRate()` 是否為 2 | 記錄結果；若不符，回報（腳本會自動改走直接寫入） |
| L-E | Q10 | 播放中把「播放速度控制」關閉（分別在 1.5x 與 3x 各測一次） | 立即回到 1x；換集後保持 1x |
| L-F | Q12 | 開兩個 Netflix 分頁，在 A 分頁切換設定 | B 分頁選單文字同步，行為跟著改變 |
| L-G | D2 | 停在瀏覽頁讓自動播放的預覽影片播放 | 預覽影片速度不變、無吐司 |
| L-H | L11（觀察） | 連續自動播放 3 集以上 | 記錄「您還在看嗎？」何時出現（僅觀察，不影響驗收） |
| L-I | §4.3、Q5 | 預設 3x，播放中用 Netflix 原生速度選單選 1x | 本集維持 1x 不被改回；下一集恢復 3x |
| L-J | §7.1 | 全螢幕播放，觸發跳過、下一集與選單切換 | 全螢幕下看得到吐司，且不擋操作 |
| L-K | §2 | 在已安裝舊版 1.0.0 的 Tampermonkey 上安裝 2.0.0 | Tampermonkey 顯示為更新（或覆蓋安裝），管理頁只剩一支「Netflix 增強器」；記錄實際結果 |
| L-L | §4.5 | 在 1.5x 與 3x 下，各按 ←／→ 數次，並暫停、恢復數次 | 速度維持在設定值，沒有出現「速度持續被改回」吐司 |
| L-M | §6 N2 | 帳號關閉「自動播放下一集」時看到片尾 | 若下一集按鈕點擊沒有作用，記錄停在片尾畫面的情形（腳本不重試，屬預期的安全失敗） |
| L-N | §4.2（觀察） | 在 DevTools 對 `.watch-video video` 監聽 `emptied`，整集播放並做幾次 seek、暫停 | 記錄同一集中途是否觸發 `emptied`（僅觀察，不影響驗收） |

## 11. 移除舊程式（Q9）

實站驗收通過後，在同一分支刪除：

| 檔案 | 說明 |
| --- | --- |
| `src/netflix-enhancer.tsx` | 舊原始碼；rollup 自動收錄 src 下無 export 的檔案，刪除即不再建置，不需改 `rollup.config.js` |
| `dist/src/netflix-enhancer.js` | 舊打包產物 |
| `specs/2025-09-05-netflix-enhancer-spec.md` | 舊規格，由本文件取代 |

保留：`src/composable/use-menu.ts`、`src/composable/use-value.ts`、`src/lib/react-mount-after.tsx`（其他腳本仍在使用）、`package.json` 的 React 相依、`src/anihk-streaming/*` 等與 Netflix 增強器無關的引用（〔舊碼〕§11）。

## 12. 實作注意（T303 第 3 輪剩餘低風險項）

審查判定為低風險、不再修訂規格，實作時依下列方式處理：

1. §4.5 改回計數：延遲期間若觀察到速度已自行回到目標，就從那一刻開始 10 秒歸零計時，避免 n 永不歸零。
2. §4.2／§6：點擊下一集前也要求主影片 `readyState >= 1`；舊影片在 id 已改變後觸發 `emptied` 時，保留「已點過下一集」標記，不讓重設繞過過渡期保護。
3. §4.2：若同一 video 元素先 `emptied` 後換 URL，手動標記不得帶進新一集（id 改變時清除手動標記與手動速度）；L-N 觀察項順便確認 Netflix 是否會沿用同一元素。
