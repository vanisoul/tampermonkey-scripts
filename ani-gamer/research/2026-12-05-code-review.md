# 動畫瘋播放增強 2.0.0：獨立程式審查（T278）

- 所屬：T263／ani-gamer-20261204-t263；工作：T278（只讀審查，未改其他檔）
- 審查者：rev-ani-t278（pane w3G:p8）
- comparison-base：`HEAD cb4bda0`；審查對象為未提交的新增檔
  - `ani-gamer/ani-gamer-player.user.js`（sha256 `6f64a703…ebd18`，與驗證文件記載一致）
  - `ani-gamer/README.md`、`ani-gamer/research/2026-12-05-implementation-verification.md`、`ani-gamer/research/verify/*`
- 依據：`ani-gamer/SPEC.md`、`2026-12-04-ani-gamer-native-assessment.md` §4.1、`research/2026-12-04-*.md`
- 另讀站方公開 JS：`https://i2.bahamut.com.tw/build/js/anime_player.js?v=1795588961`（835,413 bytes，sha256 `acd9a30e…f322e1`）。下文的「站方 @數字」是這個檔案的位元組位移。
- 遵守事項：沒有開啟公開頁（沒有重跑 `run-public.mjs`），沒有登入，也沒有點 `#adult`／`#not-adult`。

## 結論

**目前不建議直接交給使用者做 A4，請先修正 2 個高風險問題。** 語法、metadata、輸入焦點與修飾鍵、Shadow DOM 隔離、全螢幕吐司、GM 設定驗證、選單與監聽器數量都符合規格，品質不錯。不過站方播放器有兩個行為，現有 fixture 沒有模擬到，會讓 F2 的主流程失效：

1. **站方在正片載入時會自己還原速度**，腳本會誤判成手動調速。結果是每次重新整理後的第一集都停在 1x；如果開了「手動調速存為預設」，預設速度還會被改寫成 1x。
2. **VAST 廣告的 `vjs-ad-playing` class 要等到 `loadedmetadata` 之後才加上**，腳本因此會把廣告加速到 1.5x，違反 SPEC §7「不加速廣告」。

兩者都已用 Playwright 在模擬站方事件順序的頁面上重現（見附錄 A）。修正方式成本低，但要改動 SPEC F2 寫死的判定規則，需要調度者決定，必要時請使用者確認。

重跑結果：`node --check` 通過；`node ani-gamer/research/verify/run-fixture.mjs` 71/71 通過（2026-12-05 重跑，腳本 sha256 與驗證文件相同）。

## 發現（依可能性×影響排序）

