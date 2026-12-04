# 巴哈答題舊碼行為與依賴分析（T267）

- 日期：2026-12-04
- 範圍：`src/ani-gamer-question.tsx` v1.3.0 及其實際 import 的模組；三份 `docs/ani-gamer-question-*.md`；`dist/src/ani-gamer-question.js` 只核對 metadata。
- 基準：branch `feat/gamer-question-native`，HEAD `4653af49eea3ae26c8c6f17394f3f175fb606ff7`。
- 方法：只讀靜態分析。**沒有**實際連線巴哈、沒有登入、沒有呼叫 `animeGetQuestion.php`，也**沒有** POST `animeAnsQuestion.php`。外部 API 回應格式只引用公開第三方文章，標為「外部證據（未實測）」。
- 行號格式：`path:line`，路徑相對於 repo 根目錄。

---

## 1. 結論摘要

1. 核心功能很小：在巴哈主站或論壇加入一個「動畫瘋答題」入口；點擊後開啟對話框，以 `GM_xmlhttpRequest` GET 題目，顯示 4 個選項；**使用者手動點選**後 POST 答案，再顯示獎勵或錯誤訊息。舊碼沒有自動答題或自動查答案（`src/ani-gamer-question.tsx:59-101,127-169`）。
2. 只有 1 個 GM 權限：`@grant GM_xmlhttpRequest`，以及 `@connect ani.gamer.com.tw`。兩者分別寫在 `use-fetch.ts`、`gamer-api.ts` 的 metadata 片段，再由 rollup plugin 合併（`src/composable/use-fetch.ts:1-3`、`src/service/gamer-api.ts:1-3`、`rollup.config.js:41-85`、`dist/src/ani-gamer-question.js:15-16`）。
3. React、ReactDOM、MUI、Emotion、Tailwind、SVGR 只用來做「1 個按鈕、1 個 dialog、4 個選項按鈕、1 個 toast」。dist 約 17,975 行，業務邏輯只在尾端幾百行（`dist/src/ani-gamer-question.js:16792-16870,17904-17925`）。改用原生 JS 可以去除全部 runtime 依賴。
4. 主要風險集中在請求層與掛載層：
   - JSON 解析失敗、HTTP timeout 或 abort 時，Promise 可能永遠不會 settle，畫面會一直顯示載入中（`src/composable/use-fetch.ts:11-19,55-63`）。
   - `console.log` 會印出完整回應，題目回應可能包含 `userid`、`token`（`src/composable/use-fetch.ts:13,57`）。
   - 掛載輪詢沒有次數上限、沒有防重複機制，也沒有 `@noframes`（`src/ani-gamer-question.tsx:324-346`）。
   - 關閉 dialog 後，舊請求仍可能寫回 state（race condition）。
5. 三份 docs 都是「計畫」，和實作有多處不一致，例如函式簽名、論壇按鈕樣式、重試按鈕、自動關閉、4 欄排版，以及 Tailwind 檢查函式。新的 SPEC 應以實作行為和本文件為準，不應沿用 docs 的程式片段。

---

## 2. 功能清單（現況行為）

