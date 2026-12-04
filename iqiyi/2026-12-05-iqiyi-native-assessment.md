# 愛奇藝影片快轉工具：原生 JS 整合評估（待使用者確認）

> ORCHESTRATION_ID `orch-iqiyi-20261205`，tsk T284。舊程式：`src/iqiyi-tools.tsx`（1.0.2，React＋MUI）、`dist/src/iqiyi-tools.js`（1.0.1，Vue 建置產物）。
> 實站探查（T288）進行中，結果補在 `research/2026-12-05-site-probe.md`，必要時修訂本文 §2 的選擇器與保留鍵。

## 1. 現有功能（舊 TS 逐行盤點）

| # | 功能 | 舊實作 | 位置 |
| --- | --- | --- | --- |
| F1 | 快轉鍵 | `document` 上 `keydown`，`event.key.toLowerCase() === iqiyiSkipKey` 時 `video.currentTime += iqiyiOPTime` | `src/iqiyi-tools.tsx:59-70` |
| F2 | 找播放器 | 每秒查 `.iqp-player-g.iqp-player.iqp-player-pc video`，找到一次就停止 | `src/iqiyi-tools.tsx:72-86` |
| F3 | 設定快轉鍵 | 油猴選單「設定快轉鍵」→ MUI 對話框，預設 `j`，GM 鍵 `iqiyiSkipKey` | `:24, 31-34, 89-96` |
| F4 | 設定快轉時間 | 油猴選單「設定快轉時間」→ MUI 對話框，預設 90 秒，GM 鍵 `iqiyiOPTime` | `:25, 35-38, 97-104` |
| F5 | 掛載 | 每 2 秒嘗試把 React App 掛到 `#block-header` 之後 | `:108-113` |

`@match https://www.iq.com/*`（只有國際版，不含 `www.iqiyi.com`）。

## 2. 問題

| # | 問題 | 影響 |
| --- | --- | --- |
| P1 | 影片元素只抓一次；SPA 換集或播放器重建後仍指向舊的 `<video>` | 換集後快捷鍵可能失效，需重新整理 |
| P2 | 快捷鍵不排除輸入框、IME 組字、Ctrl/Alt/Meta 組合鍵與長按連發 | 在搜尋／留言打 `j` 會快轉；Ctrl+J 等也會觸發；長按連跳 |
| P3 | 整支腳本要等 `#block-header` 出現才運作 | 改版沒有該元素時，選單與快捷鍵全部不會出現 |
| P4 | 鍵驗證只擋「超過一字」：可存空字串；大寫字母存入後因比對時轉小寫而永遠不中 | 設定後快捷鍵失效且無提示 |
| P5 | 秒數只檢查 `parseInt` 非 NaN：`"90abc"`、0、負數都可存，無上限 | 可能變倒轉或無效 |
| P6 | 快轉沒有任何回饋；超過片長直接跳到結尾 | 不確定是否生效；可能誤跳完整集 |
| P7 | 選單標題不顯示目前值 | 要打開對話框才知道設定 |
| P8 | `dist` 是 1.0.1 Vue 版，與 `src` 1.0.2 React 版不同步（commit `8249279`「更新 iqiyi 工具腳本，但不發布」） | 實際安裝的與原始碼不同 |
| P9 | 依賴 React、MUI、Rollup，單一 9,624 行建置檔；1.0.2 已知「文字大小無法調整」 | 維護成本高、體積大 |

## 3. 建議（2.0.0，原生 JS 單檔）

| # | 建議 | 對應 |
| --- | --- | --- |
| S1 | 單檔 `iqiyi/iqiyi-skip.user.js`，無建置；`SPEC.md`、`README.md` 同資料夾 | P8、P9 |
| S2 | 每次按鍵才找當下的主播放器 `<video>`（舊選擇器優先，找不到時退回頁面上最大／正在播放的 video），不快取 | P1、P3 |
| S3 | `window` capture 階段監聽；略過輸入框／contenteditable、IME 組字、Ctrl/Alt/Meta、`repeat` | P2 |
| S4 | 設定走油猴選單；選單標題顯示目前值（例：「設定快轉鍵（目前：J）」）；輸入用瀏覽器原生 `prompt()`，存檔後吐司提示，設定變更即時重建選單 | P4、P7、原則 5 |
| S5 | 鍵：單一可列印字元，存小寫；擋掉站方已占用鍵（T288 結果確定清單）。秒數：整數 1–600 | P4、P5 |
| S6 | 快轉時顯示吐司「快轉 90 秒」；目標時間超過片長時停在片尾前 1 秒或直接不動作（待確認） | P6 |
| S7 | 無 `#block-header` 依賴；`@noframes`、`@run-at document-idle`；`@author Vanisoul` | P3、原則 6 |

## 4. 需要使用者確認

1. 版本與名稱：沿用 `@name iqiyi video tools`（Tampermonkey 原地更新、可讀舊設定 `iqiyiSkipKey`／`iqiyiOPTime`），或改名（需重新安裝、設定不移轉）？
2. `@match` 只維持 `www.iq.com`，或加上大陸站 `www.iqiyi.com`？
3. 設定輸入用原生 `prompt()`（最精簡），或自製小型設定視窗？
4. 快轉超過片長時：跳到片尾前 1 秒，或不動作並吐司提示？
5. 範圍外但可選：倒退鍵、廣告期間停用。預設不做。
6. 刪除範圍：`src/iqiyi-tools.tsx`、`dist/src/iqiyi-tools.js`。共用的 `src/component/prompt`、`src/composable/use-value`、`use-menu`、`src/lib/react-mount-after` 仍被其他腳本使用，不刪。
