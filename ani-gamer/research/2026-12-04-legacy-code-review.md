# 動畫瘋舊 TS 腳本：行為與問題審查（T266）

- 審查日期：2026-12-04
- 審查範圍：只讀。基準為 `feat/ani-gamer-native` 的 HEAD `4653af49eea3ae26c8c6f17394f3f175fb606ff7`
- 審查對象：`src/ani-gamer-tools.tsx`（1.1.3）、`src/composable/use-menu.ts`、`src/composable/use-value.ts`、`src/lib/react-mount-after.tsx`、`src/lib/ani-gamer-player.ts`、`src/types/window.d.ts`、`dist/src/ani-gamer-tools.js`（只用來核對發布內容）
- 歷史版本：`53e5550`（1.0.0）、`3904397`（1.0.1，Vue ref 版）、`16257e1`（1.0.2）、`66e1cb3`（player lib）、`88aafa7`（1.1.0，改寫為 React）、`5b53911`（1.1.1）、`8cf14bf`（1.1.2）、`055ae65`（1.1.3）
- 引用格式：沒有標 commit 的 `L行號` 都是指 HEAD 的 `src/ani-gamer-tools.tsx`；`commit:檔案:L行號` 則是指該版本的檔案

> 本文件只依程式碼與 git 歷史判讀。凡是依賴動畫瘋即時 DOM 或播放器行為的結論（例如 `#nextEpisode` 何時可見、廣告是否共用同一個 `<video>`、換集是否整頁重新載入），都標成「需站上驗證」，應以另一份站上研究的結果為準。

---

## 1. 結論摘要

1. **全螢幕切換鍵自 1.1.0 起完全失效（回歸）**：選單可以設定、值也會存起來，卻沒有任何 keydown 處理程式使用它（L76-89；`fullScanKey` 只在 L79 的 prompt 預設值中被讀取）。1.0.x 透過 `.vjs-fullscreen-control` 觸發（`3904397:src/ani-gamer-tools.ts:L185-187`）。發布檔 `dist` 同樣沒有實作（`dist/src/ani-gamer-tools.js:L8013-8024`、`L8158-8171`）。
2. **跳過鍵會在輸入框中誤觸，也不檢查修飾鍵**：在彈幕或留言輸入框打「j」就會讓影片前跳 90 秒；按 Ctrl/Meta+J 也會跳過（L280-284）。1.1.0 拿掉了 `toLocaleLowerCase()`，因此 Caps Lock 或 Shift 也會讓這個鍵失效（回歸）。
3. **自動下一集（1.1.3）改成「只要按鈕可見就點」，不再判斷影片是否結束**：結束判斷被註解掉（L161-173），每秒都在輪詢；找不到按鈕時每秒寫一行 `console.log`。如果 `#nextEpisode` 在播放途中就可見，會直接跳到下一集（需站上驗證，影響高）。
4. **播放速度只在第一次找到 video 時設定一次**：1.0.x 每次 `play` 都重新套用（`3904397:L169-171`），1.1.0 起改成只在掛載時或修改設定時套用（L189-193）。站方重設 `playbackRate`、廣告結束後切到正片、或 video 元素被替換時，速度設定都會遺失（回歸，需站上驗證）。
5. **自動同意（1.1.2 起）會在所有頁面每秒無限輪詢**，而且只檢查 inline `style.display`（L199-215），隱藏中的按鈕可能每秒被點一次。
6. **隱藏觀看紀錄**：每 10ms 輪詢一次、持續 3 秒（L256-264），3 秒後才載入的列表不會被處理；`href.split("=")[1].trim()` 在 href 沒有 `=` 時會丟出 TypeError（L247）。
7. **選單會隨每次 React 重繪重新註冊**：`useGmMenu` 的依賴包含每次 render 都重新建立的 inline callback（`use-menu.ts:L9-14`），所以每次 render 都會把 7 個選單全部 unregister 再 register。
8. 只為了 7 個 effect 就打包 React 與 ReactDOM，產生約 8,100 行的 bundle，卻沒有任何 UI（L293 只回傳 `<div />`）。1.1.0 的 updateHistory 寫「第三方元件使用 MUI」，但程式完全沒有使用 MUI。`src/lib/ani-gamer-player.ts` 從未被任何檔案匯入，屬於死碼。
9. `@grant`：原始碼標頭只宣告 `unsafeWindow`，但 build 時會從 composable 合併 `GM_registerMenuCommand`、`GM_unregisterMenuCommand`、`GM_setValue`、`GM_getValue`（`dist/src/ani-gamer-tools.js:L16-19`），所以發布檔沒有缺漏。不過改寫成原生 JS 時，必須自行列出這些 grant。缺少 `@noframes` 與 `@run-at`。

