# Netflix 增強器舊碼行為與問題分析（T290）

- 日期：2026-12-05
- 分析範圍：唯讀檢視 `src/netflix-enhancer.tsx`、實際 import 的共用 helper（`src/composable/use-menu.ts`、`src/composable/use-value.ts`、`src/lib/react-mount-after.tsx`）、`dist/src/netflix-enhancer.js`、`specs/2025-09-05-netflix-enhancer-spec.md`、`rollup.config.js`、git 歷史，並以 repo 全域 grep 盤點 netflix 引用。
- 未做：沒有在 Netflix 實機執行舊腳本，也沒有重新 build（worktree 沒有 `node_modules`）。凡依賴 Netflix 實際 DOM、播放器內部行為的說法，都標示「未驗證」，交給 T291（`netflix/research/2026-12-05-player-dom-research.md`）確認。
- 引用格式：`檔案:行號`；src／spec／helper 行號以 HEAD `4653af4` 為準。dist 行號同樣以 HEAD 為準（dist 最後一次修改是 commit `02e5e6e`，見 §9）。

## 1. 結論摘要

1. 舊腳本有三個功能：自動點「跳過簡介」、自動點「下一集」、套用預設播放速度。設定存在單一 GM key `netflix-enhancer-settings`（物件），透過 8 個 Tampermonkey 選單項目切換（`src/netflix-enhancer.tsx:18-32`、`:154-166`）。
2. src 與 dist 行為一致：以 Bun 轉譯 src 後，與 dist 的 NetflixEnhancer 區段逐項比對字串常值、`settings.*` 屬性、數值常值與 API／hook 呼叫序列，四項全部相同（§9）。兩者最後都在同一個 commit `02e5e6e` 修改。
3. dist 共 309,643 bytes／8,086 行（gzip 後 59,499 bytes），其中 Netflix 專屬邏輯只有 5,504 bytes（`dist/src/netflix-enhancer.js:7968-8084`，約 1.8%），其餘幾乎都是打包進去的 React 18.2.0 與 ReactDOM（`dist:402`、`dist:7930`）。
4. 最嚴重的缺陷：播放速度用元件層級的單一 `lastSpeedApplied` 判斷「是否已套用」，不是以影片為單位。因此每個頁面生命週期內，同一個速度值只會套用一次；換集或換片後的新影片不會再套用，與規格「自動套用到新載入的影片」不符（§6、缺陷 D1）。在瀏覽頁若有預告片 `<video>`，速度可能先套用到預告片，正片反而不套用（D2，需 T291 驗證）。
5. 「播放速度控制」開關的重設邏輯寫反了：關閉時不會恢復 1x，開啟時才把速度設成 1x（隨後又被改回預設速度）（D3）。
6. 其他問題：沒有點擊去重、MutationObserver 沒有節流且在所有 netflix 子網域、所有頁面都運作、載入後 3 秒才啟動、跨分頁設定互相覆寫、沒有任何吐司提示（§7）。

## 2. Metadata

src 標頭（`src/netflix-enhancer.tsx:1-11`）與 dist 標頭（`dist/src/netflix-enhancer.js:1-11`）的欄位與值相同，dist 只由 `rollup.config.js:73-84` 補齊對齊空白：

| 欄位 | 值 |
| --- | --- |
| `@name` | `Netflix 增強器` |
| `@version` | `1.0.0` |
| `@description` | `Netflix 自動跳過簡介、下一集，以及播放速度控制` |
| `@author` | `Vanisoul` |
| `@match` | `https://*.netflix.com/*` |
| `@grant` | `GM_setValue`、`GM_getValue`、`GM_registerMenuCommand`、`GM_unregisterMenuCommand` |

沒有 `@namespace`、`@license`、`@run-at`（預設 document-end）、`@noframes`、`@downloadURL`/`@updateURL`、`@icon`（`grep -n "@noframes\|@run-at\|@namespace\|@license"` 在 src 中沒有結果；dist 中只有 React 授權註解 `dist:72`、`:437`、`:696`）。由於沒有 `@noframes`，在 netflix.com 網域的 iframe 中也會執行。

## 3. 功能與預設值

