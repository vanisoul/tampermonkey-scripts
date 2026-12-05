# 巴哈動畫瘋答題 規格 2.2.0

## 名稱與設定遷移（2026-12-05）

本版統一腳本顯示名稱與 `@namespace` 為 `https://github.com/vanisoul/tampermonkey-typescript`。Tampermonkey 可能視為另一支腳本；請先備份舊設定、停用或刪除舊版，再安裝新版並重新設定。GM Storage 不會自動跨腳本遷移；腳本內部儲存鍵不變，ANIHK 的同站 localStorage 快取也不變。以下舊版升級／沿用設定的敘述若與本節衝突，以本節為準。

油猴選單最後一項為「贊助」，點擊才會以 `GM_openInTab` 另開新分頁到 https://p.ecpay.com.tw/599195F；不會自動連線或開啟付款頁，不會自動付款。


> 狀態：**r4（2026-12-05）**：在 r3 的基礎上，新增 §4.8「查閱建議答案」，使用者已確認採用建議值（Q16、Q17）。r3 已確認（2026-12-04）：使用者確認 §5 Q1–Q15：除 Q5、Q9、Q12、Q15 另有指示外，其餘採用建議值。文中仍寫著「建議」的地方，凡是對應到已確認的 Q，一律以 §5 的決議為準。
> 依據：
> - `research/2026-12-04-legacy-behavior-analysis.md`（T267，舊碼靜態分析）
> - `research/2026-12-04-live-site-probe.md`（T268，2026-12-04 未登入實站探查）
> - T269 獨立審查意見（已併入 r2）
>
> 交付位置：`gamer-question/gamer-question.user.js`（單一檔案，無建置步驟、無 runtime 依賴）＋本 SPEC＋README.md。

## 1. 目標與非目標

**目標**：在 www.gamer.com.tw 與 forum.gamer.com.tw 提供「動畫瘋答題」入口。點擊後取得當日題目，由使用者**手動**選答，送出後顯示結果。功能等同舊版 v1.3.0，並修正已知問題。

**非目標**：
- 自動答題、自動送出、背景定時答題。（使用者手動查閱的建議答案見 §4.8，只顯示，不送出。）
- 動畫瘋播放器相關功能，該部分由另一個獨立腳本負責。
- 簽到、帳號設定等其他巴哈功能。
- 快捷鍵（舊版沒有，也不新增）。

## 2. 舊版行為（v1.3.0）

| 項目 | 舊行為 | 來源 |
| --- | --- | --- |
| 取題 | GET `https://ani.gamer.com.tw/ajax/animeGetQuestion.php`，透過 `GM_xmlhttpRequest` 帶入登入 cookie | `src/service/gamer-api.ts:30-33` |
| 送答 | POST form `token`、`ans`（1–4）到 `animeAnsQuestion.php`；**只在使用者點選後送出** | `src/service/gamer-api.ts:36-42`；`src/ani-gamer-question.tsx:59-65` |
| 開啟／關閉 | 每次開啟 dialog 都會清空狀態並重新取題；關閉時清空狀態 | `src/ani-gamer-question.tsx:127-182`；`src/component/button-dialog.tsx:47-59` |
| 題目顯示 | MUI Dialog，標題「動畫瘋答題」；內容為作品名（`game`）、題目，以及 A–D 四個選項（手機 1 欄、其他寬度 2 欄）；手機寬度全螢幕 | `src/component/select-option-component.tsx:58-157`；`src/component/button-dialog.tsx:44-45,92-97` |
| 結果 | 沒有 `error` 就視為成功，顯示「恭喜答對！🎉」＋`gift`，5 秒後清除；有 `error` 就以「答題失敗」標題顯示 `msg`（取題錯誤也用這個標題）；送答後一律清空題目與 token | `src/ani-gamer-question.tsx:67-90`；`src/component/select-option-component.tsx:162-200` |
| 網路錯誤 | 取題失敗顯示「載入問題失敗，請檢查網路連線」；送答失敗顯示「網路錯誤，請稍後再試」 | `src/ani-gamer-question.tsx:91-99,159-167` |
| 掛載 | 主站：插在第一個動畫瘋側欄 `li` 後面，找不到時 append 到 `.sidenav-section__row`；論壇：append 到 `.TOP-btn`；以 `setInterval` 每 3 秒無限重試，第一次也要等 3 秒 | `src/ani-gamer-question.tsx:232-346` |
| 通知 | 每次掛載成功都顯示「功能載入成功」toast | 同上 |
| 樣式 | MUI、Emotion 與 Tailwind 會注入全域 CSS | T267 P16 |
| 權限 | `@grant GM_xmlhttpRequest`、`@connect ani.gamer.com.tw` | `dist/src/ani-gamer-question.js:15-16` |

