# T327 審查報告：查閱建議答案（v2.1.0）

- 審查者：gq-hint-review（Worker，T327）；日期：2026-12-05
- 對象：`git diff HEAD`（HEAD 98db4a9）中的 `gamer-question/gamer-question.user.js`、`gamer-question/README.md`；實作者自測 `hint-*` 只作參考，未沿用。
- 依據：SPEC r4 §4.8、§6「查閱建議答案」、Q16、Q17；2.0.0 既有審查（`review-report.md`）。

## 結論

**沒有阻擋合併的問題（無「高」級）。** 安全面、請求層重構、race 處理都符合 SPEC。有 1 項建議修正（中低），其餘為「可不修」。

| 項目 | 結果 |
| --- | --- |
| 獨立自測 `review-hint-selftest.mjs`（含實站） | **108 PASS / 0 FAIL**，8 項觀察 |
| 實站未登入（只 GET、不帶 cookie） | 列表第 1 頁 10 篇全部是動漫通；**10/10 篇**以打亂選項的 mock 題目比對正確 |
| /tmp 鏡像跑既有 `review-selftest.mjs` | 155/157；失敗的只有 `@version 2.0.0`、`@connect 只有 ani.gamer.com.tw` 兩條 metadata 預期變更，**無回歸** |
| 送答 URL 網路層嘗試 | 0（兩支腳本都是） |

## 發現

分級＝可能性×影響。

### 應修

**M1（中低）：無法解析的文章會以 `null` 快取，之後「重試」也不會重新下載**
- 位置：`gamer-question.user.js:551-556`（`articleCache.set(item.sn, article)`，`article` 可能是 `null`）；README.md:25「失敗不影響答題，可以再按一次重試」。
- 情境：文章 HTTP 200 但當下內容不完整，例如 X洨妹 剛發文還在編輯、缺 `A:` 行，或回到登入、維護等非預期頁面。第一次顯示「來源格式無法解析」後，在同一個頁面裡無論按幾次「重新查閱建議答案」都不會再抓這篇，只能重新整理頁面。非 2xx 和逾時不會進快取，不受影響。
- 重現：`node review-hint-selftest.mjs --no-live`，看 `[errors] 文章當下無法解析（null 被快取）後再按重試` 的觀察：`{"first":"來源格式無法解析","retry":"來源格式無法解析","articleFetches":1}`（第二次的 route 已改回正確內容，但沒有被請求）。
- 可能性：低到中（只在 00:05 前後、發文剛出現時較可能發生）。影響：低到中（建議功能在這個頁面暫時失效，答題不受影響），而且和 README 的「可以再按一次重試」不一致。
- 建議：只快取解析成功的結果（`if (article) articleCache.set(...)`）；或者保留 `null` 快取，但每次按鈕查詢都重新抓今天那篇。修改後 SPEC §4.8 的「不重複請求」仍然成立，因為成功的文章依然會快取。

### 可不修

**L1（低）：缺少某個選項時沒有判定為格式錯誤**
- 位置：`gamer-question.user.js:515`。`options` 是稀疏陣列，例如缺 `1.` 但有 `4.` 時，`length === 4`，而 `every` 會跳過空位。
- 結果：顯示「找不到相符題目」，而不是「來源格式無法解析」。如果答案剛好指到缺少的選項，正規化後會變成空字串，對不上任何非空選項，所以**不會給出錯誤建議**。
- 重現：自測 `[parse/normalize] 缺選項 1（稀疏陣列）` 的觀察。修法：`[0,1,2,3].every((i) => options[i])`。

**L2（低）：題目跨行時只取第一行**
- 位置：`gamer-question.user.js:502`。如果「問題：」後面還有延續行，就會比對失敗，顯示「找不到相符題目」。這屬於安全的失敗方式，不會給出錯誤建議。實站 10 篇都只有一行。

**L3（低）：標題格式稍有變化就整篇略過**
- 位置：`gamer-question.user.js:455`。regex 頭尾都錨定，例如「[動畫瘋]11/28 動漫通 (修正)」會被排除；全形括號經過 NFKC 後可以接受。列表中完全沒有符合項目時，會顯示「來源格式無法解析」（`:546`）。這和 SPEC「title 符合」一致，只記錄下來。

