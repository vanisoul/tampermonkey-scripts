# 巴哈動畫瘋答題 2.2.0

## 名稱與設定遷移（2026-12-05）

本版統一腳本顯示名稱與 `@namespace` 為 `https://github.com/vanisoul/tampermonkey-typescript`。Tampermonkey 可能視為另一支腳本；請先備份舊設定、停用或刪除舊版，再安裝新版並重新設定。GM Storage 不會自動跨腳本遷移；腳本內部儲存鍵不變，ANIHK 的同站 localStorage 快取也不變。以下舊版升級／沿用設定的敘述若與本節衝突，以本節為準。

油猴選單最後一項為「贊助」，點擊才會以 `GM_openInTab` 另開新分頁到 https://p.ecpay.com.tw/599195F；不會自動連線或開啟付款頁，不會自動付款。


在巴哈姆特主站（www.gamer.com.tw）與論壇（forum.gamer.com.tw）加上「動畫瘋答題」入口。點開後取得當日題目，由你**自己點選**答案送出，再顯示結果。

- 單一檔案：[`gamer-question.user.js`](./gamer-question.user.js)，原生 JavaScript，沒有任何 runtime 依賴，也不需要建置。
- 規格：[`SPEC.md`](./SPEC.md)（r4，已確認）。
- 作者：Vanisoul；授權：MIT。

## 功能

- **入口位置**
  - 主站：左側欄「動畫瘋」項目後面。展開抽屜與收合圖示列**兩處都會掛**，因此在 1024–1440px 寬度下也看得到。
  - 論壇首頁（React 新版）：側欄「動畫瘋」項目後面，收合列與展開抽屜都會掛。圖示是自有的「答」字方框，和官方動畫瘋入口區分。如果網站重新繪製側欄、把入口移除，腳本會自動補回（每分鐘最多 5 次）。
  - 論壇 B/C 頁（舊版頂列）：只在頂列按鈕區 `p.TOP-btn` 存在時（通常是已登入）掛上。
  - Tampermonkey 選單「開啟動畫瘋答題」：入口沒有出現時的備援。
- **答題流程**
  1. 點入口後開啟對話框，並以 GET 取得題目，顯示作品名、題目與 A–D 四個選項。選項文字會完整換行顯示。
  2. 你點選一個選項後才會送出答案。送出後所有選項立即停用，連點也只會送出一次。
  3. 顯示結果，結果下方從 5 秒開始倒數，倒數結束自動關閉；也可以提早用「關閉」、×、Esc 或點對話框外側關閉。
- **查閱建議答案**（v2.1.0）
  - 題目畫面的選項下方有「查閱建議答案」按鈕。**不按就不查詢**，也不會連到任何來源網站。
  - 按下後讀取巴哈小屋 X洨妹（`blackxblue`）每天發表的「[動畫瘋]MM/DD 動漫通」創作：先取今天（台灣時間）那一篇，題目對不上時再依序比對創作列表第 1 頁的其餘文章（最多 10 篇）。
  - 題目文字正規化後（去除空白；全形與半形、大小寫視為相同）必須完全相同；答案依「文章中第 n 個選項的文字」對應到目前題目的選項，不直接用編號，所以選項順序不同也能對上。
  - 比對成功時顯示「建議答案：B. 狗派（來源：X洨妹 12/05）」與來源文章連結，並在對應選項加上「建議」標示。**只顯示，不會自動送出，也不會把焦點移到選項上**，仍要你自己點選。
  - 比對失敗顯示「找不到相符題目」；來源格式改變顯示「來源格式無法解析」；網路錯誤、逾時或 HTTP 錯誤會顯示原因。失敗不影響答題，可以再按一次重試。
  - 已讀過的文章在同一個頁面內會快取，不重複下載；查詢中關閉對話框或換題時，晚到的結果會直接丟棄。
  - 建議答案來自第三方創作者，可能有誤或晚發表，請自行判斷。
- **錯誤處理**
  - 未登入：顯示「請先登入巴哈姆特」與登入連結。
  - 伺服器拒絕取題（例如今日已答過）：照原文顯示伺服器訊息，不提供「重新取題」（結果不會改變）。
  - 網路錯誤或逾時：顯示「載入問題失敗，請檢查網路連線」；HTTP 非 2xx 或回應格式異常：顯示「伺服器回應異常」或「題目格式異常」。這些情況都提供「重新取題」按鈕（只會重新 GET）。
  - 送答失敗或結果不明（逾時、網路錯誤、HTTP 非 2xx、回應不是 JSON）：顯示「送答結果不明，請勿重複作答，請至動畫瘋確認」，不提供重答。
  - 送答中關閉對話框：背景會繼續等待結果，結果到達時以右下角提示訊息顯示。送答中重新開啟入口會顯示「送答中…」，不會重新取題。
- **外觀**：對話框與提示訊息都放在 Shadow DOM 內，不會在網頁 `<head>` 注入任何樣式。手機寬度（< 600px）全螢幕、選項單欄；暗色模式跟隨系統 `prefers-color-scheme`。

## 安裝（手動）

