# ANIHK Streaming Enhancer 0.2.0

在 ANIHK 動畫詳細頁「基本資訊」前加入正版觀看平台面板。使用原生 JavaScript、Shadow DOM，不載入 React 或外部 UI 套件，也不需要後端。

## 安裝

1. 安裝 Tampermonkey，並依瀏覽器要求允許使用者腳本執行。
2. 開啟儲存庫中的 [`dist/anihk-streaming-enhancer.user.js`](../../dist/anihk-streaming-enhancer.user.js)，使用 GitHub Raw 原始檔網址開啟並安裝；也可將完整內容貼到 Tampermonkey 的新腳本編輯器。
3. 前往 <https://anihk.com/anime/a-wild-last-boss-appeared-season-2>。
4. 首次使用允許連線至 `acgsecrets.hk`、`anime.kaistarstudio.me`、`ani.gamer.com.tw`、`www.youtube.com`、`www.crunchyroll.com`。沒有 `@connect *`。前兩來源未提供巴哈、YouTube 或 Crunchyroll 播放連結時，才對缺少的平台各查一次公開搜尋頁。

`@match` 涵蓋 ANIHK 全站，是為了支援從首頁透過 SPA 導覽進入作品頁；面板與資料查詢僅在 `/anime/{slug}` 且有 `#basic-info` 時啟動。

## 預設畫面

只顯示「正版觀看」、地區與平台連結，例如：

```text
正版觀看                          ↻ 重抓  詳細
台灣  巴哈姆特動畫瘋
香港  巴哈姆特動畫瘋
```

已取得的資料庫連結先顯示，不必等待補找平台。成功／快取訊息、來源標記、代理資料、候選、失敗原因與時間都在點開「詳細」後才顯示。候選連結不混入預設播放清單。預設關閉尚未啟用的廣告預留版位。

- **↻ 重抓**：重新查詢資料庫並補找缺少的平台，保留手動資料。
- **詳細**：查看來源、候選及平台查詢結果，也可手動搜尋、新增或刪除連結；收起後回到簡單連結列。

## Tampermonkey 選單

點瀏覽器工具列的 Tampermonkey 圖示，即可找到：

- 重新查詢目前作品、搜尋更多平台、手動新增連結。
- 匯出／匯入目前作品 JSON：檢查版本、slug 及網址；匯入資料改列手動未驗證。
- 清除全部作品快取：只刪專屬 key，包含手動資料；本頁不立即重抓。
- **啟用 ACG Secrets**、**啟用 Anime Library**：預設皆啟用。
- 隱藏詳細模式的候選、顯示廣告預留版位。

選單以 ✓／○ 顯示設定狀態，切換不會重複增加選單，也不會觸發重新爬取。設定與快取管理已移至選單。

## 自動補找

先平行查詢兩個已啟用資料庫，再檢查巴哈／YouTube／Crunchyroll 是否有可用播放連結；已有就略過，缺少才補找。補找失敗、查無資料同樣永久快取，升級既有快取也不自動補跑：請手動按一次重抓。

- **巴哈**：公開 `search.php?keyword=...`，比對作品名、季數與年份。不把不同季度的同系列頁自動當作相符作品。
- **YouTube**：讀公開搜尋頁的內嵌資料，不執行外部 script；目前只接受已確認的 Muse TW／HK／Asia 與 Ani-One Asia／中文官方頻道 ID，加上作品與正片集數標題比對。PV、精華、解說不採用。每個頻道保留一個正片入口；地區維持未知。
- **Crunchyroll**：嘗試官方公開搜尋頁；目前實站可能出現 Cloudflare 安全驗證，或只提供客戶端頁面而沒有可確認的作品結果，會停止解析並在詳細模式提供官方搜尋入口。沒有以搜尋頁冒充播放連結。

## localStorage 快取：以使用者補充要求為準

Key：`anihk:stream:v1:{animeSlug}`，儲存在 `https://anihk.com` 的 localStorage。

