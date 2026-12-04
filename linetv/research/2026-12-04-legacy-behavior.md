# LINE TV 舊碼行為與發布狀態逐行分析（T252）

- 日期：2026-12-04
- 分析基準 HEAD：`4653af49eea3ae26c8c6f17394f3f175fb606ff7`（branch `feat/linetv-native-enhancer`）
- 範圍：`src/line-tv-tools.tsx`、`src/live-ad-skip.tsx` 及其 imports；`dist/src/line-tv-tools.js`、`dist/src/live-ad-skip.js`；git 歷史 `47f3eba`、`41ff1b9`、`196161e`；`docs/line-tv-enhancement-plan.md`
- 標記規則：**【事實】** 直接由檔案內容或指令輸出證明，附 `file:line`；**【推論】** 依程式語意與瀏覽器／Tampermonkey／React 一般行為推導，尚未在 LINE TV 實站驗證；**【建議】** 為原生 JS 重寫時的規格建議。
- 本報告未實際連線操作 LINE TV 播放器；所有涉及實站 DOM（廣告容器是否仍存在、移除後播放器狀態）的描述均屬【推論】，需由實站探測補證。

---

## 0. 結論摘要

1. 兩支腳本目前在 repo 中的原始碼與 `dist` 產物**邏輯一致**，metadata 正規化後完全相同（見 §7）。自 `196161e` 之後四個檔案均未再變動。
2. `line-tv-tools`（v1.0.0，React + MUI，約 19,228 行 bundle）目前實際功能只有兩項：**廣告元素移除**（每 1 秒）與**快捷鍵快轉**（預設 `j`、90 秒），外加 Tampermonkey 選單開啟的 MUI 設定對話框。1080P 解鎖已於 `196161e` 完整移除，src 與 dist 皆無殘留。
3. `live-ad-skip`（v0.0.1，原生 JS，無 `@grant`）只做廣告元素移除（每 1 秒、無開關）。
4. 兩支同時安裝時，`line-tv-tools` 的「廣告跳過」開關**無法真正關閉**廣告移除，因為 `live-ad-skip` 會獨立持續移除。
5. 主要已知問題：快捷鍵 `preventDefault()` 在確認影片存在前就呼叫（會吞掉按鍵）、未排除修飾鍵與長按重複、全螢幕時吐司與設定對話框不可見、選單在每次 re-render 都會反註冊／重註冊、GM 值不跨分頁同步、秒數上限 300 只在 UI 提示未實際限制、首次掛載固定延遲 3 秒。
6. 發布狀態：metadata 的 `@namespace` 指向 Greasy Fork 使用者 429936，但該使用者公開頁（2026-12-04 擷取）列出 9 支腳本，**沒有任何 LINE TV 腳本**；兩支腳本也都沒有 `@downloadURL`／`@updateURL`。研判兩者皆未在 Greasy Fork 公開發布，只存在 repo `dist/`。

---

## 1. 檔案與相依關係

| 檔案 | 角色 | 證據 |
|---|---|---|
| `src/line-tv-tools.tsx` | 主腳本（React App） | 全檔 1–305 |
| `src/live-ad-skip.tsx` | 舊版純廣告移除腳本 | 全檔 1–30 |
| `src/composable/use-value.ts` | `useGmValue`：GM 值 ↔ React state | 8–17 |
| `src/composable/use-menu.ts` | `useGmMenu`：GM 選單註冊 | 8–15 |
| `src/lib/react-mount-after.tsx` | `appendComponentToElement` 掛載函式（本腳本只用這一個） | 5–26；import 見 `src/line-tv-tools.tsx:33` |
| `src/css/tailwind.css` | 建置產物（gitignored），由 `src/css/tailwind.config.css` 產生 | `.gitignore:3`（`git check-ignore -v` 輸出 `.gitignore:3:tailwind.css`）；import 見 `src/line-tv-tools.tsx:37` |
| MUI 元件 | `Dialog`、`DialogTitle`、`DialogContent`、`DialogActions`、`Button`、`Switch`、`FormControlLabel`、`Typography`、`Box`、`Divider`、`IconButton`、`TextField`、`InputAdornment`、`ScopedCssBaseline` | `src/line-tv-tools.tsx:16-31` |