| # | 功能 | 行為 | 證據 |
|---|---|---|---|
| F1 | 網站判斷 | `hostname === 'www.gamer.com.tw'` 判定為 `main`；`forum.gamer.com.tw` 判定為 `forum`；其他為 `unknown` | `src/ani-gamer-question.tsx:224-229` |
| F2 | 主站掛載 | 找 `a[href="https://ani.gamer.com.tw"]` 最近的 `li`，在後面插入 `<li class="sidenav-section__item">`；失敗時 fallback 到 `.sidenav-section__row` 末尾 | `src/ani-gamer-question.tsx:232-267` |
| F3 | 論壇掛載 | append 到 `.TOP-btn` | `src/ani-gamer-question.tsx:270-290` |
| F4 | 通用 fallback | 對 `unknown` 依序嘗試 `body`、`#main`、`.container`、`header` | `src/ani-gamer-question.tsx:293-318,334-337` |
| F5 | 重試掛載 | `setInterval` 每 3000ms 執行一次，成功後 `clearInterval`；第一次也要等 3 秒 | `src/ani-gamer-question.tsx:324-346` |
| F6 | 掛載成功通知 | 每次掛載成功都顯示 MUI Snackbar「功能載入成功」，4 秒後移除 | `src/ani-gamer-question.tsx:244-247,258-261,282-285,308-311`；`src/component/notification.tsx:209-216` |
| F7 | 主站入口外觀 | `<a href="#" class="sidenav-section__link ...">`，內含 `div.sidenav__icon.service__icon.icon-ani` 與 `p.sidenav-section__title`，沿用巴哈主站的 class | `src/ani-gamer-question.tsx:206-215` |
| F8 | 論壇入口外觀 | `<a href="javascript:void(0)" class="topb5" data-tooltiptext="動畫瘋答題">`，內含 SVGR 匯入的 `serviceicon_anime.svg` 與 `span.text-tooltip` | `src/ani-gamer-question.tsx:196-205,26` |
| F9 | 開啟 dialog 時取題 | 開啟後立即清空 state，設定 `loading`，GET 題目；成功時填入 `game`、`question`、`a1`～`a4`、`token` | `src/component/button-dialog.tsx:47-52`；`src/ani-gamer-question.tsx:127-169` |
| F10 | 顯示題目 | Card 顯示 `questionTitle`（遊戲/作品名）與 `question`；4 個選項以 A～D 標示；選項數固定 4 | `src/component/select-option-component.tsx:58-80,116-157`；`src/ani-gamer-question.tsx:155` |
| F11 | 手動答題 | 點選第 idx 個選項後送出 `ans = idx + 1`（1～4）與 `token` | `src/ani-gamer-question.tsx:59-65`；`src/service/gamer-api.ts:29-35` |
| F12 | 答題結果 | 有 `error` 欄位時顯示 `msg`；否則把 `gift` 顯示為成功訊息，並在 5 秒後清除成功訊息。兩種情況都會清空題目 | `src/ani-gamer-question.tsx:67-90` |
| F13 | 關閉 dialog | X、「關閉」按鈕、backdrop 或 Esc（MUI `onClose`）都會 reset state | `src/component/button-dialog.tsx:54-59,86-89,112-121,131-139`；`src/ani-gamer-question.tsx:172-182` |
| F14 | 響應式 | `useMediaQuery(theme.breakpoints.down('sm'))` 為 true 時使用 fullScreen dialog；選項排版為 xs 1 欄、sm 2 欄 | `src/component/button-dialog.tsx:44-45,92-97`；`src/component/select-option-component.tsx:119` |

舊碼**沒有**這些功能：每日已答紀錄、快取、自動查答案、自動送出、GM 選單、設定值、重試按鈕、成功後自動關閉。

---

## 3. 請求與權限

### 3.1 端點

| 用途 | 方法 | URL | 參數 | 證據 |
|---|---|---|---|---|
| 取題 | GET | `https://ani.gamer.com.tw/ajax/animeGetQuestion.php` | 無（未加 cache buster） | `src/service/gamer-api.ts:24-27` |
| 送答 | POST `application/x-www-form-urlencoded` | `https://ani.gamer.com.tw/ajax/animeAnsQuestion.php` | `token`、`ans`（字串 `"1"`～`"4"`） | `src/service/gamer-api.ts:29-35`；`src/composable/use-fetch.ts:46-54` |

舊碼另有 `UseFetch.postJson`，但答題沒有使用（`src/composable/use-fetch.ts:24-44`）。

### 3.2 舊碼假設的回應型別