## 3. 實測現況與既有問題（摘要）

1. **論壇首頁完全失效**：首頁已改為 React 新版，`.TOP-btn` 不存在，舊碼會永遠重試（T268 §2）。
2. **論壇 B/C 頁**：`.TOP-btn` 只在登入（`BAHAID` cookie 存在）時由官方腳本產生；未登入時不會掛上（T268 §3）。登入狀態下的 DOM 尚未實測。
3. **主站只掛在抽屜**：主站有 2 個動畫瘋側欄連結（`.main-sidebar__left` 抽屜、`.main-sidebar__brief` 收合列）。舊碼只掛在抽屜，因此在 1024–1440px 寬度下看不到入口（T268 §1.3）。
4. **主站 fallback 位置錯誤**：`.sidenav-section__row` 選到的第一個元素是漢堡鈕列（T268 §1.1）。
5. **請求可能卡住**：`JSON.parse` 例外、timeout 或 abort 時，Promise 不會 settle，畫面一直停在載入中；另外 log 會印出完整回應，包含 `token` 與 `userid`（T267 P1、P2）。
6. **Race condition**：關閉 dialog 後，舊回應仍會寫回 state（T267 P3）。另外，成功訊息的 5 秒計時器沒有清除機制，可能清掉下一輪的成功訊息（`src/ani-gamer-question.tsx:87-89`）。
7. **掛載面**：
   - 掛載輪詢沒有上限、沒有防重複機制，也沒有 `@noframes`（T267 P4）。
   - 每次載入都跳出 toast（P5）。
   - 論壇按鈕的 class `topb5` 與官方搜尋鈕撞名（T268 §5-3）。
8. **UI 面**：
   - 選項文字會被截斷（P6）。
   - 取題錯誤也顯示「答題失敗」標題（P7）。
9. 未登入時 API 回應為 HTTP 200、`content-type: text/html`、body `{"error":1,"nologin":1,"msg":"請先登入"}`（T268 §4）。**已登入的成功、已答過、答錯、逾時格式都沒有實測**；目前只有舊碼型別與 2021 年第三方文章可參考。

## 4. 建議規格（待確認）

### 4.1 Metadata（建議）

```
@name         巴哈動畫瘋答題
@namespace    https://github.com/vanisoul/tampermonkey-typescript
@version      2.2.0
@description  巴哈主站與論壇新增動畫瘋答題入口，手動作答
@author       Vanisoul
@match        https://www.gamer.com.tw/*
@match        https://forum.gamer.com.tw/*
@connect      ani.gamer.com.tw
@connect      api.gamer.com.tw          ← §4.8 列表
@connect      home.gamer.com.tw         ← §4.8 文章
@grant        GM_xmlhttpRequest
@grant        GM_registerMenuCommand    ← 只在採用 Q8 選單時加入
@noframes
@run-at       document-idle
@license      MIT
@updateHistory 2.0.0 (YYYY-MM-DD) 改為原生 JS 單檔…（保留舊的 updateHistory 紀錄）
```

不加 `@updateURL` 與 `@downloadURL`（Q15：不處理更新來源）。

### 4.2 請求層

