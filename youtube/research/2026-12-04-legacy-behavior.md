# YouTube 快轉舊碼行為與發布狀態分析（T271）

- 日期：2026-12-04
- 範圍：只讀 `src/youtube-video-skip.tsx`、實際 import 的 helper、`dist/src/youtube-video-skip.js`、`rollup.config.js`、git 歷史、docs/specs；並查 Greasy Fork 公開頁與 Tampermonkey/MDN/HTML 規格。
- 未做：沒有在 YouTube 實機執行舊腳本，也沒有重新 build。凡依賴 YouTube 實際 DOM、內建快捷鍵或實機行為的說法，都標「未驗證」，交給 T272 的站點觀察確認。
- 引用格式：`檔案:行號`。dist 行號以 commit `efe7695` 版本為準（HEAD 內容相同，見 §8）。

## 1. 結論摘要

1. 舊腳本只有一個功能：在 `www.youtube.com` 任一頁按觸發鍵（預設 `h`，大小寫都算），把 `#movie_player > div.html5-video-container > video` 的 `currentTime` 加上 `OPTime` 秒（預設 90）。另外提供兩個 Tampermonkey 選單，可以修改觸發鍵和秒數（`src/youtube-video-skip.tsx:17-66`）。
2. 腳本是複製 bilibili 版 3.1.0 後修改的：版本號 `3.1.0`、提示文字「Buffer時間」和選單流程都跟 `src/bilibili-video-skip.tsx` 相同。差別只有站名、預設鍵 `h`、`@match`，以及改用 `<video>.currentTime`，不再呼叫 bilibili player API（以 diff 比對確認）。
3. src 與 dist 的行為一致，兩者都只在 commit `efe7695`（2024-05-02「youtube Video Skip」）出現過一次，之後沒有修改。
4. 發布狀態：在 Greasy Fork 作者頁（`https://greasyfork.org/zh-TW/users/429936`，2026-12-04 以 Crawl4AI 擷取）列出的 9 支腳本中，沒有 YouTube 版。`@namespace` 雖然指向這個作者頁，但目前沒有證據顯示 YouTube 版曾公開發布；其他帳號、其他平台或已刪除的發布紀錄無法確認。
5. 主要缺陷：沒有檢查焦點，在搜尋框或留言框打字時，只要輸入觸發字元就會快轉，而且仍會把字元輸入框中；修飾鍵、長按連發和 IME 都沒有過濾；找不到 video 時會丟出 TypeError；設定值沒有驗證範圍；觸發鍵若設成大寫則永遠不會觸發。詳見 §9。

## 2. Metadata 與最終 `@grant`

src 標頭（`src/youtube-video-skip.tsx:1-9`）：

| 欄位 | 值 |
| --- | --- |
| `@name` | `youtube Video Skip` |
| `@version` | `3.1.0` |
| `@description` | `youtube Video Skip by press H key, default skip 90 seconds, you can change it in the menu.` |
| `@author` | `Vanisoul` |
| `@match` | `https://www.youtube.com/*` |
| `@license` | `MIT` |
| `@namespace` | `https://greasyfork.org/users/429936` |

src 本身沒有 `@grant`，也沒有 `@run-at`、`@noframes`、`@downloadURL`/`@updateURL`。

`@grant` 的合併方式：`rollup.config.js:38-90` 的 `customPreservePlugin` 會在每個非 `node_modules`、非虛擬模組的 transform 中重讀原始檔，收集所有符合 `^//\s*@` 的行（`:41`、`:56-63`）。輸出時再補齊 key 寬度、用 `Set` 去除重複，並包上 `==UserScript==`（`:70-87`）。因此 helper 檔頂端的 `@grant` 會併入最終標頭：

- `src/composable/use-value.ts:1-4` → `GM_setValue`、`GM_getValue`
- `src/composable/use-menu.ts:1-4` → `GM_registerMenuCommand`、`GM_unregisterMenuCommand`
- `src/lib/react-mount-after.tsx` 沒有 metadata

最終 dist 標頭（`dist/src/youtube-video-skip.js:1-13`）是上表 7 個欄位加上述 4 個 `@grant`，順序依模組 transform 順序。依 Tampermonkey 文件（Context7 `/websites/tampermonkey_net_documentation_php`），沒有 `@run-at` 時預設為 `document-idle`，也就是 DOMContentLoaded 之後注入。

