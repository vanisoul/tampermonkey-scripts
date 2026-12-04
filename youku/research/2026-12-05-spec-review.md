# 優酷評估與 SPEC 草案獨立審查（T295）

- 日期：2026-12-05
- 審查者：yk-review（pane w3N:p6），ORCHESTRATION_ID=orch-youku-20261205
- 審查基準：branch `feat/youku-native`，HEAD `14101ac`；審查對象為未提交的 `youku/2026-12-05-youku-native-assessment.md`（下稱 A）、`youku/SPEC.md`（下稱 SPEC）
- 對照來源：`src/youku-buffer-time-change.tsx`（S）、`dist/src/youku-buffer-time-change.js`（D）、`youku/research/2026-12-05-legacy-behavior.md`（L）、`youku/research/2026-12-05-site-probe.md`（SP）、`youku/research/site-probe/js/*`
- 方式：只讀。除本檔外沒有修改任何檔案，也沒有執行 Git 狀態變更。

## 結論

整體**可以交給使用者確認**。功能盤點完整，沒有偷刪功能；移除範圍正確；核心機制（`_core` 優先＋輪詢比對）有靜態碼支持。**沒有高嚴重度問題**，但有 4 項中度問題建議先修正再給使用者看：問題摘要中有一列事實歸因錯誤（M1）、D2 會讓既有使用者的設定被靜默改回預設值（M2）、SPEC 內部對 timer 的規定互相矛盾（M3），以及 `??` 只走單一路徑，在 R2 未實測前可能比舊版退步（M4）。

## 發現清單

### 中

**M1｜A 問題摘要把「換集後回到預設值」歸成舊版的高嚴重度問題，但舊版其實會補回**

- 證據：A:41「高〔推測〕換集或換畫質時 `replaceManifest` 重建 timeline，設定回到預設 90／30」，引用 L P4。L:109 的 P4 前提是「換集時建立新的 `videoPlayer`／`_player`」，但 SP S2（A:9 也引用）確認換集只呼叫既有實例的 `playByVid`，不會重建。實例沒換，F4 每 3 秒呼叫的 `videoPlayer._player.onPlaying()` 仍是包裝函式（S:100、S:110-111），`statusChange` 會一直加，effect B 會重新套用（S:159-161）。L:90 的 SIM 也顯示 config 每約 3 秒寫入一次（180 秒寫入 58 次）。
- 影響：只要舊路徑存在而且正在播放，舊版大約 3 秒內就會補回。真正的問題是 P1 的無限包裝，以及 `_proxy.player` 有條件才存在（A:40），不是「換集後不補回」。誇大舊版問題可能影響使用者的判斷。
- 建議：這一列改成「中〔推測〕：timeline 重建後，舊版只靠 P1 的無限迴圈，在播放中約 3 秒補回；暫停或路徑不存在時不會補回」；或把它併入 A:40。另外註明 L P4 的前提已被 SP S2 推翻。

**M2｜D2 的範圍會讓既有使用者超出範圍的設定被靜默改回 250**

- 證據：SPEC:32 規定 10–1800；SPEC:36「讀取時如果遇到不合法的舊值……執行時改用預設值，不覆寫」。舊版接受任何非 NaN 的 `parseInt` 結果（S:147-151；L P10），所以已存的值可能是 3600、5、0 等。A:54 的 D2 只寫「擋掉 0、負數、極大值」，沒有提到對現有資料的影響。
- 影響：曾設定 3600 的使用者升級後會靜默改成 250，等於變更既有行為，也跟 D3「保留既有使用者的設定」的目的衝突。
- 建議：在 D2 加一個子問題讓使用者選：(a) 超出範圍時改回預設值；(b) 夾到 10／1800；(c) 已存的舊值照原樣沿用，只有新輸入才驗證。另外規定：遇到不合法的舊值時，選單文字要顯示實際生效的值，按快捷鍵時也要用吐司說明一次。推薦 (b)，或 (c) 加上「只拒絕 ≤0 或非有限數」。

