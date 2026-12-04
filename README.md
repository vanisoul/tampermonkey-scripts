# Tampermonkey TypeScript Project

這個專案是使用 TypeScript 開發 Tampermonkey 用戶腳本的範例。
它允許你使用 ES6 語法來 `import` 各種庫，並通過 `yarn build` 命令來構建最終的用戶腳本。

## ANIHK Streaming Enhancer

- [安裝與使用說明](docs/anihk-streaming/README.md)
- [可直接安裝的腳本](dist/anihk-streaming-enhancer.user.js)
- 建置：`node scripts/build-anihk.mjs`（需要 Bun）；不影響原有 TypeScript 建置流程。

## Bilibili Native Enhancer

- [安裝、使用與驗證說明](bilibili/README.md)／[規格](bilibili/SPEC.md)
- [可直接安裝的單一主檔](bilibili/bilibili-enhancer.user.js)：原生 JavaScript，不需建置。
- 四功能預設全關、CDN 候選全未勾。取代原本四支 Bilibili 影片腳本（快轉、緩衝、畫質、CDN），舊版原始碼與 dist 已移除；曾安裝舊版者請在 Tampermonkey 停用，避免同時執行。漫畫 timeout 腳本不在本次範圍，維持原狀。
- `npm run test:bilibili` 執行測試；實際 Tampermonkey／Firefox 支援狀態請以使用說明的驗證界線為準。

## 功能

- 使用 TypeScript 編寫 Tampermonkey 腳本
- 支持 ES6 `import` 語法來引入外部庫
- 使用 Yarn 來管理依賴和構建腳本

## 開始使用

要開始使用這個專案，請先確保你已經安裝了 [Node.js](https://nodejs.org/) 和 [Yarn](https://yarnpkg.com/)。

1. 安裝依賴：

```bash
yarn install
```

2. 開始開發你的用戶腳本：

編輯 `src` 目錄下的 `.ts` 檔案。

3. 構建你的用戶腳本：

```bash
yarn build
```

構建後的腳本將在 `dist` 目錄下生成。


### 規定

1. 只會 build 無 export 的 ts 檔案
2. 發布位置在 dist 資料夾
3. ts 檔案, 自我管理其 `UserScript` 區段, lib 使用的 `grant UserScript` 也是自我管理
4. 本專案自行維護的腳本，`UserScript` metadata 統一填寫 `@author Vanisoul`；原始碼與發布產物保持一致。第三方程式碼的授權與原作者聲明另行保留。