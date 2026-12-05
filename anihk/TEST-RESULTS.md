# 測試結果

## 0.2.2 結構調整驗證

2026-12-05：改為單一原生檔案後，`node --check`、28／28 單元測試（`node --test anihk/tests/core.test.mjs`）、42 項 Chromium fixture 檢查（`node anihk/tests/browser.test.mjs`）全數通過，與 0.2.1 結果一致。以下各節中的 `scripts/build-anihk.mjs`、`dist/`、`tests/anihk-streaming/` 為當時路徑，保留作歷史紀錄。

## 0.2.1 更新驗證

2026-12-04：28／28 單元測試、42 項 Chromium fixture 檢查全數通過，Biome format／lint、單檔建置及 JavaScript 語法檢查通過。

額外以舊版設定仍含 `showAdSlot: true` 的情境驗證：新版不建立佔位 DOM，Tampermonkey 選單也沒有相關開關；觀看連結、詳細模式、補找與快取回歸測試皆通過。


## 0.2.0 更新驗證

2026-12-03：28／28 單元測試、40 項 Chromium fixture 檢查全數通過，Biome format／lint、單檔建置及 JavaScript 語法檢查通過。以下 0.1.0 結果保留作歷史紀錄。

新增驗證：

- 預設只有兩個操作按鈕，來源標記與查詢結果確實不可見；沒有頁內設定／快取／匯入匯出控制項。
- Tampermonkey 選單包含匯入匯出及開關，切換同一 menu ID，不增加重複項目。
- 保持官方補找未完成時，資料庫連結已經顯示；缺平台補找不阻塞已有連結。
- 同作品首次六次請求、重掛零新增請求、手動重抓新增六次；已提供巴哈連結時不再搜尋巴哈。
- 真實巴哈搜尋 fixture 正確解析第一季，第二季衝突不採用。
- 真實 YouTube 精簡搜尋 fixture 可解析官方正片，地區維持 UNKNOWN；假冒顯示名稱、PV、精華、解說及季數衝突均排除。
- Crunchyroll 驗證頁 fixture 回傳限制說明與零播放連結。
- 原有手動連結、匯入、SPA、深色模式、手機寬度及儲存失敗測試仍通過。

實站再次驗證主測試作品：四個資料庫請求＋YouTube／Crunchyroll 各一次，巴哈不重找。預設只有台灣與香港動畫瘋連結，詳細收合。YouTube 未發現相符官方第二季正片，Crunchyroll 回傳無可確認結果，均未偽造播放連結。

使用者安裝過 0.1.0 時，既有 localStorage 快取不會自動執行新補找流程，需手動按「重抓」；這是永久快取的預期行為。

## 0.1.0 歷史結果

日期：2026-12-03。環境：Node.js 26.13.0、Bun、既有 Playwright 與 Chromium 153。測試結果只代表這次執行，不保證資料來源永遠不變。

## 自動化結果

| 檢查 | 結果 |
| --- | --- |
| `node scripts/build-anihk.mjs` | 通過，8 模組打包，單一 `.user.js` 約 38 KB |
| `node --check dist/anihk-streaming-enhancer.user.js` | 通過 |
| `node --test tests/anihk-streaming/core.test.mjs` | 24／24 通過 |
| `node tests/anihk-streaming/browser.test.mjs`（指定現有 Playwright／Chromium 路徑） | 28 項檢查通過 |
| Biome 1.9.4 format／lint（本次 JavaScript 與測試檔） | 通過 |
| `git diff --check` | 通過 |

未執行原有所有 Userscript 的整批 `yarn build`：本次是獨立原生 JavaScript 入口，沒有修改既有 Rollup、TypeScript 或其他腳本。`package.json` 只增加三個獨立命令。

### 單元測試涵蓋

- 六種第二季格式、NFKC 與標點。
- 拒絕第一季、Part／上下半部、劇場版、OVA、重製與年份衝突。
- HTTPS、網域邊界、帳密與非標準連接埠拒絕。
- 首頁／搜尋／YouTube 不誤標正式播放頁。
- 同平台地區連結合併、版權差異保留。
- 過往快取不自動過期重抓、手動強制更新、同作品請求合併。
- 單一來源失敗與錯誤結果快取、損毀快取、寫入失敗、版本拒絕。
- 清除腳本快取不影響網站其他 key。
- 匿名請求、403 不重試、503 最多重試兩次、獨立逾時計時器與 abort。

