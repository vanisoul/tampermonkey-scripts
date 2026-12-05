# Anime1 播放增強 1.0.0 獨立審查（T320）

- 日期：2026-12-05
- 審查者：`anime1-review-t320`（pane `w3P:p6`）
- 範圍：`git diff baf5891..a560a52`（`anime1/anime1-player.user.js`、`anime1/README.md`、`anime1/tests/`、`anime1/research/2026-12-05-implementation-verification.md`）
- 依據：`anime1/SPEC.md` 第 1–6 節、`research/2026-12-05-legacy-behavior.md`、`research/2026-12-05-site-probe.md`；**不採用實作者自評**
- 以下 `file:line` 皆指 commit `a560a52`；`user.js` = `anime1/anime1-player.user.js`

## 0. 結論

- **沒有阻擋項目**。Spec 第 2–5 節的條目都有對應實作，主要行為也有瀏覽器測試（自製模擬頁＋模擬 GM API）實際驗證，不是只測模擬物件。
- **應修 1 項**：倒數吐司每秒重建「取消」按鈕，滑鼠點擊剛好跨過換秒時取消會失效，鍵盤焦點也會每秒遺失（已重現）。
- **建議 9 項**：同來源重新載入後預設速度沒有重新套用、自動開始等待期間關閉設定仍會點擊、拖曳選字放開在背景時視窗會關閉、設定視窗沒有焦點限制、數字欄可輸入 `0x10`／`1e1`、來源載入慢時會誤報「瀏覽器擋下自動播放」、README 對全螢幕／Esc 的說法稍嫌絕對等。
- 驗證：`node --check` 通過；`node --test anime1/tests/` 27／27 通過（瀏覽器測試實際執行，沒有略過）。

## 1. 驗證指令與結果

| 指令 | 結果 |
| --- | --- |
| `git status --short`（開始時） | 只有 `anime1/HANDOFF.md` 未提交修改（調度者的檔案，本審查不碰） |
| `node --check anime1/anime1-player.user.js` | 通過 |
| `node --test anime1/tests/` | tests 27／pass 27／fail 0／skipped 0，約 26.6 秒 |
| `node /tmp/t320/probe.mjs`、`node /tmp/t320/probe2.mjs` | 本審查自寫的重現腳本（沿用 `tests/support.mjs` 的模擬頁，只讀正式檔）；結果見第 3 節各項 |

重現結果原文：

```json
{ "A_before": 2, "A_afterSameSrcLoad": [1, false],
  "B_urlAfterCancelAttemptAcrossTick": "https://anime1.me/?p=102",
  "C_dialogOpenAfterDragSelect": 0, "C_activeAfter15Tabs": "DIV#editable",
  "D_stored": false, "D_clicksAfterDisable": 1,
  "E_stored": { "skipSeconds": 16, "endOffset": 10, "...": "..." } }
{ "focusedBefore": "取消", "focusedAfterTick": null,
  "slowSourceToast": "瀏覽器擋下自動播放，請手動點擊播放" }
```

## 2. Spec 軸：逐條對照

圖例：✅ 符合且有測試；🟡 符合但未測或只部分測到；❌ 不符合。

### 2.1 第 2 節 Metadata 與包裝

| 條目 | 判定 | 證據 |
| --- | --- | --- |
| Metadata 逐行與 SPEC 一致 | ✅ | `user.js:1-16`；`tests/core.test.mjs:15-22` 從 SPEC 解析後逐行比對 |
| 無 React／MUI／`@require`／打包 | ✅ | 全檔原生 JS；`core.test.mjs:24-29` |
| IIFE＋`"use strict"` | ✅ | `user.js:18-19`、`529` |
| `window` 唯一 Symbol 旗標防重複執行 | ✅（頁面世界）／🟡（Tampermonkey 沙箱） | `user.js:23`、`315-316`；`browser.test.mjs:362-374` 以 `addScriptTag` 重複注入驗證。Tampermonkey 每支腳本的 `window` 是各自的沙箱代理，旗標在實機能防到什麼程度未驗證（見 R8） |

