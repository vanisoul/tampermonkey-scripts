# ANIHK 正版平台查詢 規格 0.3.0

## 名稱與設定遷移（2026-12-05）

本版統一腳本顯示名稱與 `@namespace` 為 `https://github.com/vanisoul/tampermonkey-typescript`。Tampermonkey 可能視為另一支腳本；請先備份舊設定、停用或刪除舊版，再安裝新版並重新設定。GM Storage 不會自動跨腳本遷移；腳本內部儲存鍵不變，ANIHK 的同站 localStorage 快取也不變。以下舊版升級／沿用設定的敘述若與本節衝突，以本節為準。

油猴選單最後一項為「贊助」，點擊才會以 `GM_openInTab` 另開新分頁到 https://p.ecpay.com.tw/599195F；不會自動連線或開啟付款頁，不會自動付款。


## 0.2.2 範圍與優先決策

1. 使用原生 ES2022 JavaScript，直接維護單一 `anihk/anihk-streaming-enhancer.user.js`，不需建置或打包。
2. 使用者補充要求優先於原始規格的 TTL 與 SWR：localStorage 永久保留查詢紀錄，只有手動重抓才重查；空結果、錯誤與中斷同樣不自動重抓。
3. 先顯示雙來源連結，再主動補找缺少的巴哈、YouTube、Crunchyroll。官方搜尋不表示地區授權驗證，遇安全驗證或無公開結果即降級。
4. 預設只有地區與觀看連結、重抓及詳細入口；來源、候選與狀態收進詳細。設定、快取及匯入匯出由 Tampermonkey 選單管理。

## 區段邊界

單一檔案依下列區段排列（以 `// ── 名稱 ──` 註解分隔），各區段責任如下：

| 區段 | 責任 |
| --- | --- |
| `config` | 平台網域白名單、地區、設定、網址分類 |
| `core` | JSON-LD／作品資訊、名稱與版本配對、資料正規化、來源合併、快取結構驗證 |
| `request` | 匿名 GM 請求、3 個並行上限、15 秒獨立逾時計時器、退避重試 |
| `providers/acgsecrets` | 季度表定位、作品頁解析、地區與版權持有人 |
| `providers/anime-library` | 公開搜尋、詳細頁 JSON-LD、線上觀看區解析 |
| `providers/official` | 巴哈公開搜尋、YouTube 官方頻道與正片配對、Crunchyroll 受限降級 |
| `service` | 雙來源先回報、缺平台才補找、快取與失敗保留 |
| `panel` | Shadow DOM、簡潔連結列與詳細模式 |
| `menu` | Tampermonkey 管理操作與設定開關 |
| 啟動（`bootstrap()`） | SPA 掛載、手動操作、選單、目前作品生命週期 |
| `/* TEST_EXPORTS */` | 測試標記；只由 `anihk/tests/load-userscript.mjs` 在記憶體中替換，正式執行時為註解 |

## 資料契約

快取為 `{ schemaVersion: 1, anime, fetchedAt, streams, providers, pending }`。

- `anime`：slug、標題／來源別名陣列、年份、季度。
- `streams`：platformId、platformName、regions、licenseHolder、url、urlType、status、matchScore、sources、manual、checkedAt；來源差異及舊資料保留另有 conflict／stale。
- `sources`：來源名稱、HTTPS 作品頁 URL、擷取時間、該來源的版權持有人。
- `providers`：來源 ID、查詢狀態、說明與待確認作品。
- `pending`：查詢開始先落盤；前次中斷時顯示提示，不自動繼續。

只產生 `source_reported` 或 `candidate`，**沒有 `verified` 宣告**。手動與匯入資料不可升級為官方驗證。網址類型與授權可信度分開處理，首頁、搜尋頁與 YouTube 影片不當成正式播放連結。

## 配對

NFKC、大小寫、空白與標點正規化；保留季數、Part／Cour、上下半部、劇場版／OVA、重製版語意。年份不同不自動採用。相符別名的完整名稱得分 100；模糊雙字組比對最多 94，僅呈現候選；低於 80 忽略。這些分數是規則分數，不是機率。

0.2.0 沒有通用翻譯、完整簡繁轉換或外部資料庫 ID 配對；不透過刪除季數增加命中率。未找到資料顯示「尚未找到正版觀看資訊」，不宣稱沒有版權。

## 請求與生命週期

- 首次查詢兩資料庫平行，每來源最多搜尋／季度頁及一個詳細頁，完成後立即顯示已有連結。
- 只對尚缺的巴哈／YouTube／Crunchyroll 各查一次公開搜尋頁。資料庫與補找的成功、錯誤及空結果一併永久快取，不因版本升級背景重抓。
- YouTube 比對固定官方頻道 ID、名稱季數及正片集數，不推定授權地區。Crunchyroll 不繞過安全驗證或使用登入端點。
- 401／403 等永久錯誤不重試；網路錯誤、429、5xx 最多重試兩次。
- 429 尊重 Retry-After 秒數／日期；大於 60 秒時結束並提示錯誤，避免留下長時間背景工作。
- 不帶來源 Cookie，不發 API Key；起始及最終網址都需通過 HTTPS／來源網域驗證。
- SPA 使用 MutationObserver、canonical URL 與 slug 判斷，路由切換後忽略舊作品 UI 更新。舊查詢仍可寫入舊作品快取。
- 同作品同分頁請求合併；Web Locks 可用時處理跨分頁首次查詢競爭，不支援 Web Locks 時只有單分頁保障。
- 外部內容透過 textContent 與安全屬性呈現，不插入外部 HTML，不執行來源腳本。

## 後續範圍

tsk `T217`：官方驗證、外部 ID 與別名能力、搜尋 API、至少十部跨季度及類型的完整雙來源驗收。