| 設定欄位 | 預設 | 型別 | 作用 | 證據 |
| --- | --- | --- | --- | --- |
| `skipIntroEnabled` | `true` | boolean | 開啟時，每次 DOM 變動都點 `button[data-uia="player-skip-intro"]` | `src:19`、`:26`、`:43`、`:72-74` |
| `nextEpisodeEnabled` | `true` | boolean | 開啟時，每次 DOM 變動依序點 `...-seamless-button-draining` 與 `...-seamless-button` | `src:20`、`:27`、`:44-47`、`:76-79` |
| `defaultPlaybackSpeed` | `1` | number | 要套用到 `<video>` 的速度 | `src:21`、`:28`、`:59-69` |
| `speedControlEnabled` | `true` | boolean | 是否套用 `defaultPlaybackSpeed` | `src:22`、`:29`、`:60` |

可選速度固定為 `[0.5, 0.75, 1, 1.25, 1.5]`（`src:32`），與規格（`specs/2025-09-05-netflix-enhancer-spec.md:16`）以及規格中 Netflix 原生速度選單的五個選項（`spec:156`）相同。

## 4. GM key 與資料格式（舊設定遷移相容性）

- 只有一個 key：`netflix-enhancer-settings`（`src:35-38`）。
- 讀取：`useGmValue` 在 `useState` 初始值直接呼叫 `GM_getValue(key, defaultValue)`（`src/composable/use-value.ts:9`）。沒有和預設值合併，也沒有驗證；如果存的是部分物件或型別錯誤，缺少的欄位會是 `undefined`，結果等同功能關閉（`if (settings.xxx)`）。
- 寫入：每次都寫完整物件 `{...settings, 某欄位: 新值}`（`src:107-152`），透過 `GM_setValue(key, input)`（`use-value.ts:11-14`）。正常操作下存的永遠是四個欄位都齊全的物件，例如：

```json
{"skipIntroEnabled":true,"nextEpisodeEnabled":true,"defaultPlaybackSpeed":1.25,"speedControlEnabled":true}
```

- 從未操作過選單的使用者沒有任何儲存值（只有寫入時才 `GM_setValue`）。
- 遷移建議：新腳本沿用同一個 key 與同樣的四個欄位名稱，讀取時用 `{...DEFAULT_SETTINGS, ...stored}` 合併，並驗證 `defaultPlaybackSpeed` 必須在速度清單內、布林欄位必須是 boolean，否則採用預設值。注意：Tampermonkey 的儲存區以腳本為單位，新腳本只有在被 Tampermonkey 判定為同一支腳本（同 `@name` + `@namespace`，舊版沒有 `@namespace`）並覆蓋安裝時才讀得到舊值；若改名或加上不同的 `@namespace`，會被視為新腳本，舊設定不會帶過去（Tampermonkey 判定規則屬外部行為，本報告未實測）。

## 5. 執行流程、選單與生命週期

### 5.1 掛載

1. 腳本載入後以 `setInterval(..., 3000)` 嘗試掛載（`src:171-176`），第一次嘗試在 3 秒後，因此**前 3 秒沒有任何功能**。
2. `appendComponentToElement(NetflixEnhancer, "body")`（`src/lib/react-mount-after.tsx:5-26`）：找到 `body` 後，把空的 DocumentFragment append 到 body（`:22-23`，fragment 被清空，等於沒有作用），再 `createRoot(fragment)` 並用 `createPortal` 把元件渲染到 `body`（`:11-20`、`:24`）。結果是在 body 末端多一個 `<div style="display:none">`（`src:168`）。
3. 頁面上因此同時存在 Netflix 自己的 React 與腳本打包的 React 18.2.0 兩份副本。

### 5.2 選單項目

`useGmMenu`（`src/composable/use-menu.ts:8-14`）在 `useEffect` 中註冊，依賴 `[menuText, onTriggerMenu]`，cleanup 時取消註冊。共 8 項，依序如下：

| # | 文字（實際字串） | 動作 | 證據 |
| --- | --- | --- | --- |
| 1 | `自動跳過簡介: 開`／`自動跳過簡介: 關` | 切換 `skipIntroEnabled` | `src:107-112`、`:154` |
| 2 | `自動下一集: 開`／`關` | 切換 `nextEpisodeEnabled` | `src:114-119`、`:156` |
| 3 | `播放速度控制: 開`／`關` | 切換 `speedControlEnabled`，並有寫反的重設邏輯（D3） | `src:121-134`、`:158` |
| 4-8 | `播放速度: 0.5x`、`0.75x`、`1x (正常)`、`1.25x`、`1.5x`，目前值後面加 ` ✓` | 設定 `defaultPlaybackSpeed`；若速度控制開啟，立即設定目前第一個 `<video>` 的速度 | `src:136-152`、`:160-166` |