**M3｜SPEC 對 timer 的規定前後矛盾**

- 證據：SPEC:84 規定吐司「約 3 秒後消失，同時只顯示一則」，這需要 `setTimeout`（或動畫事件）；但 SPEC:90 規定「輪詢從頭到尾只有一個 interval；不建立其他 timer、observer」。
- 影響：實作者照字面做的話，吐司沒辦法自動消失；審查時也會有爭議。
- 建議：SPEC:90 改成「只有一個 interval；吐司只用一個 `setTimeout`，新吐司出現時先 `clearTimeout`；不建立 observer」。測試 #8（SPEC:106）一併檢查 timeout 不會累積。

**M4｜`_core ?? _proxy.player` 只寫一條路徑；R2 未實測前，可能比舊版少寫**

- 證據：SPEC:41 用 `core?._core ?? core?._proxy?.player`。SP R2（SP:57）`_proxy.player === _core` 還沒實測；A:86 也列為風險。靜態碼中 `this._core=new Mf(i)` 與 `this._proxy&&this._proxy.setPlayer(this._core)` 在同一個函式裡（kuplayer byte offset 1900128、1900504，`grep -ob` 結果），推論兩者相同是合理的，但 `_core` 的重建時機和 setPlayer 的同步沒有實測。
- 影響：如果兩者不同，舊版寫的是 `_proxy.player`，新版只寫 `_core`，屬於功能退步。
- 建議：改成「收集 `_core` 與 `_proxy.player` 中存在的物件，去掉重複（`===`）後，兩者的 timelineList 都套用」；讀緩衝量時才用 `_core` 優先。這樣在兩者相同時，行為跟目前的 SPEC 一樣，成本也很低。必測情境 1（SPEC:99）加上「兩者不同時都會寫入」。

### 低

**L1｜〔新增〕標記不完整**：以下是舊版沒有的行為，但 A 的待決表沒有列出，SPEC 也沒有標 〔新增〕：`@noframes`（SPEC:23）、`keydown` 改用 capture（SPEC:60，舊版是 bubble，S:171）、`defaultPrevented`／`select`／`role="textbox"` 篩選（SPEC:62、64）、以 code point 計算，所以 emoji 變成可以設定（SPEC:33，舊版會拒絕，見 L P10）、全域旗標防重複執行（SPEC:89）。建議在 A 加一列「小幅行為差異」讓使用者一次確認，SPEC 對應位置補上 〔新增〕。

**L2｜在 document capture 檢查 `defaultPrevented` 幾乎沒有作用**：SPEC:62 在 capture 階段，網站在目標元素上的 handler 還沒執行，所以 `defaultPrevented` 通常是 false；而且舊版即使網站已經 preventDefault 也會觸發。建議刪掉這個條件，或明確寫出用意。

**L3｜`Number()` 太寬鬆**：SPEC:32 用 `Number()` 轉換，`"0x64"`、`"1e2"`、`"250.0"` 都會被接受成整數。建議規定輸入去掉前後空白後必須符合 `/^\d+$/`，再檢查範圍；測試 #7 補上這些案例。

**L4｜選單重新註冊的細節沒有寫清楚**：SPEC:73 只寫「先 unregister 再重新註冊」，沒有寫要保存 `GM_registerMenuCommand` 回傳的 id，也沒有寫只改一項時要不要兩項都重新註冊。只重註冊其中一項的話，選單順序會對調。測試 #7（SPEC:105）「只重新註冊一次」在有兩個選單項目時也有歧義。建議規定：保存兩個 id；任一設定改變時，依固定順序把兩項都取消再註冊，所以每次改值是 2 次註冊、2 次取消。（〔推測〕新版 Tampermonkey 可以用 `options.id` 原地更新，但不同管理器的支援程度不一，不建議依賴。）