- 以單一 `gmJson(method, url, data)` 封裝請求：
  - 設定 `timeout: 10000`。
  - `onerror`、`ontimeout`、`onabort` 一律 settle（reject），並帶上錯誤種類。
  - 以 try/catch 包住 `JSON.parse`；不依 content-type 判斷是否為 JSON。
  - 檢查 HTTP status。
- 取題時使用 `nocache: true`。
- **安全規則**：
  - 不 log 回應本文，也不 log `token`、`userid`。
  - `token` 只存在 closure 變數，不寫入 DOM、dataset、GM storage 或 log。
  - 不讀取、不保存 `userid`。
- **取題**（GET，沒有副作用）：
  - 每次請求帶遞增 `seq`。
  - dialog 關閉或重新取題時，可以 abort 舊的 GET；seq 不符的回應一律忽略。
  - 取題成功需同時滿足：沒有 `error`，而且 `token`、`a1`–`a4` 都是非空字串。否則顯示「題目格式異常」。
- **送答**（POST，有副作用，一天只能答一次）：
  - **不 abort**。dialog 關閉後仍等待回應，見 Q12。
  - 回應沒有 `error`：視為已送出，照原文顯示 `gift`。沒有 `gift` 時顯示 `msg`；兩者都沒有時，顯示「已送出，結果不明，請至動畫瘋確認」。不因為缺少 `ok` 欄位就判定失敗。
  - 回應有 `error`：以中性標題「送答結果」照原文顯示 `msg`。**不比對文字來判斷是否答錯**；答錯的格式尚未實測（Q10）。
  - 逾時、網路錯誤、HTTP 非 2xx 或回應不是 JSON：顯示「送答結果不明，請勿重複作答，請至動畫瘋確認」。
  - 只要按下送出，不論結果，token 都作廢，也不再提供重新取題或重答。
- 有 `nologin` 時，顯示「請先登入巴哈姆特」，並附上固定常數的登入連結；這種情況不顯示「重新取題」。

### 4.3 答題流程與狀態

狀態：`idle → loading → question → submitting → result`，另有 `loadError`。

1. 點任一入口（或選單）：
   - dialog 已經開啟：只把焦點移到 dialog，不重新取題（見 4.5 的單例規則）。
   - dialog 已關閉，但上一次送答仍在等待回應（`submitting`）：重新開啟 dialog 並顯示「送答中…」，**不取題**。
   - 其他情況：開啟 dialog，並取題。
   - 送答結果一律寫回同一份狀態。dialog 開著時顯示在 dialog 內；dialog 關著時，以吐司訊息顯示結果，並把狀態重設為 idle（Q12）。
2. 取題成功：顯示作品名、題目與四個選項。選項文字可換行、不截斷，並加上 `aria-label`（例如「選項 A：…」）。
3. 使用者點選一個選項：
   - 同步把 `submitting` 設為 true，並 disable 全部選項。
   - 送出 POST。整個腳本**沒有任何自動送出路徑**；連點也只會送出一次。
4. 顯示結果（依 4.2 規則）。**答題完成後顯示倒數並自動關閉**（Q5）：
   - 收到任何送答結果後（成功、`error`、結果不明都算），在結果下方顯示「N 秒後自動關閉」，從 5 秒倒數，每秒更新一次；倒數到 0 時關閉 dialog。
   - 倒數期間仍可以用關閉按鈕、Esc 或點 backdrop 提早關閉。
   - 關閉時（不論是手動或自動）都要清除倒數計時器，不能影響下一次開啟。
   - 取題階段（載入、錯誤、`nologin`）不倒數。
5. 取題時發生網路錯誤、逾時、HTTP 非 2xx、回應格式異常或題目欄位缺漏，顯示「重新取題」按鈕（只會 GET，Q6）。伺服器明確回傳 `error`（例如今日已答過）或 `nologin` 時不顯示，因為重試結果相同（T281 L7）。送答後一律不顯示。
6. 不使用會跨輪次生效的計時器，避免影響下一次開啟。