- 【事實】`src/component/*` 下沒有任何元件被 `line-tv-tools` 引用（imports 只有 `src/line-tv-tools.tsx:15-37` 所列）。
- 【事實】`live-ad-skip.tsx` 沒有任何 import（`src/live-ad-skip.tsx:1-30`）。
- 【事實】Rollup 自訂外掛會把所有非 node_modules 被引入檔案中 `// @...` 開頭的行收集、去重後組成 metadata（`rollup.config.js:41`、`58-62`、`72-84`），所以 composable 檔頭的 `@grant`（`src/composable/use-value.ts:2-3`、`src/composable/use-menu.ts:2-3`）會併入主腳本。
- 【事實】Tailwind `preflight` 關閉（`tailwind.config.js:8-10`）；CSS 經 `postcss-prefix-selector` 加上前綴（`rollup.config.js:110-120`），並以 `inject: true` 於執行時注入（`rollup.config.js:149-154`）。
- 【事實】dist 內實際打包 React `18.3.1`（`dist/src/line-tv-tools.js:439`、`12622`、`12725`），與 `bun.lock:823`、`825` 一致；`yarn.lock:4221-4223`、`4249-4251` 記錄的是 18.2.0，代表 dist 是以 bun 安裝的相依建置。MUI 在 `bun.lock:303` 為 5.17.1。

---

## 2. Metadata

### 2.1 `line-tv-tools`

| 欄位 | 值 | 來源 |
|---|---|---|
| `@name` | `Line TV 增強功能` | `src/line-tv-tools.tsx:2`；`dist/src/line-tv-tools.js:2` |
| `@version` | `1.0.0` | `src/line-tv-tools.tsx:3`；`dist/src/line-tv-tools.js:3` |
| `@description` | `Line TV 廣告跳過 & 影片跳過快捷鍵` | `src/line-tv-tools.tsx:4`；`dist/src/line-tv-tools.js:4` |
| `@author` | `Vanisoul` | `src/line-tv-tools.tsx:5` |
| `@match` | `https://www.linetv.tw/*` | `src/line-tv-tools.tsx:6` |
| `@license` | `MIT` | `src/line-tv-tools.tsx:7` |
| `@namespace` | `https://greasyfork.org/users/429936` | `src/line-tv-tools.tsx:8` |
| `@grant` | `GM_setValue`、`GM_getValue`、`GM_registerMenuCommand`、`GM_unregisterMenuCommand` | `src/line-tv-tools.tsx:9-12`；`dist/src/line-tv-tools.js:9-12` |

### 2.2 `live-ad-skip`

| 欄位 | 值 | 來源 |
|---|---|---|
| `@name` | `line tv skip ad` | `src/live-ad-skip.tsx:2`；`dist/src/live-ad-skip.js:2` |
| `@version` | `0.0.1` | `src/live-ad-skip.tsx:3` |
| `@description` | `line tv skip ad` | `src/live-ad-skip.tsx:4` |
| `@match` | `https://www.linetv.tw/*` | `src/live-ad-skip.tsx:6` |
| `@namespace` | 同上 | `src/live-ad-skip.tsx:8` |
| `@grant` | 無 | `src/live-ad-skip.tsx:1-9` |

### 2.3 兩者皆缺少的欄位

- 【事實】兩支皆無 `@run-at`、`@noframes`、`@downloadURL`、`@updateURL`、`@icon`（以 `grep -n "noframes\|run-at\|updateURL\|downloadURL"` 搜尋四個檔案，零筆輸出）。
- 【推論】未設 `@run-at` → Tampermonkey 預設 `document-idle`；未設 `@noframes` → 也會在 `www.linetv.tw` 同網域 iframe 內執行（若有）。`@match` 不涵蓋無 `www` 的 `https://linetv.tw/*`。
- 【推論】`live-ad-skip` 無 `@grant` → Tampermonkey 以 `@grant none` 語意執行（無 GM API，於頁面環境執行）。
- 【事實】`41ff1b9` → `196161e` 之間移除 1080P 功能，但 `@version` 仍為 `1.0.0`（`git show 196161e -- src/line-tv-tools.tsx` 只改 `@description`）。【推論】若曾有人安裝 41ff1b9 版本，版本號未遞增，Tampermonkey 不會視為更新。

---

## 3. `line-tv-tools` 功能逐項

### 3.1 設定值與 GM 儲存 key

| 設定 | GM key | 預設值 | 型別 | 來源 |
|---|---|---|---|---|
| 廣告跳過開關 | `lineTvAdSkipEnabled` | `true` | boolean | `src/line-tv-tools.tsx:43`；`dist/src/line-tv-tools.js:19029` |
| 快轉功能開關 | `lineTvVideoSkipEnabled` | `true` | boolean | `src/line-tv-tools.tsx:44`；`dist:19030` |
| 快捷鍵 | `lineTvSkipHotkey` | `"j"` | string | `src/line-tv-tools.tsx:45`；`dist:19031` |
| 快轉秒數 | `lineTvSkipSeconds` | `90` | number | `src/line-tv-tools.tsx:46`；`dist:19032` |
| （已移除）1080P 解鎖 | `lineTvQualityUnlockEnabled` | `true` | boolean | 只存在於 `41ff1b9`；`git show 196161e -- src/line-tv-tools.tsx` 的刪除行 |