| # | 等級 | 處理 | 位置 | 一行理由 |
| --- | --- | --- | --- | --- |
| H1 | 高（幾乎必然 × 主功能失效） | **保留，必修** | `ani-gamer-player.user.js:360-371`、`:381-384` | 站方 `videoLoaded` 會呼叫 `playbackRate(Al)` 還原速度。這發生在腳本套用預設之後，而且 `readyState>=1`，所以被判定為手動調速：記住關閉時本集停在 1x，記住開啟時預設被覆寫成 1x |
| H2 | 高（非 VIP 每次 × 違反規格） | **保留，必修** | `:96`、`:354-358`、`:381-384` | VAST 廣告換 src 後，腳本的 capture 監聽器先執行，這時還沒有 `vjs-ad-playing`，所以廣告被設成 1.5x |
| M1 | 中（疑點 1） | 保留，H1 修好後就解決 | `:360-371` | Space 長按會暫時變 2x。記住開啟時會寫兩次 GM、跳兩則吐司、重新註冊選單兩次；記住關閉時 `episodeManualRate` 會殘留 2 |
| M2 | 中（疑點 3 的延伸） | 保留，H1 修好後就解決 | `:360-371`；README `:13`、`:73` | 記住關閉時，上一集手動調成 2x，站方換集時會把 2x 帶到下一集，又被判定為手動，所以不會回到預設值（規格 F2 與 README 檢查清單第 7 項會失敗） |
| M3 | 中（疑點 2）× 低成本 | 保留 | `:84-88`、`:468-471`、`:474-478` | 在設定視窗改預設速度後，要等到暫停再播放或換集才會生效，使用者會以為沒有儲存成功 |
| M4 | 中低（疑點 4） | 保留，跟 H2 一起修 | `:96`、`:334` | IMA 廣告在 IMA 自己的 `<video>` 播放，所以不會被加速。但沒有 `vjs-ad-playing`，播 IMA 廣告時按 J 會快轉隱藏的內容影片，還會顯示「⏩ +90 秒」 |
| L1 | 低 × 成本極低 | 保留 | `:36`；README `:46` | 快轉鍵可以設成 `<` 或 `>`。這兩個鍵等於 Shift+, 和 Shift+.，按下時會同時快轉和調速 |
| L2 | 低 × 成本低 | 建議保留 | `:284-299` | 關閉設定視窗後沒有把焦點還給原本的元素。焦點留在 `body` 時，站方的 Space、方向鍵要先點一下播放器才會有反應 |
| L3 | 低 | 捨棄，列入 A4 觀察 | `:404-410` | 自動同意是程式觸發的點擊，沒有使用者手勢，站方接著呼叫 `play()` 時可能被瀏覽器的自動播放政策擋下。站方媒體互動分數高時通常不會發生 |
| L4 | 低 | 捨棄 | `:412-424` | 監看 `#ani_video` 子樹時，彈幕的 DOM 變動會頻繁觸發 callback。每次只做兩次 `getElementById`，成本很低，也沒有洩漏 |
| L5 | 低 | 捨棄 | `:381-384` | 分級遮罩期間播放的站方歡迎片頭（約 7 秒）也會被設成 1.5x。它不是廣告，影響很小 |
| L6 | 低 | 捨棄 | `:328-329` | 注音輸入法在中文模式時，`e.key` 是 `"Process"`，J 不會觸發。這跟 SPEC 用 `e.key` 比對的設計一致 |
| D1 | 文件 | 保留，跟 H1／H2 一起修 | README `:12-13`、`:59-61`、`:63-78`；驗證文件 `:43-46` | 說明需要跟修正後的實際行為一致，並補上 fixture 沒涵蓋的部分（見下方） |

### H1：站方還原速度被誤判成手動調速（疑點 3，實際影響比原本預估大）

站方的流程（〔原始碼〕）：

- 站方 @831836：`m3u8().on("changeSrc", () => { Al = Ue.playbackRate(); … })`，在換集開始時記住目前速度。`Al` 的初始值是 1（站方 @826512）。
- 站方 @833445：在播放器 ready callback 的最後呼叫 `Ue.m3u8().changeSrc(on.videoSn)`。第一次 `changeSrc` 幾乎一定早於腳本套用速度，所以 `Al` 通常是 1。
- 站方 @812331：正片 src 設定後，用 `player.one("loadedmetadata", P)` 處理載入完成。`P` 會移除廣告狀態並觸發 `videoLoaded`。
- 站方 @832105：`videoLoaded` 時呼叫 `Ue.playbackRate(Al)`，接著 `Ue.play()`。

時間順序：腳本在 `document` capture 階段收到 `loadedmetadata`，先套用 1.5。接著站方在 target 階段把速度設回 `Al`。兩個 `ratechange` 都是非同步派送，派送時 `playbackRate` 已經是 `Al`，跟 `lastAppliedRate` 不同，而且 `readyState>=1`，所以 `:369` 把它記成手動速度。之後的 `playing` 因此不再套用預設；如果開了記住，`:366` 會把 1 存成預設。

重現結果（附錄 A）：

```text
[記住關] 正片（站方還原 Al=1）        {"rate":1,...}
[記住關] 暫停再播放後                 {"rate":1,...}
[記住開] 正片（站方還原 Al=1）        {"rate":1,"saved":1,"setValueCalls":1,"toast":"已存為預設速度 1x"}
[記住關] 手動 2x 後 SPA 換集（Al=2）   {"rate":2,...}
```

**建議修法：手動調速只看「使用者調速的意圖」，不再看「速度不等於腳本最後套用的值」。**

