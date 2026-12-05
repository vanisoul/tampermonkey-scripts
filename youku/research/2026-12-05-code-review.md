# 優酷緩衝調整 2.0.0 程式與測試獨立審查（T324）

- 審查者：yk-codereview（pane w3N:p9），ORCHESTRATION_ID `orch-youku-20261205`
- 日期：2026-12-05；branch `feat/youku-native`；HEAD `03a3e22`（接手與完成時相同）
- 審查對象（未提交）：`youku/youku-buffer.user.js`（以下簡稱 U）、`youku/tests/harness.mjs`（H）、`youku/tests/youku-buffer.test.mjs`（T）、`youku/README.md`（R）
- 依據：`youku/SPEC.md` 2.0.0 定稿、評估稿、`research/**`、舊碼 `src/youku-buffer-time-change.tsx`（S）、`src/composable/use-value.ts`、`use-menu.ts`
- 方式：逐條比對 SPEC；在 Node v26.13.0 執行 `node --check` 與 `node --test`；在 `/tmp/yk-mut/` 副本做 45 個突變測試與 4 個行為探測（正式檔未改動）

## 結論

**通過，沒有高或中嚴重度問題。** 實作符合 SPEC 2.0.0 的每一條規定；測試確實在 `node:vm` 執行正式腳本本身，涵蓋測試策略 1–9。45 個突變裡有 42 個被測試抓到，存活的 3 個中有 2 個是等價突變（行為不變），1 個是測試資料選擇的小缺口（L3）。以下 7 項低嚴重度發現都是可選的改善，不影響驗收。

## 驗證結果

```
$ node --check youku/youku-buffer.user.js   → 通過
$ node --test youku/tests/                  → tests 58 / pass 58 / fail 0
$ grep -nE "innerHTML|insertAdjacentHTML|eval\(|new Function|alert|onPlaying|console\.|window\.|localStorage|setInterval|setTimeout|addEventListener|MutationObserver" youku/youku-buffer.user.js
203:      toast.timer = setTimeout(hideToast, TOAST_MS);
378:    document.addEventListener("keydown", onKeydown, true);
379:    document.addEventListener("fullscreenchange", onFullscreenChange);
381:    setInterval(applyBuffer, POLL_MS);
```

只有 1 個 `setTimeout`、1 個 `setInterval`、2 個 listener；沒有 `innerHTML`、`eval`、`alert`、`onPlaying`、`console`、observer。

### 突變測試（/tmp 副本，腳本 `/tmp/yk-mut/run.mjs`）

| 結果 | 突變 |
| --- | --- |
| 被殺（42） | POLL_MS 改成 1500、TOAST_MS 改成 5000、移除候選去重、只寫 `_core`、讀取改成 `_proxy` 優先、移除「值相同不寫」、移除「屬性存在才寫」、已存值允許 0、MIN 改成 9、MAX 改成 1801、放寬 regex、不 trim、shortcut 改用 `.length`、改成 bubble 階段、移除 repeat／229／metaKey／isComposing、移除大小寫不分、移除 SELECT／role textbox／contenteditable 屬性／composedPath、觸發時呼叫 `preventDefault`、移除 `clearTimeout`、全螢幕不排除 video、fullscreenchange 不搬移、選單註冊順序反向、refresh 不取消註冊、改值後不套用、移除 claimInstance、旗標可列舉、移除「已存的值無效」標示、載入時夾到範圍、載入時寫回 GM、移除啟動時立即套用、空字串顯示吐司、取整改成 floor、hideToast 不移除 host、移除 role、不檢查 finite、每輪重新註冊選單 |
| 存活（等價） | M43：`applyBuffer` 改成直接讀 `unsafeWindow.videoPlayer`（外層 try 已能吸收例外，屬防禦性重複）；M44：移除空 config 檢查（空物件本來就沒有目標屬性，不會寫入） |
| 存活（測試缺口） | M08：`Array.isArray` 改成真值檢查 → 見 L3 |

## 發現（依嚴重度）

### 高：無

### 中：無

