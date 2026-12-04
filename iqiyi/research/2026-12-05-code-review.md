# T310 獨立程式審查：愛奇藝快轉 2.0.0

- 審查者：rev-iqiyi-t310（pane w3M:p7），ORCHESTRATION_ID=orch-iqiyi-20261205
- 範圍：`git diff c416c6f..c2f89fc -- iqiyi/`（`iqiyi/iqiyi-skip.user.js`、`iqiyi/README.md`、`iqiyi/tests/**`）
- 依據：`iqiyi/SPEC.md`（定稿）、`research/2026-12-05-site-probe.md`（T288）、`research/2026-12-05-iqiyi-com-probe.md`（T304）、`main:bilibili/bilibili-enhancer.user.js`（參考實作）
- 方式：逐行閱讀＋重跑測試＋在 `/tmp` 副本做突變測試（mutation）確認測試是否真的能抓到問題。受審檔案都沒有修改；fixture 是在 `/tmp/t310` 的副本執行，沒有覆寫 repo 內的 `tests/evidence/`。依指示沒有跑實站 `run-live.mjs`，實站部分以 `tests/evidence/` 既有證據審查。

## 結論

**必修 0 項、建議 5 項、可略 7 項。** 可以進入使用者用 Tampermonkey 實際安裝確認（SPEC §6.5）。

規格符合度高：Metadata、設定正規化、略過條件、主片選擇、廣告中的行為、片尾前 1 秒、`preventDefault` 的時機、dialog 的 Esc／取消／驗證、GM 同步、guard 與 `pagehide` 清理都符合 SPEC。沒有使用 `innerHTML`，儲存值都先經過逐欄正規化才使用，正式腳本也沒有暴露測試 API。實作者自述的三項規格外補充都合理（見 §3）。

建議修正的項目都屬於低風險：README 有一句描述和實際行為相反、README 列的 Biome 指令會失敗、有兩個 fixture 測試沒有真正隔離出它宣稱驗證的分支、廣告判斷遇到「廣告暫停」時有缺口、全螢幕吐司還沒有在實站驗證。

## 1. 已執行的指令與結果

| # | 指令 | 結果 |
| --- | --- | --- |
| 1 | `git rev-parse --abbrev-ref HEAD; git log --oneline -6; git status --short` | `feat/iqiyi-native`，HEAD=`c2f89fc`，工作區乾淨 |
| 2 | `node --check iqiyi/iqiyi-skip.user.js` | 通過 |
| 3 | `node --test iqiyi/tests/` | 19/19 通過（6 個 suite） |
| 4 | `git archive c2f89fc iqiyi/iqiyi-skip.user.js iqiyi/tests \| tar -x -C /tmp/t310`，再到 `/tmp/t310` 執行 `node iqiyi/tests/run-fixture.mjs` | 48/48 通過，結束碼 0（腳本 sha256 和 repo 相同：`177a6337…f0d`） |
| 5 | 在 `/tmp/t310` 做 4 個突變，每個都重跑 fixture（見 §4） | M1、M3 被抓到；M2、M4 沒被抓到 |
| 6 | `npx -y @biomejs/biome@1.9.4 check iqiyi/iqiyi-skip.user.js iqiyi/tests`（README:66 的指令） | **失敗**：`tests/evidence/fixture-results.json` 格式不符（Found 1 error） |
| 7 | `npx -y @biomejs/biome@1.9.4 check iqiyi/iqiyi-skip.user.js iqiyi/tests/*.mjs iqiyi/tests/fixture` | 通過（6 個檔案） |
| 8 | 讀 `tests/evidence/live-results.json`、`live-run1.log`、`fixture-results.json` | 實站 9/9、fixture 48/48；實站的 console 只有 LITE 擋資源產生的 `ERR_FAILED` |
| 9 | `pgrep -af "t310\|run-fixture"` | 結束後沒有我啟動的行程殘留（另一個 Chromium 屬於 youtube worktree 的 `live-test.mjs`，不是本任務啟動的） |