---

## 2. 逐功能對照：說明文字、目前程式與歷史版本

### 2.1 跳過鍵／跳過長度

| 面向 | 內容 |
|---|---|
| 說明文字 | `@description`：「J 鍵跳過 90S」（L4）；1.0.1：「增加各種快捷鍵功能 & 新增時間設定選項」（L10） |
| 目前行為 | 預設 `j`、90 秒，存在 GM 值 `gamerSkipKey`、`gamerOPTime`（L26-54）。`document` keydown 用 `e.key === gamerSkipKey` 做嚴格比對，命中後執行 `currentTime += gamerOPTime`（L272-291）。沒有檢查焦點、修飾鍵、`e.repeat` 與邊界，也沒有呼叫 `preventDefault` |
| 1.0.0 `53e5550` | 常數 `j`／90。`event.key.toLocaleLowerCase() === gamerSkipKey`（`53e5550:L75-78`） |
| 1.0.1–1.0.2 | 改成 GM 值與選單，仍使用 `toLocaleLowerCase()`，並多檢查 `gamerOPTime.value` 是否為 truthy（`3904397:L181-184`；`16257e1` 把監聽移到檔案前段，邏輯相同） |
| 1.1.0 起 | 改成 `e.key === gamerSkipKey`，**移除轉小寫**（`88aafa7:src/ani-gamer-tools.tsx:L284-288`），也移除 `gamerOPTime` 是否為 truthy 的檢查 |

問題：
- 大小寫回歸：開啟 Caps Lock，或使用者在選單設定成大寫 `J` 時，行為會跟著改變。舊版的另一個問題是：若設定成 `J`，轉小寫後的比對永遠不會命中。
- 輸入焦點：`input`、`textarea`、`contenteditable`（彈幕、留言、搜尋）中的按鍵也會觸發跳過。
- 修飾鍵：沒有檢查 `ctrlKey`、`metaKey`、`altKey`。Ctrl+J（瀏覽器下載頁）之類的組合鍵也會讓影片跳過。
- 長按：沒有檢查 `e.repeat`，長按時會連續多次跳 90 秒。
- 越界：`currentTime` 加上跳過長度後超過 `duration`，瀏覽器會把時間夾到片尾並觸發 `ended`。設定負數時會倒退；設定 0 時沒有作用。
- 數值驗證：`Number.parseInt` 接受 `"90abc"`、負數與 0；alert 顯示的是原始字串而不是解析後的值（L47-52）。
- 單字元驗證只看 `key.length`（UTF-16 長度），無法設定 `ArrowRight` 這類特殊鍵；空白字元可以被設定。
- 只綁定 `document` 的 bubbling 階段，播放器或站方若在其中 `stopPropagation`，事件就收不到（需站上驗證）。

### 2.2 播放速度

| 面向 | 內容 |
|---|---|
| 說明文字 | 「自動設定影片速度」（L4） |
| 目前行為 | 選項池為 `[0.5…2]`，預設 1.5（L56-74）。只在 `aniVideo` 第一次取得時或設定改變時，用 effect 設定一次 `playbackRate`（L189-193） |
| 1.0.0 | 在每次 `play` 事件時 `initVideo` → 設定 `playbackRate`（`53e5550:L63-65`、`L23-25`） |
| 1.0.1–1.0.2 | 同樣在每次 `play` 時套用，選單修改後也會立即呼叫 `setVideoRate()`（`3904397:L58-60`、`L115-119`、`L169-171`） |
| 1.1.0 起 | 拿掉 `play` 監聽，只在 effect 中設定一次（`88aafa7:L193-198`） |

