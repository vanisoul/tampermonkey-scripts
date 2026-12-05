# Anime1 舊碼行為分析（T286-A）

- 日期：2026-12-05
- 範圍：`src/anime-video.ts`（154 行）、`dist/src/anime-video.js`（131 行），基準 commit `4653af4`（branch `feat/anime1-native`）
- 標記：**【確認】** = 已由程式碼／建置設定確認；**【推測】** = 推論，需實站或 Tampermonkey 實機驗證
- 實站探查結果見 [2026-12-05-site-probe.md](2026-12-05-site-probe.md)。**本次探查期間 anime1.me 持續回 Cloudflare 522，未能取得實站頁面**；靜態結構改用第三方公開 fixture（2026-10 擷取）離線重現，標為【fixture】。動態行為（video.js、自動播放政策）仍為【推測】。

## 1. Git 歷史

| commit | 日期 | 內容 |
| --- | --- | --- |
| `da3fa43` | 2025-05-07 | 初版：快轉鍵、自動下一集、結束偏移、自動開始（`tryAutoStart` 定義在 `main()` 內） |
| `604174b` | 2025-05-07 | 訊息為「implement auto start」，實際只把 `tryAutoStart` 搬到頂層，並**新增未使用的** `DEFAULT_AUTO_FULLSCREEN`（`git show 604174b`）。自動開始在初版就已存在（`git show da3fa43:src/anime-video.ts` 第 18、116–131 行） |
| `4ad0104` | 2026-12-04 | 只改 `@author` 為 Vanisoul |

沒有規格文件或 README 提到本腳本（`grep -rn anime1 README.md docs specs` 無結果）。

## 2. src 與 dist 差異

建置流程：Rollup → babel/typescript → terser（`compress:false`、`mangle:false`、`beautify:true`，`rollup.config.js:159-173`）。

| 項目 | src | dist | 結論 |
| --- | --- | --- | --- |
| 檔頭 BOM | `src/anime-video.ts:1` 有 UTF-8 BOM（`ef bb bf`） | 無 | 【確認】不影響行為 |
| Metadata | `src:1-11` | `dist:1-11` | 【確認】內容相同，只差欄位對齊 |
| 包裝 | 頂層程式 | `dist:13-14` IIFE + `"use strict"` | 【確認】dist 不汙染全域 |
| `DEFAULT_AUTO_FULLSCREEN` | `src:19` 宣告但從未使用 | 不存在（`dist:15-19` 只有 5 個常數） | 【確認】Rollup tree-shaking 移除未使用的宣告；全螢幕功能**從未實作** |
| 型別斷言 | `src:66`、`src:90`、`src:97` | 移除 | 【確認】行為相同。`src:90` 斷言 `HTMLAnchorElement \| null`，實際 `find` 找不到時回 `undefined`，`src:65` 的 truthy 判斷有涵蓋 |
| 其餘邏輯 | `src:22-153` | `dist:20-130` | 【確認】逐行對照一致，沒有行為差異 |

**結論**：dist 與 src 行為一致；dist 少了 `DEFAULT_AUTO_FULLSCREEN`，但 src 本來也沒有使用它。

## 3. 現有功能清單（【確認】）

| 功能 | 實作 | 預設 | GM key | 讀取時機 |
| --- | --- | --- | --- | --- |
| 快轉鍵 | `src:41-53`，`document` keydown（bubble）；`e.key === skipKey` 時 `currentTime = min(t + s, duration - 0.1)` | `"j"`（`src:14`） | `skipKey` | 每次按鍵（`src:44`） |
| 快轉秒數 | 同上 | `90`（`src:15`） | `skipSeconds` | 每次按鍵（`src:45`） |
| 自動下一集 | `src:56-84`；`endOffset > 0` 時監聽 `timeupdate`，剩餘時間 ≤ offset 就觸發，否則監聽 `ended`；找到「下一集」連結就 `click()` | `true`（`src:16`） | `autoNext` | 第一支 video 設定時讀一次（`src:71`） |
| 結束偏移 | 同上 | `0`（`src:17`） | `endOffset` | 同上（`src:70`） |
| 尋找下一集 | `src:87-91`，全頁 `a`，`textContent.includes("下一集")`，取第一個 | — | — | 觸發時 |
| 自動開始 | `src:94-101`，`.vjs-big-play-button` 可見（`offsetParent !== null`）就 `click()` | `true`（`src:18`） | `autoStart` | 每次 DOM 變動（`src:148`） |
| 設定選單 | `src:105-133`，5 個 `GM_registerMenuCommand`，都用 `prompt()` | — | 上述 5 個 | — |
| 啟動 | `src:136-153`，先執行一次，再以 `MutationObserver(document.body, {childList, subtree})` 持續呼叫 | — | — | — |

