# Bilibili 原生 JS 整合：需求確認與技術調查

日期：2026-12-04。狀態：研究與設計，尚未取代現有 TS／TSX 或發布新版腳本。

## 已確認的需求

- 同一站台整合成一支原生 JS 腳本，作者 `Vanisoul`。
- 保留快轉、緩衝、畫質、CDN，四項功能各自可啟用／停用。
- 緩衝快捷鍵避開 Ctrl／Meta 等組合鍵，不干擾複製／貼上；資訊採非阻塞吐司，不使用 alert。
- CDN 新增候選延遲／可用性測試，重新調查預設候選，而非沿用舊名單。
- 安裝後四項功能全部關閉、候選全部未勾選。設定視窗內可用膠囊開關，勾選候選與啟用分開處理。
- 只分配到使用者勾選、對目前資源驗證可用的節點，近期表現好的節點有較高機會被選到；歷史資料依實際經過時間衰減。
- 共用播放器攔截，取得實例後由各功能使用；不是只刪除 TypeScript 型別。
- 舊版 GM 設定捨棄，新版使用獨立儲存 key；不設舊設定遷移介面。

## 舊碼依據

已讀取四支入口：`src/bilibili-video-skip.tsx`、`src/bilibili-buffer-time-change.tsx`、`src/bilibili-setting-video-quality.tsx`、`src/bilibili-video-cdn.tsx`。

亦讀取 `use-bilibili-get-video-player.ts`、`use-value.ts`、`use-menu.ts`、`react-mount-after.tsx`、`dash-player.d.ts` 與 `window.d.ts`。

- 快轉預設 J／90 秒。
- 緩衝預設 250 秒，V 查看 video buffer；另設 pruning=3、ahead=260、keep=30000 等值。
- 畫質預設 1080→720→480→360，同解析度高 bitrate 優先；不等同強制鎖定畫質。
- CDN 原本是 XHR host 輪詢，沒有測速、失敗回饋或衰減。
- 三支播放器工具原本各自攔截 `DashPlayer.prototype.fire`，共用 hook 的 interval 受初始 state 閉包影響，不能直接照搬。

## 播放器攔截實測

### 實際執行

使用環境現有 Playwright／Chromium 153，透過 `addInitScript` 在頁面 script 執行前安裝研究用攔截：

1. 偵測 `window.DashPlayer` 是否可攔截掛載，保留建構函式原值。
2. 建構函式出現後包裝其 prototype 的 `fire`，以 WeakSet 避免重複包裝同一建構函式。
3. 事件發生時取得 `this`，用 `Reflect.apply(original, this, args)` 原樣轉呼叫。
4. 不改寫媒體網址、不修改畫質或緩衝、不繞過登入或試看限制。

測試公開頁：<https://www.bilibili.com/video/BV1xx411c7mD/>。環境被導向 `/en/video/...`。

**結果：成功。** 捕捉到建構函式 `n`，在 `codecStrategyApplied` 事件取得實例，研究用攔截錯誤陣列為空。實例具有：

- `getCurrentTime()`、`seek()`、`getBufferLength()`。
- `instance.player` 的 `getBitrateInfoListFor()`、`setQualityFor()`、`setDefaultQualityFor()`。
- `setStableBufferTime()`、`setBufferToKeep()`、`setBufferAheadToKeep()`、`setBufferTimeAtTopQuality()`。

方法存在只代表這次頁面可用，未逐項更改設定；也尚未測試番劇、多 P、SPA 下一支、播放器銷毀再建及其他瀏覽器。

### 最新低頻比較結論（2026-12-04）

三支公開影片皆觀察到 initialize 每頁 1 次、on 每頁 9 次，fire 約 31～36 次。initialize 進入時 inner player 尚未就緒，但原方法返回後已就緒。因此推薦先原樣呼叫 initialize，再以 try/catch 隔離的通知擷取實例；on 作備援，fire 僅作短期一次性降級，不長期逐事件處理。wrapper 必須回傳原回傳值，原呼叫拋錯時不得吞掉或觸發成功通知。