| 型別 | 欄位 | 證據 |
|---|---|---|
| `GamerErrorResult` | `msg: string`、`error: number` | `src/service/gamer-api.ts:7-10` |
| `QuestionResult` | `game`、`question`、`a1`～`a4`、`userid`、`token` | `src/service/gamer-api.ts:12-21` |
| `AnswerResult` | `ok: string`、`gift: string` | `src/service/gamer-api.ts:23-26` |

外部證據（第三方公開文章，2021，未實測）：NobyDa's Blog〈巴哈姆特自动签到脚本（适配/开发实例）〉<https://nobyda.github.io/2021/07/24/Bahamut_daily_bonus_js_example/> 的程式註解列出以下格式：

- 取題成功：`{"game","question","a1".."a4","userid","token"}`。
- 已答過：`{"error":1,"msg":"今日已經答過題目了，一天僅限一次機會"}`。
- 未登入：`{"error":1,"nologin":1,"msg":"請先登入"}`。
- 答對：`{"ok":1,"gift":"恭喜您得到：300 巴幣"}`。
- 答錯：`{"error":1,"msg":"答題錯誤"}`。
- 逾時：`{"error":1,"msg":"很抱歉！本題目已超過時效！"}`。
- 該文的取題 URL 帶有 `?t=Date.now()`，送答 body 也帶 `t`。

上述格式和舊碼型別大致一致，但 `ok` 在文章中是數字，舊碼宣告為 `string`；目前**沒有在本專案實測確認**。

### 3.3 權限與 metadata

| 項目 | 值 | 證據 |
|---|---|---|
| `@match` | `https://www.gamer.com.tw/*`、`https://forum.gamer.com.tw/*` | `src/ani-gamer-question.tsx:6-7`；`dist/src/ani-gamer-question.js:6-7` |
| `@grant` | `GM_xmlhttpRequest`（只有這一個） | `src/composable/use-fetch.ts:2`；`dist/src/ani-gamer-question.js:16` |
| `@connect` | `ani.gamer.com.tw` | `src/service/gamer-api.ts:2`；`dist/src/ani-gamer-question.js:15` |
| `@run-at` | 未指定，因此使用預設的 `document-idle` | `src/ani-gamer-question.tsx:1-15` |
| `@noframes` | 未指定，因此 iframe 中也可能執行 | 同上 |
| `@updateURL`/`@downloadURL`/`@icon` | 無 | `dist/src/ani-gamer-question.js:1-17` |
| metadata 合併方式 | rollup plugin 收集所有非 node_modules 模組中以 `// @` 開頭的行，去重後組成 header | `rollup.config.js:41-85` |

dist 已包含 v1.3.0 的 `.TOP-btn` 掛載邏輯（`dist/src/ani-gamer-question.js:17918-17925`），可判定 dist 與 src 同版本。

Tampermonkey 官方文件（經 Context7 `/websites/tampermonkey_net_documentation_php` 查詢）：

- `GM_xmlhttpRequest` 支援 `timeout`、`ontimeout`、`onabort`、`onerror`、`responseType: 'json'`、`anonymous`（設為 true 時不送 cookie）、`nocache`，並回傳帶有 `abort()` 的物件。
- `@connect` 會檢查初始 URL 與最終 URL。
- 未指定 `@run-at` 時預設為 `document-idle`。
- `@noframes` 可讓腳本只在主頁面執行，不在 iframe 執行。

舊碼沒有設定 `anonymous`，因此依賴 Tampermonkey 預設送出 `ani.gamer.com.tw` 的登入 cookie；這是功能成立的前提。

---

## 4. 狀態流程

狀態欄位：`loading`、`error`、`success`、`questionTitle`、`question`、`options[]`、`questionToken`（`src/ani-gamer-question.tsx:29-37,43-51`）。

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> LoadingQuestion: 點入口 → setShowDialog(true) + updateQuestion()
    LoadingQuestion --> Question: GET 成功（無 error）
    LoadingQuestion --> Error: GET 回 error / reject
    Question --> Submitting: 點選項（!loading && token）
    Submitting --> Success: 無 error → 顯示 gift
    Submitting --> Error: error / reject
    Success --> Idle: 5 秒後清除 success
    Question --> Closed: 關閉 → reset
    Error --> Closed: 關閉 → reset
    Success --> Closed: 關閉 → reset
    Idle --> Closed: 關閉 → reset