- 【事實】`useGmValue` 只在 `useState` 初始值呼叫一次 `GM_getValue(key, defaultValue)`（`src/composable/use-value.ts:9`）；寫入時先 `GM_setValue` 再 `setValue`（`src/composable/use-value.ts:11-14`）。沒有 `GM_addValueChangeListener`，也沒有 `@grant` 該 API。
- 【推論】**GM 值不跨分頁同步**：A 分頁修改設定後，已開啟的 B 分頁仍使用舊值，直到重新載入；B 分頁若再修改同一 key，會以最後寫入者為準。
- 【推論】被移除的 `lineTvQualityUnlockEnabled` 若曾寫入，會成為孤兒 key 留在 Tampermonkey 儲存中，目前碼不讀也不清除。
- 【事實】`useGmValue` 不做型別驗證（`src/composable/use-value.ts:8-16`）。【推論】若儲存值被外部改為非預期型別（例如 `lineTvSkipHotkey` 非字串），`skipHotkey.toLowerCase()`／`toUpperCase()`（`src/line-tv-tools.tsx:133`、`278`）會拋錯；render 階段拋錯且無 Error Boundary 時整個 App 會被卸載，所有功能失效。若 `lineTvSkipSeconds` 為字串，`video.currentTime += skipSeconds`（`src/line-tv-tools.tsx:84`）會變成字串串接後再轉數字，跳到錯誤時間點。

### 3.2 廣告移除

- 【事實】目標選擇器：class `player_ima-ad-container`（`src/line-tv-tools.tsx:54-59`）與 `vjs-overlay-pause-ad-pc`（`src/line-tv-tools.tsx:62-67`）。
- 【事實】做法：`document.getElementsByClassName` 取得 live `HTMLCollection`，`while (length > 0)` 反覆移除第 0 個元素（`src/line-tv-tools.tsx:57-59`、`65-67`）。是 DOM **移除**，不是隱藏，也不操作播放器 API。
- 【事實】頻率：`setInterval(removeAdElements, 1000)`，只在 `adSkipEnabled` 為真時啟動，開關變更時以 cleanup `clearInterval`（`src/line-tv-tools.tsx:72-77`；`dist:19047-19053`）。沒有 `MutationObserver`。
- 【推論】最壞情況廣告元素可顯示近 1 秒才被移除；加上 §3.6 的 3 秒掛載延遲，頁面載入後前約 3–4 秒內不會移除任何廣告。
- 【推論】`player_ima-ad-container` 看起來是 video.js IMA 外掛的廣告容器（以 player id `player` 為前綴），`vjs-overlay-pause-ad-pc` 是暫停時的覆蓋廣告。移除 IMA 容器只移除畫面層，**不保證** IMA SDK 會結束廣告流程或恢復正片播放（可能仍有廣告音訊、播放器停在廣告狀態，或 SDK 重新建立容器）。實際效果需實站驗證。
- 【推論】`while` 迴圈理論上若元素 `parentNode` 為 `null` 會無限迴圈，但來自 `document.getElementsByClassName` 的元素必定已連接於文件、必有父節點，因此實務上不會發生。

### 3.3 快捷鍵快轉

- 【事實】監聽：`document.addEventListener('keydown', handleKeyPress)`，冒泡階段、非 capture（`src/line-tv-tools.tsx:139`；`dist:19085`）。僅在 `videoSkipEnabled` 為真時註冊，依賴 `[videoSkipEnabled, skipHotkey, skipSeconds]` 重新綁定（`src/line-tv-tools.tsx:122-141`；`dist:19089`）。
- 【事實】排除輸入情境：`target.tagName === 'INPUT'`、`'TEXTAREA'` 或 `target.isContentEditable` 時直接 return（`src/line-tv-tools.tsx:127-130`）。未排除 `SELECT`。
- 【事實】比對：`event.key.toLowerCase() === skipHotkey.toLowerCase()`（`src/line-tv-tools.tsx:133`）。未檢查 `ctrlKey`／`altKey`／`metaKey`／`shiftKey`、`event.repeat`、`event.isComposing`。
- 【事實】比對成功後**先** `event.preventDefault()` **再**呼叫 `skipVideo()`（`src/line-tv-tools.tsx:134-135`；`dist:19081-19082`）。
- 【事實】`skipVideo()`：`document.getElementById('player_html5_api')`，只有在元素存在且 `!video.paused` 時才 `video.currentTime += skipSeconds` 並顯示吐司（`src/line-tv-tools.tsx:81-89`；`dist:19054-19060`）。
- 由上推得的行為與問題：
  - 【推論】**吞鍵 bug**：在沒有播放器的頁面（首頁、搜尋頁）或影片暫停時按 `j`，按鍵仍被 `preventDefault()`，但沒有任何快轉或提示。
  - 【推論】**修飾鍵誤觸**：`Ctrl+J`、`Alt+J`、`Shift+J`（`event.key` 為 `J`，轉小寫後相符）都會觸發快轉並阻止瀏覽器預設行為（例如 Chrome 的 `Ctrl+J` 下載頁）。
  - 【推論】**長按連發**：按住鍵會因 auto-repeat 連續快轉並疊加多個吐司。
  - 【推論】**IME**：中文輸入法啟用時 `event.key` 通常是 `Process`，不會觸發；注音鍵盤配置下非 IME 狀態仍為拉丁字母，應可觸發。
  - 【推論】暫停時無法快轉是刻意設計（`!video.paused`），但對使用者而言沒有任何回饋。
  - 【推論】未檢查 `duration`，`currentTime` 超過片長時由瀏覽器夾到片尾。
  - 【推論】若 LINE TV 或 video.js 在更早階段 `stopPropagation()`，document 冒泡監聽收不到事件；反之本腳本不會阻止事件傳遞，video.js 若也綁 `j` 會雙重處理。
  - 【推論】`#player_html5_api` 是 video.js 對 id 為 `player` 的播放器產生的 tech 元素 id；若 LINE TV 改 player id 即失效，且沒有任何退路選擇器。
  - 【推論】閉包新鮮度：`skipVideo`、`showSkipNotification` 每次 render 重建，effect 依賴包含 `skipSeconds`／`skipHotkey`，因此不會有過期值問題。