生命週期：

- `toggle*`／`setPlaybackSpeed` 依賴 `[settings, updateSettings]`，而 `updateData` 每次 render 都是新函式（`use-value.ts:11`，沒有 `useCallback`）。所以任何一次設定變更造成 re-render 後，8 個選單項目的 callback 都會改變，全部取消註冊再重新註冊。React 會先執行所有 cleanup 再執行新的 effect，所以順序維持不變；但每點一次選單，就會讓 8 個項目全部重建一次。
- 速度選單是在 `forEach` 迴圈裡呼叫 hook（`src:161-166`，已用 biome-ignore 壓掉 lint）。因為陣列長度固定，目前不會出錯，但不符合 hooks 規則。
- 點選選單後沒有任何視覺提示（沒有吐司），只能重新打開選單看文字或 ✓。

## 6. DOM 觀察、點擊流程與播放速度邏輯

### 6.1 觀察與點擊

- `MutationObserver` 監聽 `document.body`，選項為 `{childList: true, subtree: true}`，不含 attributes（`src:89-96`）。掛載時先執行一次 `handleDOMChanges()`（`src:98`）。
- 每個 mutation batch 都會執行 `handleDOMChanges`（`src:71-82`）：
  1. 若 `skipIntroEnabled`：`document.querySelector('button[data-uia="player-skip-intro"]')?.click()`（`src:50-57`、`:72-74`）。
  2. 若 `nextEpisodeEnabled`：依序對 `...-seamless-button-draining`、`...-seamless-button` 各執行一次查找與點擊（`src:76-79`）。
  3. `applyPlaybackSpeed()`。
- 沒有節流、沒有去重：只要按鈕還在 DOM 中，每個 batch 都會再點一次。
- 沒有路由判斷：瀏覽頁、帳號頁，以及 `*.netflix.com` 的其他子網域都會持續觀察。
- 只要設定改變，`handleDOMChanges` 依賴就會改變，effect 會 disconnect 舊 observer、建立新 observer，並立即執行一次（`src:84-105`）。

### 6.2 播放速度套用條件

`applyPlaybackSpeed`（`src:59-69`）只有在以下條件全部成立時才會設定速度：

```
speedControlEnabled
&& (video = document.querySelector("video")) 存在
&& video.playbackRate !== defaultPlaybackSpeed
&& lastSpeedApplied.current !== defaultPlaybackSpeed   // 元件層級，不是以 video 為單位
```

`lastSpeedApplied` 是元件的 `useRef`（`src:41`），整個頁面生命週期只有一份，只有 `applyPlaybackSpeed`、`toggleSpeedControl`、`setPlaybackSpeed` 會寫入（`src:66`、`:131`、`:147`）。

### 6.3 逐步推演

假設 `speedControlEnabled=true`、`defaultPlaybackSpeed=1.5`。

**A. 直接開啟 `/watch/` 連結**

1. t=0～3s：腳本尚未掛載，影片以 1x 播放。
2. t≈3s 掛載：如果 `<video>` 已存在，條件為 1≠1.5 且 null≠1.5，所以設成 1.5，`last=1.5`；如果還不存在，等 `<video>` 插入觸發 mutation 後再套用。結果：第一集套用成功，前約 3 秒仍是 1x。

**B. 換集（自動下一集、手動下一集，或在播放頁內選其他集）**

1. 不論 Netflix 是建立新的 `<video>`，還是沿用同一個元素載入新來源：依 HTML 規格，media element load algorithm 會把 `playbackRate` 重設為 `defaultPlaybackRate`（預設 1），新元素的初始值也是 1。Netflix 實際採用哪一種方式未驗證（T291）。
2. mutation 觸發時，條件為 1≠1.5 成立，但 `last(1.5) !== 1.5` 為 false，所以**不套用**。
3. 結果：從第二集開始都以 1x 播放，直到重新整理頁面，或從選單重新點一次速度。→ 缺陷 D1。