### 2.2 第 3 節 設定

| 條目 | 判定 | 證據 |
| --- | --- | --- |
| GM key `anime1-player:v1:settings`、單一物件 | ✅ | `user.js:22`、`320`、`346` |
| 逐欄驗證、不合法欄位只回預設 | ✅ | `user.js:57-75`；`core.test.mjs:49-68` |
| 按鍵：單一可見字元、非空白、存小寫、兩鍵不可相同 | ✅ | `user.js:39`、`63`、`69-73`；`core.test.mjs:41-44`、`75-82`；瀏覽器 `browser.test.mjs:320-322` |
| 整數範圍（1–600／0–600／0–30） | ✅（儲存值）／🟡（表單） | `user.js:41`、`46-52`。表單用 `Number()` 轉換，`0x10`、`1e1` 會被接受（見 R6） |
| 速度 0.25–4、間隔 0.25 | ✅ | `user.js:42`；`core.test.mjs:58` |
| 布林只接受真正的 `true`／`false` | ✅ | `user.js:40`；`core.test.mjs:70-73` |
| 改動立即生效 | ✅（大部分）／🟡 | 每次事件都 `readSettings()`（`user.js:387`、`413`、`462`）。例外：自動開始等待播放器期間關閉 `autoStart` 不生效（R3） |
| `GM_addValueChangeListener` 同步其他分頁 | ✅ | `user.js:517-521`；`browser.test.mjs:115-124` 模擬 remote 回呼 |

### 2.3 第 4.1 節 目標影片

| 條目 | 判定 | 證據 |
| --- | --- | --- |
| 播放中優先，多支取最近開始 | ✅ | `user.js:114-115`、`465-469`；`core.test.mjs:144-150`；`browser.test.mjs:193-196` |
| 其次最近播放或 `pointerdown` 的播放器 | ✅ | `user.js:116`、`471-476`；`browser.test.mjs:197-200` |
| 唯一一支 | ✅ | `user.js:117`；`core.test.mjs:158-163` |
| 都沒有時提示「請先播放一集」 | ✅（有詮釋差異） | `user.js:390-394`；`browser.test.mjs:186-187`。頁面完全沒有 `<video>` 時不提示，實作驗證文件已註明；SPEC 4.1 字面為「都沒有時…以吐司提示」，建議調度者在 SPEC 補一句確認（R10） |

### 2.4 第 4.2 節 快轉／快退

| 條目 | 判定 | 證據 |
| --- | --- | --- |
| `window` capture `keydown` | ✅ | `user.js:512` |
| 忽略可編輯元素（含 `composedPath()[0]`） | ✅ | `user.js:79-85`、`90`；`core.test.mjs:97-105`；`browser.test.mjs:166-171` |
| 忽略 `isComposing`／229／`repeat`／Ctrl／Alt／Meta | ✅ | `user.js:89-90`；`core.test.mjs:107-111`；`browser.test.mjs:157-165` |
| 設定視窗開啟時不作用 | ✅ | `user.js:380`；`browser.test.mjs:302-304` |
| 不分大小寫 | ✅ | `user.js:91`；`browser.test.mjs:152-153` |
| `duration` 非有限值不動作且不丟例外；上限 `duration-0.1`、下限 0、相同不動作 | ✅ | `user.js:98-108`；`core.test.mjs:124-138`；`browser.test.mjs:141-142`、`173-176` |
| 只在實際動作時 `preventDefault`＋`stopPropagation`，吐司文字 | ✅ | `user.js:397-401`；`browser.test.mjs:146-161` |

### 2.5 第 4.3 節 自動下一集與倒數

