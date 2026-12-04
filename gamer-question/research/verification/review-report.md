# T281 審查報告：巴哈答題原生 JS 腳本（gamer-question.user.js v2.0.0）

- 審查者：gq-verify（pane w3H:p8），2026-12-04
- 對象：未提交的 `gamer-question/gamer-question.user.js`（649 行）、`gamer-question/README.md`；基準 HEAD 9d0091a、SPEC r3
- 獨立實測：`review-selftest.mjs`（自寫 Playwright + GM stub，可手動控制回應時機），輸出 `review-selftest-output.txt`、`review-selftest-result.json`；輔助探查 `review-hydration-probe.mjs`、`review-timing-probe.mjs`（各自有 `*-result.json`），截圖 `review-*.png`
- 安全：實站只在未登入狀態以 Node `fetch` 代發取題 GET（不帶 cookie，共 8 次）；送答一律只回 mock，另以 route 攔截送答 URL 並計數，**網路層嘗試 0 次**

## 結論

**可以進入使用者登入實測（Q10），沒有阻擋性問題。** 安全、狀態機、送答防重複、計時器清除、補回上限都和 SPEC 一致，實測也符合預期。下面列出的都是中低風險項目。其中「應修」共 3 點（M1、L1、L2），改動都很小。

實測結果：147 項中 145 項 PASS。2 項 FAIL 都是刻意設計的**假想或模擬情境**（見 M1、L3），不是一般使用情境的回歸。

## 發現（可能性 × 影響）

### 應修

| # | 等級 | 問題 | 位置 | 重現 |
| --- | --- | --- | --- | --- |
| M1 | 中（可能性低 × 影響中） | 停止監看的條件是 `mainDone \|\| top.mounted > 0`。只要同一頁先出現 `p.TOP-btn`，就會立刻停止監看，之後才出現的主站側欄永遠不會掛上。目前未登入的 www 沒有 `TOP-btn`（實站 `topBtn:0`），但 SPEC §3-2 指出已登入時的 DOM 尚未實測；如果已登入的 www 或其他頁面同時有舊頂列和新側欄，側欄入口就會消失。建議改成「頁面上偵測到的每一種目標都完成」才停止，或讓 TOP-btn 掛上後不影響主站側欄的判斷。 | `gamer-question.user.js:623` | `node review-selftest.mjs --no-live --only=mount-main-topbtn-first`：fixture 先有 `p.TOP-btn`，1.5 秒後才出現側欄 → `{"top":1,"side":0}` |
| L1 | 低（可能性高 × 影響低） | 主站入口是沒有 `href` 的 `<a>`，網站 CSS 也沒有替它設定 `cursor`，實站量到的 `cursor` 是 `auto`，滑鼠移上去不會顯示手指。論壇入口因為沿用了官方 class，所以是 `pointer`。建議在主站入口加上 `style="cursor:pointer"`（B/C 頁的入口已經這樣做）。 | `gamer-question.user.js:534` | 實站 live：`www 1440/1024/1920` 的入口 `cursor:"auto"`；`forum-home` 是 `"pointer"`（`review-selftest-output.txt`） |
| L2 | 低（可能性高 × 影響低） | 鍵盤使用者送答或按「重新取題」後，`render()` 用 `replaceChildren` 移除了原本有焦點的按鈕，焦點掉到 `BODY`。Esc 仍然可以關閉 dialog（已實測），但螢幕閱讀器和鍵盤使用者會失去目前的位置。建議在 render 之後，把焦點移到結果區或「關閉」按鈕。 | `:309`（`render`）、`:419`、`:429` | `--only=submit-enter`、`--only=get-variants` 的 OBS：送出或重新取題後 `active=BODY` |

### 可不修（列入觀察或後續）