### 4.4 掛載

- **偵測方式**：以 DOM 特徵判斷要用哪一種掛載方式，不依賴 URL 路徑（論壇首頁載入時會呼叫 `history.replaceState`）。**不讀取 cookie 值**來判斷登入狀態。
- **冪等**：每個入口加上 `data-gq-entry` 屬性，掛載前先檢查是否已存在。
- **時機**：
  - 載入後立即嘗試一次。
  - 首次掛載前還無法判斷頁型，所有頁面一律先以 `MutationObserver`（監看 `document.body` 的 subtree，搭配 rAF 或節流）等待目標出現，最長 30 秒。
  - 主站與論壇 B/C 頁：所有目標位置都掛上就停止監看；30 秒到了也停止。
  - 論壇首頁（以「`aside` 內有動畫瘋連結」的特徵辨識）：掛上後**持續監看**。監看對象是 `document.body` 的 subtree，不是 `aside` 本身，這樣 React 整個換掉 `aside` 時也能偵測到；callback 以 rAF 加上至少 500ms 的節流，只檢查入口是否仍在。
- **自動補回**（只適用於論壇首頁）：React 側欄如果移除了我們的節點，自動補回，但每分鐘最多 5 次；超過上限就停止監看，只留下一則 console debug，並以選單作為備援入口。
- **主站**（Q2-a，建議兩個側欄都掛）：
  - 目標：`.main-sidebar__left a.sidenav-section__link[href="https://ani.gamer.com.tw"]` 與 `.main-sidebar__brief a.sidenav-section__link[href="https://ani.gamer.com.tw"]`，取各自的 `closest('li.sidenav-section__item')`。
  - 在目標後面插入新的 `li.sidenav-section__item > a.sidenav-section__link[role=button][tabindex=0] > div.sidenav__icon.service__icon.icon-ani + p.sidenav-section__title`。
  - 新節點**不帶** `data-gtm-*`、`target` 或真實 `href`；點擊時 `preventDefault`。
  - 加上 `aria-label="動畫瘋答題"` 與 `title` 作為提示保底；官方 tippy 提示是否會自動綁定，列為驗收觀察項。
  - 移除舊的 `.sidenav-section__row` fallback。
  - 上述「限定側欄容器」的 selector 組合尚未經過探查，**驗收時補驗**。
- **論壇首頁**（Q2-b，建議掛在側欄）：
  - 以 `querySelectorAll` 在**所有** `aside` 內找 `a[href="https://ani.gamer.com.tw"]`（目前有收合列與展開抽屜 2 個），各自取 `closest('li')`，在後面插入新的 `li`。
  - 只複製鄰近 `a` 的 `className` 以取得一致外觀。不複製 svg（React 產生的 `clipPath` id 會撞名），改用自有的簡單內嵌圖示加文字標記（Q11）。
  - 不依賴 CSS Modules hash 或 Base UI id。
  - 替代方案：在論壇所有頁面使用統一的浮動按鈕（Shadow DOM）。
- **論壇 B/C 頁**（Q2-c）：
  - 只要 `p.TOP-btn` 存在（通常是已登入），就 append 一個自有 class `gq-topbtn` 的按鈕，**不使用 `topb5`**。
  - `p.TOP-btn` 不存在就不掛（見 Q13）。
- 移除 generic fallback（例如 `body`、`#main`），因為 `@match` 範圍內不會用到。

### 4.5 UI

- **單例**：整個腳本只有一個 dialog 與一份狀態，所有入口與選單共用。
- **Dialog**：
  - 掛在 `document.body` 下的單一 host 元素，使用 **open** Shadow DOM，並設定 `:host{all:initial}`。用 open 是為了讓驗收能檢查內容；token 本來就不會寫入 DOM，改用 closed 也沒有額外的安全效益。不能放進側欄 `li`，因為祖先可能是 `display:none` 或在畫面外。
  - 內容用原生 `<dialog>`＋`showModal()`；設定 `aria-labelledby`。
  - Esc、點擊 backdrop（自行判斷 `event.target === dialog`）與「關閉」按鈕都能關閉。關閉後把焦點還給觸發的入口。