- 在 `window` 的 capture 階段，收到 `isTrusted` 且 `shiftKey && (code === "Comma" || code === "Period")` 的 keydown 時，記下 `rateIntentAt = performance.now()`。站方也是用 `code` 判斷這兩個鍵（站方 @748957）。
- 在 `document` 的 capture 階段，`click` 的 `composedPath()` 若含有 `.vjs-playback-rate`（播放器速度選單），同樣記下時間。
- 只有 `ratechange` 發生在意圖後約 1 秒內、而且不在播廣告時，才算手動調速。站方的 `playbackRate(Al)`、Space／觸控長按的 2x 和還原，都不會被當成手動。
- 套用預設的時機維持 `loadedmetadata` 加 `playing`。站方先還原 `Al` 再 `play()`，所以 `playing` 時會覆蓋成預設值，H1 和 M2 一起解決。
- 這會改動 SPEC F2「手動調速判定」的寫法。判定的意圖不變（使用者用站方 Shift+,／. 或播放器選單調速），只是改用更可靠的判斷方式，請調度者決定是否更新 SPEC。
- 替代方案是在 `loadeddata` 或 `canplay` 再套用一次。但這要看 `ratechange` 和 `loadeddata` 哪個先派送，有競態，也解決不了 M1，所以不建議。

### H2：VAST 廣告被加速（疑點 4 的另一面）

- 站方 @796767：VAST 廣告用 `player.one("loadedmetadata", () => { …play(); player.addClass("vjs-ad-playing") })`，也就是廣告 src 載入完成之後才加上 class。腳本 `:381-384` 在 capture 階段比站方先執行，這時判斷不是廣告，就把廣告設成 1.5x。等到 `playing` 時雖然已經是廣告，腳本不再設定，但速度已經是 1.5x。
- 站方 @812531、@813720：在送出廣告 src 之前，m3u8 plugin 就先 `setState({playingAd:true})`，並同步加上 `vjs-anigamer-m3u8-ad-playing`，所有廣告類型（VAST、IMA）都一樣。這個 class 在正片 `loadedmetadata` 的 `P` 中才移除，也就是在腳本的 capture 監聽器之後。另外 adHandler 會加上 `vjs-anigamer-ad-playing`（站方 @808361）。
- **建議**：把 `isAdPlaying()` 改成三個 class 任一個存在就視為播廣告：`vjs-ad-playing`、`vjs-anigamer-m3u8-ad-playing`、`vjs-anigamer-ad-playing`。這樣正片 `loadedmetadata` 時會先略過（class 還在），等 `playing` 再套用，配合 H1 的修法剛好接得上。這也需要更新 SPEC F1／F2 的廣告判斷。
- 現有 fixture `run-fixture.mjs:252-278` 是先加 class 再換 src，所以測不出這個時間差。

重現結果：`[記住關] VAST 廣告播放中速度 {"rate":1.5,...}`（應為 1）。

### M1：Space 長按（疑點 1）

- 站方 @754346 附近的 `#x`：先記住目前速度，`playbackRate(2)`，放開時再還原。重現結果：記住開啟時，`setValueCalls` 從 0 變成 2，吐司依序顯示「已存為預設速度 2x」、「已存為預設速度 1.5x」。如果長按期間關閉分頁，預設值會停在 2x。
- H1 的意圖判斷會自然排除這種情況，不需要另外處理。如果不採用 H1 的修法，最少也要在 `code === "Space"` 按住期間到放開後的下一個 `ratechange` 前，忽略速度變化。

### M3：設定視窗改了預設速度，本集不會立即套用（疑點 2）

- 規格只要求在事件發生時套用，所以這不算違反規格，但使用者會以為沒存到。重現結果：存成 2x 後，`rate` 仍是 1.5。
- 建議在 `onSettingsChanged()` 加上判斷：`defaultRate` 有變更、影片 `readyState>=1`、不在播廣告，而且 `episodeManualRate === null` 時，呼叫 `applyDefaultRate(getVideo())`。本分頁和其他分頁同步時都適用。記住模式存檔時，新的預設值就是目前速度，所以這個呼叫不會改變任何東西。

### M4：IMA 廣告（疑點 4）

- 站方 @799569：`getAdsManager(this.#a /*內容 video*/, {restoreCustomPlaybackStateOnAdBreakComplete:true})`。桌面版 IMA 預設在自己的容器裡建立 `<video>`（`.video-google-AD-ima-content` 內），這個元素的 id 不是 `ani_video_html5_api`，所以 F2 不會加速它。這點是根據 IMA 的一般行為推論，沒有實測。
- 不過 IMA 播放期間沒有 `vjs-ad-playing`，按 J 會改動隱藏的內容 `<video>` 的時間並顯示吐司。重現結果：`t0=0 → t1=90`，並顯示「⏩ +90 秒」。H2 的 `vjs-anigamer-m3u8-ad-playing` 判斷可以一併解決。
- 列入 A4：遇到 Google 廣告時，確認廣告速度和 J 的行為。