| 條目 | 判定 | 證據 |
| --- | --- | --- |
| document capture 監聽、每次讀最新設定、`autoNext` 關閉不動作 | ✅ | `user.js:410-422`、`516`；`browser.test.mjs:255-269` |
| 觸發條件（`ended`／剩餘 ≤ `endOffset` 且播放中、`duration` 有限） | ✅ | `user.js:405-408`、`422` |
| 下一集只在所屬 `article` 的 `.entry-content a`；後援只用頁面唯一 `article` | ✅ | `user.js:121-131`；`core.test.mjs:172-188`；`browser.test.mjs:202-211`（分類頁最新集不借用其他 article） |
| 找不到：「沒有下一集」，本次不再提示 | ✅ | `user.js:423-425`；`browser.test.mjs:205-207`、`247-250` |
| 倒數吐司＋取消按鈕＋`Esc`；結束 `location.assign`；0 時直接跳 | ✅（有 R1 缺陷） | `user.js:318`、`381-386`、`426-453`；`browser.test.mjs:216-243`、`275-278` |
| 每個 video＋來源只觸發一次；拖回區間外或重播才重新啟用；倒數中拖回自動取消 | ✅ | `user.js:333-342`、`415-421`；`browser.test.mjs:227-239`、`275-278` |

### 2.6 第 4.4 節 自動開始

| 條目 | 判定 | 證據 |
| --- | --- | --- |
| 每次頁面載入只嘗試一次，點第一個可見 `.vjs-big-play-button` | ✅ | `user.js:479-502`；`browser.test.mjs:94-108`（重新顯示大按鈕並製造 DOM 變動，仍只點一次、暫停不被重播） |
| MutationObserver 等待，找到或 15 秒逾時後 `disconnect` | ✅ / 🟡 | `user.js:484-488`、`505-509`。找到後停止有間接測試；15 秒逾時路徑未測 |
| 使用者已自行播放就不再點 | ✅ | `user.js:492`（SPEC 未要求，屬合理防護） |
| 約 4 秒未播放提示被擋 | ✅（有 R7 誤報風險） | `user.js:499-501`；`browser.test.mjs:129-136` |

### 2.7 第 4.5 節 預設速度

| 條目 | 判定 | 證據 |
| --- | --- | --- |
| 每個 video＋來源第一次 `playing` 套用（含 1） | ✅ / 🟡 | `user.js:456-463`；`browser.test.mjs:99`、`113-114`。同來源重新 `load()` 時不重套（R2） |
| 套用後不覆寫使用者速度 | ✅ | `browser.test.mjs:101-111` |
| 設定改動立即套用到目標影片 | ✅ | `user.js:350-354`；`browser.test.mjs:123`、`353` |

### 2.8 第 4.6 節 吐司

| 條目 | 判定 | 證據 |
| --- | --- | --- |
| 單一 Shadow DOM host、樣式封裝 | ✅ | `user.js:134-135`、`167-172`；`browser.test.mjs:374` |
| 不搶焦點（除取消鈕外不可聚焦） | ✅ | `user.js:139-141`、`183-198`（`role=status`、不呼叫 `focus()`） |
| 下方中央；全螢幕時移入全螢幕元素 | ✅ / 🟡 | `user.js:136`、`177-181`、`206`；`browser.test.mjs:376-382`。全螢幕元素是 `<video>` 本身時無法移入，吐司不可見（R9） |
| 約 1.5 秒消失、新取代舊、倒數持續 | ✅ / 🟡 | `user.js:24`、`185-197`；1.5 秒消失沒有直接斷言 |

### 2.9 第 4.7 節 選單

| 條目 | 判定 | 證據 |
| --- | --- | --- |
| 三項、順序、✓／○ 文字 | ✅ | `user.js:370-375`；`browser.test.mjs:258` |
| 切換時先 unregister 再註冊、不重複 | ✅ | `user.js:366-368`；`browser.test.mjs:259-274`（unregister id `[1,2,3]`、總數維持 3） |

### 2.10 第 4.8 節 設定視窗

