# Bilibili 播放增強 規格 4.0.0

## 名稱與設定遷移（2026-12-05）

本版統一腳本顯示名稱與 `@namespace` 為 `https://github.com/vanisoul/tampermonkey-typescript`。Tampermonkey 可能視為另一支腳本；請先備份舊設定、停用或刪除舊版，再安裝新版並重新設定。GM Storage 不會自動跨腳本遷移；腳本內部儲存鍵不變，ANIHK 的同站 localStorage 快取也不變。以下舊版升級／沿用設定的敘述若與本節衝突，以本節為準。

油猴選單最後一項為「贊助」，點擊才會以 `GM_openInTab` 另開新分頁到 https://p.ecpay.com.tw/599195F；不會自動連線或開啟付款頁，不會自動付款。


## 交付與預設

- `bilibili-enhancer.user.js` 同時為唯一主要原始碼與可安裝產物；手寫維護，不需要編譯／打包、module import/export 或 CDN 函式庫。
- `@author Vanisoul`，`@run-at document-start`，只匹配 `https://www.bilibili.com/*`，不在 iframe 啟動。document-start 是管理器盡可能早注入，不保證早於網站所有程式。
- GM 提供儲存與設定選單；頁面播放器與 XHR 透過 `unsafeWindow` 存取，沒有用字串注入繞過頁面安全政策。Firefox 跨 realm 包裝差異尚未實裝驗證。
- 新設定 key `bilibili-native-enhancer:v1:settings`；不遷移舊設定。快轉、緩衝、畫質、CDN 全關。首次未設定時僅提供 cosov、Akamai 兩個種子，均未勾選；明確儲存空清單後不重新注入。

## 互動與生命週期

平時沒有大型介面，只有 Shadow DOM 內的空吐司 host；GM 選單開啟原生 dialog。四功能可獨立切換，儲存後立即套用。候選新增、移除、勾選、測試與 CDN 啟用分離。

快捷鍵由共用純政策篩選：J 預設快轉 90 秒、V 顯示緩衝吐司；忽略輸入、contenteditable、shadow composedPath 內輸入、IME、repeat、defaultPrevented 與組合鍵。只在成功操作播放器時 preventDefault，吐司不改焦點。

重複安裝 guard 保證單一主實例。播放器 controller 持有目前 outer DashPlayer 與 inner player，SPA 新播放器取代時還原舊播放器設定，接上新播放器。完整 destroy 清理 GM 選單、鍵盤、observer、timer、UI、控制器與可安全還原的攔截。persisted pagehide 保留實例以利 bfcache 還原，非 persisted 才銷毀；此策略仍需實際瀏覽器返回流程驗證。

## 播放器

initialize／on 採低頻攔截，保存原 this、參數、回傳值與例外；不以高頻 fire 長期捕捉。原站會在開播後動態調整緩衝，例如把 stable 由 40 秒改成 70 秒，因此只在 initialize 套用一次 250 秒會被覆蓋。

緩衝啟用期間，攔截目前 inner player 的 setStableBufferTime、setBufferTimeAtTopQuality、setBufferTimeAtTopQualityLongForm，以 `max(原站要求值, bufferSeconds)` 維持至少預設 250 秒；setBufferAheadToKeep 則維持 `max(原站要求值, bufferSeconds + 10)`，預設 260 秒。保留原 this、額外參數、回傳值與例外，每項記錄原站最後成功要求值；啟用或目標變更時立即套用，不等待原站下次呼叫。ahead 沒有 getter 也立即套用目標。setBufferToKeep（後向）不攔截、不設定，維持原站。

停用、SPA 換播放器與 destroy 時，將攔截設為不再改值，僅在方法仍為本腳本 wrapper 時移除，再還原各項原站最後要求值；沒有新要求則使用啟用前 getter 值。若 ahead 無 getter 且從未觀察到原站要求值，依原站慣例使用原站 stable 值 + 10 推估還原，並在 diagnostics.bufferRestoration 標明。後來第三方加入的 wrapper 不覆蓋；保留在其內的本腳本 wrapper 會變成單純傳遞。重複捕捉與設定不疊加 wrapper。

品質排序以解析度順位為主、同解析度 bitrate 為次，僅套用目前品質清單；不鎖死 ABR 或無條件重複強制設定。畫質設定仍需對應 getter 可快照，還原前比對目前值仍為本腳本套用值。原站的 stable 設定會連帶寫入 topQuality／LongForm／ahead；還原時依原站要求先後重播，連帶寫入的項目由其上游重播產生，不還原成啟用當下的快照。只有啟用當下快照、之後原站又經未攔截路徑改值的項目，保留原站目前值並記於 diagnostics.bufferRestoration；ahead 既無觀察值也無法由 stable 推估時維持目前值並記錄。