問題：
- 回歸：站方或 video.js 在換 source（例如廣告切到正片）、`loadstart`、使用者操作播放器內建速度選單之後，可能把速度重設成 1，而腳本不會再套用（需站上驗證）。
- 廣告加速：如果找到 `ani_video_html5_api` 時正在播廣告，而且廣告共用同一個元素，廣告就會被加速。舊版因為在每次 `play` 都套用，被加速的可能性更高（需站上驗證；也可能觸發站方的廣告觀看檢查）。
- 從 GM 讀出的值沒有驗證；如果儲存值被手動改成非法值，賦值時會丟出例外。

### 2.3 全螢幕鍵

| 面向 | 內容 |
|---|---|
| 說明文字 | 1.0.1「增加各種快捷鍵功能」（L10）；`@description` 沒有提到 |
| 目前行為 | **只有選單與儲存值，沒有任何處理程式**（L76-89）。`fullScanKey` 只被 prompt 讀取 |
| 1.0.0–1.0.2 | keydown 轉小寫後若等於 `fullScanKey`，執行 `unsafeWindow.$(".vjs-fullscreen-control").trigger("click")`（`53e5550:L79-81`、`3904397:L185-187`） |
| 1.1.0 起 | 改寫成 React 時遺漏（`88aafa7` 的 keydown effect 只處理跳過鍵，L276-295） |

問題：屬於**回歸**（可能性：高，影響：中），使用者在選單看得到這個設定，但設定後沒有效果。舊版用 jQuery 的 `trigger("click")`，只會觸發 jQuery 綁定的 handler，不一定能觸發原生 listener；而且由腳本合成的事件不一定算是使用者手勢，可能無法進入全螢幕（需站上驗證）。另外，舊版也沒有排除輸入框，在輸入框中打 `f` 會切換全螢幕。

### 2.4 自動下一集

| 面向 | 內容 |
|---|---|
| 說明文字 | 1.1.2：「切換下一集功能採用點擊影片結束時的下一集按鈕」；1.1.3：「下一集 改用每秒觸發」（L14-15） |
| 目前行為 | 預設開啟（L91）。取得 video 之後，每秒執行 `checkAndClickNext`：只要 `#nextEpisode` 存在且 `offsetParent !== null` 就點擊；否則 `console.log("未找到下一集按鈕")`（L145-186）。`duration`、`currentTime` 只被讀取，結束判斷已被註解掉（L161-165、L173） |
| 1.0.0–1.0.2 | 監聽 `ended`，從 `.season ul li a` 建立 sn 列表，找出目前 sn 的下一集後用 `location.href = '?sn=…'` 跳轉（`53e5550:L28-52`、`L66-70`；`3904397:L126-149`、`L172-176`） |
| 1.1.0–1.1.1 | 同上，但最後一集時改成 `alert('已經是最後一集')`（`88aafa7:L144-191`） |
| 1.1.2 | 監聽 `ended` 後點擊 `#nextEpisode`（`8cf14bf`） |
| 1.1.3 | 拿掉 `ended`，改成每秒輪詢（`055ae65`） |

問題：
- 語意偏移：updateHistory 寫的是「影片結束時」，實作卻是「按鈕可見就點」。若站方在播放途中、廣告期間或暫停時就讓 `#nextEpisode` 可見，影片會在 1 秒內被切到下一集（可能性：需站上驗證，影響：高）。
- 主控台刷屏：沒有按鈕時，整段播放期間每秒都會輸出一行 log（可能性：高，影響：低）。
- 點擊後沒有停止輪詢，在跳轉完成前可能重複點擊多次。
- 最後一集的提示（1.1.0）已經消失。
- 舊版用 `location.search.split('=')[1]` 解析 sn，網址有多個參數時會誤判；`.season` 列表在跨季或沒有列表時也會失效（已被取代，僅供記錄）。
- 站方可能也有自己的自動播放下一集功能，兩者重疊時是否會跳兩集，需站上驗證。

### 2.5 隱藏觀看紀錄