### L1（低）重新註冊選單失敗時，會跳過立即套用與成功吐司

- 證據：U:311-315 順序是 `GM_setValue` → 更新 state → `refreshMenu()` → `applyBuffer()` → `showToast`，整段包在同一個 try。探測 P1（讓 `GM_registerMenuCommand` 丟例外）：
  ```
  P1 set= [["bufferTime",300]] 立即套用 maxBufferLength= 250 toast= null
  P1 1 秒後 maxBufferLength= 300 選單數= 0
  ```
  已經存檔，但沒有立即套用，也沒有吐司，使用者看不到任何回饋（下一輪輪詢會補上套用）。U:330-335 的 key 選單也一樣。
- SPEC 依據：「合法：存檔，更新記憶體值，立即執行一次緩衝套用，並用吐司顯示…」；「所有讀寫都包在 try／catch 裡；任何例外都不能中斷輪詢、選單或快捷鍵」。
- 發生條件：只在管理器的選單 API 丟例外時，機率很低。
- 建議：把 `refreshMenu()` 移到 `applyBuffer()`、`showToast()` 之後，或在 `onBufferMenu`／`onShortcutMenu` 內單獨用 try 包住 `refreshMenu()`。

### L2（低）README 安裝步驟把「沿用舊設定」寫成確定的事

- 證據：R:9「直接覆蓋更新即可。`@name`、`@namespace` 都沒有改，原本存的設定（`bufferTime`、`key`）會沿用。」但 R「已知限制」與 SPEC「已知限制」都說這是〔推測〕，需要實機確認。
- 建議：R:9 加上「（推測，見已知限制）」，或改成「預期會沿用」。

### L3（低）測試沒有區分「非陣列」與「不可迭代」

- 證據：T「屬性不存在時不新增…非陣列 timeline 略過」用的是 `{ 0: …, length: 1 }`；這個物件不可迭代，`for…of` 會丟 TypeError，被 U:144 的 catch 吃掉，所以把 U:140 的 `Array.isArray` 改成真值檢查（M08）時測試仍會通過。探測 P2 確認正式程式碼對可迭代的非陣列（`Set`）會正確略過（值維持 90）。
- 影響：只影響測試鑑別力，正式行為正確。
- 建議：在該測試補一個 `new Set([{ config }])` 或產生器當 `timelineList`，斷言值仍是 90。

### L4（低）吐司寬度實際上限約 50vw

- 證據：U:172-180 的 host 使用 `position: fixed; left: 50%; transform: translateX(-50%)`，沒有設定寬度。絕對定位元素的 shrink-to-fit 寬度上限是「包含區塊寬度減去 left」，也就是 50vw，所以 `.toast` 的 `max-width: 80vw` 實際上不會生效，較長的訊息會在 50vw 換行。
- 影響：只影響外觀，目前訊息都很短。
- 建議：host 改成 `left: 0; right: 0; display: flex; justify-content: center`（拿掉 transform），或在 host 加上 `width: max-content; max-width: 80vw`。

### L5（低）host 的 inline 樣式沒有 `!important`

- 證據：U:172-180 用 inline `cssText`，沒有 `!important`；網站若有 `div { display: none !important }` 之類的規則，會蓋過 inline 樣式（Shadow DOM 只隔離內部的 `.toast`，host 本身仍在網站的 light DOM）。
- 影響：目前沒有證據顯示優酷有這種規則，屬預防性建議。
- 建議：關鍵屬性（`position`、`z-index`、`display`）用 `style.setProperty(name, value, "important")` 設定。

### L6（低）已存的字串 bufferTime 時，吐司寫法容易誤會

- 證據：探測 P3（已存 `"300"`）：
  ```
  P3 menu= 設定Buffer時間（目前 300（無效，未套用）） | toast= 目前緩衝：4.0 秒（設定 300 秒）；目前設定值無效，未套用
  ```
  吐司先說「設定 300 秒」，後面又說「無效，未套用」。行為符合 SPEC（非數字就無效、不改寫），只是文字容易誤會。舊版經 `parseInt` 只會存數字（S:144-153、`use-value.ts`），只有手動改 GM 儲存才會遇到。