選單標題：「設定快轉按鍵」「設定快轉秒數」「設定自動下一集」「設定結束偏移秒數」「設定自動開始影片」。
Metadata：`@match *://anime1.me/*`，`@grant GM_getValue / GM_setValue / GM_registerMenuCommand`；沒有 `@run-at`、`@noframes`、`@license`。

## 4. 問題清單

### 4.1 快捷鍵

| # | 問題 | 依據 | 狀態 |
| --- | --- | --- | --- |
| K1 | 只排除 `INPUT`、`TEXTAREA`，沒有排除 `SELECT`、`contenteditable`、shadow DOM 內的輸入框（例如留言系統） | `src:43` | 【確認】程式行為；站上是否有這類欄位屬【推測】（留言區可能是第三方 iframe，iframe 內按鍵本來就不會傳到上層） |
| K2 | 沒有檢查 `e.isComposing`（IME 組字）、`e.repeat`（長按連續快轉）、Ctrl/Alt/Meta（例如 Chrome 的 `Ctrl+J` 開啟下載頁時也會快轉 90 秒） | `src:46` | 【確認】 |
| K3 | 大小寫敏感：預設 `"j"`，Caps Lock 或 Shift 時 `e.key === "J"`，不會觸發；選單若存成 `"J"`，小寫反而不會觸發 | `src:46`、`src:109` | 【確認】 |
| K4 | 影片 metadata 還沒載入時 `duration` 為 `NaN`，`Math.min(..., NaN)` 得到 `NaN`；`currentTime` 的 IDL 型別是 `double`，設定 `NaN` 會丟出 `TypeError`（只是 console 錯誤，不會中斷其他功能） | `src:49` | 【確認】程式行為（依 HTML 規格 `attribute double currentTime`） |
| K5 | 沒有 `preventDefault()`，也沒有快轉提示（吐司） | `src:46-51` | 【確認】；站方 video.js 是否也綁 `j`，屬【推測】 |
| K6 | 監聽 `document` bubble 階段；若 video.js 在播放器內 `stopPropagation`，焦點在播放器時可能收不到 | `src:42` | 【推測】 |
| K7 | 選單允許空白字元 `" "` 當快轉鍵，會和播放／暫停衝突 | `src:109` | 【確認】程式允許；衝突程度屬【推測】 |

### 4.2 多支影片與目標選擇

| # | 問題 | 依據 | 狀態 |
| --- | --- | --- | --- |
| V1 | `getVideo()` 永遠取文件中第一個 `<video>`；分類頁一頁多集，在第 3 集按 `j`，快轉的是第 1 集 | `src:36-38`、`src:47` | 程式行為【確認】；分類頁一頁 14 支 video【fixture】 |
| V2 | 自動下一集只掛在第一支 video（`trySetupAutoNext` 只處理 `getVideo()`）；其他影片播完不會觸發 | `src:142-146` | 【確認】 |
| V3 | 下一集連結以全頁文字比對、取第一個。分類頁新集在上、最新集沒有「下一集」，因此取到的是**第 2 篇**文章的「下一集」，它指回第 1 篇；看完最上方的最新集後，會跳到同一集的單集頁 | `src:89-90` | 【fixture】離線重現（`evidence/fixture-check.json` 中 `sameArticleAsFirstVideo: false`）；單集頁則正確 |
| V4 | 若播放器在跨網域 iframe 內，舊碼完全失效 | `src:7`、`src:37` | 【fixture】播放器在主頁面（`video.video-js`，0 個 iframe），此風險不成立 |

### 4.3 自動開始與 MutationObserver

| # | 問題 | 依據 | 狀態 |
| --- | --- | --- | --- |
| A1 | `MutationObserver` 監聽整個 `body` 子樹，沒有節流，也從不 `disconnect`；video.js 更新時間顯示、緩衝條時都會觸發，每次都呼叫 `GM_getValue("autoStart")` 加上 `querySelector` | `src:148`、`src:151-152`、`src:95` | 程式行為【確認】；實際觸發頻率屬【推測】 |
| A2 | 每次 DOM 變動只要大按鈕可見就點擊：若站方設定為「暫停時顯示大按鈕」，使用者暫停後，下一次 DOM 變動就會被重新播放，等於無法暫停 | `src:97-99` | 【推測】（video.js 預設在 `.vjs-has-started` 後隱藏大按鈕；需實站確認是否有暫停時顯示的樣式） |
| A3 | 自動開始只點文件中第一個 `.vjs-big-play-button`；分類頁會自動播放第一集，未必是使用者要的 | `src:97` | 程式行為【確認】；分類頁行為屬【推測】 |
| A4 | 自動下一集是整頁跳轉，新頁面的自動開始靠程式 `click()`，不算使用者手勢；瀏覽器自動播放政策可能拒絕有聲播放（`NotAllowedError`），程式沒有處理失敗，也沒有提示 | `src:66`、`src:99` | 【推測】（Chrome 的 Media Engagement Index 可能放行，需實站驗證） |
| A5 | `offsetParent !== null` 判斷可見性：`position: fixed` 的元素也會是 `null` | `src:98` | 【確認】規格行為；是否影響本站屬【推測】 |