## 2. 規格符合度逐項

| SPEC | 實作位置 | 判定 |
| --- | --- | --- |
| §2 Metadata | `iqiyi-skip.user.js:1-16`；`core.test.mjs:64-81` 逐行比對 | 符合 |
| §3 設定：鍵名、預設、逐欄驗證、存小寫、排除 `m`／空白／方向鍵、1–600 整數 | `:23-28`、`:36-57`；表單 `:60-71` | 符合（空白和方向鍵由 `^[a-z0-9]$` 自然排除） |
| §3 `GM_addValueChangeListener` 同步 | `:415-417`、`:441` | 符合；fixture 有驗證「同步到不合法值時逐欄回預設」 |
| F1 `window` capture | `:437` | 符合 |
| F1 略過條件（composedPath()[0] 可編輯、本腳本 Shadow DOM、IME／229、Ctrl/Alt/Meta/Shift、repeat、defaultPrevented） | `:73-98` | 符合；Caps Lock 下的大寫 J 也能觸發 |
| F1 每次按鍵重新找主片、只用 `> video` | `:29`、`:116-118`、`:397` | 符合 |
| F1 順序：找不到主片 → 廣告中吐司 → 未就緒不吐司 | `:397-403` | 符合 |
| F1 片尾前 1 秒／已在最後 1 秒內不動作 | `:106-113` | 符合；邊界 `t == duration-1` 視為片尾，有測試 |
| F1 只有成功操作才 `preventDefault()` | `:404-412` | 符合；廣告中和未就緒都不攔截（fixture／實站都有驗證 `defaultPrevented`） |
| F2 單一選單、Shadow DOM 原生 `<dialog>` + `showModal()`、欄位與按鈕 | `:213-322`、`:348`、`:439` | 符合 |
| F2 驗證失敗顯示欄位錯誤、不關閉；合法就寫入、生效、關閉、吐司 | `:264-295` | 符合 |
| F2 Esc／取消不儲存；站方攔下 Esc 時仍以 capture 處理 | `:262`、`:296-316` | 符合（和 Bilibili 參考實作相同寫法） |
| F2 視窗開啟時快捷鍵不作用於背景 | `:395` 加上宿主攔截冒泡 `:176-177` | 符合（但測試沒有隔離驗證，見 S4） |
| F3 吐司右上、`role=status`、`aria-live=polite`、`pointer-events:none`、2.6 秒、全螢幕掛進 `fullscreenElement` | `:146-148`、`:169-170`、`:185-199` | 符合；`VIDEO`／`IFRAME`／`IMG`／`CANVAS` 改掛回 body，屬合理變通（N6） |
| F4 guard、非 persisted `pagehide` 清理 | `:347`、`:367`、`:419-432` | 符合；選單、listener、UI、guard 都會清理 |
| 安全 | 全檔只用 `textContent`／`setAttribute`；吐司字串是常數加上已正規化的整數 | 沒有 `innerHTML`，沒有儲存值注入的路徑 |
| 不暴露測試 API | `:450` 只有註解標記；`load-userscript.mjs:25-37` 只在記憶體中替換 | 符合（guard 物件見 N4） |

## 3. 實作者自述的規格外補充

1. **設定視窗宿主攔下 keydown/keyup/keypress 冒泡**（`:176-177`、`:329`）：**同意**。T288 證實站方的 hotkeys 掛在 `document` 冒泡階段，而且只看 `event.target`（跨過 Shadow 邊界後會被重新指定成宿主 div），不攔的話在視窗裡打 `m`／空白就會操作背景影片。這個攔截只影響從本腳本 dialog 內發出的事件，站方的輸入框和其他按鍵都不受影響。突變 M1（拿掉攔截）會讓 fixture「視窗內輸入 m」失敗，代表測試確實驗到這件事。
2. **吐司和 dialog 分成兩個 Shadow 宿主，全螢幕時只搬吐司**（`:166-172`、`:185-189`）：**同意**。搬動 modal dialog 的祖先節點可能讓它脫離 top layer 或被關閉，分開掛載可以避免；modal dialog 本來就在 top layer，全螢幕時也看得到。
3. **廣告判斷只用 `#adcontainer` 內可見且播放中的 video**（`:120-125`）：**大致同意**，也和 SPEC F1 一致，實站兩集都驗證過。缺口見 S1。