| 面向 | 內容 |
|---|---|
| 說明文字 | 1.0.2：「增加隱藏歷史觀看紀錄功能，但是畫面會先出現再隱藏，只是方便隱藏試看影片」；`@description` 寫「隱藏觀看歷史」 |
| 目前行為 | 用 `unsafeWindow.$` 選取 `.user-watch-list .click-area`，從 `href` 的 `split("=")[1]` 取出 sn；命中時對 `closest(".user-watch-list")` 呼叫 `.hide()`；清單為空時對全部呼叫 `.show()`。每 10ms 執行一次，3 秒後停止；設定改變時重跑（L222-269）。選單用逗號分隔輸入（L99-117） |
| 1.0.2 `16257e1` | 邏輯相同，但只在腳本載入時執行一次 10ms／3s 的輪詢，選單修改後立即呼叫一次 |
| 1.1.0 起 | 改成 effect，依賴 `hideHistoryIds` |

問題：
- 效能：3 秒內約有 300 次 jQuery 全頁查詢（可能性：高，影響：低到中）。
- 可靠性：3 秒後才載入、懶載入或重繪的列表不會被隱藏，會出現說明中提到的「先出現再隱藏」，甚至完全沒被隱藏（可能性：中，影響：中）。
- 例外：`href` 沒有 `=` 時 `split("=")[1]` 是 `undefined`，接著 `.trim()` 會丟出 TypeError（optional chaining 只保護到 `href`），`.each` 會中止，而且每 10ms 重複丟錯。`unsafeWindow.$` 還沒載入時也會丟錯（L234）。
- 解析：sn 取的是第一個 `=` 後面的內容，若第一個參數不是 sn 就會誤判。輸入值沒有過濾 `NaN` 與重複項目，`"abc"` 會被存成 `NaN`。
- 清單清空時的 `.show()` 會一併顯示站方原本就隱藏的項目（可能性：低）。
- 只在 `@match` 的整個網域執行，觀看紀錄列表實際出現在哪些頁面，需站上驗證。

### 2.6 自動同意播放（年齡或警告確認）

| 面向 | 內容 |
|---|---|
| 說明文字 | `@description` 寫「自動撥放」；1.0.1「自動撥放啟用提示」；1.1.1「修正自動同意問題」；1.1.2「自動同意功能只要出現就點擊取消只執行一次」 |
| 目前行為 | 預設**關閉**（L119）。開啟後立即執行一次，再每秒檢查 `#adult`；只要該元素存在且 inline `style.display !== "none"` 就呼叫 `.click()`，**永不停止**（L195-220） |
| 1.0.0 | 用 `$._data(#adult,"events").click[0].handler()` 直接呼叫 jQuery handler，而且無條件執行（`53e5550:L59-62`） |
| 1.0.1–1.0.2 | 改成由設定控制；啟用時跳出兩個 alert，提示到網站設定允許聲音（`3904397:L97-106`） |
| 1.1.0 | 每秒一次、5 秒後停止；`$._data(...).click` 在沒有綁定事件時會因 `undefined.click` 丟錯（`88aafa7:L200-224`） |
| 1.1.1 | 改成點擊 DOM 按鈕，成功一次就停止，最長 10 秒；移除聲音提示 alert（`5b53911`） |
| 1.1.2 | 取消只執行一次與 10 秒上限，改成持續每秒檢查（`8cf14bf`） |

問題：
- `@description` 的「自動撥放」容易讓人以為預設開啟，實際預設為關閉；1.0.1 的「啟用提示」在 1.1.1 被刪除，但 updateHistory 仍保留這段說明。
- 只檢查 inline style：按鈕若被父層、class 或 `visibility` 隱藏，仍會每秒被點擊。若站方的 handler 不是冪等的（例如重新請求或重新開始播放），可能造成重複觸發（可能性：中，影響：需站上驗證）。
- 每個 `ani.gamer.com.tw` 分頁都會無限期每秒輪詢，非播放頁也不例外。
- 腳本點擊不算真正的使用者手勢，瀏覽器的有聲自動播放政策仍可能阻擋播放（1.0.1 的提示就是在處理這個問題）。
- 只處理 `#adult`，其他同意或提示視窗（例如試看、登入提示）都不在範圍內。

### 2.7 選單設定