- **內容輸出**：伺服器回傳的 `game`、`question`、`a1`–`a4`、`msg`、`gift` 一律以 `textContent` 輸出，**禁止 innerHTML**。
- **入口可及性**：所有入口（主站、論壇首頁、B/C 頁）都是可以用鍵盤操作的按鈕，也就是 `<button>`，或 `role=button` 加上 `tabindex=0`。Enter 與 Space 都能觸發（Space 要 `preventDefault`，避免頁面捲動），並且帶有 `aria-label="動畫瘋答題"` 與 `title`。
- **版面**：手機寬度（<600px）全螢幕、選項 1 欄；其他寬度選項 2 欄。
- **樣式**：只在 Shadow DOM 內定義；不在 `document.head` 注入全域樣式。入口節點沿用網站自身的 class。
- **吐司訊息（toast）**：移除「功能載入成功」（Q4）。非阻塞吐司訊息只用在「dialog 已關閉但送答結果晚到」這種情況（Q12）。放在 Shadow DOM 內，設定 `aria-live="polite"`，5 秒後自動消失；文字同樣以 `textContent` 輸出。
- **主題**：見 Q14。

### 4.6 設定與選單（Q8）

不新增設定值。**建議**只新增一個 Tampermonkey 選單「開啟動畫瘋答題」，作為入口沒有掛上時的備援，例如論壇 B/C 頁未登入或網站改版。

### 4.8 查閱建議答案（r4，Q16、Q17）

來源：巴哈小屋 X洨妹（`blackxblue`）每天約 00:05 發表的「[動畫瘋]MM/DD 動漫通」創作。2026-12-05 未登入實測可讀取。

- **觸發**：題目畫面（`question`）在題目下方顯示「查閱建議答案」按鈕。**預設不查詢、不顯示**；只有使用者按下按鈕才發出請求（Q16）。其他畫面不顯示這個按鈕。
- **請求**：以 `GM_xmlhttpRequest` GET，一律 `anonymous: true`（不帶 cookie），只讀：
  1. 列表：`https://api.gamer.com.tw/home/v2/creation_list.php?owner=blackxblue&page=1&row=10`（JSON，`data.list[].csn`、`title`；Q17 只看第 1 頁）。
     - 原本規劃的 `creation.php` 實測會 302 到前端渲染的頁面，伺服器回傳的 HTML 不含文章清單，因此改用這個 API（T326 實測，調度者 2026-12-05 獨立驗證）。
  2. 文章：`https://home.gamer.com.tw/artwork.php?sn=<sn>`。
- **找文章**：
  - 從列表找 `title` 符合 `[動畫瘋]MM/DD 動漫通` 的項目；`csn` 必須是純數字，才能用來組文章網址。
  - 先取日期等於今天（Asia/Taipei）的那一篇；比對失敗時，依列表順序逐篇比對其餘文章，最多 10 篇。
  - 已抓過的文章在本次頁面生命週期內快取，不重複請求。
- **解析文章**：
  - 以 `DOMParser` 解析回應 HTML，不插入頁面，也不執行其中的 script；取文字前排除 `<script>`、`<style>`。
  - 從 `#article_content` 逐行取文字（`innerText`／`textContent` 依 `<div>`、`<br>` 分行），解析這些欄位：
    - `問題：…`
    - `1.…`～`4.…`
    - `A:n`（容許全形冒號、空白）
- **比對**：
  - 題目文字正規化後必須完全相等。正規化方式：去除空白，全形與半形標點、英數一律視為相同，大小寫不分。
  - 答案以「文章中第 n 個選項的文字」對應到目前題目的選項文字（同樣正規化），**不直接使用編號**，避免選項順序不同時對錯。
  - 找不到對應選項時，視為比對失敗。