## 4. 測試是否真的驗到宣稱的內容（突變測試）

| 突變 | 位置 | fixture 結果 | 判讀 |
| --- | --- | --- | --- |
| M1 拿掉宿主 `stopBubble` | `:177` | 47/48，「視窗內輸入 m」失敗 | 測試有效 |
| M2 拿掉 `ui?.isOpen` 檢查 | `:395` | **48/48 仍全過** | `run-fixture.mjs:264-265` 按 J 時焦點在 input，被「可編輯元素」規則先擋掉，沒有驗到 `isOpen` 這條路徑 |
| M3 停用 Esc capture 處理 | `:310` | 47/48，「站方攔下 Esc」失敗 | 測試有效 |
| M4 拿掉 `readyState`／`duration` 檢查 | `:403` | **48/48 仍全過** | `computeSkipTarget` 遇到 NaN 本來就回傳 null（多一層防護，行為沒錯）；不過 `run-fixture.mjs:379-386`「找不到主片」是在主片 `src` 已移除（readyState 0）的狀態下測，結果和「未就緒」那條路徑一樣，沒有真正隔離出來 |

另外 `run-fixture.mjs:226-234` 把 repeat／229／isComposing 三個事件合併成一個斷言；任何一項沒擋住都會讓 delta ≠ 0，所以仍然有效，只是失敗時看不出是哪一項。

## 5. 意見

### 必修

無。

### 建議

**S1（低）廣告「暫停中」或兩支廣告交替的空檔不會被判為廣告** — `iqiyi-skip.user.js:120-125`
- 可能性：低～中。使用者暫停片頭廣告，或 IMA 兩支廣告 video 切換的瞬間（T288 §3：兩支交替播放），兩支都 `paused=true`。
- 影響：低。這時按 J 會把廣告期間暫停在 0 秒的主片 seek 到 90 秒，也不會吐司「廣告播放中」；不會略過廣告，但和 README:49「廣告中不快轉」的說法不一致，站方廣告結束後的續播位置也無法預期。
- 建議：把條件放寬成「`#adcontainer` 內有可見（offsetWidth/Height > 0）且尚未 `ended` 的 video」，不論是否暫停（T288 說不播放的廣告 video 尺寸是 0×0），或加上 T288 建議的 `.skipad-btn` 可見判斷；要先用實站證據確認廣告暫停時尺寸不會歸 0。若決定不改，就在 README「已知限制」補一句。

**S2（低）README 說設定視窗內的按鍵「照常交給網頁」，和實作相反** — `README.md:36-38`
- 可能性：確定（文件描述）。影響：低，會誤導日後維護的人以為站方仍收得到按鍵。
- 實際上 `iqiyi-skip.user.js:176-177` 會攔下冒泡，站方的 document hotkeys 收不到（README:30 自己也是這樣寫）。
- 建議：把「以及本腳本的設定視窗」從第 38 行移出，改成另一行：「設定視窗開啟中：本腳本不快轉，按鍵也不會傳給站方快捷鍵」。

**S3（低）README 列的 Biome 指令會失敗** — `README.md:66`；原因在 `tests/run-fixture.mjs:429-432`
- 可能性：確定（每跑一次 fixture 就會重新產生）。影響：低，照 README 驗證的人會看到結束碼非 0。
- `JSON.stringify(…, null, 2)` 產生的 `fixture-results.json` 和 Biome 的 JSON 格式不同（短陣列 Biome 會排成一行）。
- 建議：README 的指令改成 `iqiyi/iqiyi-skip.user.js iqiyi/tests/*.mjs iqiyi/tests/fixture`（已實測通過），或在 Biome 設定裡忽略 `iqiyi/tests/evidence/**`。