### 3.4 吐司提示

- 【事實】文字：`⏭️ 跳過 ${skipSeconds} 秒`（`src/line-tv-tools.tsx:95`）。
- 【事實】樣式：`position: fixed; top: 20px; right: 20px; background: rgba(0,0,0,0.8); color: white; padding: 12px 20px; border-radius: 8px; font-size: 14px; font-weight: 500; z-index: 10000; transition: opacity 0.3s ease`（`src/line-tv-tools.tsx:96-108`）。
- 【事實】掛到 `document.body`（`src/line-tv-tools.tsx:110`），3000ms 後 `opacity = '0'`，再 300ms 後 `document.body.removeChild`（`src/line-tv-tools.tsx:113-118`；`dist:19061-19072`）。
- 【推論】**全螢幕不可見**：播放器以元素全螢幕（Fullscreen API 對播放器容器）時，只有全螢幕元素子樹會被繪製，掛在 `body` 的吐司看不到。這也是快轉最常用的情境。
- 【推論】多次觸發時吐司在同一位置重疊，沒有去重或堆疊排版。
- 【推論】若吐司在 3.3 秒內被其他程式移除，`document.body.removeChild` 會拋 `NotFoundError`（發生在 timer callback，只影響該次）。

### 3.5 設定對話框（MUI）

- 【事實】入口只有 Tampermonkey 選單「`Line TV Tools 設定`」（`src/line-tv-tools.tsx:49`；`dist:19033-19035`），頁面上沒有任何按鈕。
- 【事實】標題「Line TV 增強功能設定」（`src/line-tv-tools.tsx:169`）；右上關閉鈕 `aria-label="關閉對話框"`（`src/line-tv-tools.tsx:171-180`）；底部「完成」按鈕（`src/line-tv-tools.tsx:286-292`）；`onClose` 支援背景點擊與 Esc（MUI 預設，`src/line-tv-tools.tsx:152`）。
- 【事實】欄位：
  - 「廣告跳過」Switch，說明「自動移除播放器中的廣告容器和暫停廣告」（`src/line-tv-tools.tsx:187-206`）。
  - 「一鍵跳過影片」Switch，說明「使用快捷鍵快速跳過指定秒數」（`src/line-tv-tools.tsx:214-233`）。
  - 僅在快轉開啟時顯示：「快捷鍵」TextField，`maxLength: 1`、顯示大寫、helper「單個字母鍵」，`onChange` 存小寫（`src/line-tv-tools.tsx:235-249`）。
  - 「跳過秒數」`type="number"`，`onChange` 為 `Math.max(1, parseInt(value) || 1)`，HTML `min: 1, max: 300`，helper「1-300秒」（`src/line-tv-tools.tsx:251-266`）。
  - 提示區「💡 提示：功能開關會自動保存，下次訪問時會記住您的設定」與「🎮 按 X 鍵可跳過 N 秒影片」（`src/line-tv-tools.tsx:272-281`）。
- 【事實】每次輸入即寫入 GM，無「取消」或「還原預設」（`src/line-tv-tools.tsx:191`、`218`、`241`、`255`）。
- 輸入驗證問題：
  - 【推論】秒數上限 300 **未強制**：輸入 `500` 會直接儲存 500；`max` 只影響瀏覽器的步進按鈕與表單驗證，不影響 `onChange`。
  - 【推論】清空欄位會立刻變成 `1`（`parseInt('')` 為 `NaN` → `|| 1`），使用者難以刪掉重打；`0` 也會變 `1`；小數會被截斷。
  - 【推論】快捷鍵未驗證為字母：可輸入空白、數字或符號；輸入空白時 `event.key === ' '` 會攔截空白鍵（空白鍵通常是播放／暫停），並 `preventDefault`。
  - 【推論】快捷鍵欄位清空後值為 `""`，`event.key` 永不為空字串，快轉實際失效，但開關仍顯示開啟，提示區顯示「按  鍵」。