### 4.4 自動下一集的狀態

| # | 問題 | 依據 | 狀態 |
| --- | --- | --- | --- |
| N1 | `autoNext`、`endOffset` 只在設定時讀一次；從選單修改後，必須重新整理頁面才生效（快轉鍵設定則立即生效，行為不一致） | `src:70-71` vs `src:44-45` | 【確認】 |
| N2 | 若頁面載入時 `autoNext=false`，第一支 video 仍會被打上 `data-_auto-next-setup` 標記，之後改成 `true` 也不會補掛監聽 | `src:143-145`、`src:73` | 【確認】 |
| N3 | `triggered` 一旦設為 `true` 就不會重設：找不到下一集連結（例如最新一集）時，同頁不會再嘗試；同一個 video 若更換 src，也不會再觸發 | `src:60-67` | 【確認】 |
| N4 | `endOffset > 0` 時，用 `j` 快轉進入結尾區間會立即跳下一集；`endOffset` 大於片長時，第一次 `timeupdate` 就跳走 | `src:77`、`src:49` | 【確認】 |
| N5 | 跳轉前沒有提示或取消機會 | `src:61-68` | 【確認】 |

### 4.5 設定與選單

| # | 問題 | 依據 | 狀態 |
| --- | --- | --- | --- |
| S1 | 在「設定結束偏移秒數」按取消，`prompt` 回 `null`，`Number(null) === 0` 通過 `value >= 0` 檢查，**會把 `endOffset` 重設為 0**；輸入空字串也一樣 | `src:124-126` | 【確認】實際 bug |
| S2 | `skipSeconds`、`endOffset` 沒有上限，接受小數、極大值 | `src:115`、`src:126` | 【確認】 |
| S3 | `getSetting` 對布林值使用 `Boolean(value)`，若儲存值是字串 `"false"`（例如手動在 Tampermonkey 編輯），會被當成 `true`；數字毀損時 `Number()` 得到 `NaN`，再觸發 K4 | `src:27-28` | 【確認】（正常選單流程存的是布林／數字，觸發機率低） |
| S4 | 全部使用 `prompt()`：阻塞頁面、輸入 `true/false` 不直覺、選單標題看不出目前狀態，儲存後沒有任何回饋 | `src:105-133` | 【確認】 |
| S5 | 其他分頁修改設定不會同步（沒有 `GM_addValueChangeListener`） | metadata `src:8-10` | 【確認】 |

### 4.6 Metadata 與生命週期

| # | 問題 | 依據 | 狀態 |
| --- | --- | --- | --- |
| M1 | 沒有 `@run-at`，預設 `document-idle`；目前邏輯靠 MutationObserver 補抓，時機可接受 | `src:1-11` | 【確認】 |
| M2 | 沒有 `@noframes`：若 anime1.me 頁面內有同網域 iframe，腳本會在 iframe 內再跑一份，重複註冊選單與鍵盤監聽 | `src:1-11` | 程式行為【確認】；是否有同網域 iframe 屬【推測】 |
| M3 | 沒有重複安裝防護；新舊版同時啟用時，`j` 會快轉兩次 | — | 【確認】 |
| M4 | `@namespace http://tampermonkey.net/` 是範本預設值 | `src:3` | 【確認】 |
| M5 | `DEFAULT_AUTO_FULLSCREEN` 是死碼，功能從未實作 | `src:19` | 【確認】 |
| M6 | 沒有 SPA 換頁處理；若站方是整頁跳轉則不需要 | — | 【推測】 |

## 5. 改寫建議（只提建議，由使用者決定）

### 5.1 架構（比照 bilibili／ani-gamer 新版慣例）

- 單檔 `anime1/anime1-player.user.js`（檔名待定），手寫原生 JS、免建置；IIFE + `"use strict"`；另附 `anime1/SPEC.md`、`anime1/README.md`。
- Metadata：`@author Vanisoul`、`@license MIT`、`@noframes`、`@run-at document-idle`（或 `document-end`）、`@match https://anime1.me/*`；若實站確認播放器在其他網域 iframe，再討論是否拆成主頁面＋iframe 兩段處理，以及是否移除 `@noframes`。
- 模組分層：純政策（設定驗證、按鍵過濾，可單元測試）→ 播放器定位 → 功能 → UI（吐司、設定視窗放在 Shadow DOM）→ 啟動與清理。比照 bilibili，保留 `/* TEST_EXPORTS */` 掛點，供 Node／Playwright 測試讀同一份正式檔案。
- 重複安裝防護（例如 `window` 上的 symbol 旗標）。

