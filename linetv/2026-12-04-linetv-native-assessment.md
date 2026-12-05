# LINE TV 原生 JS 整合評估（T251）

- 日期：2026-12-04
- 基準：branch `feat/linetv-native-enhancer`，HEAD `4653af49eea3ae26c8c6f17394f3f175fb606ff7`
- 依據：
  - 舊碼逐行分析：[`research/2026-12-04-legacy-behavior.md`](research/2026-12-04-legacy-behavior.md)（T252）
  - 公開頁面唯讀探查：[`research/2026-12-04-site-probe.md`](research/2026-12-04-site-probe.md)（T253，證據在 `research/site-probe/`）
  - 本稿已經過獨立審查（T257）並依意見修訂。
- 狀態：**評估稿，尚未實作**。第 5 節的待決事項經使用者確認後，才撰寫 `SPEC.md` 與 `linetv-enhancer.user.js`。
- 標記：**【現況】** 是舊碼行為或 2026-12-04 實站觀察到的事實；**【推論】** 是依程式語意推得、但尚未實測；**【建議】** 是調度者提案，尚未定案。

---

## 1. 舊版是什麼

repo 內有兩支 LINE TV 腳本，都 `@match https://www.linetv.tw/*`，作者都是 Vanisoul：

| | `src/live-ad-skip.tsx` | `src/line-tv-tools.tsx` |
|---|---|---|
| 名稱／版本 | `line tv skip ad` 0.0.1 | `Line TV 增強功能` 1.0.0 |
| 技術 | 純 JS（30 行），無 `@grant` | React＋MUI＋Tailwind，dist 約 19,228 行 |
| 廣告 | 每 1 秒移除 `.player_ima-ad-container`、`.vjs-overlay-pause-ad-pc`，沒有開關 | 做法相同，可用開關關閉（預設開啟） |
| 快轉 | 無 | 按 `j` 快轉 90 秒；只在 `#player_html5_api` 播放中有效；右上角吐司顯示 3 秒 |
| 設定 | 無 | Tampermonkey 選單「Line TV Tools 設定」開啟 MUI 對話框，內容為兩個開關、快捷鍵（單一字元）、秒數（1–300） |
| GM 儲存 | 無 | `lineTvAdSkipEnabled=true`、`lineTvVideoSkipEnabled=true`、`lineTvSkipHotkey="j"`、`lineTvSkipSeconds=90` |

- 【現況】src 與 dist 語意一致，自 `196161e` 以後沒有變動。「1080P 解鎖」（移除畫質遮罩）曾短暫加入，7 分鐘後即移除。`docs/line-tv-enhancement-plan.md` 是更早的計畫（改寫 live-ad-skip、做廣告＋1080P），和現行實作不符。
- 【現況】依 T252 擷取的 Greasy Fork 使用者 429936 公開頁，沒有 LINE TV 腳本。【推論】應是從 repo `dist/` 手動安裝。
- 【推論】兩支同時安裝時，`line-tv-tools` 的廣告開關實際上關不掉，因為 `live-ad-skip` 仍會照常移除。

### 1.1 舊碼已知問題（摘要；完整列表見 T252 §9）

1. 【現況】快捷鍵先 `preventDefault()`，之後才檢查影片。沒有影片或影片暫停時，按鍵會被吞掉。
2. 【現況】沒有排除修飾鍵、`event.repeat` 和 IME 組字。【推論】`Ctrl+J`（瀏覽器下載頁）、`Shift+J` 都會被攔截；長按時會連續快轉。
3. 【現況】秒數上限 300 沒有實際強制；快捷鍵可以設成空白鍵或空字串。
4. 【推論】吐司與設定對話框都掛在 `body` 上，播放器全螢幕時應該看不到（實站全螢幕未測）。
5. 【現況】啟動時固定延遲 3 秒；每次 re-render 都重新註冊選單；讀取 GM 值時不驗證型別。【推論】GM 值不跨分頁同步，已開啟的分頁會沿用舊值。
6. 【現況】只依賴固定的 id／class，沒有替代方案；沒有 `@noframes`。