| 條目 | 判定 | 證據 |
| --- | --- | --- |
| Shadow DOM 模態、涵蓋全部欄位、布林用核取方塊 | ✅ | `user.js:155-165`、`253-263` |
| 儲存逐欄驗證、欄位旁錯誤、不儲存；成功關閉＋吐司 | ✅ | `user.js:232-246`；`browser.test.mjs:311-327`、`346-352` |
| 取消／Esc／背景關閉不儲存、焦點還原 | ✅（有 R4） | `user.js:265-269`、`276-282`、`289-295`；`browser.test.mjs:306-309`、`325-333` |
| 開啟時快捷鍵不作用、按鍵不外洩 | ✅ / 🟡 | `user.js:274-283`、`380`；`browser.test.mjs:300-305`。只在焦點留在視窗內時成立，Tab 可離開視窗（R5） |
| 還原預設只填表單 | ✅ | `user.js:268`；`browser.test.mjs:335-341` |

### 2.11 第 5 節 驗證

| 條目 | 判定 | 證據 |
| --- | --- | --- |
| `node --check`、`node --test anime1/tests/`，不改 `package.json` | ✅ | 本次執行通過；diff 未動 `package.json` |
| 純邏輯四類 | ✅ | `core.test.mjs` |
| 瀏覽器測試使用本機 Chromium、不下載、載入正式 `.user.js` | ✅ | `tests/support.mjs:39-68`、`browser.test.mjs:40-61`；找不到時明確 skip，不會假通過 |
| README 列出待實站驗證 | ✅ | `README.md:75-88`，與 site-probe 第 5 節一致，另補全螢幕吐司一項 |

## 3. 品質軸：意見

嚴重度：**阻擋**＝不可合併；**應修**＝合併前修正較佳；**建議**＝可於後續改善。

### R1【應修】倒數「取消」按鈕每秒重建，點擊可能失效、鍵盤焦點遺失

- 位置：`user.js:433-439`（`render()` 每秒呼叫 `ui.toast(...)`）→ `user.js:186-194`（`replaceChildren` 後重新建立 `<button>`）
- 可能性 × 影響：滑鼠點擊從按下到放開約 100 ms，倒數每 1000 ms 重建一次，約有一成機率剛好跨過換秒；此時 `click` 不會觸發，倒數照常結束並跳頁，使用者以為已取消。用 Tab 聚焦按鈕的使用者，焦點每秒被移除，無法用 Enter 取消。中 × 中。
- 重現：`/tmp/t320/probe.mjs` 情境 B：在按鈕上 `mouse.down()`，等文字從 3 變 2 後 `mouse.up()` → 2.6 秒後網址變成 `?p=102`（沒有取消）。`probe2.mjs`：聚焦「取消」後 1.1 秒，`shadowRoot.activeElement` 從「取消」變成 `null`。
- 建議修法：倒數開始時建立一次吐司與按鈕，每秒只更新 `<span>` 的 `textContent`（例如 `ui.toast` 回傳 label 節點，或新增 `ui.updateText()`）；補一個「在換秒前後按下／放開仍可取消」或「聚焦跨秒仍保留」的瀏覽器測試。

### R2【建議】同一來源重新載入後，預設速度沒有重新套用

- 位置：`user.js:333-341`（只以 `currentSrc` 變化判斷換來源）、`456-463`
- 可能性 × 影響：HTML 規格的媒體載入演算法會把 `playbackRate` 重設為 `defaultPlaybackRate`。站方或 video.js 用同一網址重新 `load()`（錯誤重試、重新設定相同來源）時，速度回到 1，但紀錄仍是 `speedApplied: true`，不會再套用。實站是否發生未知（換簽章網址時 `src` 會變，已能正確重設）。低 × 低。
- 重現：`probe.mjs` 情境 A：預設速度 2、播放中 → `v.load(); v.play()` → `playbackRate` 變成 1，且不再被設回 2。
- 建議修法：在 document capture 監聽 `loadstart`（或 `emptied`）時重設該 video 的紀錄，取代或補充 `currentSrc` 比對；也可同時設定 `video.defaultPlaybackRate`，讓瀏覽器在重新載入時自行帶入。

### R3【建議】自動開始等待播放器期間，從選單關閉「自動開始」仍會點擊