**L5｜GM 值的讀取時機沒有規定**：SPEC 沒寫 `GM_getValue` 是啟動時讀一次，還是每輪都讀。如果每輪都讀，實際上就會跨分頁同步，跟 D16（A:68）衝突。建議寫明「啟動時讀一次，存在記憶體；只有本分頁的選單會更新」。

**L6｜全域旗標的位置**：SPEC:89 沒有指定旗標放在哪裡。Tampermonkey 沙盒裡的 `window` 每次注入都不同，放在那裡防不住重複注入。建議用 `unsafeWindow` 上不可列舉的 `Symbol.for(...)`，或寫明只防止同一個沙盒內重複執行。

**L7｜吐司在全螢幕時的細節**：在 kuplayer 中可以看到 `requestFullscreen(document.documentElement)` 以及網頁全螢幕（`_isWebFullScreen`，用 CSS 實作）（`grep -oE '.{80}requestFullscreen.{40}'`）。SPEC:83 沒寫 host 要用 `position:fixed` 加上最高 z-index，也沒寫全螢幕狀態改變時是否要搬移正在顯示的吐司；如果 `fullscreenElement` 是 `<video>`，元素掛進去也不會顯示。建議補上這三點，`<video>` 全螢幕的情況可以列為已知限制。

**L8｜移除條件前後不一致**：A:94 寫「使用者完成實站驗收（D10）後，才移除舊程式」，SPEC:119-120 卻允許「或明確接受只有模擬測試」之後就移除。建議兩邊統一，例如都採用 SPEC 的寫法。

**L9｜緩衝量的顯示格式沒有定義**：SPEC:67 的範例是 `42.5 秒`，但沒有規定要保留幾位小數。建議寫「四捨五入到小數 1 位」，方便測試斷言。

## 已檢查、沒有發現問題的項目

| 檢查項 | 結果與證據 |
| --- | --- |
| 舊功能是否漏列或偷刪 | A:20-30 的 F1–F9 跟 L:41-51、S 全檔一一對應；被移除的 F3、F4、F9 都是內部機制，有證據也有 D5 讓使用者確認 |
| 舊碼引用行號 | 抽查 S:53-59、61-77、84-104、108-113、126-127、141-142、159-161、164-175、177-185，跟原始碼相符 |
| `@grant` 完整性 | `sed -n 1,20p dist/...`：D:9-14 是 `unsafeWindow`、`GM_setValue`、`GM_getValue`、`GM_registerMenuCommand`、`GM_unregisterMenuCommand`，跟 SPEC:25 一致；吐司用 Shadow DOM，不需要 `GM_addStyle` |
| Metadata 沿用 | `@name`、`@namespace`、`@match`、`@license`、`@author` 跟 S:2-8 一致 |
| `_core` 路徑的實站碼依據 | `this._core=new Mf(i)`（byte 1900128）；`Mf=Of`（1757109）；`Of` 內有 `this.mainController=new Ph(...)`（1748311）和 `this.mediaEngine=`；`lastBufferInfo[`（1773021）。`_core.mainController.timelineList` 和 `_core.mediaEngine.lastBufferInfo.video` 在靜態碼中都成立。`sha256sum -c sha256sums.txt` 全部 OK |
| timeline 重建 | `this.timelineList=[]`、`this.timelineList=n`（2 處）、`filter(...destroy...)` 都存在，SP S12 正確；SPEC 每輪都重新取值、不快取，可以處理 |
| `videoPlayer` 晚出現 | SPEC:40-44、56 規定安全取值、例外不中斷、靜默等待；必測情境 2 有涵蓋 |
| 換集 | SPEC 每次都從 `unsafeWindow.videoPlayer` 重新取值，`_core` 被重建也能處理（`_core` 在帶 `EngineChange` 的函式中建立） |
| 路徑不存在 | SPEC:42「必須是陣列才處理」、SPEC:68-69 區分兩種讀取失敗的提示 |
| 只改已存在的屬性 | SPEC:50-52 沿用 S:67-74，必測情境 4 用 setter 計數驗證 |
| `BufferRemoveController` 的風險揭露 | `maxBufferLength||90`（byte 1739903）讀的是自己的 config；A:85、SPEC:124 已列為限制，沒有擅自修改 |
| 快捷鍵不干擾輸入 | SPEC:60-65 排除輸入元素、IME（`isComposing`／229）、repeat、Ctrl／Alt／Meta、沒有 key 的事件，也不 `preventDefault`；必測情境 6 涵蓋 L P6 的 SIM 案例 |
| 網站自身的 `v` 快捷鍵 | kuplayer、Play.chunk 中用 `keyCode==86`／`key==="v"` 搜尋，沒有命中，看不出衝突 |
| 選單與吐司方向 | 設定走 `GM_registerMenuCommand`、提示改用吐司、輸入保留 `prompt`，符合共同原則；SPEC:91 禁用 `alert` |
| 範圍控制 | D16 不加同步或開關；D6 不擴大 `@match`；D11、D12、D14 有標 〔新增〕 |
| 移除範圍 | `grep -rIil youku --exclude-dir={node_modules,.git,youku} .` 只命中 `src/youku-buffer-time-change.tsx`、`dist/src/youku-buffer-time-change.js`（另外命中的 `./.git` 是 worktree 指標檔）；`use-value`／`use-menu` 各有 10 支、`react-mount-after` 有 11 支其他腳本使用，跟 A:76-77 一致 |
| D15 跟 Bilibili 的對照 | `git ls-tree feat/bilibili-native-enhancer`：`bilibili/*.user.js`＋`tests/bilibili-native/`，`package.json` 有 `test:bilibili`；`/* TEST_EXPORTS */` 標記存在，A:67、SPEC:97 的描述正確 |
| 驗收片段可用 | `node --check devtools-readonly-check.js` 通過；`videoBufferedAhead`、`sameTimelineListAsLastRun` 欄位存在，SPEC:108-111 的步驟可以執行 |
| 驗收條件是否可測 | SPEC:115-120 都能對應到指令、grep 或測試（L3、L4、L9 的歧義除外） |
| L／SP 編號引用 | A、SPEC 引用的 P1–P11、Q1–Q8、S1–S15、R1–R9 都存在，而且內容相符（M1 除外） |