- 建議（可選）：設定無效時，吐司的括號改成「（設定值 "300" 無效）」，或維持現狀並在 README 說明。

### L7（低）無用的狀態欄位與測試輔助程式碼

- 證據：U:64、72-73、331 的 `state.storedKey` 只有寫入，沒有讀取（選單與比對都用 `state.shortcut`／`shortcutValid`）；H:183 的 `noKey` 分支沒有任何測試使用（T 用的是 `{ key: undefined }`）。
- 建議：刪除 `storedKey` 與 `noKey`，或替 `storedKey` 補上用途說明。

## 實作者自述判斷的評估

| 判斷 | 評估 |
| --- | --- |
| 「找到播放器」的定義：`unsafeWindow.videoPlayer` 是非 null 的物件或函式（U:79-86）；找得到但沒有核心候選時顯示「讀不到緩衝資訊」 | 合理。符合 SPEC 兩種吐司的分界；`typeof function` 也接受，可涵蓋 class 實例以外的包裝。 |
| 純空白輸入視為不合法（提示吐司），只有 `null` 與 `""` 視為取消（U:305、324） | 合理。SPEC 對 key 明定「純空白拒絕」；bufferTime 比照處理一致，`"   "` 不是空字串。README R:29「取消或留空：不變更」可以補一句「只輸入空白會提示錯誤」（非必要）。 |
| 無效舊值的選單文字 `設定Buffer時間（目前 0 秒（無效，未套用））`（U:290-295） | 符合 SPEC「顯示實際已存的值，並標示（無效，未套用）」。括號巢狀稍嫌冗長，但資訊完整，可接受。 |
| `@updateHistory 2.0.0 (2026-12-05) 改寫為原生 JS：不再掛勾播放事件、每秒補回…` | 符合 SPEC「保留 1.0.0、新增 2.0.0 (發布日期) 改寫為原生 JS…」；內容與實際變更一致。發布日期若不是 2026-12-05，提交前需要修改。 |

## 已確認無問題的檢查項