- 位置：`user.js:480`（只在啟動時讀一次 `autoStart`）、`490-498`
- 可能性 × 影響：播放器較晚出現（最多等 15 秒）且使用者剛好在這段時間關閉自動開始，仍會被自動播放一次；與 SPEC 第 3 節「設定改動立即生效」不一致。低 × 低。
- 重現：`probe.mjs` 情境 D：播放器延遲 1.5 秒初始化，載入後立即從選單關閉自動開始 → 儲存值 `autoStart: false`，但 `__bigPlayClicks` 仍為 1。
- 建議修法：`attempt()` 開頭加上 `if (!readSettings().autoStart) return finish();`。

### R4【建議】在輸入框按住滑鼠選字、放開在背景上，設定視窗會關閉並丟失修改

- 位置：`user.js:265-267`（以 `click` 的 `event.target === overlay` 判斷點背景）
- 可能性 × 影響：`mousedown` 與 `mouseup` 落在不同元素時，`click` 的目標是兩者的共同祖先，也就是 `overlay`，於是視為點背景。拖曳選字超出對話框是常見操作，修改會在沒有提示下被丟棄。低 × 中。
- 重現：`probe.mjs` 情境 C：在 `skipSeconds` 輸入框內按下，拖到 (5,5) 放開 → 對話框數量 0。
- 建議修法：記錄 `pointerdown` 的目標，只有 `pointerdown` 與 `click` 都落在 `overlay` 本身時才關閉。

### R5【建議】設定視窗沒有焦點限制，Tab 會離開視窗，之後按鍵會傳給站方

- 位置：`user.js:255`（宣告 `aria-modal="true"`）、`274-283`（攔截只掛在 `overlay` 上）
- 可能性 × 影響：連按 Tab 後焦點移到頁面元素（重現時停在 `#editable`）；此時 `Esc` 無法關閉視窗，按鍵也會送到站方，與 SPEC 4.8「視窗內按鍵不外洩」的精神不完全一致。快捷鍵仍因 `dialog.isOpen()` 停用。低 × 低。
- 重現：`probe.mjs` 情境 C 後段：開啟視窗後按 15 次 Tab → `document.activeElement` 為 `DIV#editable`。
- 建議修法：在 overlay 的 `keydown` 處理 Tab／Shift+Tab 在第一個與最後一個可聚焦元素之間循環；或改用原生 `<dialog>` 的 `showModal()`（Shadow DOM 內可用），可同時獲得 inert 背景與 `Esc` 處理。

### R6【建議】數字欄接受 `0x10`、`1e1`、前後空白等寫法

- 位置：`user.js:227`（`Number(input.value)`）
- 可能性 × 影響：`Number("0x10") === 16`、`Number("1e1") === 10` 都會通過整數驗證並儲存。結果仍在合法範圍內，不會壞掉，只是與「請輸入整數」的提示不一致。極低 × 極低。
- 重現：`probe.mjs` 情境 E：填入 `0x10`、`1e1` 後儲存 → `skipSeconds: 16`、`endOffset: 10`。
- 建議修法：數字欄先以 `/^\d+(\.\d+)?$/` 檢查格式（小數只給速度欄），不符就視為 `NaN`。

### R7【建議】來源載入較慢時，會誤報「瀏覽器擋下自動播放」

- 位置：`user.js:499-501`
- 可能性 × 影響：站方點擊大按鈕後要先 `POST v.anime1.me/api` 取得簽章網址，再載入 mp4／HLS。網路慢或 API 回應超過 4 秒時，影片還沒開始播放，就會提示被擋，但其實稍後會自己播放。SPEC 寫的是「約 4 秒」，所以實作符合規格，問題在規格本身的假設。中 × 低（只是一則錯誤提示）。
- 重現：`probe2.mjs`：讓 `play()` 延遲 5 秒才執行 → 4.6 秒時吐司顯示「瀏覽器擋下自動播放，請手動點擊播放」。
- 建議修法（擇一）：檢查時若 `video.networkState === NETWORK_LOADING` 或 `readyState < HAVE_FUTURE_DATA` 且沒有錯誤，就延後再檢查一次；或把文字改成較不武斷的「尚未開始播放，若被瀏覽器擋下請手動點擊播放」。列入待實站驗證項目，並由調度者決定是否調整 SPEC。