```

- 取題 reject 時固定顯示「載入問題失敗，請檢查網路連線」（`src/ani-gamer-question.tsx:159-167`）。
- 送答 reject 時固定顯示「網路錯誤，請稍後再試」（`src/ani-gamer-question.tsx:91-99`）。
- 送答完成後，不論成功或失敗都會清空題目與 token，因此同一個 dialog 無法重答；重新開啟 dialog 才會再次取題（`src/ani-gamer-question.tsx:68-84`）。

---

## 5. 掛載點

| 站點 | 主要 selector | 插入方式 | 外層 | 證據 |
|---|---|---|---|---|
| 主站 | `a[href="https://ani.gamer.com.tw"]` → `closest('li')` | `insertBefore(li, target.nextSibling)` | 自建 `li.sidenav-section__item` | `src/ani-gamer-question.tsx:233-241`；`src/lib/react-mount-after.tsx:50-58` |
| 主站 fallback | `.sidenav-section__row` | `appendComponentToElement` 以 portal 直接 append `<a>` | **沒有 li 外層** | `src/ani-gamer-question.tsx:253-255`；`src/lib/react-mount-after.tsx:5-25` |
| 論壇 | `.TOP-btn` | portal append `<a class="topb5">` | 無 | `src/ani-gamer-question.tsx:271-278` |
| 未知站 | `body`/`#main`/`.container`/`header` | portal append | 使用主站樣式 `<a>` | `src/ani-gamer-question.tsx:295-305` |

掛載實作的特殊做法：先建立 `DocumentFragment` 並 append 到目標；fragment 插入後會變空，接著以這個「已脫離 DOM 的 fragment」作為 `createRoot` 容器，再用 `createPortal` 把內容渲染到真正的目標（`src/lib/react-mount-after.tsx:11-24,61-74`）。這個做法能運作，但不直觀，也沒有保留 root 參考，因此無法 unmount。

上述 selector 都**沒有在本任務中以實際頁面驗證**，需要在後續由使用者確認或另開唯讀頁面檢查任務。

---

## 6. 錯誤、載入與重複點擊

| 情境 | 現況 | 證據 |
|---|---|---|
| 取題中 | 顯示 LinearProgress、「載入中...」，以及 `options.length === 0` 時的 skeleton | `src/component/select-option-component.tsx:92-113` |
| 送答中 | 選項 `disabled={loading}`；`handleSelectOption` 與 `selectOption` 都檢查 `loading` | `src/component/select-option-component.tsx:36-39,123`；`src/ani-gamer-question.tsx:60` |
| 重複點入口 | 開啟 dialog 後由 modal backdrop 擋住入口，實務上不會重入。但如果關閉後很快重開，前一次 GET 仍會寫回 state | `src/component/button-dialog.tsx:47-59` |
| 錯誤顯示 | 所有錯誤都使用 Alert，標題固定為「**答題失敗**」，取題錯誤也是如此 | `src/component/select-option-component.tsx:162-179` |
| 成功顯示 | Alert「恭喜答對！🎉」+ `gift`，5 秒後清除 | `src/component/select-option-component.tsx:182-200`；`src/ani-gamer-question.tsx:87-89` |
| 未 settle | `JSON.parse` 寫在 `onload` callback 內，沒有 try/catch；拋錯後 Promise 不會 reject。另外未處理 `ontimeout` 與 `onabort`，也沒有設定 `timeout` | `src/composable/use-fetch.ts:11-19,55-63` |
| HTTP 狀態 | 不檢查 `res.status`；非 2xx 或 HTML 登入頁會進入 `JSON.parse` | 同上 |