## 未驗證／限制

- 實站 runtime（R1–R9）沒有驗證；本審查只依靜態碼和文件。
- 引用的 offset 是 `grep -ob` 的 byte offset，SP 用的是字元 offset，數值會有些微差距，但對應的程式片段相同。

## 第 2 輪（2026-12-05，HEAD 14101ac，兩檔仍未提交）

方式：直接閱讀 A、SPEC 目前的內容並用 grep 核對，沒有使用 git diff。

### 第 1 輪問題的修正情況

| 項目 | 結果 | 證據 |
| --- | --- | --- |
| M1 | ✅ 已修正 | A:41 改成「中〔推測〕」，寫明舊版只在播放中約 3 秒補回、暫停或路徑不存在時不會補回，也註明 L P4 的前提已被 SP S2 推翻；SPEC:60 同步修改 |
| M2 | ✅ 已修正 | A:54-55 拆成 D2a（選單輸入時的範圍）與 D2b（已存的舊值，推薦原樣沿用），並列出 (a)／(b)／(c) 三個選項；SPEC:37-40 跟 D2b 一致；驗收條件 3（SPEC:137）與測試 7（SPEC:123）都有對應 |
| M3 | ✅ 已修正 | SPEC:102-105 改為一個 interval、一個 `setTimeout`（新吐司出現前先 clear）；測試 8（SPEC:125）檢查未清除的 timeout 最多 1 個；`grep '不建立其他 timer'` 沒有命中 |
| M4 | ✅ 已修正 | SPEC:46-48 寫入時兩條路徑去重後都套用，讀取時 `_core` 優先；A:15、22、40、88 同步修改；測試 1（SPEC:114）涵蓋同一物件和不同物件；`grep '??'` 沒有命中 |
| L1 | ✅ 已修正 | A:70 新增 D17，列出①–⑤；SPEC:23、33、67、72、101 都標了 〔新增〕〔待決 D17〕 |
| L2 | ✅ 已修正 | `grep defaultPrevented` 沒有命中；SPEC:70 的條件已刪除 |
| L3 | ✅ 已修正 | SPEC:32 改用 `/^\d+$/` 加範圍檢查；測試 7 列出 `0x64`、`1e2`、`250.0`、`12abc`、`-5` |
| L4 | ✅ 已修正 | SPEC:82-83 保存兩個 id，依固定順序 2 次取消、2 次註冊，不依賴 `options.id`；測試 7 有對應 |
| L5 | ✅ 已修正 | SPEC:36 規定只在啟動時讀一次；A:69 的 D16 同步修改 |
| L6 | ✅ 已修正 | SPEC:101 改用 `unsafeWindow` 上的 `Symbol.for`；新增測試 9（另見 N2） |
| L7 | ✅ 已修正 | SPEC:95-96 補上 fixed、最大 z-index、`<video>` 除外、`fullscreenchange` 時搬移；SPEC:146 與 A:89 列為已知限制 |
| L8 | ✅ 已修正 | A:97 跟 SPEC:139-140 一致：完成實站驗收或明確接受只有模擬測試，再加上獨立審查，才移除舊程式 |
| L9 | ✅ 已修正 | SPEC:74 規定四捨五入到小數 1 位；測試 6 有對應 |