| # | 等級 | 問題 | 位置 | 說明與重現 |
| --- | --- | --- | --- | --- |
| L3 | 低 | 掛載排程依賴 `requestAnimationFrame`，而背景分頁會暫停 rAF；30 秒停止監看的計時器則是 `setTimeout`，背景分頁仍會執行。若目標在 document-idle 之後才出現，使用者又在 30 秒後才切到該分頁，入口就不會掛上。**實站探查（`review-timing-probe`）顯示 www 兩個側欄與論壇首頁兩個 aside 在 DOMContentLoaded 時都已存在**，第一次同步執行就會掛上，所以實際風險只剩已登入 B/C 頁（`TOP-btn` 由 jQuery 晚注入，時間未實測）。可以選擇在 timeout callback 中停止前同步再執行一次 `run()`。 | `:630`、`:637-639` | `--only=mount-main-hidden-tab`（模擬 rAF 暫停 31.5 秒）→ 入口 0 |
| L4 | 低 | 論壇首頁本身就有 React hydration 錯誤 #418（對照組沒有腳本也會發生），React 會在 client 端重繪 aside，所以第一次掛上的入口一定會被換掉一次，並占用 2 次補回額度（兩個 aside），每分鐘只剩 3 次。實測切換側欄展開／收合 6 次，**aside 都沒有被替換**，不會消耗額度，所以目前夠用。腳本在 DCL 時插入節點會讓 #418 的參數從 `text` 變成 `HTML`，但錯誤本來就會發生，沒有額外影響。 | `:596-603`、`:614` | `review-hydration-probe-result.json`；live OBS「連續切換側欄 6 次」都是 `asides:["0","1"]` |
| L5 | 低 | 結果的倒數文字位在 `main[aria-live=polite]` 內，每秒更新都會被朗讀；結果區塊又同時有 `role=alert`，可能重複朗讀。5 秒自動關閉也不符合 WCAG 2.2.1 可調整時間的建議，但這是使用者 Q5 的指示。 | `:220`、`:297`、`:302`、`:328` | 靜態審查 |
| L6 | 低 | 取題失敗時，HTTP 非 2xx 和回應格式異常也都用「載入問題失敗，**請檢查網路連線**」當標題，文字會誤導。內文有正確顯示 `HTTP 500`／格式異常。 | `:395` | `--only=get-variants` |
| L7 | 低 | 伺服器回應「已答過」（取題 `error`）時仍顯示「重新取題」，重新取題得到的結果一定相同。這符合 SPEC（取題失敗就提供），只是按鈕沒有作用。 | `:290` | `--only=get-variants` |
| L8 | 低 | README 安裝步驟 2–3 說「新增腳本」，步驟 4 又說已裝舊版時「直接覆蓋舊腳本內容」。建議把步驟 4 移到前面，或改成「已裝舊版時請編輯舊腳本，不要新增」，避免使用者以為要先新增再覆蓋。 | `README.md:30-32` | 文件審查 |
| L9 | 低 | 「重新取題」的同一個節點被連點兩下時（程式觸發），會先 abort 一次 GET 再發出新的 GET。只有 GET、沒有副作用。 | `:290`、`:373-375` | `--only=stale-get` OBS |
| 註 | — | 主站第一次造訪時會出現網站的 driver.js 導覽遮罩，會攔截點擊和 Tab；關閉後，真實滑鼠點擊在 1920／1440／1024 都正常。實作者自測在 1024 時「實際點擊失敗」，原因是這個遮罩，不是腳本問題。 | — | live OBS「已關閉網站 driver.js 導覽遮罩」 |

## 逐項符合度（SPEC r3）

| SPEC | 結果 | 依據 |
| --- | --- | --- |
| 4.1 Metadata：grant 最少、`@connect`、`@noframes`、author Vanisoul、2.0.0、沿用 name/namespace、保留 updateHistory、無 updateURL | 符合 | static 檢查全部 PASS；iframe 內不掛入口、不註冊選單（`iframe-guard`） |
| 4.2 `gmJson`：timeout 10000、各種錯誤都會 settle、`JSON.parse` 包 try、檢查 status、GET `nocache` | 符合 | `get-success`、`get-variants`、`submit-variants`（timeout／error／abort／500／status 0／非 JSON／null／陣列） |
| 4.2 安全：不 log 回應、token 不進 DOM 或 console、不讀 userid | 符合 | 假 token 在題目顯示和送答後都不在 DOM（含 shadow）與 console；程式碼沒有 `userid` 字樣 |
| 4.2 取題 seq，abort 後晚到或過期的回應一律忽略 | 符合 | `stale-get`：abort 後回應仍晚到、新舊順序顛倒、關閉後才到，都不會改寫狀態，也不會重新開啟 dialog |
| 4.2 送答不 abort、各種結果的文案、結果不明 | 符合 | `submit-close-toast` 確認關閉後 POST `aborted:false`；`submit-variants` 13 種情境 |
| 4.2 nologin：固定登入連結、不顯示重新取題 | 符合 | `get-variants` |
| 4.3 狀態機：開啟中只移動焦點；送答中重開顯示「送答中…」且不取題；關閉時以 toast 顯示結果並回到 idle | 符合 | `submit-close-toast`、`submit-reopen-result`、`countdown-leak` |
| 4.3 只送一次：雙擊、Enter 連按 4 次加 Space，POST 都只有 1 次 | 符合 | `submit-once`、`submit-enter` |
| 4.3 5 秒倒數、每秒更新、手動關閉時清除計時器，取題階段不倒數 | 符合 | `submit-once`、`countdown-leak`、`get-success` |
| 4.4 主站兩個側欄、不掛在漢堡列、冪等、30 秒停止 | 大致符合，有 M1 | `mount-main`、`mount-main-late` |
| 4.4 論壇首頁：持續監看、補回、每分鐘 5 次上限後停止、只印一次 debug | 符合 | `forum-home`（移除 li、只移除 a、替換 aside 都會補回；第 6 次起停止） |
| 4.4 B/C：只掛在 `p.TOP-btn`、使用 `gq-topbtn`、未登入不掛 | 符合 | `forum-bc`、實站 B/C 未登入 |
| 4.5 單例 Shadow DOM、`aria-labelledby`、Esc／backdrop／×／關閉按鈕關閉後焦點回入口；點 dialog 內部不關閉 | 符合 | `a11y-close` |
| 4.5 textContent 輸出 | 符合 | `xss`：`<img onerror>` 以文字顯示，沒有執行 |
| 4.5 入口可及性：Tab 可到達、Enter／Space 開啟、Space 不捲動 | 符合 | `a11y-close` |
| 4.5 版面：<600 全螢幕單欄，其他寬度 2 欄；不截斷；head 樣式數不變；暗色 | 符合 | `layout`、`get-success` |
| 4.6 只有一個選單 | 符合 | `menu` |
| §6 實站：1920／1440／1024 可見並可真實點擊；390 開抽屜後可見；Base UI 抽屜中 Tab 焦點留在 dialog | 符合 | live 全部 PASS（www 需先關閉 driver.js 遮罩） |
| README | 大致正確，有 L8 | 功能、錯誤處理、權限、隱私、限制的描述都和程式一致 |