**S4（低）兩個 fixture 斷言沒有隔離出宣稱驗證的分支** — `tests/run-fixture.mjs:264-265`、`:369-386`
- 可能性：確定（M2、M4 突變沒有被抓到）。影響：低；目前的實作是對的，但日後重構時拿掉 `isOpen` 檢查不會被發現（SPEC F2「視窗開啟時快捷鍵不作用於背景影片」等於沒有回歸測試）。
- 建議：(a) 開啟視窗後把焦點移到「取消」按鈕（不可編輯），或在 `document.body` 上 dispatch `j`，再斷言 delta 為 0；(b)「找不到主片」那一段先恢復 `src` 並等 `readyState >= 1`，再把主片包進 div，才能和「未就緒」分開。

**S5（低）全螢幕吐司只在 fixture 驗證過** — `README.md:52`、`iqiyi-skip.user.js:185-189`
- 可能性：中（不知道 www.iq.com 全螢幕時的 `fullscreenElement` 是播放器容器還是 `<video>`）。影響：低；如果是 `<video>`，吐司會掛回 body，全螢幕時看不到，但功能本身不受影響。
- 建議：README 註明「實站全螢幕未驗證」，或交給使用者實機確認時一併看一下；如果站方是讓 `<video>` 全螢幕，這是瀏覽器限制，在 README 說明即可。

### 可略

- **N1** `GM_addValueChangeListener` 在 `destroy()` 時沒有移除（`:441`）。SPEC 的 grant 沒有 `GM_removeValueChangeListener`，而且非 persisted 的 `pagehide` 就是頁面要卸載了；callback 內也有 `destroyed` 防護（`:416`）。
- **N2** 設定視窗開啟期間，其他分頁改了設定，視窗內仍是開啟當下的舊值，儲存時會蓋掉（`:216`）。發生機率極低，Bilibili 參考實作也是這樣。
- **N3** 儲存失敗的訊息顯示在「快轉秒數」欄位下（`:290`），和欄位無關。可以改用表單層級的訊息，但 `GM_setValue` 幾乎不會失敗。
- **N4** guard 物件 `{ destroy }` 以 `Symbol.for` 掛在 `window`（`:435`）。在 Tampermonkey 有 grant 的沙箱中頁面看不到，和 Bilibili 參考實作同一個模式；README:80「不暴露任何內部 API」嚴格說來可以改成「不暴露測試 API」。
- **N5** 站方有 boss 鍵序 Q-I-Y-I-C-O-M（T288 §6）。使用者如果把快轉鍵設成這些字母，快轉成功時的 `preventDefault` 不會中斷站方的鍵序計數；影響只是設一個 cookie，可以忽略。
- **N6** 全螢幕元素是 `VIDEO`／`IFRAME`／`IMG`／`CANVAS` 時，吐司改掛回 body（`:187`），和 SPEC F3 的字面描述略有不同，但這是正確的變通（這些元素不能顯示子元素）；可以順手補進 SPEC。
- **N7** 比對用的是 `event.key`（`:97`），非拉丁鍵盤配置（例如俄文）按實體 J 鍵不會觸發。這是 SPEC 規定的行為，舊版也是這樣；有需要的話可以改用 `event.code` 當備援。

## 6. 對站方的干擾評估

- 一般按鍵：只有「快轉鍵＋成功 seek」才 `preventDefault()`，而且不 `stopPropagation()`。站方沒有使用 J（T288 §6），所以不會吞掉站方的快捷鍵。
- 輸入：`composedPath()[0]` 是 input／textarea／select／contenteditable 時完全不介入。實站搜尋框打 j 可以正常輸入（`live-results.json`），fixture 也驗證了 contenteditable。
- 設定視窗：只攔截從本腳本 dialog 內冒泡出去的按鍵，以及視窗開啟期間的 Esc（capture）；視窗關閉後就不再攔截（`:203` abort）。
- 廣告：不碰廣告 video，也不 seek 主片（S1 的情況除外）。