**成功、查無資料、來源失敗、前次中斷都會保留，不設自動失效重查，不使用 Stale-While-Revalidate。只有手動按重新查詢，或清除快取後再次開啟，才再次請求。**

查詢開始前先寫入紀錄，避免中斷後無限重試；儲存不可用時停止自動查詢，提示改用手動重抓。同一分頁合併重複請求；支援 Web Locks 的瀏覽器也會序列化同作品的跨分頁首次查詢。

設定使用 Tampermonkey Storage。作品資料使用 localStorage，而非 GM Storage：同網域網站程式也能讀取，清除 ANIHK 網站資料會一併刪除；請先匯出需要保留的資料。不儲存 API Key、登入資訊或個人瀏覽紀錄。不同瀏覽器、不同設定檔不共用快取。

## 建置與測試

需要 Node.js 20+ 與 Bun；本腳本不增加任何執行期相依套件，既有 `yarn build` 流程不變。

```bash
node scripts/build-anihk.mjs
node --test tests/anihk-streaming/core.test.mjs
```

瀏覽器測試需要可匯入的 Playwright 與相容 Chromium。若環境沒有 Playwright，請先自行準備測試依賴；測試不會自動下載瀏覽器。

```bash
# 已安裝 playwright 時
node tests/anihk-streaming/browser.test.mjs

# 使用現有的外部測試環境
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs \
CHROMIUM_PATH=/absolute/path/to/chrome \
node tests/anihk-streaming/browser.test.mjs
```

也提供 `npm run build:anihk`、`npm run test:anihk` 與 `npm run test:anihk:browser`。瀏覽器測試全部攔截成 fixture，不重複請求來源網站。

## 廣告與贊助

只有可關閉的靜態預留版位，**目前沒有 Google 廣告、廣告 Cookie 或廣告請求，也不會產生廣告收益**；沒有防修改、防移除機制。

[Google AdSense Program policies](https://support.google.com/adsense/answer/48182?hl=en) 的 Traffic sources 與 Ad placement 限制由軟體觸發的廣告，以及將 AdSense 整合到軟體（包括工具列）。因此不直接將 AdSense 塞入第三方 ANIHK 頁面，也不能只填 publisher ID 就視為合規。若未來改用自有維護頁、贊助或其他廣告服務，需先確認網站權利、服務條款與使用者告知。

## 限制

- 0.2.0 是可安裝的核心版本，不宣稱已完成原規格所有階段。
- 沒有地區可播性探測、搜尋 API Key 設定、Logo／favicon 請求或下架偵測；補找官方正片也不等同地區授權驗證。
- 名稱採保守配對：完全相符才自動採用；相似度 80–94 僅列來源候選，不自動掛觀看連結。不同譯名若來源沒有共同別名，可能找不到。
- 尚未實作外部 ID 優先配對與完整簡繁轉換；保留來源提供的名稱／別名，避免不受控轉換造成誤配。
- ACG Secrets 缺首播季度時不掃描全站；改提示手動搜尋。Anime Library 只查第一頁 40 筆，沒有無界限翻頁。
- ACG Secrets 的版權持有人會顯示；Anime Library 沒有連結的「智寶」等文字不被當成影音平台。沒有明確代理資料時不推測。
- YouTube 只支援列入白名單的五個官方頻道；其他頻道即使有認證徽章也不直接採用。標題與集數格式不符合時可能漏找。
- 頁面或來源結構變動可能導致來源失效。請在面板查看結果並手動重抓，不繞過 CAPTCHA、登入或封鎖。
- 舊資料結構不自動遷移、不靜默重抓，會提示手動處理。僅支援 v1 JSON。
- 沒有在真正安裝 Tampermonkey 的瀏覽器中完成測試；目前使用 Chromium 與 GM API 測試替身驗證，仍需使用者確認擴充套件權限及實際安裝行為。

相關文件：[規格](SPEC.md)、[網站調查與 Provider](INVESTIGATION.md)、[測試結果](TEST-RESULTS.md)、[版本紀錄](CHANGELOG.md)。