風險：metadata 的合併方式會受到 import 圖與正則影響。只要任何被 import 的非 node_modules 檔案內含 `// @xxx` 註解，該行就會混進標頭。這支腳本目前沒有這個問題。

## 3. 執行流程與掛載

1. 頂層 `setInterval(..., 3000)`（`src/youtube-video-skip.tsx:71-76`；dist `:7961-7966`）。第一次嘗試發生在注入後約 3 秒，所以頁面載入後的前 3 秒按觸發鍵沒有效果。
2. `appendComponentToElement(App, "body")`（`src/lib/react-mount-after.tsx:5-26`）：`querySelector("body")` 找不到時會 `console.error` 並回傳 false，然後每 3 秒重試。在 document-idle 階段，body 實際上一定存在，所以通常第一次就成功並清除 interval。
3. 掛載方式：建立空的 `DocumentFragment` 並 append 到 body（fragment 本身沒有子節點，所以 body 不會多出節點），對 detached fragment 呼叫 `createRoot`，再用 `createPortal` 把 `<App/>` 渲染到 body。React 18.2 的 `isValidContainer` 接受 nodeType 11（dist `:7620`），所以可以運作。`App` 回傳 `<div />`（`src/...:68`），**body 最後會多出一個空的 `<div>`**。
4. React 版本：bundle 內為 react 18.2.0 / react-dom 18.2.0（dist `:355`、`:7864`），整份 dist 共 7967 行，其中絕大部分是 React runtime。

## 4. GM 設定值

`useGmValue`（`src/composable/use-value.ts:8-17`；dist `:7902-7911`）：

- `useState(GM_getValue(key, default))`：沒有使用 lazy initializer，所以每次 render 都會再呼叫一次 `GM_getValue`，但結果只在第一次使用。副作用輕微。
- `updateData` 會先呼叫 `GM_setValue` 再呼叫 `setState`，**同一分頁會立即生效**：keydown effect 的依賴是 `[triggerKey, OPTime]`（`src/...:66`），state 改變時會移除舊 listener 並綁定新的 listener，所以不會發生 stale closure。
- **其他分頁不會同步**：沒有使用 `GM_addValueChangeListener`，已開啟的其他 YouTube 分頁要重新整理才會讀到新值。依 Tampermonkey 文件，這個 API 可用於跨分頁同步。

| GM key | 預設 | 寫入型別 | 說明 |
| --- | --- | --- | --- |
| `triggerKey` | `"h"` | string，長度 1（UTF-16 code unit） | 只檢查 `length > 1`，沒有轉成小寫 |
| `OPTime` | `90` | number（`parseInt` 結果，整數） | 可能是負數或 0 |

若使用者在 Tampermonkey 儲存頁面手動把 `OPTime` 改成字串，例如 `"90"`，`currentTime += "90"` 會變成字串串接（`12.34 + "90"` → `"12.3490"`），經 double 轉換後變成 12.349，結果近似沒有作用。這是用 node 重現的 JS 語意，實機未驗證。

## 5. 選單與輸入驗證

`useGmMenu`（`src/composable/use-menu.ts:8-15`）在 effect 中呼叫 `GM_registerMenuCommand`，cleanup 時呼叫 unregister，依賴為 `[menuText, onTriggerMenu]`。由於 `App` 每次 render 都傳入新的 inline function（`src/youtube-video-skip.tsx:24`、`:37`），**每次 render 都會先 unregister 再 register 兩個選單**。callback 因此總是讀到最新值，代價是儲存後重新註冊選單；選單順序可能改變，這點未實機驗證。

### 「設置觸發按鈕」（`src/...:24-35`）

- `prompt("請輸入觸發鍵", triggerKey)`；按取消會得到 `null`，空字串則是 falsy，兩者都直接略過，不提示也不修改。
- 只有 `setKey.length > 1` 會被拒絕並 alert「只能輸入一個字」。
- 接受且不轉換的輸入：
  - 大寫字母，例如 `H`：比對時 `event.key.toLocaleLowerCase() === triggerKey`（`:54`）只轉換事件端，所以觸發鍵是大寫時**永遠不會觸發**。這是 bug。
  - 空白 `" "`：按空白鍵會快轉，同時 YouTube 原本的空白鍵行為也會執行，因為腳本沒有 `preventDefault`。YouTube 空白鍵的實際行為未驗證。
  - 數字或符號：可以使用。
  - emoji 這類 surrogate pair 的 `length` 為 2，會被拒絕；NFD 組合字元同樣會被拒絕。
  - `İ` 這類字元，`toLocaleLowerCase` 的結果會依 locale 而不同（node 實測 `"İ"` → `"i̇"`）。