- 【推論】全螢幕時設定對話框同樣掛在 `body`，不可見。

### 3.6 React 掛載與生命週期

- 【事實】腳本頂層 `setInterval(..., 3000)` 呼叫 `appendComponentToElement(App, 'body')`，成功即 `clearInterval`（`src/line-tv-tools.tsx:300-305`；`dist:19222-19227`）。
- 【事實】`appendComponentToElement`：`document.querySelector('body')`，找不到時 `console.error` 並回傳 `false`；找到時建立空的 `DocumentFragment`、`appendChild` 到 body（空 fragment 插入後沒有任何節點）、`createRoot(fragment).render(<>{createPortal(<App/>, body)}</>)`（`src/lib/react-mount-after.tsx:5-26`；`dist:18968-18981`）。
- 【推論】因為 interval 的第一次執行在 3 秒後，即使 `document-idle` 時 body 早已存在，**所有功能（含選單、廣告移除、快捷鍵）都延遲約 3 秒才啟動**。
- 【推論】App 一旦掛載就常駐於 `body`，不依路由卸載；LINE TV 若為 SPA，換集／換頁不會重新掛載，各 interval 與 keydown listener 持續存在，因為每次執行都重新查 DOM，對 SPA 換頁本身沒有問題。若網站整個替換 `body`，Portal 目標失效，App 不會重新掛載。
- 【推論】`ScopedCssBaseline` 會在 `body` 下產生一個 `div`，但 MUI `Dialog` 透過自身 Portal 渲染到 `body`，對話框 DOM 不在 `ScopedCssBaseline` 內，baseline 對對話框沒有效果。
- 【推論】`Dialog` 的 `className="tailwind"` 加在 Modal root，Tailwind 前綴選擇器 `.tailwind .xxx` 對其子孫（Paper、內容）生效。
- 【事實】`styleInject(css_248z)` 在腳本載入時就把整份 Tailwind 產物注入 `<head>`（`dist:19001-19026`）。【事實】注入的 CSS 含未加前綴的全域規則：`*, ::before, ::after { --tw-... }`、`::backdrop { --tw-... }`、`@keyframes pulse`（可於 `dist:19025` 的字串開頭與中段看到）。【推論】這些只設定 CSS 自訂屬性與一個 keyframes 名稱，對主站外觀影響低，但 `@keyframes pulse` 可能與主站同名 keyframes 衝突。
- 【推論】MUI／Emotion 另外會在 `<head>` 動態插入樣式；整份 bundle 約 19,228 行（`wc -l dist/src/line-tv-tools.js`），對只有兩個功能的腳本而言載入成本偏高，這也是改寫為原生 JS 的主要理由之一。

### 3.7 Tampermonkey 選單註冊

- 【事實】`useGmMenu` 以 `useEffect(() => { id = GM_registerMenuCommand(text, fn); return () => GM_unregisterMenuCommand(id) }, [menuText, onTriggerMenu])`（`src/composable/use-menu.ts:9-14`；`dist:18993-19000`）。
- 【事實】呼叫端傳入的是每次 render 都新建的箭頭函式 `() => setShowDialog(true)`（`src/line-tv-tools.tsx:49`）。
- 【推論】因依賴每次 render 都不同，**每次 re-render（開關對話框、修改任一設定、輸入每個字元）都會先反註冊再重新註冊選單**。功能上仍只有一個選單項目，但會頻繁呼叫 GM API，選單順序可能變動。
- 【推論】無 `@noframes`，若 `www.linetv.tw` 有同網域 iframe，iframe 內也會掛載一份 App 並註冊一份選單，Tampermonkey 選單可能出現重複項目，且 iframe 內的對話框只在 iframe 範圍顯示。是否有此類 iframe 需實站確認。

---

## 4. `live-ad-skip` 行為

- 【事實】與 `line-tv-tools` 的 `removeAdElements` 選擇器與演算法完全相同（`src/live-ad-skip.tsx:11-27` 對照 `src/line-tv-tools.tsx:52-68`）。
- 【事實】腳本頂層直接 `setInterval(removeElementsByClass, 1000)`，沒有開關、沒有延遲掛載、沒有 cleanup（`src/live-ad-skip.tsx:30`；`dist/src/live-ad-skip.js:24`）。
- 【推論】因為不用等 3 秒的 React 掛載，載入後第 1 秒就開始移除，比 `line-tv-tools` 早約 3 秒生效。

## 5. 兩支同時安裝的交互作用