## 2. 網站現況（2026-12-04 唯讀觀察：未登入、桌機 1366×800、單一劇集、headless）

- 【現況】網站是 SPA（React）。從首頁進入劇集頁是 `pushState`／`replaceState`，document 沒有重新載入。換集時播放器是否重建**尚未驗證**。
- 【現況】播放器是 video.js 7，搭配 videojs-ima 和 videojs-hotkeys。`video#player_html5_api` 仍存在。`window.videojs` 為 `undefined`；而有 `@grant` 的腳本本來就在 sandbox 中執行，所以新版只能直接操作 `<video>` 元素。
- 【現況】`.player_ima-ad-container` **一直存在**：沒有廣告時是 `display:none`，preroll 播放時是 `block`。`.vjs-overlay-pause-ad-pc` 也一直存在，平時由站方以 `vjs-hidden` 隱藏；暫停後 0.5 秒內就顯示 336×280 的 GPT 廣告。舊版 1080P 處理的 `.vjs-overlay-quality-cover` 本次沒有觀察到。
- 【現況】本次 preroll 約 4 秒。廣告期間主片 `paused:true`，約 5.6 秒時主片才開始播放（`playback.json` timeline i0–11）。midroll 未觀察到（只取樣 45 秒）。
- 【現況】站方快捷鍵在焦點位於播放器時有效：←/→ ±10 秒、空白鍵播放／暫停；`j`、`l`、`k` 沒有作用。焦點在 body 時，實測的 → 與空白鍵都沒有作用。【推論】依 bundle 內容，站方另有 ↑/↓ 音量、`m`、`f`、數字鍵（未實測）。舊預設 `j` 不衝突。
- 【推論，未驗證】每秒 `removeChild` IMA 的常駐容器，不一定能縮短 preroll，因為 IMA 的計時不依賴這個 DOM；還可能干擾 videojs-ima 之後的流程（midroll、換集）。**舊碼的「廣告跳過」實際上可能只是「把廣告畫面拿掉」**，需要實測才能判斷。

## 3. 新版方向（建議）

### 3.1 交付形式（依使用者已提出的目錄規則）

```
linetv/
├── linetv-enhancer.user.js   # 唯一正式腳本，原生 JS，不需建置即可直接安裝，@author Vanisoul
├── SPEC.md                   # 定案規格（確認後撰寫）
├── README.md                 # 可選：安裝方式、選單說明、和舊腳本的關係（見 Q9）
└── research/                 # 本次評估的證據（是否 commit 見 Q9）
```

- 不新增 `src/`／`dist/` 兩份產物；不用 React／MUI／Tailwind；不改根目錄的 package.json、rollup、README，也不改共用的 `src/`。
- 舊檔（`src/line-tv-tools.tsx`、`src/live-ad-skip.tsx`、對應 dist、`docs/line-tv-enhancement-plan.md`）本階段保留不動，刪除與否之後再確認。

### 3.2 功能建議