## 複審第 2 輪

- 範圍：`git diff 8cb4d20..9ca0bfe`（84ade43 SPEC F1 廣告條件修訂、bb6b8ea 腳本與 README、9ca0bfe 測試與證據）。HEAD=`9ca0bfe`，工作區乾淨。
- 方式：逐行閱讀 diff；重跑 Node 測試、README 列的 Biome 指令、fixture；在 `/tmp/t310b` 副本重跑突變 M2/M4，另外對新的廣告規則加做 M5–M7；對照 T288 `research/site-probe/yzy-ep1-postad.json` 和新證據 `tests/evidence/live-ad-pause.json` 的廣告後樣本。依指示沒有跑實站。

### 結論

**必修 0 項、建議 1 項、新增可略 2 項。** S1–S4 都已確實修好，沒有發現回歸。S5 和第 1 輪的 7 項可略依調度者決定不處理，S5 交給使用者實機確認。

### 已執行的指令與結果

| # | 指令 | 結果 |
| --- | --- | --- |
| 1 | `git rev-parse --short HEAD; git status --short` | `9ca0bfe`，工作區乾淨 |
| 2 | `node --check iqiyi/iqiyi-skip.user.js` | 通過 |
| 3 | `node --test iqiyi/tests/` | 22/22 通過 |
| 4 | `npx -y @biomejs/biome@1.9.4 check iqiyi/iqiyi-skip.user.js iqiyi/tests/*.mjs iqiyi/tests/fixture`（README:68 原文照做） | Checked 7 files，**結束碼 0** |
| 5 | `git archive 9ca0bfe … \| tar -x -C /tmp/t310b`，在副本執行 `node iqiyi/tests/run-fixture.mjs` | 54/54 通過 |
| 6 | 在副本做突變，每個都重跑 fixture（見下表） | 6 個突變全部被抓到 |
| 7 | 讀 `live-ad-pause.json`／`.log`、`yzy-ep1-postad.json` 的 `timelineAfterAds`／`episodeSwitch` | 見下方「正片中誤判評估」 |

### S1–S4 驗證

| 項目 | 修正 | 判定 |
| --- | --- | --- |
| S1 廣告暫停／交替空檔 | `iqiyi-skip.user.js:121-135`：可見且尚未 `ended` 的廣告 video（不論是否暫停），或可見的 `.skipad-btn`；SPEC F1 同步修訂 | **已修好**。實站證據：廣告用 `video.pause()` 暫停後，廣告 video 仍是 880×495、跳廣告鈕仍可見，按 J 主片不動並吐司；廣告期間 300ms 取樣 436 筆全部判為廣告 |
| S2 README 描述相反 | `README.md:38` 移除「設定視窗」，新增 `:45` 一行說明 | **已修好**，和 `:176-177` 的行為一致 |
| S3 Biome 指令失敗 | `README.md:68` 改成腳本＋`tests/*.mjs`＋`tests/fixture` | **已修好**，照做結束碼 0 |
| S4 測試沒有隔離分支 | `run-fixture.mjs:296-304`（在 body 上 dispatch J，只剩 `isOpen` 擋得住）；`:407-457`（主片已就緒時測「找不到」；用 `readyState` getter 做出「片長有限但 readyState 0」） | **已修好**，見突變表 |

### 突變測試（fixture 基準 54/54）

| 突變 | 位置 | 結果 |
| --- | --- | --- |
| M2 拿掉 `ui?.isOpen` | `:405` | 53/54，「視窗開啟時在 body 上的 J（isOpen）」失敗 ✅ |
| M4 拿掉 `readyState`／`duration` 檢查 | `:413` | 53/54，「readyState 0（片長有限）」失敗 ✅ |
| M5 退回舊規則（要求 `!paused`） | `:129` | 52/54，「廣告暫停中」「交替空檔」失敗 ✅ |
| M6 拿掉 `.skipad-btn` 判斷 | `:132` | 53/54，「只有 VIP 跳廣告鈕」失敗 ✅ |
| M7 拿掉 `!ended` | `:129` | 53/54，「可見但已 ended 不視為廣告」失敗 ✅ |