**C. 從瀏覽頁進入播放頁（SPA，不重新整理）**

1. 若瀏覽頁的 billboard 或 hover 預覽使用 `<video>`（未驗證，T291），掛載後第一個 `<video>` 會被設成 1.5，`last=1.5`，預告片也被加速。
2. 進入 `/watch/` 後，正片 `<video>` 為 1x，但 `last===1.5`，所以**不套用**。→ 缺陷 D2。
3. 另外，`querySelector("video")` 只取文件中的第一個 `<video>`；如果播放頁同時有其他 `<video>`，可能設到錯的元素（未驗證）。

**D. 使用者在 Netflix 原生選單手動改成 1x（同一集）**

1. 原生選單改速後，`playbackRate=1`（Netflix 是否只改 `video.playbackRate` 未驗證）。
2. mutation 觸發時，1≠1.5 成立，但 `last===1.5`，所以不覆寫。結果是「意外地」尊重了手動改速。
3. 反向情況：預設 1x、手動改成 1.5x 時，`1.5≠1` 成立，`last` 是 null 或 1。若 `last` 是 null（預設 1 時從未設定過），條件成立，就會**覆寫回 1x**。實際上，預設 1x 且從未套用過時，`last` 會一直保持 null，所以使用者每次手動改速，都可能在下一個 mutation batch 被拉回 1x。這是推演結果；Netflix 原生選單是否另外維護速度狀態、是否會再覆寫，都未驗證。→ 缺陷 D4。
4. 腳本直接改 `video.playbackRate` 時，Netflix 原生速度選單的「目前選取」標示不會同步（規格附的原生選單結構見 `spec:153-157`；同步行為未驗證）。

**E. 從選單改速度（速度控制開啟）**

- `setPlaybackSpeed` 會寫入設定、設定第一個 `<video>` 的速度，並更新 `last`（`src:136-152`）。之後換集時仍受 B 的限制。

**F. 切換「播放速度控制」**（`src:121-134`）

- 目前為開，點選後要關閉：`if (!settings.speedControlEnabled)` 讀到的是舊值 `true`，所以不進入 if，**影片維持 1.5x**，不會恢復 1x。
- 目前為關，點選後要開啟：舊值 `false`，所以進入 if，把速度設成 1x、`last=1`。re-render 後 effect 立即執行 `handleDOMChanges`，條件為 1≠1.5 且 1≠1.5，又設回 1.5。結果正確，但中間多了一次無意義的 1x。→ 缺陷 D3。

## 7. 缺陷與風險

嚴重度：高＝核心功能失效；中＝常見情境下行為錯誤或明顯副作用；低＝效能、維護性或少見情境。