- 沒有排除會與 YouTube 內建快捷鍵衝突的鍵；YouTube 的快捷鍵表交由 T272 確認。

### 「設置跳過時間」（`src/...:37-49`）

- `prompt("請輸入新的跳過時間:", OPTime.toString())`，取消或空字串時略過。
- 驗證只有 `isNaN(parseInt(s, 10))`。以 node 實測：

| 輸入 | 結果 | 是否接受 |
| --- | --- | --- |
| `90` | 90 | ✓ |
| `-30` | -30 | ✓（變成倒轉 30 秒） |
| `0` | 0 | ✓（按鍵沒有作用） |
| `1.9` | 1 | ✓（直接截斷，不提示） |
| `90abc` | 90 | ✓（忽略尾端垃圾字元） |
| ` 15` | 15 | ✓ |
| `1e3` | 1 | ✓（不是 1000） |
| `0x10` | 0 | ✓ |
| `９０`（全形） | NaN | ✗ |
| `abc` | NaN | ✗ |
| `99999999999999999999` | 1e20 | ✓（沒有上限） |

- 成功後 alert「已設定Buffer時間為 N」，用詞沿用 bilibili Buffer 腳本，與「跳過時間」不一致。

## 6. 鍵盤事件

程式碼位於 `src/youtube-video-skip.tsx:52-66`（dist `:7947-7958`）。

- 綁定位置：`document.addEventListener("keydown", playerSeek)`，屬於 bubble phase，沒有 options。只有在 state 改變（重新綁定）時才會解除；React root 從未 unmount，所以實際上會一直存在到頁面卸載。
- 判斷條件**只有** `event.key.toLocaleLowerCase() === triggerKey`。
- 沒有檢查以下項目：
  - **輸入焦點**：沒有排除 `input`、`textarea`、`contenteditable`，也沒有檢查 `event.composedPath()` 中的 Shadow DOM 元素。在搜尋列或留言框輸入 `h` 時，字元會正常輸入，同時影片也會快轉。YouTube 輸入框的實際結構，例如是否使用 contenteditable，未驗證。
  - **修飾鍵**：沒有檢查 Ctrl、Meta、Alt、Shift，所以 Ctrl+H、Alt+H 也會觸發；Shift+H 的 `event.key` 為 `"H"`，轉小寫後符合，也會觸發。
  - **`event.repeat`**：長按時會依系統重複速率連續快轉 N×90 秒。
  - **`isComposing`**：沒有檢查。IME 組字時，`event.key` 通常是 `"Process"`，轉小寫後為 `"process"`，長度不為 1，所以多半不會誤觸；但 Dead key 或部分輸入法的行為未驗證。
  - **`event.defaultPrevented`、`preventDefault`、`stopPropagation`**：都沒有處理，所以腳本與 YouTube 自己的按鍵處理會同時執行。
- iframe：沒有 `@noframes`，`@match https://www.youtube.com/*` 也會比對到其他網站嵌入的 `www.youtube.com/embed/...` iframe，腳本可能在 iframe 內執行。父頁面的 keydown 不會傳進 iframe。嵌入頁是否有相同 selector 未驗證。

## 7. 影片元素與 seek

- selector 寫死為 `#movie_player > div.html5-video-container > video`（`src/...:55-57`），每次按鍵都會重新查詢，沒有快取。
- 找不到元素時，`as HTMLVideoElement` 只是型別斷言，執行時拿到的是 `null`，`null.currentTime` 會在 listener 內丟出 **TypeError**，例如首頁、搜尋頁、頻道頁或沒有符合 selector 的播放器。錯誤會出現在 console，但不影響後續按鍵，也沒有給使用者任何提示。Shorts、迷你播放器與 embed 是否符合 selector，交給 T272 確認。
- `currentTime += OPTime`：依 HTML 規格的 seek 演算法，若新位置超過媒體結尾，就會改成結尾；早於最早可播放位置時，會改成最早位置；不在 `seekable` 範圍內時，會移到最近的範圍（HTML Living Standard，Media elements「Seeking」步驟 6–8，2026-12-04 以 Crawl4AI 擷取）。因此超過 duration 時通常會跳到片尾，負值則可能倒轉到 0。
- `currentTime` 的 IDL 型別是 `double`，不是 `unrestricted double`（同一規格的 HTMLMediaElement IDL）。指定 NaN 或 Infinity 會依 WebIDL 丟出 TypeError。目前 `OPTime` 來自 `parseInt`，不會是 NaN，但若手動修改儲存值就可能發生。
- 直播與 DVR：沒有特別處理，只受 `seekable` 範圍限制，實際上可能被限制在直播邊緣附近。未驗證。
- 廣告：沒有判斷是否正在播放廣告。若廣告期間仍使用同一個 `<video>`，就可能 seek 廣告本身。未驗證。