- **顯示**：
  - 成功：顯示「建議答案：B. 狗派（來源：X洨妹 12/05）」與文章連結（固定組成的 `https://home.gamer.com.tw/artwork.php?sn=` 加上數字 sn），並在對應選項加上視覺標示。
  - 失敗：顯示「找不到相符題目」、網路錯誤，或「來源格式無法解析」。
  - 所有來源文字一律以 `textContent` 輸出。
- **安全**：
  - 建議答案**只顯示，絕不自動送出或自動聚焦選項**；送出仍須使用者點選。
  - 查詢中與查詢結果都不影響送答流程與 token。
  - 查詢結果晚到時（例如 dialog 已關閉或已換題），以 seq 檢查後丟棄。
- **失敗不影響答題**：查詢失敗只在建議區顯示訊息，不改變題目狀態；可以再按一次重試。

### 4.7 舊檔處理（Q9）

使用者已確認**移除**以下舊的專用檔案（Q9）。新版通過驗收後，由調度者以獨立 commit 刪除；刪除前要再次確認沒有其他檔案引用它們：
- `src/ani-gamer-question.tsx`
- `src/service/gamer-api.ts`（只有本腳本使用）
- `src/assets/serviceicon_anime.svg`
- `dist/src/ani-gamer-question.js`
- `docs/ani-gamer-question-migration-plan.md`
- `docs/ani-gamer-question-multi-site-adaptation-plan.md`
- `docs/ani-gamer-question-ui-optimization-plan.md`

共用的 `component/`、`composable/`、`lib/` 仍有其他腳本使用，**不刪除**。

## 5. 使用者決議（2026-12-04）

| # | 問題 | 決議 |
| --- | --- | --- |
| Q1 | 是否維持「只能手動點選送出」，不提供自動答題？ | 是（r4 起可手動查閱建議答案，見 §4.8；仍不自動送出） |
| Q2-a | 主站兩個側欄（展開抽屜與收合列）都掛入口？ | 都掛 |
| Q2-b | 論壇首頁（React 新版）掛在側欄動畫瘋項目後面，還是改用浮動按鈕？ | 掛在側欄，被移除時自動補回，補回次數有上限 |
| Q2-c | 論壇 B/C 頁：`.TOP-btn` 存在時才掛？ | 是 |
| Q3 | 加入 `@noframes`，並移除 generic fallback？ | 是 |
| Q4 | 移除每次載入時的「功能載入成功」toast？ | 移除 |
| Q5 | 答題後怎麼關閉 dialog？ | **使用者指示：答題完成後顯示倒數並自動關閉**（5 秒，見 4.3） |
| Q6 | 取題或網路失敗時提供「重新取題」按鈕（只 GET）？ | 提供；伺服器明確回傳 `error` 或 `nologin` 時，以及送答後，都不提供 |
| Q7 | 沿用 `@name` 與 `@namespace`，讓 Tampermonkey 視為同一支腳本，版本號升為 `2.0.0`？ | 是 |
| Q8 | 新增 Tampermonkey 選單「開啟動畫瘋答題」作為備援入口？ | 新增，且只加這一項 |
| Q9 | 新版完成後，舊的專用檔案怎麼處理？ | **使用者指示：移除**（見 4.7） |
| Q10 | 已登入時的回應格式（成功、已答過、答錯、逾時）與 `.TOP-btn` DOM 如何驗證？ | 實作後由你在登入的瀏覽器實測一次；我方只觀察 GET，不代為送答 |
| Q11 | 論壇入口的圖示 | 主站用官方 `icon-ani` class；論壇用自有簡單圖示加文字，以便和官方動畫瘋入口區分 |
| Q12 | 送答中關閉 dialog 怎麼處理？ | 允許關閉；背景等待回應，**結果以吐司訊息顯示**（使用者確認） |
| Q13 | 未登入時入口顯示規則（使用者確認） | 一律依「目標節點是否存在」決定：主站和論壇首頁未登入也掛，點開顯示「請先登入」；B/C 頁未登入沒有 `.TOP-btn`，所以不掛（可用選單開啟） |
| Q14 | 暗色模式：dialog 跟隨網站主題，還是跟隨 `prefers-color-scheme`？ | 先跟隨 `prefers-color-scheme`；網站主題的偵測方式待實測 |
| Q16 | 「查閱建議答案」的預設行為 | **使用者確認**：按鈕一直存在，按下才查詢與顯示 |
| Q17 | 往回比對的範圍 | **使用者確認**：只看創作列表第 1 頁（最近約 10 篇） |
| Q15 | 發布與更新來源 | **使用者指示：不用處理**。不加 `@updateURL`；README 只寫手動安裝方式 |