| 面向 | 內容 |
|---|---|
| 目前行為 | 共 7 個 `GM_registerMenuCommand`：跳過鍵、跳過長度、速度、全螢幕鍵、自動下一集、隱藏觀看紀錄、自動同意（L28-125），都用 prompt、confirm 或 alert 互動 |
| 1.0.1–1.0.2 | Vue `ref` 版的 `useGmMenu` 只註冊一次，callback 由 ref 轉發（`3904397:src/composable/use-menu.ts`） |
| 1.1.0 起 | React `useGmMenu`，依賴 `[menuText, onTriggerMenu]`（`use-menu.ts:L8-15`） |

問題：
- 每次 render 都會產生新的 inline callback，因此 7 個選單會全部 unregister 再 register。會觸發 render 的時機包括：取得 video（`setAniVidoe`）以及每次 `updateData`。React 會先執行全部 cleanup 再執行全部 setup，所以順序通常不變；但在不同腳本管理器中，可能出現閃爍或 id 變動（可能性：高，影響：低）。
- 兩個布林設定使用 `confirm`，按「取消」就等於停用，沒有「不變更」的選項（UX 問題）。
- `useGmValue` 每次 render 都會同步呼叫 `GM_getValue`，因為 `useState` 初始值沒有使用 lazy initializer（`use-value.ts:L9`）（影響：低）。
- 沒有使用 `GM_addValueChangeListener`，在一個分頁修改設定後，其他分頁要重新整理才會生效。
- 讀取時沒有驗證型別或範圍。

---

## 3. 生命週期、掛載與基礎設施

| # | 問題 | 位置 | 可能性 | 影響 |
|---|---|---|---|---|
| L1 | video 只取得一次（每 1 秒輪詢，找到後停止）。若 video.js 銷毀並重建 `#ani_video_html5_api`，或同頁換集（SPA）時換了元素，速度、跳過、下一集都會操作到已脫離 DOM 的舊元素 | L130-142 | 中（需站上驗證換集是否整頁重新載入） | 高 |
| L2 | 非播放頁找不到 video，1 秒輪詢永遠不會停止 | L131-138 | 高 | 低 |
| L3 | 沒有 `@noframes`：同網域 iframe 也會執行一份 App，造成重複的選單、輪詢與 keydown 監聽 | 標頭 L1-16 | 中（需站上驗證是否有同網域 iframe） | 中 |
| L4 | 沒有 `@run-at`（預設 document-idle）。掛載時每 500ms 檢查一次 `body`；在 idle 時 body 必定存在，這個輪詢多餘 | L296-301 | — | 低 |
| L5 | `appendComponentToElement` 對 DocumentFragment 呼叫 `createRoot`，再用 portal 在 body 放一個空的 `<div>`；fragment 插入後本身不在 DOM 中，React root 掛在脫離 DOM 的 fragment 上（目前可以運作，但寫法特殊） | `react-mount-after.tsx:L5-26` | 低 | 低 |
| L6 | 沒有 UI 卻打包 React 18 與 ReactDOM，產生約 8,100 行的 bundle，增加載入與解析成本 | `dist/src/ani-gamer-tools.js` | 高 | 低到中 |
| L7 | 1.1.0 的 updateHistory 寫「第三方元件使用 MUI」，原始碼與 dist 都沒有 MUI | L12；`dist` 中沒有 MUI 程式 | — | 文件不實 |
| L8 | `setTimeout` 3 秒的計時器沒有在 cleanup 中清除（只清除 interval）。效果無害，但依賴快速變動時可能殘留計時器 | L262-264 | 低 | 低 |
| L9 | `setAniVidoe` 拼字錯誤；`duration` 與 `currentTime` 是讀了卻沒有使用的變數 | L128、L161-162 | — | 可讀性 |

### 未使用或相關檔案

- `src/lib/ani-gamer-player.ts`：在 `16257e1` 新增、`66e1cb3` 修改。`git log --all -S"ani-gamer-player"` 沒有任何匯入紀錄，**從未被使用**。如果被匯入，模組頂層會建立永不停止的 4 秒 `setInterval`，並依賴頁面上的 AMD `require(['videojs'])`；而且在沙箱中應該透過 `unsafeWindow.require` 存取（L11-15、L17-33）。這段程式碼的價值只在於記錄「站方使用 video.js、player id 為 `ani_video`」這項線索，供新版參考。
- `src/lib/react-mount-after.tsx` 的 `renderComponentNextToSelector` 使用 React 18 已棄用的 `render`，動畫瘋腳本沒有使用；`insertItemAfterElement` 也沒有使用。
- `src/types/window.d.ts`：動畫瘋腳本只用到其中的 `$`。`DashPlayer` 屬於 bilibili 腳本，與本腳本無關。