---

## 7. React/MUI 依賴盤點

| 依賴 | 用途 | 在原生 JS 的替代方式 | 證據 |
|---|---|---|---|
| `react` `useState`/`useCallback` | 題目狀態 | 單一 state 物件加 `render()` 函式 | `src/ani-gamer-question.tsx:17,43-56` |
| `react-dom/client` `createRoot`，`react-dom` `createPortal`/`render` | 掛載 | `document.createElement` 與 `insertBefore`/`append` | `src/lib/react-mount-after.tsx:1-3` |
| MUI `Dialog`/`DialogTitle`/`DialogContent`/`DialogActions`/`IconButton`/`Typography`/`Button`/`useMediaQuery`/`useTheme`/`ScopedCssBaseline` | dialog | 原生 `<dialog>` + `showModal()`，或自製 overlay | `src/component/button-dialog.tsx:3-12` |
| MUI `Snackbar`/`Alert`/`AlertTitle`/`Slide` | 載入成功 toast | 自製 toast，或直接移除（見 Q4） | `src/component/notification.tsx:2-6` |
| MUI `Grid`/`Card`/`CardContent`/`LinearProgress`/`Alert`/`Box` | 題目與選項 | CSS grid 與原生 `<button>` | `src/component/select-option-component.tsx:3-12` |
| `@emotion/*` | MUI 樣式引擎，會插入 `<style>` 到 head | 不需要 | `package.json:16-18`；`dist/src/ani-gamer-question.js:9280-9289` |
| Tailwind（`.tailwind` 前綴、無 preflight） | dialog 與 toast 的 class | 以 `GM_addStyle` 或 `<style>` 注入少量前綴 CSS | `src/component/button-dialog.tsx:14`；`tailwind.config.js:8-10`；`dist/src/ani-gamer-question.js:15432-15457` |
| `@svgr/rollup` + `src/assets/serviceicon_anime.svg`（2036 bytes） | 論壇圖示 | 內嵌 SVG 字串 | `src/ani-gamer-question.tsx:26,203`；`package.json:33` |
| `GM_xmlhttpRequest` | 跨網域請求並帶 cookie | **保留** | `src/composable/use-fetch.ts:2,8,26,47` |

版本：`react`/`react-dom` `^18.2.0`、`@mui/material` `^5.15.4`、`@emotion/*` `^11`（`package.json:16-21`）。

---

## 8. docs 與實作的落差