**L4（低）：今天那篇發生網路錯誤時，不會改試其他篇**
- 位置：`gamer-question.user.js:553` 的 `await` 例外會直接跳到 catch。這種情況會顯示「查閱建議答案失敗：…」，可以重試。SPEC 沒有要求這時改試其他篇，所以接受。

**L5（低，既有）**：`console.debug`（`:897`）是 2.0.0 已有的論壇補回上限提示，不含回應內容。

## 重點逐項確認

1. **安全**
   - `DOMParser` 只用一次（`:467`），解析出的節點沒有插入頁面或 shadow root。實測 `<script>`、`<img onerror>`、`<iframe src=javascript:>`、`<svg onload>`、`<style>` 內的 `url()` 都**未執行，也未發出請求**。
   - 取文字時排除 `script`、`style`、`noscript`、`template`。
   - 輸出只用 `textContent`。顯示的答案文字取自**目前題目的選項**，不是來源文章；日期取自 regex 抓到的數字。
   - 連結＝`HINT_ARTICLE_PREFIX`＋`/^\d{1,12}$/` 驗證過的 sn，並設 `target=_blank rel="noopener noreferrer"`。`../`、`123abc`、`javascript:` 這類 csn 一律不會發出請求。
   - 列表與文章都帶 `anonymous: true`，而且是 GET、`timeout` 10000；列表另帶 `nocache`。
   - 沒按按鈕時，對 api／home 的請求是 0 次。
   - 建議區的程式碼沒有 `focus()`、`submitAnswer`、`token`，也沒有改寫 `state.phase`。實測焦點停在按鈕上（包含用鍵盤 Enter 觸發），POST 為 0 次。
2. **比對**
   - 已實測：NFKC 加上小寫、去空白（全形英數、冒號、問號、句點）；選項打亂後依文字對應；正規化後重複的選項不給建議；只差一字的題目不比對。
   - 以台灣時間判斷今天：瀏覽器設 UTC 12/05 16:30 時，正確先抓 12/06 那篇。
   - 順序是今天那篇，再依列表順序，命中即停止；只看前 10 項；每篇只抓一次；成功的結果會快取。
3. **Race**
   - 查詢中連按只會發出 1 次請求。
   - 關閉 dialog 會 abort 請求，晚到的 onload 不會產生作用。
   - 換題後，即使舊文章晚到、內容剛好符合新題，也不會寫入，也不會進快取（之後重新查詢可以正確比對）。
   - 查詢中送答會 abort 建議請求；POST 只送 1 次，結果正常顯示。
   - loading、結果畫面沒有建議按鈕。
4. **`gmJson`→`gmRequest` 重構**
   - 取題 GET 與送答 POST 的 details key 集合和 2.0.0 完全相同，也沒有誤帶 `anonymous`。
   - POST 在 dialog 關閉後不會被 abort，逾時時 toast 顯示「送答結果不明」。
   - GET 逾時、非 JSON，以及 POST 非 2xx、成功的情況都正常。既有 157 項回歸測試沒有新失敗。
5. **README**：內容正確（API、anonymous、最多 10 篇、快取、只顯示不送出、驗證指令）。唯一不一致是 M1 提到的「可以再按一次重試」。
6. **Metadata**：`@version 2.1.0`；`@connect` 恰為 ani／api／home 三個；`@grant` 只有兩個；新增 `@updateHistory 2.1.0`，舊紀錄保留；沒有 `@updateURL`。

## 產出與重跑

- `review-hint-selftest.mjs`：自寫 GM stub，逐次記錄 details，可以手動控制回應時機；實站只依白名單由 Node 代發，送答 URL 由 route 攔下並計數。
  - `node review-hint-selftest.mjs`（含實站）
  - `node review-hint-selftest.mjs --no-live`（只跑 mock，結果 90/0）
  - `--only=<測試名稱片段>`
- `review-hint-selftest-output.txt`、`review-hint-selftest-result.json`：本次含實站的結果（108/0；實站代發列表 12 次、文章 20 次；白名單拒絕 0 次）。
- `review-hint-regression-mirror-output.txt`：/tmp 鏡像跑既有 `review-selftest.mjs` 的輸出（155/157，只有兩條 metadata 預期失敗）。