### L1：快轉鍵可以設成 `<`／`>`

`skipKeyError` 只排除 `,` 和 `.`。但 `<`、`>` 的 `e.key` 正好是站方 Shift+, 和 Shift+. 調速時送出的值，`preventDefault()` 擋不住站方在 `#ani_video` 上的處理。建議把 `<`、`>` 加進 `RESERVED_KEYS`，並同步更新 SPEC §3 和 README `:46`。

### L2：設定視窗關閉後沒有還原焦點

站方的快捷鍵只在焦點位於播放器時才有作用（研究 §8）。建議 `open()` 時記下 `document.activeElement`，`close()` 時如果它還在頁面上就呼叫 `focus()`。

## 逐項檢查（符合者）

| 項目 | 結果 | 依據 |
| --- | --- | --- |
| Metadata／`@grant` | 跟 SPEC §2 逐字相同；用到的 5 個 GM API 都有宣告，沒有多宣告 | `:1-16` |
| 輸入焦點與修飾鍵 | 用 `composedPath()[0]` 判斷 `input`、`textarea`、`select`、`isContentEditable`，也排除設定視窗；`isComposing`、Ctrl、Meta、Alt、`repeat` 都會略過；只有真的快轉時才 `preventDefault` | `:319-343` |
| 片尾夾住、`duration` 非有限值 | 跳到 `min(+秒數, duration-1)`；不前進時不動作 | `:334-336` |
| 換 src 判定 | `emptied`、`loadstart` 時清除本集手動速度；用 `document` capture 加 id 過濾，元素被換掉也能運作 | `:373-393` |
| MutationObserver | 預設關閉時不建立；`#ani_video` 出現前監看 body，出現後只監看 `#ani_video`，元素被移除時退回 body；關閉時中斷並清空；`WeakSet` 防止重複點擊；只點可見的按鈕 | `:399-440` |
| setInterval | 沒有使用；只有吐司用 `setTimeout`，每次顯示前會先 `clearTimeout` | `:153-154` |
| Shadow DOM 與事件隔離 | host 掛在 `documentElement`，帶 `all: initial`；host 在冒泡階段對 `keydown`、`keypress`、`keyup` 呼叫 `stopPropagation`，快轉鍵另外用 `composedPath` 排除 | `:105-114`、`:224-227` |
| 全螢幕吐司 | `fullscreenElement` 是 HTML 時留在原處，否則移進去；`fullscreenchange` 時重新掛載吐司和設定視窗 | `:99-103`、`:310-313` |
| GM 設定驗證 | 逐欄驗證，不合法的欄位改用預設值；快轉鍵存成小寫；速度四捨五入到小數 2 位；表單錯誤顯示在欄位內，不使用 `alert` | `:55-79`、`:255-282` |
| 跨分頁同步、選單 | 只處理 `remote` 變更；每次都先取消註冊再重新註冊，維持 3 項 | `:446-481` |

## 文件（D1）

- README `:12-13`：修正 H1／H2 之前，「每次載入影片時套用」、「換集後回到預設速度」都跟實際行為不符；修正之後就正確。
- README `:59-61`：建議補上 `↑`／`↓`（音量）和「Space 長按暫時 2x（不會被存成預設）」，讓使用者知道長按不會改到預設值。
- README 檢查清單：建議新增「重新整理後的**第一集**正片是 1.5x」（直接驗證 H1，第 4 項沒有寫清楚是重新整理後的第一集），以及「開啟記住設定時長按 Space，放開後沒有出現『已存為預設速度』」。第 3 項（廣告原速）要保留，它可以抓到 H2。
- 驗證文件 `:43-46`：目前寫的是「Chromium 換 src 不會誤判」，這個沒錯。但站方的 `videoLoaded` 還原速度，以及 VAST 加 class 的時間點，fixture 都沒有模擬到，請補上限制說明。建議在 `fixture.html` 加入附錄 A 的 `site.playVastAd()`、`site.playMain()`，並在 `run-fixture.mjs` 加入對應的回歸測試。