### @grant 核對

| 使用 API | 原始碼標頭 | dist 標頭 |
|---|---|---|
| `unsafeWindow`（`$`） | 有（L9） | 有（L9） |
| `GM_registerMenuCommand`、`GM_unregisterMenuCommand` | 無，來自 `use-menu.ts:L2-3`，由 rollup 合併 | 有（L16-17） |
| `GM_getValue`、`GM_setValue` | 無，來自 `use-value.ts:L2-3` | 有（L18-19） |

發布檔沒有缺漏。改寫成原生 JS 時，必須在標頭明確列出上述 5 項；如果不再依賴 jQuery，就可以移除 `unsafeWindow`。另外可以考慮加上 `GM_addValueChangeListener`。

### dist 與原始碼一致性

`dist/src/ani-gamer-tools.js` 最後一次更新是 `055ae65`（1.1.3），`L7971-8181` 的邏輯與 HEAD 原始碼逐段一致；`055ae65..HEAD` 之間沒有修改上述原始碼。本次沒有執行 `yarn build`（會覆寫 dist，超出只讀範圍）。

---

## 4. 主題式風險檢查

| 主題 | 發現 |
|---|---|
| 計時器 | 共有 5 類輪詢：取得 video（1s，非播放頁永不停止）、下一集（1s，永不停止）、自動同意（1s，永不停止，所有頁面都會執行）、隱藏紀錄（10ms × 3s）、掛載（500ms）。沒有任何地方改用事件或 `MutationObserver` |
| 重複綁定 | keydown 會隨依賴更新重新綁定，cleanup 正確，不會重複；但 iframe（L3）會造成重複執行一份 |
| React 重繪與選單 | 每次 render 都會重新註冊全部選單（2.7） |
| 輸入焦點、修飾鍵、大小寫 | 都沒有處理；1.1.0 起大小寫處理回歸（2.1） |
| 跳過越界 | 沒有夾在 `[0, duration]` 範圍內；短片或試看片段只要一跳就到片尾，會觸發 `ended`，搭配自動下一集可能連跳（需站上驗證試看結束畫面） |
| 速度被站方重設 | 1.1.0 起不會重新套用（2.2） |
| video 替換 | 不會重新取得（L1） |
| 廣告加速、廣告期間跳過 | 程式沒有辨識廣告狀態；如果廣告與正片共用同一個元素，速度與跳過都會作用在廣告上（需站上驗證；屬於站方規則與帳號風險） |
| SPA 生命週期 | 沒有監聽 URL 或 history 變化；整個設計假設換集時整頁重新載入（需站上驗證） |
| 試看或短片 | 1.0.2 的隱藏紀錄功能就是為了試看片段；跳過 90 秒對短片不安全；未登入時的試看結束畫面是否會出現 `#nextEpisode`，需站上驗證 |

---

## 5. 分級總表（可能性 × 影響）

等級：P1 為「高×高」或確定回歸且使用者可見；P2 為「中×中」以上；P3 為低。