| ID | 嚴重度 | 問題 | 證據 | 重現推演 |
| --- | --- | --- | --- | --- |
| D1 | 高 | 速度只在每個頁面生命週期套用一次，換集後的新影片不會套用 | `src:41`、`:59-69` | §6.3 B |
| D2 | 高（待驗證） | 瀏覽頁預告片 `<video>` 可能搶先吃掉「已套用」狀態，正片因此不套用；也會把預告片加速 | `src:48`、`:62`、`:64` | §6.3 C；需 T291 確認瀏覽頁是否有 `<video>` |
| D3 | 中 | 「播放速度控制」切換的重設邏輯寫反：關閉時不恢復 1x，開啟時多設一次 1x | `src:121-134` | §6.3 F |
| D4 | 中（待驗證） | 預設 1x 時 `last` 一直是 null，使用者手動加速後可能被拉回 1x | `src:63-67` | §6.3 D-3 |
| D5 | 中 | 沒有點擊去重；按鈕存在期間，每個 mutation batch 都會重複點擊。在下一集按鈕上可能造成重複觸發（是否會跳兩集未驗證） | `src:50-57`、`:71-82` | 下一集按鈕出現後，播放器控制列持續產生 childList mutation |
| D6 | 中 | 「自動下一集」也會點 `next-episode-seamless-button`。依 spec 歷史，這個按鈕和「觀看演職員表」同時出現（`git show 02e5e6e -- specs/` 舊版範例），開啟後片尾一出現就會跳走，使用者無法選擇觀看片尾；這可能是設計意圖，但沒有寫進規格 | `src:44-47`、`:78` | 片尾出現 seamless 按鈕時立即點擊 |
| D7 | 低 | 載入後 3 秒才掛載，影片開頭的跳過簡介或速度設定會延遲 | `src:171-176` | §6.3 A |
| D8 | 低 | 跨分頁設定互相覆寫：各分頁保有自己的 `settings` state，在 B 分頁操作時會用舊物件覆蓋 A 分頁剛寫入的值；也沒有 `GM_addValueChangeListener` 同步 | `use-value.ts:9-14`、`src:107-152` | A 分頁關掉跳過簡介後，在 B 分頁改速度，跳過簡介又被寫回開 |
| D9 | 低 | Observer 沒有節流，也沒有路由與網域限制；所有 `*.netflix.com` 頁面與 iframe 都持續觀察，並對每個 batch 做 4 次 `querySelector` | `src:6`、`:89-96`；無 `@noframes` | — |
| D10 | 低 | 讀取設定時沒有合併預設值或驗證，損壞的值會讓功能靜默失效 | `use-value.ts:9` | 儲存值缺少欄位時，對應欄位為 `undefined` |
| D11 | 低 | 每次設定變更都會重新註冊全部 8 個選單項目；hook 在迴圈中呼叫 | `use-value.ts:11`、`use-menu.ts:9-14`、`src:161-166` | §5.2 |
| D12 | 低 | 為一個 hidden div 打包整套 React／ReactDOM（約 98% 的 dist 體積），每次載入都要解析約 300KB | `dist:402`、`:7930`；§1-3 | — |
| D13 | 低 | 腳本直接改 `video.playbackRate`，Netflix 原生速度 UI 的標示不同步；Netflix 是否會在 seek 或 buffer 後把速度改回去也未驗證 | `src:65`、`:130`、`:146` | 需 T291 驗證 |
| D14 | 低 | 沒有任何使用者回饋（吐司），不符合本次共同原則 | 全檔沒有 toast 或 notification 相關程式碼 | — |
| D15 | 低 | 「跳過前情提要」等其他 skip 按鈕沒有處理（只比對 `player-skip-intro`）；Netflix 實際的 data-uia 值未驗證 | `src:43` | 需 T291 驗證 |

## 8. 規格與實作落差

| 規格 | 實作 | 證據 |
| --- | --- | --- |
| 播放速度會「自動套用到新載入的影片」 | 每個頁面只套用一次（D1） | `spec:18` vs `src:59-69` |
| 拆成 `useAutoSkipIntro`、`useAutoNextEpisode`、`usePlaybackSpeed` 三個模組 | 寫在單一元件內 | `spec:36-45` vs `src:34-169` |
| 「整合 Netflix video player API」 | 直接改 HTMLVideoElement `playbackRate`，沒有使用 Netflix 播放器 API，也沒有操作原生速度選單（`spec:144-157` 的結構沒有被使用） | `spec:63` vs `src:62-66` |
| 選單：「1x 正常速度」 | 文字為 `1x (正常)`，目前值加上 ` ✓` | `spec:98` vs `src:163-165` |
| 「播放速度控制 開/關」沒有定義關閉後的行為 | 關閉後停止套用，但不恢復速度（D3） | `spec:93`、`src:121-134` |
| 實作檢核清單 | 全部未勾選 | `spec:110-118` |
| 後續擴展：更多速度、快捷鍵、跳過片尾、其他平台 | 都未實作（符合「後續」定位） | `spec:120-125` |
| 下一集按鈕範例 | 02e5e6e 把規格範例改成 `-draining` 版本，實作同時保留兩個 selector | `spec:135-142`、`src:44-47` |

另外，規格範例的按鈕文字是簡體（「跳过简介」，`spec:132`），代表當時 Netflix UI 語系是簡體；selector 依賴 `data-uia`，不依賴文字，因此不受語系影響。

## 9. src／dist 一致性與歷史

### 9.1 實際比對

方法：用 `Bun.Transpiler`（loader `tsx`、`jsx: react`）去除 src 型別並轉成 JS，取 `DEFAULT_SETTINGS` 之後的內容；dist 取 `dist/src/netflix-enhancer.js:7968-8084`。比對四類有序序列（腳本 `/tmp/nf-cmp2.mjs`，以 `bun /tmp/nf-cmp2.mjs` 執行）：