- 【事實】兩者 `@match` 相同（`src/line-tv-tools.tsx:6`、`src/live-ad-skip.tsx:6`），`@name` 不同（`src/line-tv-tools.tsx:2`、`src/live-ad-skip.tsx:2`），Tampermonkey 會視為兩支獨立腳本並同時執行。
- 【推論】**開關失效**：在 `line-tv-tools` 關閉「廣告跳過」後，`live-ad-skip` 仍每秒移除同一組元素，使用者會以為開關無效。
- 【推論】兩個 1 秒 interval 重複查詢 DOM，成本極低，但屬冗餘；同時移除同一元素時，後執行者只會看到空集合，不會出錯。
- 【推論】`live-ad-skip` 不使用 GM 儲存，不會與 `line-tv-tools` 的 GM key 衝突（Tampermonkey 的 GM 儲存本來就以腳本為單位隔離）。
- 【建議】原生 JS 單一腳本上線時，應在說明中要求移除 `live-ad-skip`，或沿用其中一支的 `@name`＋`@namespace` 讓 Tampermonkey 視為同一腳本的更新（需調度者決策，見 §9）。

---

## 6. git 歷史與計畫文件落差

| commit | 日期 | 內容 | 證據 |
|---|---|---|---|
| `47f3eba` | 2025-01-07 | 新增 `src/live-ad-skip.tsx`（30 行）與 dist（另含無關的 `dist/src/ww-aidoo.js`） | `git show --stat 47f3eba` |
| `41ff1b9` | 2025-06-15 15:33 | 新增 `src/line-tv-tools.tsx`（362 行）、dist（19,268 行）、`docs/line-tv-enhancement-plan.md`（186 行） | `git show --stat 41ff1b9` |
| `196161e` | 2025-06-15 15:40 | 移除 1080P 解鎖（src −59 行、dist −50 行），只改 `@description`，版本仍 1.0.0 | `git show --stat 196161e`；`git show 196161e -- src/line-tv-tools.tsx` |

- 【事實】`git diff --quiet 196161e HEAD -- src/line-tv-tools.tsx dist/src/line-tv-tools.js src/live-ad-skip.tsx dist/src/live-ad-skip.js` 成功（輸出 `unchanged since 196161e`）；`git diff --stat 47f3eba HEAD -- src/live-ad-skip.tsx dist/src/live-ad-skip.js` 無輸出（自建立後未變更）。
- 【事實】被移除的 1080P 邏輯：每秒移除 `.vjs-overlay.vjs-overlay-top-left.vjs-overlay-quality-cover...` 及同時具 `vjs-overlay-top-left`、`bg-linetv-background` 的 `.vjs-overlay-quality-cover`（`git show 196161e -- src/line-tv-tools.tsx` 刪除行）。【推論】這只移除「付費畫質」遮罩，不會真正提供 1080P 串流，作者 7 分鐘後即移除，研判是驗證後無效或有疑慮。原生重寫不應恢復此功能，除非使用者另行要求。

計畫文件（`docs/line-tv-enhancement-plan.md`）與實作差異：

| 項目 | 計畫 | 實作 | 證據 |
|---|---|---|---|
| 修改對象 | 改寫 `src/live-ad-skip.tsx` | 另建 `src/line-tv-tools.tsx`，舊檔保留未動 | 計畫 `docs/line-tv-enhancement-plan.md:5`、`57`；`git show --stat 41ff1b9` |
| 功能 | 廣告跳過＋1080P 解鎖 | 廣告跳過＋快捷鍵快轉（1080P 已移除） | 計畫 `:8-9`；`src/line-tv-tools.tsx:43-46` |
| 快捷鍵快轉 | 未提及 | 有（`j`／90 秒） | `src/line-tv-tools.tsx:45-46`、`122-141` |
| GM key | `adSkipEnabled`、`qualityUnlockEnabled` | `lineTvAdSkipEnabled` 等 `lineTv` 前綴 | 計畫 `:99`、`103`；`src/line-tv-tools.tsx:43-46` |
| 1080P 預設 | `false` | 41ff1b9 曾為 `true` | 計畫 `:103`；`git show 196161e` 刪除行 |
| 選單文字 | `Line TV 設定` | `Line TV Tools 設定` | 計畫 `:106`；`src/line-tv-tools.tsx:49` |
| 對話框按鈕 | 「關閉按鈕」 | 右上 X ＋「完成」 | 計畫 `:135`；`src/line-tv-tools.tsx:171-180`、`286-292` |
| 檢查清單 | 全部未勾選 | — | 計畫 `:164-173` |

---

## 7. dist 與原始碼一致性核對

### 7.1 Metadata 正規化比對

指令：

```bash
norm(){ sed -n '/==UserScript==/,/==\/UserScript==/p' "$1" | sed -E 's#^//\s*@(\S+)\s+#@\1 #'; }
diff <(norm src/line-tv-tools.tsx) <(norm dist/src/line-tv-tools.js) && echo SAME
diff <(norm src/live-ad-skip.tsx)  <(norm dist/src/live-ad-skip.js)  && echo SAME
```