1. **Metadata**：U:1-18 每個欄位都和 SPEC 表格一致（name、namespace、version 2.0.0、description、author Vanisoul、match、run-at document-idle、noframes、license MIT、5 個 grant、updateHistory 兩筆）；T「metadata 符合 SPEC」逐欄斷言。
2. **交付形式**：單一 IIFE，沒有 import／export、React、MUI、CDN、`require`（T 有靜態斷言）；`node --check` 通過。
3. **設定讀取**：只在 `bootstrap` 讀一次（U:70-76、371-372）；沿用舊 key `bufferTime`／`key`；全程只有選單才呼叫 `GM_setValue`（U:311、330）。突變 M33、M34 證明測試能抓到改寫舊值。
4. **輸入驗證**：`/^\d+$/` 加上 trim 與 10–1800（U:37-43）；key 以 `Array.from` 算 code point（U:46-50）；T 涵蓋 SPEC 7 列出的所有接受與拒絕值，另外測了全形數字與膚色修飾 emoji。
5. **已存舊值**：大於 0 的有限數原樣套用（3600、5 有測）；0、負數、非數字、NaN 不套用、不改寫，選單與吐司都有標示（U:53-55、134、276、290-295）；無效的 key 改用 `v`、不改寫、選單顯示「目前 v（已存的值無效）」、prompt 預設帶 `v`（U:73-75、297-300、323）。
6. **播放器存取**：每次重新讀 `unsafeWindow.videoPlayer`，沒有快取；候選順序是 `_core`、`_proxy.player`，用 `includes`（SameValueZero，等同 `===`）去重；寫入全部候選、讀取以 `_core` 優先（U:79-118、131-155）。M03-M05 都被殺。
7. **緩衝套用**：config 必須是非空物件；屬性存在才寫；值不同才寫；兩個屬性寫入同一個值（U:120-129）；timeline 必須是陣列；每層都有 try/catch。
8. **輪詢補回**：啟動時立即執行一次，之後 1 個 1 秒 interval（U:380-381）；不讀播放狀態，所以暫停中也會補回；timeline 換新、config 重設、播放器晚出現都有測（T 2、3）。
9. **不碰網站方法**：原始碼沒有 `onPlaying`，也不呼叫任何播放器方法；T 5 斷言 `onPlaying` 沒有被替換或呼叫。
10. **安靜等待**：找不到播放器時沒有吐司、沒有 console（T 2 攔截 console 四個方法並斷言沒有呼叫）。
11. **快捷鍵**：capture 階段（U:378）；依序排除非字串 key、isComposing、229、repeat、Ctrl／Alt／Meta；比對不分大小寫；`composedPath()` 加上 target 鏈，排除 input／textarea／select／isContentEditable／contenteditable 屬性（`false` 除外）／`role="textbox"`（U:229-262）；不呼叫 `preventDefault`／`stopPropagation`。每個條件都有對應突變被殺。
12. **吐司**：需要時才建立 host，closed Shadow DOM，只用 `textContent`（U:160-226）；`role=status`、`aria-live=polite`、`pointer-events:none`、z-index 2147483647；全螢幕元素不是 `<video>` 時掛進全螢幕元素，否則掛到 body，正在顯示時會跟著 `fullscreenchange` 搬移；3 秒後移除 host，不留空元素；同時只有一個 timeout（T 8 的 `maxPendingTimeouts === 1`）。
13. **選單**：啟動時依固定順序註冊 2 項並保存回傳 id；改值時用保存的 id 取消 2 次、再註冊 2 次，順序不變（U:341-357）；不使用 `options.id`；T 斷言取消的 id 正好是先前的 id。Violentmonkey 舊版回傳 caption 當 id 的情況，因為取消時用的是當初回傳的值，也能正確運作。
14. **重複注入**：`Symbol.for("vanisoul.youku-buffer")` 以不可列舉、不可設定的方式定義在 `unsafeWindow`（U:360-368）；設定失敗時照常執行（符合 SPEC 的最壞情況說明）；T 9 涵蓋同一 context 重新注入與不同 context 共用 `unsafeWindow` 兩種情況。
15. **Tampermonkey API**：有 grant 才用 `unsafeWindow`；GM_* 與 `prompt` 的用法正確；沒有使用未宣告的 GM API。
16. **網頁衝突與安全**：沒有寫入頁面全域（只有不可列舉的 Symbol 旗標）；沒有 HTML 字串注入；所有網站物件的讀寫都在 try 內；不攔截網站按鍵。
17. **測試真實性**：H 用 `readFileSync` 讀正式檔，只在記憶體中替換唯一的 `/* TEST_EXPORTS */`（與 SPEC 的 Bilibili 做法一致），以 `vm.Script` 在假的 `unsafeWindow`／GM／`document`／可控時鐘下執行；行為斷言都透過公開效果（config setter 計數、GM log、吐司 DOM、listener 清單）驗證，不依賴匯出的內部函式。測試策略 1–9 每項都有對應的 describe。
18. **README**：安裝、使用、快捷鍵、選單、舊設定相容、驗證指令、實站驗收四步驟、「尚未經實站驗證」標示、已知限制，都和 SPEC 與實作一致（例外見 L2）。

## 範圍外觀察（不列入發現）

- `youku/HANDOFF.md` 有未提交的修改（T323、T324 狀態列），屬調度者維護範圍，本審查沒有動它。
- 實站驗收（SPEC 驗收第 5 點）還沒完成，屬 T325 的前置條件，不在本次程式審查範圍內。
- 本審查只寫入 `youku/research/2026-12-05-code-review.md`；突變與探測檔案在 `/tmp/yk-mut/`。

---

## 第 2 輪（2026-12-05，複審 T323 對 L1–L7 的修正）