```
string literals: src=21 dist=21 IDENTICAL
settings.* props: src=20 dist=20 IDENTICAL
numeric literals: src=10 dist=10 IDENTICAL
API/hook calls: src=32 dist=32 IDENTICAL
```

差異只有 Babel 轉譯造成的形式差異：`var`、`.concat()`、`_objectSpread2`（`dist:25`）、`3e3`。共用 helper 也逐段人工比對過，和 src 相同：`useGmMenu`（`dist:410-417` ↔ `use-menu.ts:8-14`）、`useGmValue`（`dist:418-428` ↔ `use-value.ts:8-17`）、`appendComponentToElement`（`dist:7954-7967` ↔ `react-mount-after.tsx:5-26`）。

`git log -1 -- src/netflix-enhancer.tsx` 與 `git log -1 -- dist/src/netflix-enhancer.js` 都是 `02e5e6ea86cceefc443bb05e0e16c9c74802b6a8`。

### 9.2 體積

| 項目 | 值 | 指令 |
| --- | --- | --- |
| 總大小 | 309,643 bytes、8,086 行 | `ls -la`、`node` 計算 |
| gzip | 59,499 bytes | `gzip -c ... \| wc -c` |
| Netflix 專屬邏輯（`dist:7968-8084`） | 5,504 bytes | `node` 依行範圍計算 |
| 共用 helper（`dist:410-424` + `7954-7967`） | 1,215 bytes | 同上 |
| React／ReactDOM | `requireReact_production_min`（`dist:80`）、`requireReactDom_production_min`（`dist:704`），版本 18.2.0 | grep |

### 9.3 Git 歷史（全部在 2025-09-06）

| commit | 時間 | 內容 |
| --- | --- | --- |
| `9d55ecb` | 00:15:31 | v1：新增 src、dist、spec（以及 CLAUDE.md、yarn.lock） |
| `566f26e` | 00:15:40 | v2：新增每 2 秒輪詢下一集按鈕與 `console.log` 除錯訊息（「因為它出現時機較晚」） |
| `c266b07` | 00:27:01 | Revert v2 |
| `02e5e6e` | 00:32:20 | 下一集改成同時比對 `-draining` 與原 selector；spec 範例同步更新 |

推論：作者當時遇到下一集按鈕偵測不到的問題，先嘗試用輪詢解決後回退，最後的修正方式是補上 `-draining` 這個 data-uia 值（`git show 566f26e`、`git show 02e5e6e`）。

## 10. 原生 JS 重寫建議

### 10.1 保留（維持舊行為與相容）

- GM key `netflix-enhancer-settings`，以及四個欄位名稱與預設值（§3、§4）。
- 三個功能開關和五段速度選項 `[0.5, 0.75, 1, 1.25, 1.5]`；選單項目數量、順序與文字風格（`開/關`、` ✓`）。
- 跳過簡介 selector `button[data-uia="player-skip-intro"]`；下一集兩個 selector（`-draining` 與原 seamless 版）。實際 DOM 由 T291 重新確認。
- `@author Vanisoul`、`@name`、`@description`；`@match` 是否沿用見 10.3。

### 10.2 修正（屬於既有功能的缺陷修補，不擴充範圍）

1. D1／D2：改成以影片為單位套用速度，例如 `WeakSet`／`WeakMap` 記錄已處理的 `<video>`，並監聽 `loadedmetadata`／`play` 處理同一元素載入新來源的情況；只處理播放頁的播放器影片，不處理瀏覽頁預告片（判斷方式依 T291 的 DOM 研究結果決定）。
2. D3：關閉速度控制時恢復 1x（或恢復到關閉前的狀態，見 10.3），開啟時直接套用預設值。
3. D4：同一支影片在套用預設值之後，若使用者手動改速，就不再覆寫（以 `ratechange` 判斷是否由腳本觸發）。
4. D5：點擊去重，例如對同一個按鈕元素只點一次（`WeakSet`）。
5. D7：在 document-end 立即啟動，不等 3 秒。
6. D9／D11：observer 以 rAF 或 microtask 合併處理；選單只在設定變更時重建。
7. D10：讀取時合併預設值並驗證。
8. D14：選單操作與自動動作都要有吐司提示（共同原則：提示用吐司）。是否每次自動跳過都提示，或只提示一次，需要決定（10.3）。
9. D12：原生 JS 單檔，不打包 React。