2026-12-04 以正式主檔於公開頁 BV1mK4y1C7Bz、BV1Q541167Qg 實測（Playwright Chromium、GM 替身、僅啟用緩衝）：播放 20／45／60 秒時 stable 維持 250，往前緩衝約 250～255 秒（後者為約 248 秒短片，已緩衝至片尾）；修正前同條件僅約 72 秒。destroy 後還原為原站最後要求值 20，之後原站設定 90 直接生效。

## manifest 與 CDN 安全邊界

來源是 initialize 第一參數或 `current.player.getSource()` 提供的 `{video:[representation], audio:[representation]}`。每項使用 baseUrl/base_url、backupUrl/backup_url、codecs；XHR 完整 URL 必須精確匹配同 representation 的完整 base/backup 才能取得 mediaType 與 codec，不從檔名猜測或跨 representation 混用。缺 codec 沿用原站。

可信媒體僅 HTTPS、無帳密／非標準連接埠、受限 `/upgcxcode/...m4s` 路徑與可信 CDN host。Akamai 候選只用同 representation 的完整 manifest URL，保留其原簽章；不可任意 host 替換。一般 API、授權標頭、帶憑證、同步或不相容請求不改寫。

探測使用 `credentials: omit` 不帶 Cookie、CORS、拒絕重新導向及 `strict-origin-when-cross-origin`（跨來源僅送來源 origin 級 Referer，不含頁面路徑與查詢參數）、有限 `Range: bytes=0-1023`，要求 206、精確 Content-Range、有限內容大小與 BMFF 開頭／媒體內容驗證。200 在標頭階段拒絕，不將 DNS、MIME 或 HTTP 200 當成功；網路／CORS 不確定為未知。探測逾時、並行、每分鐘次數與佇列有界。流量界線不等同網卡／TLS 緩衝的嚴格上限。

相容快取以完整 URL（含簽章與來源 host）、audio/video、codec 區分；只有當前資源已選且驗證可用的候選可分配。換片／來源失效清除舊結果，探測結果攜帶僅在記憶體編號的不透明 resourceKey（不含 URL），介面只接受目前資源的結果，晚完成的A片結果不得回填B片；音視訊交錯探測仍可並行。相同原 host 被選中時不重開 XHR，但仍推進輪詢位置、保存衰減證據並掛上實際傳輸回饋。完整 signed URL 只留記憶體，不記錄至儲存、console 或公開診斷。

智慧模式為 discounted Thompson Sampling 工程適配：每次依實際經過時間 `2^(-elapsedMs/3600000)` 衰減所有 arm 的成功／失敗證據，保留 Beta(1,1) 先驗並實際抽樣；倒退時鐘不放大證據。無權重輪詢僅依合格候選順序，不採效能權重。探測相容性與實際播放回饋分開；不宣稱智慧模式必然更快。

## 證據與驗證界線

三支公開影片的有限研究支持 cosov 與 Akamai 原完整 URL 作為未勾選種子，不支持全球／任意影片可用。研究補測已對三片×兩候選六筆驗證 206、Content-Range、video/mp4 與完整 BMFF box；去識別結果見 [LIVE-EVIDENCE.md](LIVE-EVIDENCE.md)。

2026-12-04 調度者以 Playwright Chromium 在公開頁 `BV1xx411c7mD`、`BV1mK4y1C7Bz` 於 document-start 載入最終單檔（GM API 為測試替身，四功能與兩候選手動啟用）實測：`J` 實際約 +90 秒且焦點不變；StableBufferTime／TopQuality／LongForm、QualityFor／DefaultQualityFor 實際套用，這是動態緩衝修正前的短時紀錄，不能視為持續維持 250 秒的驗收；目前 ahead 採上節攔截策略，後向維持原站。智慧與輪詢兩模式皆無 403、無頁面例外，cosov 與 Akamai 皆有實際 206 媒體傳輸（各片約 80～100 筆）。改為 origin 級 Referer 前，no-referrer 探測會使 cosov 全部 403。此為短時、未登入、單一網路的 Chromium 頁面 realm 驗證。

核心、UI、runtime 與瀏覽器測試讀同一個最終 userscript；測試 loader 只在記憶體替換 `/* TEST_EXPORTS */` 與末尾啟動，不在正式腳本暴露測試或 privileged API。模擬 GM／播放器測試不能替代 Tampermonkey、Firefox、登入會員、番劇、地域差異或實際 SPA／bfcache 驗收。

## 參考來源

- [Tampermonkey API／run-at／sandbox 文件](https://www.tampermonkey.net/documentation.php)（Context7 擷取，選單 id 用於解除註冊）
- [Bilibili-Evolved CDN 相容性討論](https://github.com/the1812/Bilibili-Evolved/issues/3234#issuecomment-1504764774)
- [路徑差異討論](https://github.com/the1812/Bilibili-Evolved/discussions/4558)
- [discounted Thompson Sampling](https://arxiv.org/html/1707.09727v1#S3)（一小時半衰期為本實作的工程適配）