結果：兩組皆輸出 `SAME`。dist 只差在 key 補空白對齊（`rollup.config.js:76-79`，`padEnd(15)`）。

### 7.2 行為比對（`line-tv-tools`）

| 行為 | src | dist |
|---|---|---|
| GM keys／預設值 | `src/line-tv-tools.tsx:43-46` | `dist/src/line-tv-tools.js:19029-19032` |
| 選單文字 | `:49` | `:19033-19035` |
| 廣告移除選擇器 | `:54-67` | `:19036-19046` |
| 1 秒 interval | `:72-77` | `:19047-19053` |
| `#player_html5_api`、`!paused` | `:82-83` | `:19054-19060` |
| 吐司 3000＋300ms | `:92-119` | `:19061-19072` |
| keydown／先 `preventDefault` | `:122-141` | `:19073-19089`（`preventDefault` 在 `:19081`） |
| 秒數 `Math.max(1, parseInt||1)` | `:255` | `:19190` |
| 快捷鍵小寫、`maxLength:1` | `:241-246` | `:19171-19178` |
| 3 秒掛載輪詢 | `:300-305` | `:19222-19227` |
| `appendComponentToElement` | `src/lib/react-mount-after.tsx:5-26` | `:18968-18981` |
| `useGmValue` | `src/composable/use-value.ts:8-17` | `:18982-18992` |
| `useGmMenu` | `src/composable/use-menu.ts:8-15` | `:18993-19000` |

殘留檢查：`grep -c -i "quality\|1080" src/line-tv-tools.tsx` → `0`；`grep -c "lineTvQualityUnlockEnabled\|removeQualityOverlay\|vjs-overlay-quality-cover" dist/src/line-tv-tools.js` → `0`。

### 7.3 行為比對（`live-ad-skip`）

`dist/src/live-ad-skip.js:13-24` 為 `src/live-ad-skip.tsx:11-30` 經 TS 降級（可選鏈改為 `_a === null || _a === void 0 ? void 0 : ...`）的結果，邏輯相同。

### 7.4 限制

- 【事實】工作樹沒有 `node_modules`，未執行 `yarn build` 重建比對；且 `196161e` 之後 `rollup.config.js`、`package.json`、`bun.lock` 有其他 commit 變動（`git log 196161e..HEAD -- rollup.config.js package.json bun.lock ...` 列出 `8d95b5a`、`c2356d3`、`6c6debb`、`64dba63`），現在重建的 bundle 位元組不一定與現存 dist 相同。上述一致性為**語意層級**比對，不是位元組比對。
- 【事實】composable 與 `react-mount-after.tsx` 最後修改於 `32c639d`／`a76c2bf`（2025-05-30），早於 `196161e`（`git merge-base --is-ancestor a76c2bf 196161e` 成立），故 dist 已包含其最新版本。

---

## 8. 發布狀態

- 【事實】`@namespace https://greasyfork.org/users/429936`（`src/line-tv-tools.tsx:8`、`src/live-ad-skip.tsx:8`）。
- 【事實】2026-12-04 以 crawl4ai 擷取 `https://greasyfork.org/zh-TW/users/429936`，公開腳本共 9 支：`394445-bilibili-video-skip`、`472475-bilibili-buffertime-change`、`472477-bilibili-video-cdn`、`472929-bilibili-setting-video-quality`、`476482-ani-gamer-video`、`483632-iqiyi-video-tools`、`483633-rotate-screen`、`483634-auto-qidian-login`、`483700-ani-gamer-question`。**沒有 LINE TV 相關腳本**。
- 【事實】兩支腳本皆無 `@downloadURL`／`@updateURL`（§2.3）。repo `README.md`、`docs`（計畫文件除外）、`specs`、`scripts`、`tests` 中搜尋 `line.?tv|live-ad-skip`（不分大小寫）沒有其他相關內容。
- 【推論】兩支腳本未在 Greasy Fork 公開發布（亦可能曾發布後刪除或設為不公開，無法由公開頁判斷），使用者應是直接從 repo `dist/` 手動安裝。因此改名或改 namespace 不會影響 Greasy Fork 既有使用者，但會影響手動安裝者的升級路徑（Tampermonkey 以 `@name`＋`@namespace` 辨識同一腳本）。

---

## 9. 已知 bug 與風險清單