| 功能 | 建議 | 理由 |
|---|---|---|
| 暫停廣告 | 預設開啟。注入 CSS 隱藏 `.vjs-overlay-pause-ad`（含 `-pc` 及可能的手機版變體），使用 `display:none !important`；不移除節點，也不輪詢 | 節點常駐，站方只是切換 `vjs-hidden`；用 CSS 隱藏最省，也不破壞站方邏輯。注意：CSS 只隱藏畫面，**不會阻止 GPT 廣告請求** |
| Preroll 廣告 | **待決（Q2）**。實測前預設「不碰 IMA 容器」 | 移除容器不保證能跳過，反而可能卡住；未實測前不宣稱能跳過 |
| 快捷鍵快轉 | 保留 `j`／90 秒。只在沒有修飾鍵、不是 `repeat`、不是 IME 組字、焦點不在輸入元素時處理；並且**只有在「可快轉」時才** `preventDefault` 並執行 | 修正舊 bug，避免吞鍵 |
| 「可快轉」定義 | `#player_html5_api` 存在、`!paused`、播放器沒有 `vjs-ad-playing`／`vjs-ad-loading`、`duration` 為有限值；目標時間最多到片尾前約 1 秒（是否允許暫停時快轉見 Q3） | 避免在廣告中快轉；避免直接跳到 `ended` 而觸發自動下一集或 VIP 提示 |
| 熱鍵衝突與監聽 | 在 `window` 的 capture 階段監聽 keydown；設定時**拒絕**站方已使用的按鍵（←→↑↓、空白、`m`、`f`、數字）；只在「可快轉」時 `preventDefault`，**不** `stopPropagation` | 焦點通常在 `.video-js` 上，站方在那裡有 keydown 監聽，可能攔下事件；用 capture 才能確保收到。capture 本身不會消除衝突，所以要靠拒絕衝突按鍵；不 stopPropagation，就不會干擾站方 |
| 提示吐司 | 非阻塞，同一時間只保留一個。掛載點：有 `document.fullscreenElement` 且可容納子節點（不是 `<video>`）時掛在它底下，否則掛到 `body`；若全螢幕的是 `<video>` 本身，則**不顯示吐司、只靜默執行**；`fullscreenchange` 時移除現有吐司；用 Shadow DOM 隔離樣式。不能快轉時**不攔截按鍵**，只提示原因，判斷順序為：先看播放器有沒有 `vjs-ad-*`，有就顯示「廣告播放中，未快轉」；沒有再看主片是否暫停，是就顯示「影片暫停中，未快轉」（preroll 期間主片也是 paused，所以順序不能反過來） | 全螢幕時也要看得到，符合「無感＋非阻塞」；實站全螢幕節點待實作時驗證 |
| 1080P 解鎖 | 不恢復 | 作者已自行移除，本次也沒觀察到該遮罩 |
| SPA 生命週期 | 腳本只初始化一次；按熱鍵時才查找元素；廣告用 CSS 處理，不依賴播放器掛載時機；不再固定延遲 3 秒。**刻意不使用 MutationObserver**（T253 曾建議），因為現行功能都不需要追蹤 DOM 變化 | 站內換頁、換集、播放器重建都不需要重新綁定，最省資源 |
| Metadata | `@author Vanisoul`、`@noframes`、`@run-at document-idle`；CSS 用 `GM_addStyle` 注入；`@grant` 只列實際用到的 GM API | 暫停廣告要等使用者暫停才出現，不需要 `document-start`（Tampermonkey 官方文件也說明 Chrome 預設模式沒有真正的 document-start）。【可略】是否加 `https://linetv.tw/*` 裸網域 |

### 3.3 設定方式（建議）

以 Tampermonkey 選單為主，頁面上不出現設定入口：

- 選單項目直接顯示目前狀態，點一下就切換，例如「✅ 隱藏暫停廣告」、「✅ 快轉快捷鍵 J」。使用 `GM_registerMenuCommand` 的 `id` 選項原地更新，選單順序不會跳動；切換後顯示非阻塞吐司，不需要重新整理頁面。
- 秒數與按鍵的調整方式見 **Q4**。建議用選單循環切換（例如「快轉秒數：90 → 120 → 30 → 60」），完全不阻塞頁面。
- 讀取 GM 值時一律正規化，不合法就回到預設值：秒數必須是 1–300 的整數，否則用 90；按鍵必須是單一英文字母且不是站方已使用的按鍵，否則用 `j`。若 Q4 採 C：沿用舊的合法自訂按鍵（選單不提供修改）；循環秒數時，從「大於目前值的下一個預設值」開始，超過 120 就回到 30（例如舊值 85 → 90，舊值 150 → 30）。
- 跨分頁同步見 **Q8**。

### 3.4 舊設定相容（Q1 選 A 時）

- 沿用同樣的四個 GM key 與型別，舊值才能延續。
- 如果 Q2 不處理 preroll，`lineTvAdSkipEnabled` 的意思會從「移除 IMA 容器＋暫停廣告」縮小為「隱藏暫停廣告」。SPEC 會寫清楚這項語意變更。
- 被移除的 `lineTvQualityUnlockEnabled` 是孤兒 key，不讀取也不清除（或在初始化時刪除，SPEC 再定）。
- 【推論，需實測】Tampermonkey 通常以 `@name`＋`@namespace` 判斷是否為同一支腳本，但 Context7 取得的官方文件沒有明文寫出這條規則。實作後要在本機驗證：先裝 1.0.0、再裝 2.0.0，確認沒有變成兩支腳本，且 GM 值仍保留。