## 重現指令

```bash
cd gamer-question/research/verification
node review-selftest.mjs            # 靜態 + mock + 實站（未登入、只 GET）
node review-selftest.mjs --no-live  # 不連實站
node review-selftest.mjs --only=mount-main-topbtn-first   # M1
node review-hydration-probe.mjs     # L4 對照
node review-timing-probe.mjs        # L3 風險評估
```

環境註記：在這個 headless Chromium 中，瀏覽器啟動後前幾秒開的頁面，`requestAnimationFrame` 不會觸發（與腳本無關，已透過交換頁面順序確認）。所以 harness 會先暖機，等 rAF 開始觸發後才開始測試。

## 第 2 輪（修正後核對，2026-12-04）

核對範圍：user.js 修正後的版本（672 行）與 README。重跑 `review-selftest.mjs`（靜態、mock 與實站未登入），共 **153/154 PASS**。送答 URL 在網路層的嘗試為 0 次；實站代發 GET 8 次。斷言的更新與新增：
- L7 改為新行為：已答過時**不提供**「重新取題」。
- L6 斷言改為新標題「伺服器回應異常」。
- 新增 `r2-focus`、`r2-retry-focus`、`r2-bc-30s` 三組情境。

### 各項核對

| 項目 | 結果 | 依據 |
| --- | --- | --- |
| M1 | 已落實。`:643` 只依 `mainDone` 停止；TOP-btn 不再提早停止監看。B/C 頁會監看到 30 秒，期間 TOP-btn 重繪會補回，30 秒後就停止，不會一直跑下去。 | `mount-main-topbtn-first` 由 FAIL 轉為 PASS；`r2-bc-30s` 的 `{n0:1,n1:1,n2:0}` |
| L1 | 已落實（`:553` `cursor:pointer`） | 靜態審查 |
| L2 | 已落實，而且**不會搶焦點**：只有在焦點原本就在 dialog 內時才移動（`:314`）。dialog 關閉後結果才到時，焦點仍留在使用者移去的頁面元素；用滑鼠開啟時，題目到達也不會把焦點移到選項。但引出回歸 R1，見下方。 | `r2-focus` 全部 PASS |
| L3 | 已落實（`:660` 逾時前同步再跑一次） | `mount-main-hidden-tab` 由 FAIL 轉為 PASS |
| L5 | 已落實：移除 `role=alert`，倒數設為 `aria-live="off"` | `r2-focus` |
| L6 | 已落實：http／parse 改用「伺服器回應異常」（`:411`） | `get-variants` |
| L7 | 已落實：nologin 與伺服器 `error`（例如已答過）不提供「重新取題」；網路錯誤、逾時、HTTP 錯誤、格式異常則提供。**和 Q6 一致**：Q6 的「取題失敗」指的是可以重試的失敗。伺服器明確拒絕時重試結果也不會改變，而且關閉再開本來就會重新取題，所以不算偏離 SPEC。建議調度者之後在 SPEC 4.3-5 補一句說明（非必要）。README 第 22–23 行已經同步。 | `get-variants` |
| L8 | 已落實：README 的安裝步驟分成「已安裝舊版」和「沒有舊版」兩種情況 | 文件審查 |
| L4、L9 | 依指示不修 | — |