M2、M4 這次都被抓到；新規則的每個條件也都有測試守住。

### 回歸檢查

- 腳本的 diff 只有新增 `AD_SKIP_BUTTON_SELECTOR` 和改寫 `isAdPlaying`（`:31`、`:121-135`），其他流程（按鍵過濾、`preventDefault` 時機、設定視窗、吐司、生命週期）都沒有改動，第 1 輪的 48 項 fixture 斷言在 54 項中仍然全過。
- 廣告中仍然不 `preventDefault`（`run-fixture.mjs` 原本的斷言還在），新規則沒有增加任何攔截站方按鍵的路徑。

### 正片中誤判評估

- **證據**：廣告結束後，兩次獨立觀察的結果一致——T288 `yzy-ep1-postad.json` 的 `timelineAfterAds[0]`（主片 ct 0.46，播放中）和本次 `live-ad-pause.json`（主片 ct > 3）：兩支廣告 video 都是 0×0、`paused=true`、`ended=false`，`.skipad-btn` 不可見，新規則不成立；同一頁按 J 實際 +90.43 秒。換集後的廣告樣本（`episodeSwitch.after`）也只有正在播放的那支廣告是 966×543，另一支是 0×0。
- **注意**：廣告結束後兩支廣告 video 的 `ended` 都是 `false`，所以能判斷「不是廣告」**完全是靠尺寸變回 0×0**，`!ended` 在實站沒有發揮作用。萬一站方改成廣告後不收起 video，新規則會**一直**判成廣告（每次按 J 都吐司「廣告播放中」，永遠不快轉）。舊規則的失敗方向是「廣告中誤快轉」，新規則是「正片中無法快轉」，後者使用者比較容易察覺，但功能會整個失效。
- **還沒取樣的正片狀態**：廣告後的樣本都只在主片剛開始播放後幾秒內取得；**使用者在正片中暫停**時的狀態沒有取樣。T288 記錄的 `iqp-gpt-pause-ad-wrap`（暫停廣告）不在 `#adcontainer` 內，不會觸發 video 規則；但 `.skipad-btn` 是用全頁選擇器查詢，暫停廣告或其他區塊如果也用了同一個 class，就會誤判。「先暫停再按 J 快轉」是常見操作。

### 意見

**建議**

**S6（低）正片暫停狀態下的廣告判斷沒有實站樣本** — `iqiyi-skip.user.js:127-135`、`tests/run-live-ad-pause.mjs:172-177`
- 可能性：低（兩次廣告後樣本都乾淨，暫停廣告的容器也不在 `#adcontainer` 內）。影響：中（一旦誤判，正片中就完全不能快轉，只會一直吐司「廣告播放中」）。
- 建議：交給使用者實機確認 S5 時一併確認「正片中按空白暫停、等暫停廣告出現後按 J 會快轉」；或在 `run-live-ad-pause.mjs` 廣告結束後加一步：暫停主片、等約 5 秒再取樣並按 J，斷言 `newRule === false`。另外可以在 README「已知限制」（`:106`）補上這種失敗的症狀：「正片中按 J 一直顯示『廣告播放中』，代表廣告判斷失準，請回報」。

**可略**

- **N8** `.skipad-btn` 用全頁 `document.querySelectorAll` 查詢（`:131`）。可以改成只查播放器容器 `.iqp-player-g.iqp-player.iqp-player-pc .skipad-btn`，降低 S6 的誤判面；但目前沒有證據顯示頁面其他地方有同名 class。
- **N9** `run-live-ad-pause.mjs:59-81` 那 436 筆取樣用的是測試裡另外複製的一份判斷條件，不是腳本本身的 `isAdPlaying`；兩邊以後可能不同步。端到端的「暫停中按 J」和「廣告後 +90」是用正式腳本驗證的，所以目前的結論成立。