### 5.2 需保留的功能

快轉鍵（預設 `j`、90 秒）、自動下一集、結束偏移秒數、自動開始播放、Tampermonkey 選單設定入口。

### 5.3 建議修正（對應問題編號）

1. **按鍵過濾**（K1–K3、K7）：`window` capture 階段監聽；以 `composedPath()[0]` 排除 input/textarea/select/contenteditable；排除 `isComposing`、`repeat`、Ctrl/Alt/Meta（Shift 是否排除待定）；比對時轉小寫；只有真的快轉才 `preventDefault()`。
2. **目標影片**（V1、A3）：改用「目前正在播放／最近互動的 video」（記錄 `play` 事件的 target，或以 document capture 監聽媒體事件），而不是第一支 video。
3. **duration 防護**（K4）：`duration` 不是有限值時不動作；新時間不大於目前時間時不動作。
4. **自動下一集**（V2、V3、N1–N3）：
   - 用 document capture 監聽 `ended`／`timeupdate`，每次觸發時讀取最新設定，改設定不需重新整理。
   - 下一集連結只在「該影片所屬的 `article`」內的 `.entry-content a` 找（fixture 結構：`<p><a href="/?cat=…">全集連結</a><br><a href="/?p=…">下一集</a></p>`），取代全頁文字比對；找不到（最新集）就不動作並提示。
   - 分類頁可考慮改為「捲到並播放同頁上一篇 article（較新的集數）」而不換頁（需使用者決定）。
   - 以「每個 video + src」記錄觸發狀態；使用者往回拖動到偏移區間外時重設。
5. **自動開始**（A1、A2、A4）：不要在每次 DOM 變動都點擊。改為「每支 video 只嘗試一次」（`WeakSet` 紀錄），優先呼叫 `video.play()` 並處理被拒絕的 Promise，失敗時以吐司提示「請點擊播放」；MutationObserver 只在找到播放器前使用，或縮小觀察範圍並節流。
6. **設定**（S1–S5）：統一讀寫並逐欄驗證（範圍、型別），不合法就回預設；修正取消即歸零的 bug；加入 `GM_addValueChangeListener` 跨分頁同步。
7. **清理死碼**（M5）：移除 `DEFAULT_AUTO_FULLSCREEN`，或由使用者決定是否真的要做自動全螢幕（注意：`requestFullscreen` 需要使用者手勢，自動觸發大多會失敗）。

### 5.4 建議新增（需使用者確認）

| 項目 | 說明 | 備註 |
| --- | --- | --- |
| 吐司提示 | 快轉「⏩ +90 秒」、即將跳下一集、自動播放被擋 | 比照 bilibili／ani-gamer，Shadow DOM、不搶焦點 |
| 選單即時顯示狀態 | 例如「自動下一集：✓」／「○」，點一下切換，再重新註冊選單（需 `GM_unregisterMenuCommand`） | 取代 `true/false` 的 prompt |
| 設定視窗 | 原生 `<dialog>` 或 Shadow DOM 表單，行內驗證、`Esc` 取消、關閉後還原焦點 | 取代多個 prompt |
| 快退鍵 | 例如 `h` 往回 N 秒 | 需確認不與站方熱鍵衝突 |
| 預設播放速度 | 比照 ani-gamer F2 | 需實站確認 video.js 是否會覆寫速度 |
| 跳下一集前倒數 | 例如 5 秒倒數，可按鍵取消 | 解決 N4、N5 |
| 自動全螢幕 | 舊碼常數的原意 | 受瀏覽器手勢限制，可行性低 |

### 5.5 舊設定 key 是否沿用（取捨）

| 選項 | 優點 | 缺點 |
| --- | --- | --- |
| A. 沿用舊的 5 個扁平 key（`skipKey` 等） | 使用者原有設定直接生效 | 只有在新版**取代同一支腳本**（同 `@name` + `@namespace`）時才讀得到，因為 Tampermonkey 的 GM 儲存空間是每支腳本各自獨立；key 名稱很通用，未來擴充容易混亂 |
| B. 新的單一物件 key（例如 `anime1Player.settings`，含 `version`） | 與 bilibili／ani-gamer 慣例一致，可逐欄驗證、易於擴充 | 舊設定不會自動帶入；使用者需重新設定（舊版只有 5 項，成本低） |
| C. B + 一次性遷移 | 兼顧兩者 | 同樣只在同一支腳本更新時有效；多一段遷移程式與測試 |

ani-gamer 與 bilibili 新版都選擇「改名＋新 key、不遷移」，並在 README 提醒停用舊版，避免兩支腳本同時處理 `j`。若 Anime1 也改名，A 與 C 實際上無法讀到舊值，建議在 B 與「保留舊 `@name`/`@namespace` 走 C」之間二選一。