### 剩餘的高／中問題

| # | 等級 | 問題 | 位置 | 重現 |
| --- | --- | --- | --- | --- |
| R1 | **中**（可能性低～中 × 影響高） | L2 修正引出的回歸。鍵盤使用者按「重新取題」後，`loading` 畫面的 render 把焦點移到「關閉」；題目到達後，`question` 畫面的 render 又依 `:320` 把焦點移到**選項 A**。這時只要多按一次 Enter（雙擊鍵盤、按住 Enter 自動連發，或以為還沒反應又按一次），就會**直接送出 A**。一天只能答一次，送出後無法撤回，和 SPEC §1「由使用者手動選答」的本意衝突。建議在 question 畫面不要把焦點移到選項，改移到題目文字（`tabindex=-1`）或選項群組容器，讓使用者再按一次 Tab 才進入選項。 | `gamer-question.user.js:320` | `node review-selftest.mjs --no-live --only=r2-retry-focus`：timeout →（鍵盤）重新取題 → 題目到達後 `active=shadow:BUTTON.opt` → 再按 Enter → `posts:1` |

### 其餘觀察（低，可不修）

- 焦點在選項上時連按兩次 Enter，第 1 次送出後焦點移到「關閉」，第 2 次會把 dialog 關掉。送答仍只送 1 次，結果改用 toast 顯示，符合 Q12，沒有風險。
- 測試修正：`r2-focus` 一開始偶爾失敗，原因是測試自己的時序：Esc 關閉後，close 事件會把焦點還給入口，在這之前就移動了焦點。已在測試中等 close 事件處理完再移動焦點，不是腳本問題。

結論：**除了 R1 以外，第 1 輪的修正都已落實，沒有其他回歸。R1 應修，修完後重跑 `--only=r2-retry-focus` 就能確認。**

## 第 3 輪（最後核對，2026-12-04）

核對範圍：user.js 修正後的版本（682 行）。重跑全套 `review-selftest.mjs`（靜態、mock 與實站未登入），共 **157/157 PASS**；送答 URL 網路層嘗試 0 次，實站代發 GET 8 次。斷言更新：`r2-focus` 與 `r2-retry-focus` 改成新的預期，也就是焦點要落在 dialog 內的狀態或結果節點，並把第 2 輪的觀察項改成正式斷言。

| 項目 | 結果 | 依據 |
| --- | --- | --- |
| R1：題目畫面的焦點 | 已落實。`:258` 的題目文字 `p.q#gq-q` 設為 `tabindex=-1`，`:273` 的選項群組加上 `aria-describedby="gq-q"`。`:328` 題目畫面的焦點目標改成 `.q`，不會再落在選項上。鍵盤按「重新取題」、題目到達後，焦點在 `P.q`；再按一次 Enter，POST 仍是 0 次。 | `r2-retry-focus` |
| 追加：送答中／結果畫面的焦點 | 已落實。`:278`、`:299` 的 `[data-gq-focus]` 設為 `tabindex=-1`，`:330` 把焦點移到這兩個節點。在選項上連按 2 次 Enter，POST 只有 1 次，dialog 也沒有被誤關（焦點在 `P.status`）；結果畫面的焦點在 `DIV.box`。 | `r2-focus`、`r2-retry-focus` |
| 回歸 | 沒有回歸。用滑鼠開啟時焦點不會被移動；dialog 關閉時結果才到，不會搶焦點；Esc、backdrop、× 和「關閉」都能關閉，焦點也會回到入口。倒數、單次送答、補回上限、實站 1920／1440／1024／390 全部通過。 | 全套 PASS |
| SPEC 第 118、190 行（L7 同步） | 和程式一致：網路錯誤、逾時、HTTP 錯誤、格式異常（`:411-413`）與欄位缺漏（`:431`）都提供「重新取題」；伺服器 `error` 和 `nologin` 不提供；送答後的畫面沒有這個按鈕。README 第 22–23 行也一致。 | 靜態審查與 `get-variants` |

### 剩餘的高／中問題

**沒有。** 第 1 輪列為「可不修」的 L4、L9 維持原判斷，目前都沒有新增的風險。

小提醒（低，不影響驗收）：`tabindex=-1` 的題目和結果節點沒有自訂 `:focus-visible` 樣式，鍵盤移入時會使用瀏覽器預設的外框，只影響外觀。

結論：**審查通過，可以交給使用者做登入實測（Q10）。**