| 等級 | 編號 | 問題 | 可能性 | 影響 | 證據 |
|---|---|---|---|---|---|
| P1 | R1 | 全螢幕鍵功能遺失（回歸） | 確定 | 中 | L76-89；`3904397:L185-187`；`88aafa7` |
| P1 | R2 | 跳過鍵在輸入框誤觸，且不檢查修飾鍵 | 高 | 高（觀看進度被跳走） | L280-284 |
| P1 | R3 | 自動下一集沒有判斷是否結束，按鈕可見就點 | 需站上驗證 | 高 | L161-173；`055ae65` |
| P2 | R4 | 速度不會重新套用（回歸） | 中到高 | 中 | L189-193；`3904397:L169-171` |
| P2 | R5 | 跳過鍵大小寫處理回歸 | 中 | 中 | L281；`53e5550:L76` |
| P2 | R6 | video 參照不會更新 | 中 | 高 | L130-142 |
| P2 | R7 | 自動同意無限期輪詢，且只判斷 inline style | 中 | 中 | L199-215；`8cf14bf` |
| P2 | R8 | 隱藏紀錄只處理前 3 秒、會丟 TypeError、10ms 輪詢 | 中 | 中 | L234-264 |
| P2 | R9 | 廣告可能被加速或跳過 | 需站上驗證 | 中到高 | L189-193、L272-291 |
| P2 | R10 | 沒有 `@noframes`，iframe 中會重複執行 | 需站上驗證 | 中 | 標頭 |
| P3 | R11 | 選單隨 render 重新註冊 | 高 | 低 | `use-menu.ts:L9-14` |
| P3 | R12 | 每秒 `console.log` 刷屏 | 高 | 低 | L172 |
| P3 | R13 | 長按會連續跳過、沒有邊界處理、跳過長度沒有驗證 | 中 | 低到中 | L47-52、L277 |
| P3 | R14 | 為零 UI 打包 React；MUI 說明不實 | 確定 | 低 | dist；L12 |
| P3 | R15 | 死碼：`ani-gamer-player.ts`、未使用的 mount helper | 確定 | 低 | 見第 3 節 |
| P3 | R16 | updateHistory 或 description 與實作不符（自動撥放提示、MUI、「影片結束時」） | 確定 | 低 | L4、L10、L12、L14 |
| P3 | R17 | 布林選單無法取消；跨分頁設定不同步；讀值沒有驗證 | 中 | 低 | L93-97、L121-125 |

---

## 6. 給原生 JS 新版的建議（待使用者確認後才實作）

1. 單一 keydown handler：排除 `input`、`textarea`、`select`、`[contenteditable]` 與 `isComposing`；排除 Ctrl、Meta、Alt；比對時忽略大小寫；只在命中時 `preventDefault`；忽略 `e.repeat`，或加上節流。
2. 跳過：`currentTime = Math.min(duration - 0.5, currentTime + n)`；廣告期間停用（廣告狀態的判斷方式依站上研究）。
3. 速度：監聽 `loadedmetadata`、`play`、`ratechange`（區分使用者與站方變更）後重新套用；廣告期間不要套用。
4. 下一集：回到 `ended` 事件，或在接近片尾且按鈕可見時點擊，點擊後就停止；不要輸出每秒 log。
5. video 取得：用 `MutationObserver` 或在每次操作時即時 `getElementById`，以應付元素被替換的情況；非播放頁不要啟動與播放相關的邏輯。
6. 自動同意：判斷 computed visibility，點擊一次後等候狀態改變，並只在播放頁執行。
7. 隱藏紀錄：用 `MutationObserver` 取代 10ms 輪詢；用 `URL`/`URLSearchParams` 解析 sn；輸入時過濾 `NaN` 並去除重複。
8. 恢復全螢幕鍵，或把它從選單中刪除（由使用者決定）。
9. 選單只註冊一次；標頭明確列出所需的 `@grant`，並加上 `@noframes`；可加上 `GM_addValueChangeListener`。
10. 修正 `@description` 與 updateHistory，讓說明與實際行為一致。

## 7. 待站上驗證事項（交給站上研究或調度者）

- `#nextEpisode` 在播放中、暫停、廣告、片尾、試看結束等狀態下的可見性。
- 廣告是否與正片共用 `#ani_video_html5_api`、是否有廣告狀態的 class（例如 video.js 的 `vjs-ad-playing`），以及站方是否偵測加速或跳過廣告。
- 換集時是整頁重新載入還是 SPA；video 元素是否會被替換。
- `#adult` 按鈕的顯示與隱藏方式（inline style 或 class），以及重複點擊的副作用。
- 觀看紀錄 `.user-watch-list .click-area` 所在的頁面、載入時機與 href 格式。
- 頁面上是否有同網域 iframe。
- 站方的鍵盤快捷鍵是否與 `j`、`f` 衝突，是否已有站方的 `f` 全螢幕快捷鍵。