## 附錄 A：重現方式（暫存於 `/tmp/t278/repro.mjs`，不進 repo）

這份腳本沿用 `verify/gm-mock.js` 和 `/tmp/ani-gamer-fixture-200s.webm`，在本機頁面用 target 階段的監聽器模擬站方的事件順序，核心如下：

```js
// 站方 changeSrc：記住目前速度
changeSrc() { this.Al = v.playbackRate; },
// 站方 VAST：先加 m3u8 ad state class，換 src，loadedmetadata（target 階段）才加 vjs-ad-playing
playVastAd() {
  p.classList.add("vjs-anigamer-m3u8-ad-playing");
  v.addEventListener("loadedmetadata", () => { v.play(); p.classList.add("vjs-ad-playing"); }, { once: true });
  v.src = "/v.webm?ad"; v.load();
},
// 站方 #p：換正片 src；loadedmetadata 時移除 ad state，videoLoaded → playbackRate(Al) → play()
playMain(ep) {
  v.addEventListener("loadedmetadata", () => {
    p.classList.remove("vjs-anigamer-m3u8-ad-playing");
    v.playbackRate = window.site.Al; v.play();
  }, { once: true });
  v.src = "/v.webm?main" + ep; v.load();
},
```

輸出（2026-12-05）：

```text
[記住關] VAST 廣告播放中速度               {"rate":1.5,"saved":null,"setValueCalls":0,"toast":null}
[記住關] 正片（站方還原 Al=1）              {"rate":1,"saved":null,"setValueCalls":0,"toast":null}
[記住關] 暫停再播放後                      {"rate":1,"saved":null,"setValueCalls":0,"toast":null}
[記住開] VAST 廣告播放中速度               {"rate":1.5,"saved":null,"setValueCalls":0,"toast":null}
[記住開] 正片（站方還原 Al=1）              {"rate":1,"saved":1,"setValueCalls":1,"toast":"已存為預設速度 1x"}
[記住開] 暫停再播放後                      {"rate":1,"saved":1,"setValueCalls":1,"toast":"已存為預設速度 1x"}
[記住關] 手動 2x 後 SPA 換集（站方還原 Al=2） {"rate":2,"saved":null,"setValueCalls":0,"toast":null}
[記住開] Space 長按前                      {"rate":1.5,"saved":null,"setValueCalls":0,"toast":null}
[記住開] Space 長按中（2x）                 {"rate":2,"saved":2,"setValueCalls":1,"toast":"已存為預設速度 2x"}
[記住開] 放開後（還原 1.5）                 {"rate":1.5,"saved":1.5,"setValueCalls":2,"toast":"已存為預設速度 1.5x"}
設定改 2x 後本集速度                        {"rate":1.5,"saved":2,"setValueCalls":1,"toast":"設定已儲存"}
IMA 期間（只有 m3u8 class）按 J              {"t0":0,"t1":90,"toast":"⏩ +90 秒"}
```

限制：這是依站方原始碼推得的事件順序模擬，不是真實的站方播放器。初次載入時 `Al=1` 是根據 `changeSrc` 在 ready callback 中執行的時機推論；如果有疑慮，請在修正後由 A4 第 4 項（重新整理後的第一集）確認。

---

## 第 2 輪（2026-12-05）

- comparison-base：`HEAD 711c137`（SPEC 已在 `5756d62`、`711c137` 依第 1 輪審查更新）
- 受審檔案：`ani-gamer-player.user.js`（sha256 `3ddc14a3…842cf2`，與驗證文件記載一致）、`README.md`、`research/2026-12-05-implementation-verification.md`、`research/verify/*`
- 重跑：`node --check` 通過；`run-fixture.mjs` **100/100 通過**；`/tmp/t278/repro.mjs`（沿用第 1 輪的情境，另加第 2 輪情境）結果全部符合預期。這次沒有開啟公開頁。
- 註：機器負載很高（load 約 66、可用記憶體不到 1 GB），第一次跑 repro 時 `page.goto` 逾時。把逾時延長到 90 秒後重跑就通過了，與腳本本身無關。

### 結論