### R8【建議】Tampermonkey 沙箱下，`window` 旗標的防護範圍有限

- 位置：`user.js:315-316`
- 可能性 × 影響：有 `@grant` 時，Tampermonkey 給每支腳本的 `window` 是各自的沙箱代理，旗標不會跨腳本共享；同一份腳本被重複安裝成兩支時，兩支都會執行。測試是以頁面 `<script>` 重複注入（`browser.test.mjs:366-367`），走的是同一個 `window`，無法代表實機。舊版腳本另一問題（J 被快轉兩次）實際上已被新版在 `window` capture 呼叫 `stopPropagation()` 擋下舊版的 `document` 監聽，影響不大。低 × 低。
- 建議修法：另外在共享的 DOM 上做標記（例如檢查 `document.querySelector("[data-anime1-player-ui]")` 已存在，或在 `document.documentElement` 設 `data-` 屬性），並把「Tampermonkey 實機重複安裝」加入 README 待實站驗證清單。

### R9【建議】README 對全螢幕與 Esc 的描述過於絕對

- 位置：`README.md:29`（「全螢幕時也看得到」）、`README.md:38`（「倒數中按下會取消自動下一集」）；程式 `user.js:179`
- 可能性 × 影響：全螢幕元素是 `<video>` 本身時（例如使用原生控制列、部分行動瀏覽器），`mount()` 會退回 `body`，吐司與倒數都看不到。元素全螢幕時，按 `Esc` 通常會先被瀏覽器拿去離開全螢幕，不一定會送到頁面，所以第一次按 `Esc` 可能沒有取消倒數。低 × 低。
- 建議修法：README 改成「video.js 播放器全螢幕時也看得到」，並註明「全螢幕時第一次按 `Esc` 會先離開全螢幕」；README 第 88 行的待實站驗證項目已涵蓋全螢幕吐司，可再加上 Esc 一項。

### R10【建議】「頁面沒有任何影片時不提示」是對 SPEC 的詮釋，需調度者確認

- 位置：`user.js:391-393`；`research/2026-12-05-implementation-verification.md:37`
- 說明：SPEC 4.1 寫「都沒有時（例如分類頁尚未播放任何一集）不動作，以吐司提示」。實作在頁面完全沒有 `<video>` 時（首頁、搜尋頁）不提示，理由合理，避免在無影片頁面打擾使用者，README 第 25 行也只描述分類頁情境。建議調度者在 SPEC 補上這條例外，讓規格與實作一致。

## 4. 其他觀察（不列為問題）

- **事件監聽洩漏**：全域監聽都只在啟動時註冊一次（`user.js:206`、`512-521`）。吐司按鈕與設定視窗的監聽會隨節點移除一起回收，倒數 `setInterval` 在所有路徑都會 `clearInterval`（`user.js:447-453`）。非 SPA 網站，不需要卸載邏輯。沒有發現洩漏。
- **例外處理**：`seekTarget` 擋下 `NaN`／`Infinity`（修正舊碼 K4）；選擇器呼叫前都有檢查 `closest` 是否存在；瀏覽器測試每項都斷言沒有 `pageerror`。
- **對站方 DOM 的副作用**：只新增一個 Shadow host（全螢幕時暫時移入 `.video-js`），不改站方節點。`MutationObserver` 最多觀察 15 秒，找到播放器就停止，修正了舊碼 A1、A2。
- **站方熱鍵衝突**：本腳本在 `window` capture 呼叫 `stopPropagation()`，可擋下 video.js 在播放器元素或 `document` 上的監聽；如果站方也在 `window` capture 註冊，而且比本腳本早，仍然會先執行。這一點已列在 README 待實站驗證（`README.md:87`）。
- **多次 `loadstart`／先點大按鈕才換來源**：紀錄以 `currentSrc` 為準，第一次 `playing` 時才套用速度，所以「點擊後才設定來源」的流程可以正確處理（測試模擬頁就是這個流程，`tests/support.mjs:104-110`）。同一來源重新載入的情況見 R2。
- **精簡與易讀**：529 行，分成純政策、UI、啟動三段，命名清楚。設定視窗的 HTML 樣板（`user.js:255-263`）較密，但還可以讀。
- **測試品質**：瀏覽器測試實際載入正式檔、用真的媒體元素（WAV 來源）和真實鍵盤／滑鼠事件，能驗證行為，不只是測模擬物件。未涵蓋的部分：15 秒逾時、1.5 秒自動消失、R1–R5 的情境、Tampermonkey 實機、真實 video.js。README 第 69–73 行已清楚說明驗證界線，沒有過度承諾（R9 兩句措辭除外）。