| docs | 文件內容 | 實作 | 證據 |
|---|---|---|---|
| migration-plan | 新增 `insertAfterElement(Component, targetElement)` | 實際為 `insertItemAfterElement(Component, parentElement, targetElement)` | `docs/ani-gamer-question-migration-plan.md:46-50`；`src/lib/react-mount-after.tsx:50` |
| migration-plan | 結構是 `li > div.sidenav-section__link[style=cursor:pointer]` | 實際是 `li > a[href="#"].sidenav-section__link` | `docs/ani-gamer-question-migration-plan.md:85-111`；`src/ani-gamer-question.tsx:207-215` |
| migration-plan | 步驟 3～7 仍標為 ⏳ | 已實作，文件未更新 | `docs/ani-gamer-question-migration-plan.md:134-142` |
| multi-site | 論壇按鈕使用 Tailwind `w-8 h-8 bg-gray-100`，自繪勾勾 SVG 與 Tailwind tooltip | 實際用巴哈自身的 `topb5`、`text-tooltip`，以及 `serviceicon_anime.svg` | `docs/ani-gamer-question-multi-site-adaptation-plan.md:197-221`；`src/ani-gamer-question.tsx:196-205` |
| multi-site | `mountToForumSite` 自建 `<a>`，並把 element 傳給 `appendComponentToElement` | 該函式只接受 selector 字串，文件中的寫法型別不成立；實作直接傳 `".TOP-btn"` | `docs/ani-gamer-question-multi-site-adaptation-plan.md:250-264`；`src/lib/react-mount-after.tsx:5`；`src/ani-gamer-question.tsx:278` |
| multi-site | `ensureTailwindStyles()`、`isTailwindAvailable()`、`mountingStrategies` 陣列 | 都不存在；實作改用 `switch` | `docs/ani-gamer-question-multi-site-adaptation-plan.md:285-291,364-393`；`src/ani-gamer-question.tsx:327-338` |
| multi-site | 「最終回退到錯誤提示」、「用戶友好的錯誤提示」 | 掛載失敗時只寫 `console.log`，並無限重試；沒有任何錯誤通知 | `docs/ani-gamer-question-multi-site-adaptation-plan.md:370-383`；`src/ani-gamer-question.tsx:340-346` |
| multi-site | 「優化掛載檢測的頻率」 | 固定每 3 秒輪詢 | `docs/ani-gamer-question-multi-site-adaptation-plan.md:456-458`；`src/ani-gamer-question.tsx:346` |
| ui-optimization | `QuestionState.questionData` | 實作是扁平欄位 | `docs/ani-gamer-question-ui-optimization-plan.md:84-91`；`src/ani-gamer-question.tsx:29-37` |
| ui-optimization | DialogTitle 顯示「問題標題 + 載入狀態」 | 標題固定為「動畫瘋答題」 | `docs/ani-gamer-question-ui-optimization-plan.md:31`；`src/ani-gamer-question.tsx:190` |
| ui-optimization | md 以上使用 4 欄 | 只有 xs 12、sm 6，也就是最多 2 欄 | `docs/ani-gamer-question-ui-optimization-plan.md:105`；`src/component/select-option-component.tsx:119` |
| ui-optimization | 網路錯誤時顯示重試按鈕；答錯時提示正確答案；成功後延遲關閉 dialog | 都沒有實作；成功後只清除訊息 | `docs/ani-gamer-question-ui-optimization-plan.md:128-138`；`src/ani-gamer-question.tsx:86-89` |
| ui-optimization | 使用 `CloseIcon`、`React.memo` | 實際是 inline svg，也沒有 memo | `docs/ani-gamer-question-ui-optimization-plan.md:57,160`；`src/component/button-dialog.tsx:118-120` |
| ui-optimization | 測試清單 | 全部未勾選，repo 中也沒有對應測試 | `docs/ani-gamer-question-ui-optimization-plan.md:172-198` |

---

## 9. 問題清單

嚴重度：高＝可能造成錯誤行為或資料外洩；中＝體驗或維護性問題；低＝小問題。

