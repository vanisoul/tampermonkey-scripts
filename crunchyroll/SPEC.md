# Crunchyroll 播放增強規格

## 1. 範圍

正式檔：`crunchyroll-enhancer.user.js`，原生 JavaScript 單檔 IIFE、strict mode、無建置相依。

使用者授權於已登入的 `win11-hack` 自行調查、實作及測試；虛擬機黑畫面不在本次處理範圍。功能為自動跳過片頭／片尾名單、結尾下一集及字幕固定時序偏移。

`@match https://www.crunchyroll.com/*` 是為了從首頁／作品頁 SPA 導覽到觀看頁時仍可啟動。只有 `/watch/<id>`（含介面語系前綴）會操作播放器，不進入子 frame。

## 2. 設定與介面

GM Storage key：`crunchyroll-enhancer:v1:settings`。

| 設定 | 預設 | 行為 |
| --- | --- | --- |
| 自動跳過片頭 | 開 | 點官方片頭跳過按鈕 |
| 自動跳過片尾名單 | 開 | 點官方片尾跳過按鈕，不直接假定應換集 |
| 自動下一集 | 開 | 正常結尾及有限的片尾卡住救援 |
| 換集時機 | 0.5 秒 | 選單循環 0／0.25／0.5／0.75／1 秒；0 依 ended 或已確認片尾救援 |

只有 boolean 接受為功能開關；數值必須有限，秒數限制 0～1。損壞設定回到預設。

選單共八項：三個開關、換集時機、字幕提前、字幕延後、重設字幕、贊助。更新時移除舊項目，不累積。贊助僅在點擊後呼叫 `GM_openInTab("https://p.ecpay.com.tw/599195F", { active: true })`。

提示使用短吐司，無大型面板或 alert。字幕操作：`[` 提前 0.1 秒、`]` 延後 0.1 秒、`\` 歸零。正值為延後，負值為提前；每次調整 100 毫秒，限制 ±30 秒。輸入框、textarea、select、contenteditable、textbox、組字、修飾鍵、repeat、defaultPrevented 均不觸發。

## 3. 播放器適配與生命週期

優先使用現有 `#player-container` 內 video。透過 `unsafeWindow` 讀取此節點的 React Fiber 祖先，最多 30 層，只取已驗證形狀的 Desktop Player，不掃描整個頁面或帳號狀態。

可觀察的已驗證路徑：

- `desktop._katamariPlayer.playerOrchestrator._mediaEngine`
- `orchestrator.tracksOrchestrator._currentTextTrack`／`_pendingTextTrack`
- `engine._activeVideoModel.manifest.stitchedElements[].textTracks`
- `engine.activeAudioTrack$`（即時取得後立刻取消訂閱）
- `desktop._viewModels.skipEventVM._annotations`
- `desktop._viewModels.nextEpisodeVM`

這些是網站私有結構，改版可能失效。找不到時停止字幕校正；仍可使用可見且精確辨識的跳過按鈕及 DOM 下一集控制項。URL 與 model ID 不同時忽略舊影片。

250 毫秒補查，並以 media capture 事件及限定範圍 MutationObserver 提早更新。影片／來源／model 替換重新評估；短暫讀不到快照不清除同一集的點擊去重與換集上限。pagehide 非 bfcache 時釋放監聽、計時器、選單與覆蓋字幕；bfcache 保留實例。

## 4. 自動跳過

- 官方註記是 `SKIP_EVENT`，subtype 為 `intro` 或 `credits`，start ≤ currentTime < end，且 canSkip 不為 false。
- 已知介面文字及註記的 localizedLabel 精確匹配按鈕，不以全文模糊搜尋。
- 官方會自動將跳過按鈕淡出：只有已知當前註記區間時允許點擊仍在 DOM 的淡出按鈕；無註記時必須可見。disabled／aria-disabled 一律不點。
- 註記存在但目前不在該區間，不點殘留按鈕。
- 每個註記最多兩次，至少隔兩秒，且時間尚未明顯移動時才重試。成功越過片頭或片尾不連點。

## 5. 結尾換集