| # | 類型 | 說明 | 證據 |
|---|---|---|---|
| 1 | Bug | 快捷鍵先 `preventDefault()` 才檢查影片，無影片或暫停時吞鍵 | `src/line-tv-tools.tsx:133-135`、`83` |
| 2 | Bug | 未排除修飾鍵；`Ctrl+J` 等被攔截 | `src/line-tv-tools.tsx:133` |
| 3 | Bug | 長按連發多次快轉與吐司 | `src/line-tv-tools.tsx:125-137`（無 `event.repeat` 檢查） |
| 4 | Bug | 秒數上限 300 未強制；清空欄位立即變 1 | `src/line-tv-tools.tsx:255`、`261-265` |
| 5 | Bug | 快捷鍵可設為空白或非字母；空字串使功能靜默失效 | `src/line-tv-tools.tsx:241-248` |
| 6 | UX | 全螢幕時吐司與對話框不可見 | `src/line-tv-tools.tsx:110`；`src/lib/react-mount-after.tsx:15` |
| 7 | UX | 暫停時按快捷鍵沒有任何回饋 | `src/line-tv-tools.tsx:83` |
| 8 | 生命週期 | 固定延遲 3 秒才啟動 | `src/line-tv-tools.tsx:300-305` |
| 9 | 生命週期 | 選單每次 re-render 反註冊／重註冊 | `src/composable/use-menu.ts:14`；`src/line-tv-tools.tsx:49` |
| 10 | 狀態 | GM 值不跨分頁同步，最後寫入者勝 | `src/composable/use-value.ts:9-14` |
| 11 | 狀態 | 儲存值無型別驗證，異常值可能讓 App 崩潰 | `src/composable/use-value.ts:9`；`src/line-tv-tools.tsx:133`、`278`、`84` |
| 12 | 交互 | 與 `live-ad-skip` 共存時廣告開關無效 | `src/live-ad-skip.tsx:30` |
| 13 | 相容 | 依賴固定 id `player_html5_api` 與兩個 class，無退路 | `src/line-tv-tools.tsx:54-67`、`82` |
| 14 | 效果未證實 | 移除 IMA DOM 是否真正跳過廣告未驗證 | `src/line-tv-tools.tsx:54-59`（需實站） |
| 15 | 範圍 | 無 `@noframes`、未涵蓋 `linetv.tw` 裸網域 | `src/line-tv-tools.tsx:6`；§2.3 |
| 16 | 版本 | 移除功能未遞增版本；孤兒 GM key `lineTvQualityUnlockEnabled` | `git show 196161e`；§3.1 |
| 17 | 體積 | 19,228 行 bundle、全域 CSS 注入 | `wc -l dist/src/line-tv-tools.js`；`dist:19025-19026` |

---

## 10. 給原生 JS 重寫的建議（【建議】，非現況）

1. **保留相容**：沿用四個 GM key 與預設值（`lineTvAdSkipEnabled=true`、`lineTvVideoSkipEnabled=true`、`lineTvSkipHotkey="j"`、`lineTvSkipSeconds=90`），讓既有使用者設定無痛延續；讀取時做型別與範圍正規化。是否沿用 `@name`「Line TV 增強功能」＋相同 `@namespace` 以讓 Tampermonkey 視為同一腳本升級，並遞增 `@version`（例如 `2.0.0`），需調度者／使用者決定。
2. **快捷鍵**：先確認影片存在且可快轉再 `preventDefault()`；排除 `ctrl/alt/meta`（`shift` 是否排除需決策）、`event.repeat`、`event.isComposing`，並排除 `SELECT` 與 `[role=textbox]`；考慮改用 capture 階段監聽以避免被站方攔截（需實站驗證）。
3. **吐司**：掛載到 `document.fullscreenElement ?? document.body`，同時只保留一個並重設計時器；暫停時也給提示（例如「影片暫停中，未快轉」）。
4. **廣告**：以 `MutationObserver`（必要時輔以低頻 interval）取代純 1 秒輪詢；啟動不再延遲 3 秒；`@run-at document-start` 或 `document-idle` 需實站決定。
5. **設定 UI**：原生 `<dialog>` 或 Shadow DOM 隔離樣式；秒數真正限制 1–300、允許暫時清空、失焦時才儲存；快捷鍵只接受單一可列印字元並以「按下按鍵錄製」方式設定；全部使用者可見文字為台灣繁體中文。
6. **選單**：只在初始化時註冊一次；選擇性 `@grant GM_addValueChangeListener` 做跨分頁同步。
7. **metadata**：補 `@noframes`、`@run-at`、`@icon`、`@downloadURL`／`@updateURL`（若決定發布），並評估是否加 `@match https://linetv.tw/*`。
8. **共存**：在說明中提示移除 `live-ad-skip`；或新腳本偵測到重複行為時不處理（無法跨腳本偵測，僅能靠說明）。
9. 不恢復 1080P 遮罩移除。

## 11. 待決事項

- 實站驗證：`player_ima-ad-container`／`vjs-overlay-pause-ad-pc`／`#player_html5_api` 是否仍存在；移除 IMA 容器後播放器是否正常回到正片；是否有同網域 iframe；全螢幕時的 `fullscreenElement` 是哪個節點。
- 產品決策：新腳本是否沿用舊 `@name`／`@namespace`；是否發布到 Greasy Fork；`Shift+J` 是否應觸發；`live-ad-skip` 的處置。