| # | 嚴重度 | 問題 | 證據 |
|---|---|---|---|
| P1 | 高 | `JSON.parse` 失敗時不 reject；沒有 timeout、ontimeout 或 onabort；不檢查 HTTP status。結果可能是 loading 永不結束 | `src/composable/use-fetch.ts:11-19,55-63` |
| P2 | 高 | `console.log` 印出完整 responseText，可能包含 `userid`、`token`，屬於隱私與 token 外洩風險 | `src/composable/use-fetch.ts:13,57`；`src/service/gamer-api.ts:19-20` |
| P3 | 中 | Race condition：關閉 dialog 後，舊的 GET 或 POST 回應仍會 `updateState`；快速關閉再重開時可能互相覆蓋。沒有 request id，也沒有 abort | `src/ani-gamer-question.tsx:127-169,172-182` |
| P4 | 中 | 掛載輪詢沒有上限，第一次也要等 3 秒；沒有冪等檢查，例如判斷是否已存在 `#xxx`；沒有 `@noframes`，在 iframe 中可能重複掛載並重複跳通知 | `src/ani-gamer-question.tsx:324-346,1-15` |
| P5 | 中 | 每次頁面載入都跳出「功能載入成功」toast，造成干擾 | `src/ani-gamer-question.tsx:244-261,282-285` |
| P6 | 中 | 選項按鈕高度固定為 `h-12` 且使用 `truncate`，長答案會被截斷，也沒有 `title`；使用者可能看不到完整選項 | `src/component/select-option-component.tsx:126,151` |
| P7 | 中 | 取題失敗（例如「今日已經答過」或「請先登入」）也顯示「答題失敗」標題，語意錯誤 | `src/component/select-option-component.tsx:172-174`；`src/ani-gamer-question.tsx:141-149` |
| P8 | 中 | 主站 fallback 直接把 `<a>` append 進 `.sidenav-section__row`，沒有 `li`；如果該節點是 `ul`，產生的 HTML 不合法 | `src/ani-gamer-question.tsx:253-255` |
| P9 | 中 | `@match` 只涵蓋 www 與 forum，因此 `unknown` 分支和 `mountToGenericFallback` 實際上無法執行；即使執行，也可能把側欄樣式的 `<a>` append 到 `body` | `src/ani-gamer-question.tsx:6-7,224-229,293-318` |
| P10 | 低 | 主站連結上的 Tailwind class（`hover:bg-gray-50` 等）位於 `.tailwind` scope 外，不會生效 | `src/ani-gamer-question.tsx:209`；`dist/src/ani-gamer-question.js:15456`（所有規則都以 `.tailwind` 為前綴） |
| P11 | 低 | 判斷是否錯誤只看 `'error' in result`；成功時沒有驗證 `token`、`a1..a4` 或 `gift` 是否存在，可能顯示 `undefined` | `src/ani-gamer-question.tsx:67,141,155,79` |
| P12 | 低 | 主站 selector 使用精確的 `href="https://ani.gamer.com.tw"`，結尾有 `/` 或 query 就無法命中 | `src/ani-gamer-question.tsx:237` |
| P13 | 低 | 取題沒有 cache buster 或 `nocache`；外部範例會加 `?t=` | `src/service/gamer-api.ts:25`；NobyDa 文章 |
| P14 | 低 | 錯誤或 loading 時，`renderTitle` 會產生內容為空的 Card | `src/component/select-option-component.tsx:83-89`；`src/ani-gamer-question.tsx:107-114` |
| P15 | 低 | Notification 移除時只刪除容器，沒有 `root.unmount()`，React root 會殘留 | `src/component/notification.tsx:179-186,198-207` |
| P16 | 低 | bundle 很大，約 1.8 萬行，包含 React、MUI、Emotion，並注入全域 `*, ::before, ::after { --tw-* }` 與 MUI/Emotion 樣式 | `dist/src/ani-gamer-question.js:15456-15457` |
| P17 | 低 | `serviceicon_anime.svg` 來源與授權未記載，看起來像巴哈服務圖示 | `src/assets/serviceicon_anime.svg` |

---

## 10. 對原生 JS 版的建議

1. **metadata**：保留 2 個 `@match`、`@grant GM_xmlhttpRequest`、`@connect ani.gamer.com.tw`；建議加入 `@noframes`，`@run-at` 可維持預設 `document-idle`。如果原生 UI 使用 `GM_addStyle`，需要另加對應 `@grant`；也可以改用 `<style>`，就不必新增權限。
2. **請求層**：封裝 `gmRequest()`，回傳 Promise，並且：
   - 設定 `timeout`，例如 10 秒。
   - 處理 `onerror`、`ontimeout`、`onabort`，讓每一種失敗都會 reject。
   - 檢查 `status`。
   - 以 try/catch 包住 JSON 解析。
   - **不 log 回應本文**。
   - 保留 `abort()` handle，供關閉 dialog 時取消請求。
   - 取題時可以考慮使用 `nocache: true`；Context7 文件已確認支援這個選項。