**第 1 輪保留的項目（H1、H2、M1–M4、L1、L2、D1）都已修好，沒有發現中高風險的回歸，可以交給使用者做 A4。** 第 2 輪只剩 3 個低風險項目：R1 建議順手修，R2、R3 捨棄。

### 保留項目驗證

| 項目 | 位置 | 結果 | 證據（repro 輸出，修正前 → 修正後） |
| --- | --- | --- | --- |
| H1 站方還原 `Al` 被誤判為手動 | `:401-404`、`:406-416`、`:426-438` | 已修 | 第一集正片：記住關閉時從 `1` 變成 `1.5`；記住開啟時原本是 `saved:1` 加上吐司「已存為預設速度 1x」，現在是 `1.5`，沒有寫入 |
| H2 VAST 廣告被加速 | `:33`、`:127-130` | 已修 | 廣告中 `rate` 從 `1.5` 變成 `1`；廣告中按 J 沒有作用（`t≈1.04`）；之後正片是 `1.5` |
| M1 Space 長按 | `:426-438` | 已修 | 記住開啟時：長按中 `2`、放開 `1.5`，`setValueCalls` 從 2 變成 0，也沒有吐司 |
| M2 手動速度被帶到下一集 | `:443-448` | 已修 | 記住關閉時：真實 Shift+. 調成 2x，暫停再播放仍是 2，SPA 換集（Al=2）後回到 `1.5`。記住開啟時換集後是 `2`（新的預設值），也正確 |
| M3 改預設速度立即套用 | `:538-546`、`:549-555` | 已修 | 設定視窗改成 2 後，本集立即變成 `2`；其他分頁改成 1.25 後，本分頁立即變成 `1.25` |
| M4 IMA 期間按 J | `:127-130` | 已修 | 只有 m3u8 class 時按 J：`t0=0 → t1=0`，沒有吐司 |
| L1 `<`、`>` | `:45-65`、`:87-88` | 已修 | 錯誤訊息和 README `:46` 都已同步 |
| L2 焦點還原 | `:319-340` | 已修 | 從 `#ani_video` 開啟設定視窗，按 Esc 或儲存後，焦點都回到 `ani_video` |
| D1 文件 | README `:11-13`、`:59-64`、`:72-84`；驗證文件 `:20-35`、`:54-70` | 已修 | 說明符合新行為；檢查清單已加上「重新整理後的第一集」和「記住開啟時長按 Space」；變異測試證明新測試抓得到舊邏輯 |

### 重點回歸檢查

| 檢查點 | 結果 | 依據 |
| --- | --- | --- |
| 1 秒時間窗 | 正確 | Shift+. 後 1.3 秒才變速：不算手動（記住開啟時沒有寫入）。fixture `:397-410` 也測了 1 秒內與超過 1 秒兩種情況 |
| 換 src 時清除意圖（711c137） | 正確 | Shift+. 後立刻換集（Al=1）：正片是 `1.5`，沒有寫入。只會讓「算手動」的條件更嚴格，不影響正常調速 |
| `isTrusted` | 正確 | 合成的 click 和合成的 Shift+. keydown 之後變速，都不算手動（記住開啟時 `setValueCalls=0`）。Playwright 的真實鍵盤和滑鼠操作會被判定為手動 |
| click capture | 正確 | 在 `document` capture 階段，用 `composedPath()` 判斷是否含 `.vjs-playback-rate`，所以站方對控制列 `stopPropagation` 也不影響。站方 JS 中確實有 `vjs-playback-rate`（video.js `playbackRateMenuButton`）。每次點擊只做一次路徑掃描，成本可以忽略 |
| 焦點還原 | 正確 | 只在視窗原本沒開時記下焦點（`:322`），重複開啟不會覆蓋；元素已不在頁面上就不還原；使用 `preventScroll` |
| 跨分頁立即套用 | 正確 | 只有在 `defaultRate` 真的變更時才套用；仍受「播廣告」「本集手動速度」限制（fixture 有「播廣告時不立即套用」「本集有手動速度時不覆蓋」）。啟動時的 `onSettingsChanged()` 沒有傳入 `previous`，所以不會在注入時改速 |
| 記住開啟時存檔的連鎖反應 | 正確 | `onRateChange` → `saveSettings` → `applyDefaultRate`，把影片設成夾住後的值，同時更新 `lastAppliedRate`。之後的 `ratechange` 因為等於 `lastAppliedRate` 而略過，不會循環。手動 8x 時，影片會被夾到 `5` 並存成 5，跟 SPEC 一致；站方速度選單最高只有 2x，實際不會遇到 |
| setInterval、監聽器數量 | 沒有回歸 | 只多了 1 個 `document` 的 click（capture）監聽器，keydown 仍是同一個 `window` capture 監聽器。A3 公開頁的監聽器數量預期要多一個 click，調度者如果要重跑 A3，請一併更新預期值（`run-public.mjs` 這輪我沒有跑） |