### 10.3 需要使用者決定（可選擴充或行為選擇）

| 項目 | 選項 |
| --- | --- |
| 關閉速度控制時的行為 | 恢復 1x／恢復到 Netflix 原本的速度／維持不動 |
| 手動改速後換集 | 換集後回到預設值（建議，符合規格）／沿用手動速度 |
| 自動下一集是否跳過片尾（D6） | 維持舊行為（seamless 與 draining 都點）／只點 draining 倒數按鈕 |
| 自動動作的吐司 | 每次都提示／只在選單變更時提示／可設定 |
| 跨分頁同步（D8） | 加 `GM_addValueChangeListener`（需新增 grant）／不處理 |
| 跳過前情提要等其他 skip 按鈕（D15） | 規格外，需同意才加 |
| 更多速度、快捷鍵、跳過片尾（`spec:120-125`） | 規格列為後續擴展；若加入快捷鍵，必須排除輸入框、contenteditable、IME 輸入與修飾鍵 |
| 同步 Netflix 原生速度 UI（D13） | 改用原生選單或播放器 API（需 T291 研究）／維持直接改 `playbackRate` |
| `@match` 縮小為 `https://www.netflix.com/*`、加上 `@noframes`、`@run-at` | 建議採用；需確認沒有地區網域需求 |
| `@namespace`、`@license`、更新 URL、`@version` 遞增方式 | 影響 Tampermonkey 是否視為同一支腳本（§4 遷移） |
| 新檔案位置與命名（例如 `netflix/netflix-enhancer.user.js`） | 由調度者或使用者決定 |

## 11. 移除舊程式的範圍盤點（只列出，不修改）

指令：`grep -rn -i "netflix" --exclude-dir=node_modules --exclude-dir=.git .`，以及對三個 helper 的反向引用 grep。

**Netflix 增強器專屬，可隨改寫移除：**

| 檔案 | 說明 |
| --- | --- |
| `src/netflix-enhancer.tsx` | 舊 TS 原始碼。`rollup.config.js:20-35` 會自動收錄 src 中沒有 export 的 `.ts`/`.tsx`；刪除檔案後就會從 `yarn build` 消失，不需要改 rollup 設定 |
| `dist/src/netflix-enhancer.js` | 舊打包產物 |
| `specs/2025-09-05-netflix-enhancer-spec.md` | 舊規格；要刪除或保留作為歷史，需使用者決定 |

**不可移除，屬於共用或其他腳本：**

| 檔案 | 原因 |
| --- | --- |
| `src/composable/use-menu.ts`、`src/composable/use-value.ts` | 另有 10 支腳本引用（bilibili-*、line-tv-tools、dexscreener、iqiyi-tools、youtube-video-skip、ani-gamer-tools、youku-buffer-time-change） |
| `src/lib/react-mount-after.tsx` | 另有 11 支腳本引用（上述 10 支加上 ani-gamer-question） |
| `package.json` 的 react／react-dom 相依 | 其他腳本仍在使用 |
| `src/anihk-streaming/config.js:18`、`dist/anihk-streaming-enhancer.user.js:40`、`tests/anihk-streaming/core.test.mjs:61` | ANIHK 腳本的串流平台清單與測試，和 Netflix 增強器無關，不在範圍內 |

`README.md`、`CLAUDE.md`、`docs/`、`rollup.config.js`、`scripts/` 都沒有 netflix 引用（grep 無結果）。

## 12. 待 T291 驗證的事項

1. 播放頁換集時，`<video>` 是新元素還是沿用同一個元素；換集後 `playbackRate` 是否回到 1（影響 D1 的修正方式）。
2. 瀏覽頁、預覽、billboard 是否有 `<video>`，以及如何辨識播放頁的正片 `<video>`（影響 D2）。
3. Netflix 原生速度選單是否只改 `video.playbackRate`；腳本直接改速後，Netflix 是否會覆寫（D4、D13）。
4. `player-skip-intro`、`next-episode-seamless-button(-draining)` 的 data-uia 是否仍然有效；是否還有 skip recap 等其他按鈕（D15）。
5. 重複點擊下一集按鈕是否會跳兩集（D5）。
