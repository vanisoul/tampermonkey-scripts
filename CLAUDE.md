# CLAUDE.md

給 AI 協作者的專案規範。使用英語思考，但一律以台灣繁體中文（zh-TW）回覆使用者與撰寫文件。

## 專案現況

本專案收集 Vanisoul 自用的 Tampermonkey 使用者腳本。**所有腳本都是原生 JavaScript 單一檔案，不需建置**；沒有 `package.json`、Yarn、Rollup、TypeScript、React、MUI 或 Tailwind。舊的 TS 建置流程與 `src/`、`dist/` 已於 2026-12-05 全部移除，不要再加回來。

各站腳本清單見根目錄 [README.md](README.md)。

正式儲存庫為 `git@github.com:vanisoul/tampermonkey-scripts.git`，主要與發佈分支為 `main`；同步來源固定使用新 repo 的 `main`，不可再指向舊 repo 或 `master`。本機目錄暫仍叫 `tampermonkey-typescript`，不要因目錄名而推定 remote。

## 目錄結構

一站一個資料夾，彼此獨立，避免各任務合併衝突：

```
<site>/
├── <site>-*.user.js   # 唯一的正式腳本，也是安裝檔
├── SPEC.md            # 行為規格與驗收條件
├── README.md          # 安裝、使用、驗證方式與已知限制
├── HANDOFF.md         # （選用）多代理調度的交接紀錄
├── CHANGELOG.md       # （選用）版本紀錄
├── research/          # （選用）舊碼分析、實站探查、評估文件
└── tests/             # （選用）自動測試
```

根目錄只放專案規範與文件：`CLAUDE.md`、`README.md`、`GREASYFORK.md`、`LICENSE`、`biome.json`、`.gitignore`。新增站點時建立新資料夾，並在根目錄 README 的腳本清單補上一列。

## 腳本撰寫規範

1. **原生 JS 單一檔案**：整支包在 IIFE 內並啟用 `"use strict"`；不 `import`、不打包、不引入外部 UI 框架。必要時可用 `@require`，但優先自己寫。
2. **Metadata**：`@author Vanisoul`；`@version` 依語意化版本號，行為或安裝位置改變就升版；`@grant` 只列實際用到的 GM API；`@match` 盡量收窄，需要跨頁 SPA 導覽時才放寬並在 README 說明。
3. **使用體驗盡量無感**：
   - 設定走 Tampermonkey 選單（`GM_registerMenuCommand`），選單標題顯示目前值，切換後原地更新不累積項目；最後一項為「贊助」，僅於使用者點擊後以 `GM_openInTab("https://p.ecpay.com.tw/599195F", { active: true })` 另開新分頁，必須宣告 `@grant GM_openInTab`。
   - 提示用吐司（toast），不使用 `alert`／頁內大面板，除非是確認破壞性操作。
   - 快捷鍵不得干擾輸入：在 `input`／`textarea`／`contenteditable`、輸入法組字（`isComposing`）、帶修飾鍵、長按連發（`repeat`）時都不觸發。
4. **穩健性**：每次操作時才找當下的 `video`／播放器，換集或 SPA 換頁後仍可運作；不要依賴單一可能被改版拿掉的 DOM 元素；設定值要正規化與驗證範圍。
5. **儲存**：設定用 `GM_getValue`／`GM_setValue`，key 帶腳本名稱與版本前綴（例如 `netflix-enhancer:v2:settings`）；升級時盡量沿用舊設定。
6. **測試標記**：需要單元測試的腳本在 IIFE 內放唯一的 `/* TEST_EXPORTS */` 註解，並在其後以獨立一行 `bootstrap();` 啟動。測試以 `tests/load-userscript.mjs` 讀取正式檔，只在記憶體中替換標記、停用 `bootstrap();`，正式腳本不暴露測試 API。

## 測試與驗證

- 只需 Node.js 20+，不需安裝套件：`node --check <site>/<file>.user.js`、`node --test <site>/tests/*.test.mjs`。
- 瀏覽器測試使用本機既有的 Playwright／Chromium（以 `PLAYWRIGHT_MODULE`、`PLAYWRIGHT_CORE`、`CHROMIUM_PATH` 等環境變數指定），不自動下載瀏覽器、不新增 npm 相依；以 fixture 或本機假頁面模擬，不重複打擾來源網站。
- 格式與 lint 依 [biome.json](biome.json)（120 字寬、空白縮排、雙引號），需要時以 `npx @biomejs/biome format|lint <path>` 執行。
- 文件要誠實標示驗證界線：只通過模擬測試、尚未實站或未登入帳號驗證者，要寫在 README 與 SPEC。

## 改寫或新增腳本的流程

1. 先讀懂舊程式與規格，整理現有功能、問題與建議。
2. 讓使用者確認後才實作；不擅自刪功能或擴充範圍。
3. 實作、測試，並由獨立審查者審查。
4. 完成後移除被取代的舊程式，並更新根目錄 README。

## Git 與文件

- 依 `git-flow` 在 `feat/*` 分支工作，每個完成且驗證過的邏輯單元一個 commit，commit 訊息為 Conventional Commits 繁體中文。
- 規劃或評估文件檔名使用 `YYYY-MM-DD-<主題>.md`，放在對應站點資料夾（或其 `research/`）內，不放根目錄。