- 對象：同 4 個未提交檔案；HEAD 仍是 `03a3e22`（接手與完成時相同）。
- 方式：把第 1 輪的副本（`/tmp/yk-mut/work/`）和現行檔案逐行 diff；重跑檢查與測試；在 `/tmp/yk-mut/work2/` 做 22 個突變加 1 個組合突變，並做 3 組行為探測（`/tmp/yk-mut/run2.mjs`、`comb.mjs`、`probe2.mjs`）。正式檔案沒有改動（探測結束後用 `cmp` 確認副本與正式檔相同）。

### 結論

**通過。L1–L7 都已修正，沒有回歸，也沒有擴大範圍**（diff 只動到 L1–L7 相關的程式、測試與 README 文字，沒有新增功能或新的 GM API、timer、listener）。L6 的新措辭保留了 SPEC 的結構與用意，但無效時的括號文字和 SPEC 的字面範例不同，建議在 SPEC 補一行說明（N1，低）。另外有 2 項新的低嚴重度觀察（N2、N3），都不影響驗收。

### 驗證結果

```
$ node --check youku/youku-buffer.user.js   → 通過
$ node --test youku/tests/                  → tests 59 / pass 59 / fail 0（第 1 輪 58，新增「選單 API 丟例外」1 項，其餘補在既有測試內）
```

### L1–L7 逐項核對

| 項目 | 修正內容（證據） | 核對結果 |
| --- | --- | --- |
| L1 | 改值流程改成存檔 → state → `applyBuffer()` → 吐司 → `refreshMenu()`（U:320-325、338-344）；`refreshMenu` 內另外用 try 包住 `registerMenu`（U:358-371）；`registerMenu` 改成逐項 push id（U:350-355）。新測試「選單 API 丟例外時，仍會存檔、立即套用並顯示吐司」（T:450） | **已修正**。單獨把順序改回去（R01、R02）或單獨拿掉內層 try（R03）都會存活，因為兩層防護任何一層都足以保住行為（等價突變）；兩者同時改回（R01+R03）就會被殺，證明測試有效。探測 Q2：第二項註冊失敗後，下次改值能取消第一項並恢復成 2 項，逐項 push 的用意有達成。 |
| L2 | README:9 改成「**預期**會沿用〔推測，需要實機確認，見「已知限制」〕」 | **已修正**，與 SPEC 已知限制一致。 |
| L3 | T:214 起補了 `Set` 與產生器兩種可迭代的非陣列，斷言 setter 寫入 0 次 | **已修正**。第 1 輪存活的 M08 在本輪（R08）被殺。 |
| L4 | host 改成 `left:0; right:0; display:flex; justify-content:center`，拿掉 transform（U:172-183） | **已修正**。R09-R11 被殺；host 撐滿寬度但 `pointer-events:none`，不會擋住網站點擊；內層 `.toast` 的 `max-width:80vw` 現在會生效。 |
| L5 | 全部改用 `style.setProperty(name, value, "important")`，`all: initial` 最先設定（U:172-183）；harness 新增 `createStyle()` 記錄 priority（H:80） | **已修正**。R12（拿掉 important）、R13（`all` 不是第一個）都被殺。CSSOM 依呼叫順序套用，先設 `all` 再設 longhand 會覆蓋 `all` 展開的值，順序正確。 |
| L6 | 新增 `settingNote()`（U:284-289）：有效時 `（設定 N 秒）`；無效時 `（已存的設定值 X）`，字串會加引號；README:36 同步加上範例 | **已修正**，措辭評估見下方 N1。R14-R16 被殺。 |
| L7 | 刪除 `state.storedKey`（改成 U:71 直接驗證 `GM_getValue` 的結果）與 harness 的 `noKey` | **已修正**。R17、R18 被殺，無效 key 的標示與改值後更新都沒有受影響。 |

### L6 措辭是否符合 SPEC 吐司格式的原意