## 4. 已知風險與實站驗收清單

1. **新做法尚未實測**。實作後至少要驗證：CSS 是否隱藏暫停廣告、`j` 快轉（含焦點在播放器上時仍有效、廣告中與暫停時不動作、片尾保護）、全螢幕時吐司是否可見、站內換頁與換集後功能是否仍正常、修飾鍵與輸入框時不觸發、選單切換是否立即生效，以及 1.0.0 → 2.0.0 的升級路徑。
2. **地區與帳號**：探查用的是本機 IP、未登入、單一劇集，VIP、登入、其他地區或手機版型可能不同。我們不繞過登入或付費限制，驗收也只用免費集數。
3. **網站改版**：依賴 `#player_html5_api` 與 overlay class，改版後可能失效。新版找不到元素時要安靜略過，不報錯，也不吞鍵。
4. **與舊腳本共存**：新版上線後，如果 `live-ad-skip` 仍啟用，它還是會每秒移除 IMA 容器，使用者需要手動停用。
5. **全螢幕節點**：實站全螢幕時的 `fullscreenElement` 是哪個節點尚未驗證，吐司掛載點可能要依實測結果調整。

## 5. 待使用者決定

| # | 問題 | 選項 | 調度者建議 |
|---|---|---|---|
| Q1 | 新腳本身分 | A．沿用 `@name Line TV 增強功能`＋原 `@namespace`，版本改為 2.0.0，並沿用四個 GM key（預期會被視為升級、繼承舊設定，需實測）；B．使用新名稱，全新安裝、使用預設值 | A |
| Q2 | Preroll 廣告怎麼處理 | A．不處理，只隱藏暫停廣告；B．實作時先實測「舊的移除做法」與「只隱藏畫面」，依結果再決定；C．照舊每秒移除 IMA 容器 | B（實測前採 A） |
| Q3 | 快轉細節 | 保留 `j`／90 秒、只接受無修飾鍵？暫停時是否允許快轉？是否需要倒退鍵？ | 保留 `j`／90 秒、只接受無修飾鍵；暫停時不快轉，只顯示提示；不加倒退鍵 |
| Q4 | 秒數與按鍵的調整方式 | A．`prompt()` 輸入（會阻塞頁面，全螢幕時可能退出全螢幕）；B．從選單開啟極簡原生小面板；C．選單循環切換預設秒數（30／60／90／120），選單不提供修改按鍵（預設 `j`，舊的合法自訂按鍵照用） | C（最無感；舊的合法自訂值依 §3.3 規則沿用）；如需自訂任意值則選 B |
| Q5 | 各功能預設開關 | 隱藏暫停廣告、快轉是否預設開啟？ | 兩者都預設開啟（與舊版相同） |
| Q6 | 舊檔處置時機 | 新版驗證後，在本分支刪除 `src/line-tv-tools.tsx`、`src/live-ad-skip.tsx`、對應 dist 與舊計畫文件？或留給之後統一清理？ | 新版驗證後再另行確認，本分支先不刪 |
| Q7 | 發布 | 是否加 `@downloadURL`／`@updateURL`（例如指向 GitHub raw）？ | 先不加，維持手動安裝 |
| Q8 | 跨分頁同步 | 是否使用 `GM_addValueChangeListener`，讓其他分頁的設定與選單狀態即時更新？ | 要（成本很低） |
| Q9 | `linetv/` 要放哪些檔案 | 研究報告與 probe 腳本是否 commit？約 1.2 MB 的截圖與 JSON 是否保留？是否需要 `README.md`？ | commit 兩份研究報告、probe 腳本與 JSON 證據；**截圖不 commit**；README 併入 SPEC 開頭的「安裝與使用」，不另外開檔 |
