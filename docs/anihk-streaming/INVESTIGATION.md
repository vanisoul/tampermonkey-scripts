# 網站與 Provider 調查

調查日期：2026-12-03。使用本機 Playwright／Chromium 實際導覽，檢查 DOM、script、JSON-LD、Fetch／XHR 及搜尋表單。MCP Playwright 的預設 Chromium 版本未安裝，改用環境既有 Chromium；沒有下載新瀏覽器，也沒有繞過網站防護。

## ANIHK

- 測試：<https://anihk.com/anime/a-wild-last-boss-appeared-season-2>
- Next.js／React，含 `/_next` 資源、React 輸出及客戶端導覽。
- `script[type="application/ld+json"]` 的 `TVSeries` 提供 `name`、`alternateName`、`datePublished`、`url`。主測試頁的 datePublished 只有年份 `2026`，不是完整日期。
- 已觀察的穩定插入點為 `section#basic-info`；季度可由基本資訊文字 `2026年秋季` 讀取。標題使用 JSON-LD，避免頁面內 Google 插入的推薦文字污染名稱。
- 觀察到 Supabase RPC，例如人氣與論壇預覽。這些不是本功能所需的資料 API，不呼叫、不擷取金鑰或登入內容。
- [robots.txt](https://anihk.com/robots.txt) 排除 `/api`、帳戶頁等，並對部分 AI／自動化 crawler 明確限制。腳本只讀使用者已開啟的作品 DOM，不以 ANIHK API 建索引或大量抓取。
- [使用條款](https://anihk.com/policies/terms-of-service) 第 5 節限制使用自動化工具大量存取，第 4 節限制未經書面許可的原創內容商業使用。版位預留不代表已取得 ANIHK 商業合作同意。
- 主頁原本已有廣告，腳本不移除、不修改、不替換原站廣告。

## ACG Secrets.HK

### 實際定位流程

1. 首頁公開導覽有 `/bangumi/`、`/bangumi/list/`。
2. [新番表總覽](https://acgsecrets.hk/bangumi/list/) 列出 `/bangumi/YYYYMM/`，季度月份為 01、04、07、10。
3. [2026 年秋季](https://acgsecrets.hk/bangumi/202610/) 的 `.acgs-anime-block` 含 `.entity_localized_name`、`.entity_original_name` 及 `/anime/{id}/` 連結。
4. 依名稱與季度定位後，取得來源提供的作品 URL，再讀詳細頁。不是將測試作品 ID 寫死在程式。

### 詳細頁結構

[實際觀察的作品頁](https://acgsecrets.hk/anime/2292/)：

- `h1` 為中文名，`.entity_original_name` 為日文名。
- `.anime_streams` 每個區塊代表一個地區，`.stream-area` 為地區文字。
- `.stream-agents a` 為版權持有人；`a.stream-site[href]` 為平台連結，還有 `site-area` 屬性。
- 存在 `.steam-site-name`，注意原站使用的是 `steam`，不是自行假設的 `stream`。
- 可觀察到 AniList、MAL、Bangumi 外部 ID 連結，但此版本未實作 ID 配對。
- 主測試頁可看到台灣及香港區塊、智寶、動畫瘋作品連結。只把它們當作該資料庫的陳述。

### 框架／網路／限制

伺服器 HTML 配合 AMP、原生 script 與少量 XHR；無須登入即可取得需要的 DOM。存在靜態 JSON 與 AMP 推廣請求，但未發現有文件與穩定契約的通用動畫搜尋 API；不使用首頁推廣 JSON 當動畫資料 API。沒有繞過 `/static/sitejs.mjs` 的登入 token 流程。

[robots.txt](https://acgsecrets.hk/robots.txt) 排除 `/user/`、`/static/`、`/auth/`、`/admin/`，允許其他路徑。未在已觀察頁面找到完整自動化使用授權條款；robots 不是授權或商業再利用許可，部署前仍應與站方確認。腳本只讀公開季度／作品頁，不抓 `/static/`。

## Anime Library

- Nuxt／Vue、SSR、`__NUXT_DATA__`、`window.__NUXT__.config.public.apiBaseUrl`。
- 首頁季度切換為 `/?year=2026&season=fall`，作品連結為 `/anime/{數字 ID}`。
- 詳細頁 SSR 已帶完整資料，不需要解析 Nuxt 的索引壓縮陣列。
- `/catalog` 的桌面輸入框為 `#catalog-search`，搜尋送出後 URL 為 `/catalog?q=...`。
- 實際填入「野生」並按 Enter，Network 觀察到：

```text
GET https://anime.kaistarstudio.me/api/anime/summaries?q=%E9%87%8E%E7%94%9F&page=1&per_page=40
```

- 回傳 `{items, meta}`，item 有 `id`、`name`、`season_year`、`season_code`、`air_date`、`stream_count` 等；不包含完整觀看網址。
- 此端點是站內前端使用的公開請求，**不是有文件與長期支援承諾的第三方 API**。若失效則單一 Provider 回報錯誤，不影響另一來源。
- [詳細頁](https://anime.kaistarstudio.me/anime/2702) 的 JSON-LD `@graph` 內 `TVSeries` 含名稱、日文／英文／不同地區別名、datePublished、sameAs。
- 標題為「線上觀看」的 `h2` 所屬 section 包含平台 `<a>` 以及地區 `<span>`；沒有連結的智寶文字不是播放平台網址，不臆造連結。
- 已驗證即使不執行 Nuxt hydration，公開 HTML 中仍有連結與地區。
- [robots.txt](https://anime.kaistarstudio.me/robots.txt) 允許一般公開頁面的搜尋用途，排除 `/list`、`/settings`，有 `search=yes, ai-train=no, use=reference` 等訊號及 crawler 個別限制。只作使用者要求的唯讀參考，不用於模型訓練。
- 已檢查的公開頁面沒有明確的第三方 API 再利用契約。正式大規模散布前宜與站方確認，不能把可讀等同無限制授權。

## 跨網域可用性

使用獨立無登入 API context 模擬 `GM_xmlhttpRequest`，主測試作品四個公開請求均成功：季度表、ACG 詳細頁、Library 搜尋、Library 詳細頁。瀏覽器 DOM 正常整合為台灣與香港兩張卡片，每張保留兩個來源。

一般頁面 `fetch` 的 CORS 能力與 Tampermonkey 的 GM 跨網域權限不同。本次驗證不代表已在擴充套件環境實測所有瀏覽器；安裝後仍可能需要使用者同意 `@connect` 權限。

## Google 廣告調查

已取得 [AdSense Program policies](https://support.google.com/adsense/answer/48182?hl=en) 官方頁，Traffic sources 明列不得由軟體（例如工具列）的動作觸發顯示 Google 廣告，Ad placement 亦限制軟體內整合。因此本版不載入廣告 script、不借用原站 publisher ID，也不提供注入 AdSense 的設定；只做可關閉的靜態預留版位。未來收益方案需另行確認。

## Fixtures

`tests/anihk-streaming/fixtures/` 為上述實際公開頁面的精簡 HTML／JSON 摘錄。保留解析所需 DOM，不保留廣告、Cookie、追蹤請求、圖片與無關頁面資源。連結及地區是調查時來源內容，不保證目前仍可觀看；測試的目的為驗證解析契約，並非驗證授權真實性。