## 5. 合併前提與必修清單

**可以合併**，前提是處理以下必修項：

1. **R1**：倒數吐司只建立一次「取消」按鈕，每秒只更新文字；補對應的瀏覽器測試。

可於合併後追蹤（建議）：R2、R3（各一行左右的修正，建議與 R1 一起處理）、R4、R5、R6、R7（需調度者決定 SPEC 文字）、R8、R9（README 措辭）、R10（SPEC 補例外）。

## 6. 第 2 輪複審

- 範圍：`git diff 0ca4d76..54b59d9`（HEAD `54b59d9`「fix: 依審查修正 Anime1 倒數取消、自動開始與設定視窗細節」）
- 以下 `file:line` 皆指 `54b59d9`；`user.js` = `anime1/anime1-player.user.js`
- R10 已由調度者在 `0ca4d76` 補進 SPEC，不在本輪範圍

### 6.1 結論

**R1–R9 都已修正，沒有阻擋或應修項目，也沒有必修項目，可以合併。** 本輪新發現 1 項建議（N1）。這個問題第 1 輪就已存在，不是本輪修正引入的。

### 6.2 驗證

| 指令 | 結果 |
| --- | --- |
| `node --check anime1/anime1-player.user.js` | 通過 |
| `node --test anime1/tests/` | tests 31／pass 31／fail 0／skipped 0，約 41.9 秒 |
| `node /tmp/t320/probe.mjs`、`probe2.mjs`（第 1 輪重現腳本重跑） | R1–R6 的重現情境都不再發生（見 6.3） |
| `node /tmp/t320/probe4.mjs`、`probe5.mjs`（本輪新增） | 用來檢查 R1 的邊界、R5 焦點循環，以及 N1 |

### 6.3 R1–R9 逐項確認