## 6. 驗收（實作階段）

- **靜態**：`node --check`；metadata 沒有多餘的 `@grant`；全檔沒有 `innerHTML` 用到伺服器資料；沒有 `console.log` 輸出回應內容。
- **實站、未登入**：使用 Playwright 並注入 GM stub。
  - stub 要記錄每次呼叫，並由 Node 端代發 GET 或回傳 mock。**送答 URL 一律不轉發**，並且斷言未登入情境下送答呼叫為 0 次。
  - 主站與論壇首頁：
    - 在 1920、1440、1024 三種寬度下，至少有一個可見入口。
    - 在 390 寬度下，打開漢堡選單或抽屜後看得到入口（實測時兩個側欄連結在此寬度預設都不可見）。
    - 從收合列與抽屜點擊入口後，dialog 都能正常顯示。
  - B/C 頁未登入時不掛入口，也沒有錯誤迴圈。
  - stub 要實作 `GM_registerMenuCommand`；由測試觸發選單 callback，確認可以開啟 dialog。
  - 用鍵盤 Tab 聚焦入口，按 Enter 或 Space 能開啟 dialog。
  - 開啟 dialog 時顯示「請先登入」。
  - 開啟 dialog 前後，`document.head` 的樣式數量不變。
- **Mock**（以 stub 回傳）：
  - 取題情境：成功、已答過、`nologin`、非 JSON、timeout、seq 過期（關閉後才到的回應）。
  - 送答情境：成功（有或沒有 `ok`、`gift`）、`error`、timeout、非 2xx、非 JSON、送出中關閉 dialog（結果以 toast 顯示）、送出中關閉後再開啟（顯示「送答中…」，且取題呼叫為 0 次）。
  - 送答後顯示從 5 秒開始的倒數，倒數到 0 時自動關閉；提早手動關閉後計時器已清除，下一次開啟不受影響。
  - 斷言：點選前送答呼叫為 0 次；點選後恰好 1 次；連點兩下仍為 1 次。
  - 在 mock token 放一個固定的假值，斷言它沒有出現在 console 與 DOM。
  - （只在論壇首頁）手動移除入口節點，以及整個替換 `aside`，確認都會補回，且補回次數有上限。主站與 B/C 頁不要求補回。
  - Esc、backdrop、關閉按鈕都能關閉 dialog，焦點回到入口；在論壇首頁的抽屜中點入口時，觀察 Base UI 的焦點限制是否和 dialog 衝突。
- **查閱建議答案（§4.8）**：
  - 未按按鈕時，對 `home.gamer.com.tw` 的請求為 0 次。
  - 用實站未登入抓取今天的文章，並以 mock 題目比對成功；題目不同時顯示「找不到相符題目」。
  - 選項順序打亂後，仍能依選項文字對應到正確選項。
  - 列表或文章回應為非 2xx、非預期 HTML、timeout 時，顯示錯誤，且答題流程不受影響。
  - XSS：來源文字以文字顯示；以 mock 確認來源內的 script 不會執行。
  - 顯示建議後送答呼叫仍為 0 次，焦點也不會移到選項上。
  - 查詢中關閉 dialog 或重新取題，晚到的結果不會寫入。
- **登入實測**：由使用者在 Tampermonkey 執行一次（Q10）。