## 8. SPA 換片與 src/dist 一致性

- SPA：listener 綁在 `document`，每次按鍵都重新查詢 video，所以 YouTube 站內換片後只要 selector 仍然符合，功能就會持續有效；腳本本身沒有監聽 `yt-navigate-*` 等事件。如果 YouTube 在換片時替換 `<video>`，因為每次都重新查詢，所以不受影響。YouTube 實際換片行為未驗證。
- 一致性：
  - `git log --all --follow -- src/youtube-video-skip.tsx` 和 dist 都只有 `efe7695`（2024-05-02），兩者在同一個 commit 新增。
  - dist 的 App 區段（`:7921-7966`）在 Babel 轉換後，與 src 的邏輯逐行一致：key、預設值、文字、selector、依賴陣列和 3000ms 都相同。
  - `efe7695..HEAD` 期間，`src/lib/react-mount-after.tsx` 只新增了 YouTube 沒使用的函式（`renderComponentNextToSelector`、`insertItemAfterElement`）；`rollup.config.js` 只新增 `svgr` 插件；`use-value`、`use-menu` 沒有變動。所以若現在重新 build，預期行為相同，但 bundle 細節可能不同，未實際 build 驗證。
  - 版本號：src 與 dist 都是 `3.1.0`。這是沿用 bilibili 版的 `@updateHistory 3.1.0 (2024-01-13) 改為 react 版本`（`src/bilibili-video-skip.tsx:9`），不是 YouTube 版自己的版本歷史。
- docs/specs：`docs/`、`specs/` 中沒有 YouTube 快轉的規格文件。`docs/anihk-streaming/*` 提到的 YouTube 是另一個功能（搜尋官方頻道），與本腳本無關。

## 9. Bug 與風險（依嚴重度）

| 嚴重度 | 問題 | 證據 |
| --- | --- | --- |
| 高 | 沒有檢查輸入焦點，在搜尋框或留言框打字時會誤觸快轉 | `src/youtube-video-skip.tsx:53-59` |
| 高 | 沒有排除修飾鍵；Ctrl+H、Alt+H 等瀏覽器或系統快捷鍵也會觸發快轉 | 同上 |
| 中 | 長按會依 `repeat` 連續快轉 | 同上 |
| 中 | 找不到 video 時丟出 TypeError，非播放頁每次按鍵都會產生 console 錯誤 | `:55-58` |
| 中 | 觸發鍵設為大寫時永遠不會觸發（比對只轉換一側） | `:28-32`、`:54` |
| 中 | 秒數可為負數、0、截斷後的小數，以及含垃圾字元的輸入，且沒有上限 | `:41-46` |
| 中 | 沒有 `preventDefault`，與 YouTube 內建快捷鍵同時觸發；空白鍵等可能衝突（YouTube 鍵位未驗證） | `:53-59` |
| 低 | 載入後前 3 秒沒有作用 | `:71-76` |
| 低 | 不同分頁之間設定不同步 | `use-value.ts:8-17` |
| 低 | 每次 render 重新註冊選單 | `use-menu.ts:9-14`、`:24`、`:37` |
| 低 | body 多出空 `<div>`，並載入約 7.9k 行 React runtime 只為了 keydown | `:68`、dist 全檔 |
| 低 | 文案不一致：「Buffer時間」、description 寫「H key」 | `:4`、`:47` |
| 低 | 沒有 `@noframes`，可能在 embed iframe 內執行 | `:1-9` |
| 低 | 儲存值型別沒有防護（例如字串串接、NaN 會丟出 TypeError） | `:58` |
| 資訊 | 版本號沿用 bilibili 版 3.1.0，沒有獨立版本歷史 | `src/bilibili-video-skip.tsx:3,9` |