實測可讀（研究階段未驗 setter／還原）：getStableBufferTime、getBufferTimeAtTopQuality、getBufferTimeAtTopQualityLongForm（本次皆20秒）、getQualityFor(video)（0）、getAutoSwitchQualityFor(video)（false）。getBufferToKeep、getBufferAheadToKeep、getBufferPruningInterval 皆不存在，對應項目保留原站值。未更改這些值驗證設定效果，僅確認 getter 與生命週期。

### 已驗證的 representation 資料來源

單頁補測確認 initialize args[0] 與返回後 player.getSource() 提供 video/audio 陣列，每個 representation 同物件含 baseUrl／backupUrl、mimeType、codecs、id、bandwidth。mediaType 取自所屬陣列，XHR URL 精確匹配該項 base／backup 後才建立相容候選；不靠檔名或id猜codec。getTracksFor 有 type／mimeType／codec／bitrateList，但無URL，只能交叉檢查。原始signed URL只留記憶體，不進GM儲存或紀錄。完整去識別結構見證據文件。

### 正式實作應保留的條件

- `document-start`，單一共享攔截。播放器替換時辨識新實例，清除舊實例事件。
- 保留原 `this`、參數、回傳值及例外語意，研究 callback 出錯不可影響原站。
- 屬性不可設定或方法不存在時降級，不強制覆寫不可設定屬性。
- 還原 wrapper 前確認目前方法仍是自己安裝的版本，不覆蓋其他擴充套件的改動。
- CDN 功能關閉時不做網址替換；單純播放器實例偵測與 CDN 改寫分離。

Tampermonkey 文件說明 `document-start` 是「盡可能早」，不是絕對早於所有站內程式；`unsafeWindow` 指向頁面 window，sandbox／CSP／Firefox 跨 realm 行為須另測。因此目前成功結果是**頁面環境原型驗證，不是真正安裝油猴後的跨瀏覽器驗收**。

來源：<https://www.tampermonkey.net/documentation.php?q=run_at>、<https://www.tampermonkey.net/documentation.php?q=sandbox>、<https://www.tampermonkey.net/documentation.php?q=unsafeWindow>。

## CDN 候選來源與限制

### 已讀取來源

1. Bilibili-Evolved 議題中的 CDN 分類與 host 清單，清單作者標示最後更新 2025-05-11；另有 2025-07 回報顯示 host 名稱不能完全代表實際後端類型：
   <https://github.com/the1812/Bilibili-Evolved/issues/3234#issuecomment-1504764774>
2. CDN 改寫討論與 `/upgcxcode`、`/v1/resource` 的差異：
   <https://github.com/the1812/Bilibili-Evolved/discussions/4558>
3. 本次真實播放器發出的公開試看媒體請求：觀察到 Akamai 與 `mirrorcosov` 的 `.m4s` 回應 HTTP 206。

以上社群資料不是 Bilibili 官方保證可用的清單。不能把文中聲稱的效能／地域視為本環境已驗證事實。

### 最新實測短名單

完整證據與可重跑方式見 `bilibili/LIVE-EVIDENCE.md` 與 `tests/bilibili-native/live-probe.mjs`。

- `upos-sz-mirrorcosov.bilivideo.com`：三支不同公開影片均為 16384 bytes、HTTP 206、正確 Content-Range、video/mp4 與完整 BMFF box；僅作當前資源需重新驗證的候選，不保證所有影片可互換。
- `upos-hz-mirrorakam.akamaized.net`：三支不同公開影片的原播放器完整 URL 均通過相同 Range 驗證；只使用原站提供的完整相容 URL，不把其他 host 任意改成 Akamai。
- 以上候選全部不勾選；CDN 啟用獨立且預設關閉。`mirroraliov` 本次三片皆 403，不列入短名單。

### 舊研究候選（不是新版預設短名單）

全部未勾選，不預先標示可用、最快或推薦順位：