3. **送答**：只在使用者點選選項後 POST `token` 與 `ans`。送出時設定同步 `submitting` flag，並 disable 全部選項，避免重送；不提供任何自動送出路徑。
4. **狀態**：使用單一 state 物件與 `requestSeq`，回應只有在 seq 相符而且 dialog 仍開啟時才寫入。區分 `loadError` 與 `answerError`，分別顯示正確的錯誤標題。
5. **掛載**：
   - 先做冪等檢查，例如固定 `data-gq-entry` 屬性。
   - 改用 `MutationObserver`，或有上限的輪詢，例如最多 N 次。
   - 立即嘗試第一次掛載。
   - 主站 fallback 也包一層 `li`。
   - 移除無法到達的 generic fallback。
6. **UI**：
   - 使用原生 `<dialog>` + `showModal()`，可取得 Esc 與 focus 管理；以 `aria-labelledby` 標示標題。
   - 選項允許換行，或加入 `title`，避免長答案被截斷。
   - 樣式以單一前綴，例如 `.gq-` 隔離。
7. **通知**：移除每次頁面載入時的成功 toast，或改為只在 console debug flag 開啟時輸出。
8. **圖示**：論壇入口內嵌 SVG；先確認圖示來源與授權，或改用巴哈頁面現有的 icon class。

---

## 11. 待使用者確認的問題

- Q1：v2 是否維持「只手動點選送出」，並明確不提供自動答題或查答案？本文件建議如此，也符合目前禁止自動送出的要求。
- Q2：主站與論壇的掛載點是否沿用舊 selector（`a[href="https://ani.gamer.com.tw"]` → `li`、`.sidenav-section__row`、`.TOP-btn`）？是否需要授權一個「唯讀開頁檢查 DOM」的任務來確認現行頁面結構？過程中不登入，也不呼叫答題 API。
- Q3：是否加入 `@noframes`？是否移除 unknown 或 generic fallback？
- Q4：是否保留「功能載入成功」toast？建議移除。
- Q5：成功後要自動關閉 dialog，還是保留結果直到使用者手動關閉？
- Q6：錯誤時是否提供「重新取題」按鈕？如果題目 token 已逾時，是否允許重新 GET？GET 本身不會送答。
- Q7：版本號要接續 `1.3.0` 升到 `2.0.0`，還是新腳本重新從 `1.0.0` 開始？`@name` 與 `@namespace` 是否沿用，以便 Greasy Fork 原地更新？
- Q8：`serviceicon_anime.svg` 是否可以繼續內嵌使用（授權與來源）？
- Q9：舊的 `src/ani-gamer-question.tsx`、`dist/src/ani-gamer-question.js` 與三份 docs，在 v2 完成後要保留、標示 deprecated，還是刪除？這不屬於本任務範圍，需由調度者或使用者決定。

---

## 12. 證據來源

- 本地檔案（只讀）：
  - `src/ani-gamer-question.tsx`
  - `src/service/gamer-api.ts`
  - `src/composable/use-fetch.ts`
  - `src/lib/react-mount-after.tsx`
  - `src/component/button-dialog.tsx`
  - `src/component/notification.tsx`
  - `src/component/select-option-component.tsx`
  - `src/assets/serviceicon_anime.svg`
  - `docs/ani-gamer-question-migration-plan.md`
  - `docs/ani-gamer-question-multi-site-adaptation-plan.md`
  - `docs/ani-gamer-question-ui-optimization-plan.md`
  - `dist/src/ani-gamer-question.js`：只核對 metadata 與關鍵字
  - `rollup.config.js`
  - `tailwind.config.js`
  - `package.json`
- Context7：`/websites/tampermonkey_net_documentation_php`，查詢 `GM_xmlhttpRequest`、`@connect`、`@run-at`、`@noframes`。
- SearXNG 搜尋 `animeGetQuestion.php`，再用 Crawl4AI 讀取：<https://nobyda.github.io/2021/07/24/Bahamut_daily_bonus_js_example/>。這是第三方文章，只作為回應格式參考，未實測。