1. 瀏覽器先安裝 [Tampermonkey](https://www.tampermonkey.net/)。
2. 開啟 Tampermonkey 管理面板，先確認是否已安裝舊版 `ani-gamer-question`（v1.x 或 2.0.0）：
   - **已安裝舊版**：新版顯示名稱為「巴哈動畫瘋答題」，namespace 已統一。先停用或移除舊版，再重新安裝本檔。
   - **沒有舊版**：按「新增腳本」，把 `gamer-question.user.js` 的完整內容貼上，取代預設範本後儲存。
3. 重新整理巴哈頁面，確認左側欄出現「動畫瘋答題」。

本檔不指定 `@updateURL`／`@downloadURL`。直接貼上安裝者請手動更新；若日後從 Greasy Fork 安裝，更新位置由 Greasy Fork 提供，見根目錄 `GREASYFORK.md`。

## 權限說明

| Metadata | 用途 |
| --- | --- |
| `@match https://www.gamer.com.tw/*`、`@match https://forum.gamer.com.tw/*` | 只在巴哈主站與論壇執行 |
| `@grant GM_xmlhttpRequest`＋`@connect ani.gamer.com.tw` | 跨網域呼叫動畫瘋的取題與送答 API，需要帶上你在 ani.gamer.com.tw 的登入狀態 |
| `@connect api.gamer.com.tw`、`@connect home.gamer.com.tw` | 只在按下「查閱建議答案」時讀取 X洨妹 的創作列表與文章；以 `anonymous` 送出，不帶 cookie |
| `@grant GM_registerMenuCommand` | 註冊唯一一個選單「開啟動畫瘋答題」 |
| `@noframes` | 不在 iframe 內執行，避免重複掛載 |
| `@run-at document-idle` | 頁面載入完成後才執行 |

呼叫的網址：

- GET `https://ani.gamer.com.tw/ajax/animeGetQuestion.php`：取題，沒有副作用。
- POST `https://ani.gamer.com.tw/ajax/animeAnsQuestion.php`（`token`、`ans`）：送答，**只在你點選選項後送出一次**。
- 只在按下「查閱建議答案」時（都是 GET、不帶 cookie）：
  - `https://api.gamer.com.tw/home/v2/creation_list.php?owner=blackxblue&page=1&row=10`：X洨妹 的創作列表第 1 頁（JSON）。創作列表頁 `creation.php` 本身的 HTML 不含文章，是頁面 JS 呼叫這支 API 再渲染的，所以腳本直接讀 API。只接受標題符合「[動畫瘋]MM/DD 動漫通」、編號為純數字的項目。
  - `https://home.gamer.com.tw/artwork.php?sn=<數字>`：文章本文。以 `DOMParser` 解析，不插入網頁、不執行其中的 script；只讀 `#article_content` 的文字（排除 `<script>`、`<style>`），解析「問題：」「1.～4.」「A:n」三種行。

隱私：腳本不讀取 cookie，不使用 GM storage 或 localStorage，也不在 console 輸出 API 回應。答題用的 `token` 只存在程式記憶體中，不寫進網頁 DOM；回應中的 `userid` 不讀取也不保存。

## 行為與限制

- **不會自動答題**。整個腳本沒有任何自動送出的路徑；「查閱建議答案」只在你按下時查詢，而且只顯示。
- 每次開啟對話框都會重新取題；一天只能答一次，由伺服器判斷，已答過會直接顯示伺服器訊息。
- 結果訊息一律照伺服器原文顯示。沒有 `error` 視為「已送出答案」，有 `error` 以「送答結果」顯示 `msg`；腳本不比對文字判斷答對或答錯。
- 主站入口在 390px 等手機寬度預設看不到，要先點左上角選單打開側欄。
- 主站入口掛好後就停止監看；網站之後若重新繪製側欄，入口不會自動補回，可改用選單開啟。論壇首頁才有自動補回，且超過每分鐘 5 次就停止監看，同樣改用選單。
- 論壇 B/C 頁未登入時沒有 `p.TOP-btn`，不會出現入口；可用選單開啟（會顯示「請先登入」）。
- 主站收合列的懸停提示沿用官方 tippy（實測會自動綁定到收合列入口）；另有 `title` 屬性作為保底。
- **已登入狀態尚未實測**：成功、已答過、答錯、逾時的實際回應格式，以及論壇 B/C 頁已登入時 `p.TOP-btn` 的外觀，目前只依舊碼與公開資料推定（SPEC Q10）。
- 網站改版可能讓 selector 失效；失效時入口不會出現，但選單仍可使用。
- 建議答案依賴 X洨妹 的發文格式與巴哈創作列表 API；格式或 API 改變時會顯示「來源格式無法解析」或錯誤，答題本身不受影響。

## 驗證方式

### 自動自測（不登入、不送答）

```bash
cd gamer-question/research/verification
node --check ../../gamer-question.user.js
node impl-selftest.mjs            # 含未登入實站
node impl-selftest.mjs --no-live  # 只跑靜態與 mock
node hint-selftest.mjs            # 查閱建議答案：靜態 + mock + 未登入實站（今天文章）
node hint-selftest.mjs --no-live
```

- 需要既有的 Playwright module 與 Chromium（路徑寫在 `impl-selftest.mjs` 開頭）。
- 測試以 GM stub 取代 `GM_xmlhttpRequest`／`GM_registerMenuCommand`，並記錄每次呼叫。取題 GET 在實站情境由 Node 端以未登入狀態代發；**送答 URL 永遠不轉發**，只回 mock，另以 `route.abort()` 作第二道防線。
- 結果寫入 `research/verification/impl-selftest-result.json`，截圖也放在同一個資料夾。

### 登入後手動驗收（使用者執行一次）

1. 登入巴哈姆特後，依上方步驟安裝腳本。
2. 主站：在寬螢幕與 1024–1440px 寬度下確認左側欄可見入口，點開能看到題目。
3. 論壇首頁與任一 B/C 頁：確認入口位置與外觀，B/C 頁頂列按鈕不影響通知、訂閱等官方按鈕。
4. 自行選答一次，確認結果訊息與 5 秒倒數自動關閉；再次開啟應顯示「已答過」類訊息。
5. 若有異常，請記下畫面上的訊息文字（不要提供 cookie 或 token）。