### 新發現

**N1（低）｜已存的空白快捷鍵會被靜默改用 `v`，跟 D2b「不靜默改寫」的原則不一致，也沒有列為待決**

- 證據：SPEC:41 規定「`key` 的舊值……去掉空白後是空字串時，執行時使用 `v`」，但沒有標 〔待決〕。舊版可以把單一空白存成快捷鍵（S:130-136 只檢查 `length > 1`；L P10）。D17④（A:70）只寫到「選單輸入時拒絕空白」，沒有提到已存的舊值。另外，SPEC:84、87 寫「選單顯示實際已存的值」，遇到這種情況時選單會顯示空白，跟實際生效的 `v` 不一致。
- 建議：在 D17④ 補一句「已存的空白鍵改用 `v`（不改動資料）」讓使用者一併確認，SPEC:41 標上〔待決 D17〕；並規定這種情況下選單顯示實際生效的 `v`，或在旁邊註明已存的值無效。

**N2（低，〔推測〕）｜重複注入旗標的跨瀏覽器行為沒有驗證**

- 證據：SPEC:101 在 `unsafeWindow` 上設定 `Symbol.for` 旗標。Firefox 的 Tampermonkey 中，`unsafeWindow` 可能經過 Xray 包裝，從沙盒加上的 expando 屬性不一定能被另一次注入看到。測試 9（SPEC:126）用的是假的 `unsafeWindow`，驗證不到這一點。
- 影響：最壞情況是防重複失效，跟舊版一樣（舊版也沒有防重複），不會讓情況更差。
- 建議：在已知限制或 D17⑤ 註明「防重複只保證同一個執行環境；Firefox 的行為未實測」，不需要改設計。

### 範圍檢查

- 新增的行為都已標 〔新增〕 或列為待決：D2a、D2b、D11、D12、D14、D16、D17 都在 A 的待決表裡；SPEC 有 6 處 〔新增〕。只有 N1 那一行漏標。
- `fullscreenchange` 監聽器只為了讓吐司在全螢幕時能顯示。用吐司取代 `alert` 是共同原則的要求，不算擴充範圍。
- 沒有新增功能、介面、同步或開關；`@match`、`@grant`、移除範圍（A 第 5 節）都跟第 1 輪相同。

### 第 2 輪結論

M1–M4、L1–L9 共 13 項**全部修正**，沒有新的中或高嚴重度問題，只有 2 項低度（N1、N2），可以在使用者確認時一起處理。**建議交給使用者確認。**