## 10. 重寫建議（只列建議，不做決定）

### 建議保留（核心規格）

- 觸發鍵預設為 `h`，跳轉秒數預設為 90，按一次只向前跳一次。
- 使用 Tampermonkey 選單修改兩項設定，並以 GM storage 永久保存。
- 是否沿用既有 GM key 名稱 `triggerKey`、`OPTime`，讓舊使用者保留設定，見「需使用者決策」。
- 每次按鍵重新取得目前的 video，確保 SPA 換片後仍可使用。

### 建議修正

- 略過可編輯目標：`input`、`textarea`、`select`、`isContentEditable`，並用 `composedPath()` 檢查 Shadow DOM。
- 略過 Ctrl、Meta、Alt；以及 `isComposing`、`key === "Process"`、`event.repeat`。
- 觸發鍵兩側都正規化成小寫，或在設定時正規化。
- 秒數驗證改為嚴格格式，例如 `/^\d+$/` 或允許小數，並設定範圍（例如 1–3600），拒絕時清楚提示。
- 找不到 video 或 `duration` 不可用時安靜略過，不丟出例外；seek 目標夾在 `seekable` 範圍內，避免 NaN 或 Infinity。
- 觸發時 `preventDefault`，避免與 YouTube 同鍵行為重複執行。
- 移除 3 秒延遲與 React，改用原生 JS 立即綁定。
- 修正文案，例如把「Buffer時間」改成「跳過時間」。
- 視需要加入 `@noframes`，並用 `GM_addValueChangeListener` 同步各分頁設定。

### 需使用者決策

1. 是否沿用 GM key `triggerKey`、`OPTime`，相容舊安裝；或改用新 key 並遷移？由於腳本未在 Greasy Fork 公開，舊安裝可能只有作者本人。
2. 預設鍵是否維持 `h`？是否需要倒轉鍵（反向跳轉）？是否允許負秒數代表倒轉？
3. Shift+鍵是否仍要觸發（舊行為會觸發）？長按是否允許連續快轉？
4. 秒數範圍、是否接受小數、上限是多少。
5. 適用範圍：一般 watch 頁、Shorts、迷你播放器、embed iframe、`m.youtube.com`、`music.youtube.com` 是否要納入？目前只有 `www.youtube.com/*`。
6. 廣告和直播期間是否停用？
7. 是否加上觸發時的畫面提示，例如 OSD toast？舊版沒有。
8. 新腳本的版本號：從 3.1.0 往上加，還是重新編號？以及要不要在 Greasy Fork 發布（決定 `@namespace`、`@downloadURL`）。

## 11. 未驗證清單

- YouTube 實際 DOM：selector 在 watch、Shorts、迷你播放器、embed 是否符合。
- YouTube 內建快捷鍵，以及 `h`、空白鍵等鍵是否衝突。
- 輸入框結構：是否使用 contenteditable 或 Shadow DOM。
- 廣告與直播期間的 `<video>` 和 `seekable` 行為。
- 選單重新註冊後的順序。
- 目前原始碼重新 build 後是否與 dist 位元組一致（未執行 build，以免寫入 dist）。
- 其他平台或帳號是否曾發布這支腳本。

## 12. 來源

- Repo：`src/youtube-video-skip.tsx`、`src/composable/use-value.ts`、`src/composable/use-menu.ts`、`src/lib/react-mount-after.tsx`、`dist/src/youtube-video-skip.js`、`rollup.config.js`、`src/bilibili-video-skip.tsx`、`package.json` / `yarn.lock`（react 18.2.0）。
- Git：`efe7695`（2024-05-02）youtube Video Skip；`0737f3e`（2024-01-13）bilibili-video-skip 改成 React 版本。
- Tampermonkey 文件（Context7 `/websites/tampermonkey_net_documentation_php`）：`@run-at` 預設、`GM_registerMenuCommand` 回傳 id、`GM_addValueChangeListener`。
- HTML Living Standard：<https://html.spec.whatwg.org/multipage/media.html>（seek 步驟 6–8、`attribute double currentTime`）。
- MDN：`HTMLMediaElement.currentTime`、`seekable`（Context7 `/mdn/content`）；`KeyboardEvent.isComposing`（<https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/isComposing>）。
- Greasy Fork 作者頁：<https://greasyfork.org/zh-TW/users/429936>（2026-12-04 擷取，9 支腳本中沒有 YouTube 版）。