### 剩餘問題

| # | 等級 | 處理 | 位置 | 一行理由 |
| --- | --- | --- | --- | --- |
| R1 | 低（少見 × 低影響） | 建議保留，成本低 | `:401-416` | 用鍵盤操作速度選單（Tab 移到選項後按 Enter 或 Space）時，video.js 是用自己的事件系統觸發 click，不會產生 DOM 的 `click` 事件，所以不算手動。建議在 `noteRateIntentKey` 加上判斷：`isTrusted` 的 Enter／Space，且 `composedPath()` 含有 `.vjs-playback-rate` 時，也記下調速意圖 |
| R2 | 低 | 捨棄 | `:371`、`:401-404` | 意圖是在處理輸入框以前就記下的（fixture `:397` 是刻意這樣設計的），在彈幕框打 `<`、`>`，或在已經是最低／最高速度時按 Shift+,／.，都會留下 1 秒的意圖。這 1 秒內如果剛好長按 Space（超過 300ms）或站方還原速度，才會誤判。機率極低 |
| R3 | 低 | 捨棄 | `:426-438` | 記住關閉時，手動把速度調回跟預設值相同，`rate === lastAppliedRate` 會略過，`episodeManualRate` 仍是舊的手動值。影響只有本集在設定視窗改預設速度時不會立即套用，換集後就恢復 |

第 1 輪捨棄的 L3–L6 沒有變動，維持捨棄，L3 仍列入 A4 觀察。

### 第 2 輪 repro 輸出（節錄）

```text
[記住關] 正片（站方還原 Al=1）                {"rate":1.5,...}
[記住開] 正片（站方還原 Al=1）                {"rate":1.5,"saved":null,"setValueCalls":0}
[記住關] 手動 2x 後 SPA 換集（站方還原 Al=2）   {"rate":1.5,...}
[記住開] Space 長按中（2x）                    {"rate":2,"saved":null,"setValueCalls":0}
[記住開] 放開後（還原 1.5）                    {"rate":1.5,"saved":null,"setValueCalls":0}
設定改 2x 後本集速度                           {"rate":2,"saved":2,...}
IMA 期間（只有 m3u8 class）按 J                {"t0":0,"t1":0,"toast":null}
[記住關] 真實 Shift+. 後 2x                    {"rate":2,...}
[記住關] SPA 換集（Al=2）後                    {"rate":1.5,...}
[記住開] 真實點速度選單後 1.25x                {"rate":1.25,"saved":1.25,"toast":"已存為預設速度 1.25x"}
[記住開] 合成 click（isTrusted=false）後 2x    {"rate":2,"saved":null,"setValueCalls":0}
[記住開] 合成 Shift+. keydown 後 1.75x         {"rate":1.75,"saved":null,"setValueCalls":0}
[記住開] Shift+. 後 1.3 秒才變 2x              {"rate":2,"saved":null,"setValueCalls":0}
[記住開] Shift+. 後立刻換集（Al=1）            {"rate":1.5,"saved":null,"setValueCalls":0}
[記住開] 手動 8x（範圍外）                     {"rate":5,"saved":5,"toast":"已存為預設速度 5x"}
其他分頁改 1.25x 後本分頁                      {"rate":1.25,...}
設定視窗 Esc 後焦點                            {"during":"settings","after":"ani_video"}
儲存後焦點與速度                               {"focus":"ani_video","rate":1.75,"saved":1.75}
[第2輪] VAST 廣告中                            {"rate":1,...}
[第2輪] VAST 廣告中按 J                        {"t":1.03981}
[第2輪] 正片（Al=1）                           {"rate":1.5,...}
```