- SPEC「快捷鍵」一節的規定：讀得到緩衝量時是 `目前緩衝：42.5 秒（設定 250 秒）`；「已存設定值無效時，在上述訊息後加上 `；目前設定值無效，未套用`」。
- 現行行為：
  - 設定值有效時，和 SPEC 完全一致（T 多處斷言 `（設定 250 秒）`）。
  - 找不到播放器、讀不到緩衝資訊的訊息沒有括號，加後綴的方式也和 SPEC 一致（T:447）。
  - 只有「讀得到緩衝量且設定值無效」時，括號從 `（設定 0 秒）` 改成 `（已存的設定值 0）`，後綴照舊。
- 判斷：**符合原意**。SPEC 的用意是在提示中說明設定值無效、沒有套用，並維持「主訊息＋後綴」的結構；新措辭保留了結構，也避免「設定 N 秒」讀起來像已經套用。但這個邊界情況的字面文字和使用者確認過的 SPEC 範例不同，見 N1。

### 本輪新發現（全部為低）

#### N1（低）L6 的新措辭還沒寫回 SPEC

- 證據：SPEC:75 只列了有效時的 `（設定 250 秒）`；U:284-289 在無效時輸出 `（已存的設定值 X）`；SPEC 裡沒有這段文字。
- 建議：調度者在 SPEC「吐司內容」補一行：「設定值無效且讀得到緩衝量時，括號改為 `（已存的設定值 X）`，字串加引號」，並視需要向使用者報備。這屬於文件同步，不需要修改程式。

#### N2（低）選單與吐司對無效舊值的寫法不一致

- 證據（探測 Q3）：
  ```
  -5    → 吐司「（已存的設定值 -5）」      | 選單「目前 -5 秒（無效，未套用）」
  "a"b" → 吐司「（已存的設定值 "a"b"）」  | 選單「目前 a"b（無效，未套用）」
  {x:1} → 「[object Object]」（舊版只會存 parseInt 結果，只有手動改 GM 儲存才會出現）
  ```
  數字在選單有「秒」、在吐司沒有；字串在吐司有引號、在選單沒有。只是外觀問題。
- 建議（可選）：讓 `bufferMenuText` 與 `settingNote` 共用同一個格式化函式；不改也可以接受。

#### N3（資訊）管理器不支援取消註冊時，選單會重複

- 證據（探測 Q1）：只讓 `GM_unregisterMenuCommand` 丟例外時，改值後選單變成 4 項（舊的 2 項加新的 2 項）。
- 判斷：第 1 輪就是這樣，不是回歸；SPEC 要求的是「2 次取消、2 次註冊」，取消失敗時無法避免。Tampermonkey 支援 `GM_unregisterMenuCommand`，只列為資訊。

### 突變抽查（本輪）

| 結果 | 突變 |
| --- | --- |
| 被殺（19） | R04 改值後不套用、R05 refresh 不取消註冊、R06 註冊順序反向、R07 menuIds 不重設、R08 `Array.isArray` 改真值、R09 left 改回 50%、R10 移除 right、R11 移除 justify-content、R12 移除 important、R13 `all` 不是第一個、R14 無效時仍顯示「設定 N 秒」、R15 字串不加引號、R16 移除無效後綴、R17 無效 key 仍標有效、R18 改 key 後不更新 shortcut、R19 POLL_MS 1500、R20 移除 clearTimeout、R21 bubble 階段、R22 移除 claimInstance |
| 存活（等價） | R01、R02（改回先 refreshMenu）、R03（拿掉 refreshMenu 內層 try）：兩層防護互為備援，單獨改一層行為不變 |
| 組合 | R01+R03 同時改回 → 被殺（fail 1） |

### 本輪確認無問題

- 第 1 輪「已確認無問題」的 18 項沒有受影響：diff 沒有動到 metadata、輸入驗證、播放器存取、緩衝套用、快捷鍵篩選、重複注入；測試全數通過，第 1 輪的重點突變（R19-R22）仍被殺。
- 沒有擴大範圍：沒有新增 GM API、timer、listener 或功能；harness 的 `createStyle()`、`failRegister` 只用於測試。
- 異動檔案：本輪只在本報告附加「第 2 輪」段落，沒有修改其他檔案，也沒有 commit。