1. 功能開啟、有效片長與時間才判斷。優先點 `data-testid="next-episode-button"`，控制列卸載時可用已驗證且有下一集 GUID 的 VM。
2. 正常播放且剩餘 ≤ 設定秒數時觸發；`ended` 亦觸發。
3. 實站觀察到官方在最後約 0.15 秒會暫停但未送出 ended，因此允許「最近五秒仍播放、進入結尾區間後暫停」的補查。使用者在播放器內點擊滑鼠或以空白鍵／K／播放按鈕要求暫停時抑制此救援；再次播放會解除。其他未經已知 UI 表達的暫停來源無法完全區分，屬已知限制。
4. 本腳本剛點過片尾後的十五秒內，剩餘 ≤1 秒即使暫停也可換集。
5. 若官方片尾跳過的 seek 卡住，必須是本腳本剛點過、兩秒以上、註記終點與真實片長相差 ≤1 秒，才可救援下一集。註記後仍有劇情不符合此條件。倒退至點擊片尾的位置之前會取消救援。
6. 同一影片最少四秒一次、最多三次換集嘗試，只有影片識別確實改變或離開觀看頁後重進才重設；同集播放器重建不突破上限。沒有下一集只提示一次，不任意導向作品頁或猜 URL。

## 6. 字幕校正

### 儲存

依使用者要求放在站點 `localStorage`：

```text
crunchyroll-enhancer:v1:offset:<影片ID>:<音訊語系>:<音訊角色>:<字幕語系>:<字幕角色>
{"offsetMs":300}
```

不儲存字幕全文、網址、Cookie、Token 或帳號資料。清除站點資料將刪除偏移，不跨瀏覽器同步。歸零刪除此 key；寫入失敗不變更當前值；跨分頁 storage 事件重新載入。

### 技術路徑

實站的繁體中文字幕為 format 2（嵌入影像），同一 model 同時提供 format 1 的 ASS 與乾淨影像。format 2 且可取得同語系／角色外掛字幕、乾淨影像、音訊識別時才支援本版本校正。

- offset 0：保持／還原官方原始字幕影像，不另外下載字幕。
- offset 非 0：從目前已授權 model 的官方 HTTPS `*.crunchyrollcdn.com` 字幕網址下載，credentials omit，15 秒逾時；解析成功後才切乾淨影像。
- 字幕最多 2 MB、20,000 cues；ASS 支援對白、多行、逗號、基本粗斜體、位置、對齊、字級與邊界，向量繪圖文字排除。亦支援基本 WebVTT。
- 每次使用 `textContent` 繪製，字幕不能注入 HTML。覆蓋層不接收滑鼠事件。
- 顯示時計算 `mediaTime - offsetMs / 1000`，不修改音訊或 video.currentTime。
- 只有切換確認完成才顯示「已套用本集……字幕校正」吐司；失敗明示未套用並嘗試還原，不刪除既存偏移。
- 每個非同步步驟檢查 model、engine、track、音訊／角色、字幕網址、乾淨影像網址；離頁、換軌、重設後的過期結果不得操作播放器。
- 重設／停止若適逢來源切換，排回官方來源；若站方已有 pendingTrack，交回站方，不覆寫新選擇。

### 限制

複雜 ASS 動畫、卡拉 OK、字型、顏色、旋轉、遮罩、動態位置及特效不保證還原；本版不是完整 libass。尚不支援官方已啟用的 external／embedded 字幕、沒有乾淨影像的來源或漸進式漂移修正。以播放器容器比例排字，非 16:9／特殊 letterbox 的位置尚未驗證。

## 7. 驗收與驗證界線

`node --check crunchyroll/crunchyroll-enhancer.user.js`、`node --test crunchyroll/tests/*.test.mjs`，只用既有 Node／Playwright／Chromium，不安裝 npm 相依或下載瀏覽器。

核心與控制器測試讀正式檔，只在記憶體替換唯一 `/* TEST_EXPORTS */` 並停用獨立 `bootstrap();`；另以未轉換正式檔、模擬 GM 及 PageTransitionEvent 執行 bootstrap 的 bfcache／離頁生命週期測試（不等同真實瀏覽器快取導航驗收）。涵蓋資料正規化、ASS/VTT、偏移正負號、快捷鍵保護、真實形狀 adapter、選單去重、跳過與換集上限、seek 卡住／尾端自動暫停、彩蛋保護、來源非同步競態、跨分頁同步、儲存失敗、文字安全與來源還原。

實站證據見 `research/2026-12-05-site-probe.md`。已在使用者登入的 Windows Chrome 以記憶體測試入口注入正式程式驗證，並非實際安裝 Tampermonkey 的完整 sandbox 驗收；該瀏覽器當時沒有 Tampermonkey。字幕時間與 DOM 一致性已驗證，但依使用者指示不處理黑畫面，未以肉眼／聽覺認證影音與字幕對嘴品質。跨瀏覽器、最終集、其他作品、特殊音訊版本、完整 ASS 視覺保真仍未實站驗證。