| 分組 | host |
| --- | --- |
| 阿里系列 | `upos-sz-mirrorali.bilivideo.com`、`upos-sz-mirroralib.bilivideo.com`、`upos-sz-mirroralio1.bilivideo.com` |
| 騰訊系列 | `upos-sz-mirrorcos.bilivideo.com`、`upos-sz-mirrorcosb.bilivideo.com`、`upos-sz-mirrorcoso1.bilivideo.com` |
| 華為系列 | `upos-sz-mirrorhw.bilivideo.com`、`upos-sz-mirrorhwb.bilivideo.com`、`upos-sz-mirrorhwo1.bilivideo.com` |
| 海外系列 | `upos-sz-mirroraliov.bilivideo.com`、`upos-sz-mirrorcosov.bilivideo.com` |
| 限制相容性 | `upos-hz-mirrorakam.akamaized.net`：只對原播放資訊提供的相容 URL 測試，不任意將其他節點的簽章網址換過去 |

- 這十二個 host 在 2026-12-04 的環境 DNS 查詢均可解析；**DNS 可解析不代表能播放**。
- 舊清單的 `mirrorks*`、`mirrorbos` 等被來源標示停用，不建議直接保留為預設。
- 東南亞 `bstar` 類型有地域與網址參數相容性限制，不直接加入通用改寫候選。
- `/v1/resource`、IP:port 等格式不套用一般 `.m4s` host 替換規則。
- 最可靠的當前候選是播放器 playurl／manifest 自己提供的 base URL 與 backup URL；可加入當前可用候選，不上傳媒體網址到第三方。

### 本環境的小樣本測試

2026-12-04，以目前公開影片的一個 `mirrorcosov` 媒體 URL 為樣本，獨立無登入 API context 帶 Range `bytes=0-16383` 與 Bilibili Referer，序列測試、每次上限 8 秒：

| 結果 | 觀察 |
| --- | --- |
| `mirrorcosov` | HTTP 206，16384 bytes，Content-Range 正確，總耗時約 138 ms |
| `mirroraliov` | HTTP 403，約 303 ms，無效樣本 |
| Akamai host 替換 | HTTP 403，約 135 ms，無效樣本；原播放 Akamai URL 可回 206，不代表可互換 |
| 前九個一般系列候選 | 該環境與樣本均 8 秒逾時 |

**不能依此宣稱節點全球失效。** 只代表這次網路、資源與請求上下文的結果。數值是小範圍 GET 完成耗時，不是 ICMP ping、純 RTT、精確 TTFB 或持續下載速度。API context 與頁面內真實傳輸的 Cookie／CORS／連線重用也可能不同。

## 自動測試設計

- 安裝後不測試全部節點、不勾選、不啟用改寫；使用者進入管理視窗可按「測試候選」。CDN 啟用後，對已選候選執行有節流的初測／資料過期複測。
- 使用目前播放器實際合法取得的媒體 URL，不偽造 playurl，不繞過登入／會員限制。
- 對相容候選請求一小段 Range，限制並行 2、單次逾時、下載量及重測間隔；以實際傳輸的首回應／首資料時間及受限下載統計呈現。
- 收到 403、404、驗證頁或錯誤資料不能因回應很快而加分。Range 不被尊重時中止，不下載完整影片作測速。
- 每項顯示最近時間、可用／不可用／未知與測試方式；沒有目前媒體 URL 時顯示「等待影片載入」。
- 主動探測與播放請求統計分開，不把使用者切片、取消載入或換片造成的 abort 當作失敗。
- 真正播放請求的完成時間／bytes、失敗及緩衝狀態才是後續選路回饋；短 Range 只用於初步篩選。
- 回復原站 URL 作保守降級；HTTP 403 可能來自資源簽章不相容，不應永久把 host 列為故障。

## 標準選路演算法比較

### Peak EWMA

已閱讀 Finagle 的原始碼 `PeakEwma.scala`：
<https://github.com/twitter/finagle/blob/develop/finagle-core/src/main/scala/com/twitter/finagle/loadbalancer/PeakEwma.scala>

它對延遲尖峰快速加重懲罰、隨時間衰減，並乘上 pending request 數。適合持續高流量的 RPC 負載平衡，但單靠延遲不適合處理影片吞吐量、過了幾天重新使用，以及在多個候選之間維持探索。可以作為量測摘要，不必直接當本腳本的完整選路規則。

### 建議：Discounted Thompson Sampling（dTS）