| 項目 | 判定 | 修正位置 | 證據 |
| --- | --- | --- | --- |
| R1 倒數按鈕每秒重建 | ✅ 已修 | `user.js:192-215`（`toast()` 回傳 `isCurrent`／`setText`，`hideToast` 遞增 `generation`）、`user.js:479-482` | probe：按下與放開跨過換秒後，網址仍是 `?p=101`；聚焦「取消」1.1 秒後焦點仍在「取消」。probe4：倒數吐司被選單吐司取代，下一秒倒數會連同按鈕重建，按「取消」後不跳頁。瀏覽器測試新增「跨換秒仍可取消」與「聚焦後 Enter 取消」 |
| R2 同網址重新載入 | ✅ 已修 | `user.js:374-385`、`570`（`loadstart` 時刪除紀錄、取消屬於它的倒數） | probe A：`load()` 後速度回到 2（第 1 輪是 1）。換網址一定會觸發 `loadstart`，因此不再比對 `currentSrc` 沒有遺漏情況 |
| R3 等待期間關閉自動開始 | ✅ 已修 | `user.js:538` | probe D：點擊次數 0（第 1 輪是 1）；有對應瀏覽器測試 |
| R4 拖曳選字放開在背景 | ✅ 已修 | `user.js:283-293` | probe C：對話框仍在。用 Enter 或空白鍵觸發「取消」按鈕時，`click` 的目標是按鈕本身，不受新判斷影響 |
| R5 焦點循環 | ✅ 已修 | `user.js:273`（form `tabindex="-1"`）、`300-327` | probe：連按 15 次 Tab，焦點仍在視窗內（`autoNext`）。probe4：點標題後焦點落在 FORM，Shift+Tab 跳到「儲存」，Tab 跳到 `skipKey`，Esc 可以關閉。所有 input／button 都可見且沒有 disabled，用 `querySelectorAll("input, button")` 取第一個與最後一個是正確的 |
| R6 數字格式 | ✅ 已修 | `user.js:169-171`、`245` | probe E：`0x10`、`1e1` 不再儲存；core 新增 16 個格式案例 |
| R7 自動開始誤報 | ✅ 已修（有 N1） | `user.js:545-555` | 重新檢查的時間點是 4、6、8、10、12 秒，第 12 秒時 `12000 < 11000` 不成立，於是提示，最晚約 12 秒，與 README 一致。測試涵蓋三種情境：有來源但被擋（約 4 秒）、尚未取得來源（約 12 秒）、API 6 秒後才回應但最後有播放（不提示）。第 1 輪 probe2 的情境是「`src` 已設定、只延後 `play()`」，此時 `networkState` 是 IDLE，仍會在第 4 秒提示。實站流程是 API 回來後才設定來源，所以這個情境不實際，不列為問題 |
| R8 跨沙箱標記 | ✅ 已修 | `user.js:353-358` | 先檢查 `window` 旗標與 `documentElement[data-anime1-player]`，再設定兩者。瀏覽器測試新增「標記已存在時不啟動（選單、自動開始、UI 都沒有）」，並在重複執行測試中檢查標記值。在 Tampermonkey 實機上的效果已列入 README 待實站驗證（`README.md:92`）。這個標記讓頁面多出一個屬性，沒有其他副作用 |
| R9 README 措辭 | ✅ 已修 | `README.md:29`、`38`、`91-92` | 全螢幕與 Esc 的說法已改得較保守，並新增兩項待實站驗證 |

### 6.4 本輪新問題檢查

- **R5 焦點循環**：沒有發現新問題。焦點沒有被困住的情況：Esc、取消、儲存都能關閉視窗，關閉後焦點會還原。
- **R7 計時**：檢查流程有上限，不會無限重排；`video` 為 `null` 時直接在第 4 秒提示，不會丟出例外。如果實站用 MSE 播放 HLS，被擋時 `networkState` 可能一直是 LOADING，提示會延到約 12 秒才出現。這段時間有上限，可以接受。
- **R8 標記**：沒有發現新問題。如果啟動過程中拋出例外，標記仍會留著，同頁不會重試；但啟動流程本來就不會重試，影響不變。
- **R2 `loadstart`**：同網址重新載入時，使用者手動調整的速度會被預設速度蓋掉，這是刻意的取捨，README 第 28 行已說明。
- **R3**：等待期間每次 DOM 變動都會呼叫 `GM_getValue`，最多持續 15 秒，成本可以忽略。

### 6.5 新意見

#### N1【建議】自動開始成功後，若使用者在 4 秒內暫停，會誤報「尚未開始播放」

- 位置：`user.js:547-555`。只用 `video.paused` 判斷，沒有區分「從未開始播放」與「播放後被使用者暫停」。
- 可能性 × 影響：使用者頁面一載入就暫停（例如要先調音量或離開座位），約 4 秒後會看到錯誤提示，1.5 秒後自動消失。低 × 低。第 1 輪就存在，不是本輪引入的，本輪也沒有加重。
- 重現：`/tmp/t320/probe5.mjs`：自動開始成功，0.5 秒後暫停，第 2–3 秒取樣時吐司顯示「尚未開始播放，若被瀏覽器擋下請手動點擊播放」。
- 建議修法：點擊時記下 `playSequence`（或該 video 的 `activity.startedAt`），`check()` 時如果該 video 在點擊後已觸發過 `play`／`playing`，就不提示。

### 6.6 必修清單（第 2 輪）

**沒有必修項目。** N1 可於後續處理。