### Fixture 瀏覽器測試涵蓋

- 真實精簡 DOM 的 ANIHK 名稱／年份／季度擷取。
- ACG Secrets 季度定位與詳細頁地區、智寶版權持有人、作品連結。
- Anime Library 搜尋 JSON、詳細頁 JSON-LD、觀看區域。
- 兩來源整合後兩個地區，各保留兩個來源。
- 首次四個請求，DOM 移除重掛零新增請求，手動重抓才再增加四個請求。
- 單一 UI、375px 手機寬度、深色模式同步、地區篩選。
- 手動搜尋入口不自動請求、手動新增／刪除、重抓保留手動資料。
- JSON 匯入降級為手動未驗證。
- SPA 離開作品頁時卸載，返回讀快取而非重抓。
- localStorage 連屬性存取都拋錯時仍顯示提示，不出現 pageerror。
- 季度 fixture 中 73 筆真實作品名稱逐一自我配對成功；這是名稱回歸檢查，**不是 73 部作品觀看授權的端到端驗收**。

## 實站整合

主測試頁：<https://anihk.com/anime/a-wild-last-boss-appeared-season-2>

在實際 ANIHK 頁面注入打包產物，以獨立無登入 Playwright API context 代替 GM 跨網域傳輸：

1. ACG Secrets 202610 季度表成功。
2. 從季度表定位出的 ACG Secrets 詳細頁成功。
3. Anime Library 公開 summaries 搜尋成功。
4. 從搜尋結果定位出的 Anime Library 詳細頁成功。
5. 面板顯示台灣、香港兩組動畫瘋連結，每組保留 ACG Secrets 與 Anime Library 來源。
6. 來源提供智寶版權持有人；狀態保持 `source_reported`，不標示 `verified`。
7. 網址與作品 ID 全由來源頁面／回應解析，程式沒有硬編碼該作品播放網址。

**沒有實際播放影片、探測所在地可播性，或確認平台授權真實性。** 沒有以真正安裝 Tampermonkey 的瀏覽器完成驗證，因此 GM 權限提示、擴充套件隔離與不同瀏覽器相容性仍需使用者驗收。

## 另外 10 頁 ANIHK 唯讀冒煙檢查

從 ANIHK 公開作品列表取得連結並逐頁檢查 h1、TVSeries JSON-LD 與 `#basic-info`，均成功讀取：

| 作品 | 頁面年份 | 路徑 slug |
| --- | --- | --- |
| 黑岩目高不把我的可愛放在眼裡 第二季 | 2027 | `kuroiwa-medaka-ni-watashi-no-kawaii-ga-tsuujinai-2nd-season` |
| 朱音落語 第二季 | 2027 | `akane-banashi-2nd-season` |
| OROCHI -Seventh Echoes- 試作影片 | 2026 | `orochi-seventh-echoes-pilot-film` |
| NINJA SKOOLER 試作影片 | 2026 | `ninja-skooler-pilot-film` |
| 卡片戰鬥先導者 Divinez 命運星戰篇 | 2026 | `cardfight-vanguard-divinez-unmei-seisen-hen` |
| 茶犬 小小故事 | 2026 | `ocha-ken-chobitto-monogatari` |
| 森林家族 芙蕾雅的繽紛日常 | 2026 | `sylvanian-families-freya-no-colorful-everyday` |
| 螢火蟲的出嫁 迷你動畫 | 2026 | `hotaru-no-yomeiri-choitashi` |
| ゲルぴよ 第二季 | 2026 | `gelpiyo-2` |
| 貓貓的獨語 第三季 | 2026 | `maomao-no-hitorigoto-3rd-season` |

這十頁檢查限於主站資料結構，未全部執行雙來源查詢，也未達成原規格要求的「跨季度／不同類型十部完整授權驗收」。後續工作已記在 tsk `T217`，不以此冒煙檢查宣稱整份原規格驗收完成。