原始論文：Vishnu Raj、Sheetal Kalyani，*Taming Non-stationary Bandits: A Bayesian Approach*（2017），Algorithm 1：
<https://arxiv.org/html/1707.09727v1#S3>

論文以 Beta 分布記錄各選項的成功／失敗證據，對**所有選項**折扣歷史，而非只折扣最近使用的節點；每次從各候選分布抽樣，取抽樣值最大的節點，因此較好的候選較常被選，也會探索過去較差的路線。

### 對本腳本的具體適配（不是論文原樣保證）

每個已選節點記錄 `successEvidence`、`failureEvidence`、`updatedAt`、最後探測與傳輸摘要。固定先驗 Beta(1,1)。

```text
factor = 2 ^ (-elapsedTime / halfLife)
S = S * factor
F = F * factor
sample = Beta(1 + S, 1 + F)
從已選且可用的候選，挑 sample 最大者
```

一次真實有效傳輸後，依明確定義的成功／失敗回饋累積 S 或 F。若採延遲／吞吐量綜合的 0～1 reward，依論文作 Bernoulli 試驗，而不是把任意加權公式冒充原始算法。reward 的門檻與影片 bitrate 安全裕度需先用 fixture／模擬校準；HTTP 200 本身不是成功播放的證明。

- 論文的每回合折扣改為實際時間折扣，避免關閉瀏覽器數日後仍保留陳舊偏好；這是工程適配，不能直接沿用論文效能保證。
- 已定案半衰期 **1 小時**；經過 4 小時只保留 1/16 舊證據。智慧 dTS 與無權重輪詢皆提供膠囊切換，輪詢仍須遵守勾選與當前資源相容性限制。
- 同樣好用的節點都累積成功證據，不是永遠綁定第一次最快的節點；使用次數不等於品質。
- 探索限定在使用者已選且通過相容性檢查的候選，不拿未勾選或已知不相容的節點冒險。
- 切片並行造成的資訊延遲需以 in-flight 限制／分流節流處理；不能每次 XHR 無條件隨機換 host。
- 冷卻與重測只保護播放，不永久封鎖候選。跨影片／音視訊／codec 的相容性與統計範圍需測試，不能把一種資源成功泛化為全部影片可用。

## 非阻塞介面與開關行為

- 使用單一原生設定視窗，四個獨立膠囊開關；頁面平時不加操作面板。
- 快轉與緩衝快捷鍵忽略 Ctrl／Meta／Alt、IME、repeat、輸入框、textarea、contenteditable；使用 composedPath 處理 Shadow DOM 輸入。
- V 僅在不帶組合鍵時查看緩衝，吐司自動淡出，不搶焦點、不遮住播放控制列；Ctrl+V／Cmd+V 維持原行為。
- 停用快轉就不攔對應按鍵；停用緩衝就停止調整與資訊快捷鍵；畫質停用後不繼續強制套用。
- 緩衝與畫質需先保存本次播放器原值，再決定能安全還原的項目，避免關閉開關卻留下不可解釋的設定。

## 已定案的緩衝與驗證邊界

- 向前緩衝目標 250 秒；ahead 260 秒、後向保留 30 秒、pruning 3 秒僅在對應 getter 可取得可靠原值時套用。本次實測三項 getter 均缺失，因此保留原站 ahead／後向／pruning，不宣稱已調整。舊 30000 秒不沿用，不需再詢問使用者。
- 啟用前逐項以可用 getter 保存原值；停用時只還原已知原值。缺少 getter 的設定若無可靠快照就不修改，明確顯示需重新載入才能完全回復；不可猜測原站預設值。
- 四功能全關、CDN 候選全不勾選；啟用與勾選分離。管理走 GM 選單與原生 dialog／Shadow DOM；新 namespace，不遷移舊設定。漫畫與其他站依賴不在本次範圍。
- 新版短名單須至少三支不同公開影片，每支均有實際媒體 HTTP 206 與正確 Content-Range 證據；舊十二 host DNS 與單影片結果不構成驗收。
- reward 條件與重測頻率需模擬驗證；Tampermonkey 安裝、Firefox realm、SPA、多 P 與播放器重建仍須另外驗收。
- 新舊腳本避免同時啟用，以免重複包裝與快捷鍵衝突。
