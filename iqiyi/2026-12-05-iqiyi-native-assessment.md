# 愛奇藝影片快轉工具：原生 JS 整合評估（待使用者確認）

> ORCHESTRATION_ID `orch-iqiyi-20261205`，tsk T284。舊程式：`src/iqiyi-tools.tsx`（1.0.2，React＋MUI）、`dist/src/iqiyi-tools.js`（1.0.1，Vue 建置產物）。
> 實站探查（T288）已完成：`research/2026-12-05-site-probe.md`（台灣 IP、未登入、headless Chromium）。

## 0. 實站探查重點（T288）

- `.iqp-player-g.iqp-player.iqp-player-pc` 與 `#block-header` 仍存在；無 shadow DOM、播放器不在 iframe。
- 播放器容器內有 3 個 video：主片是直接子元素（blob/MSE）；另 2 個在 `#adcontainer.iqp-google-adcontainer` 內，是 IMA 片頭廣告。舊選擇器目前剛好取到主片，但依賴 DOM 順序。
- 未登入片頭廣告約 183 秒；廣告期間主片 `paused`、`currentTime=0`，站方快捷鍵也停用。
- 換集是 Next.js SPA，主片 video 元素沿用、換新 blob，換集後再播廣告。
- 站方占用：Space、M、↑↓、←→、Esc、Ctrl+Alt+F8／P、鍵序 QIYICOM；listener 在 document 冒泡階段，排除 input/select/textarea。`j` 未被占用。
- 輸入框：頂端搜尋 `input[type=text]` 與 `input.fix-auto-complete`；留言區未驗證。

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
| S2 | 每次按鍵才找主片：`.iqp-player-g.iqp-player.iqp-player-pc > video`（排除 `#adcontainer` 內的廣告 video），不快取 | P1、P3 |
| S2b | 片頭廣告播放中（`#adcontainer` 內有播放中的 video）不快轉，吐司「廣告中，無法快轉」 | 探查 §3 |
| S3 | `window` capture 階段監聽；略過輸入框／contenteditable、IME 組字、Ctrl/Alt/Meta、`repeat` | P2 |
| S4 | 設定走油猴選單；選單標題顯示目前值（例：「設定快轉鍵（目前：J）」）；輸入用瀏覽器原生 `prompt()`，存檔後吐司提示，設定變更即時重建選單 | P4、P7、原則 5 |
| S5 | 鍵：單一可列印字元（英數），存小寫；擋掉站方已占用鍵：空白、`m`。秒數：整數 1–600 | P4、P5 |
| S6 | 快轉時顯示吐司「快轉 90 秒」；目標時間超過片長時停在片尾前 1 秒或直接不動作（待確認） | P6 |
| S7 | 無 `#block-header` 依賴；`@noframes`、`@run-at document-idle`；`@author Vanisoul` | P3、原則 6 |

## 4. 需要使用者確認

1. 版本與名稱：沿用 `@name iqiyi video tools`（Tampermonkey 原地更新、可讀舊設定 `iqiyiSkipKey`／`iqiyiOPTime`），或改名（需重新安裝、設定不移轉）？
2. `@match` 只維持 `www.iq.com`，或加上大陸站 `www.iqiyi.com`？
3. 設定輸入用原生 `prompt()`（最精簡），或自製小型設定視窗？
4. 快轉超過片長時：跳到片尾前 1 秒，或不動作並吐司提示？
5. 範圍外但可選：倒退鍵（站方已有 ← 退 10 秒）。預設不做。廣告期間不快轉（S2b）屬於避免誤動作，預設納入，除非使用者反對。
6. 刪除範圍：`src/iqiyi-tools.tsx`、`dist/src/iqiyi-tools.js`。共用的 `src/component/prompt`、`src/composable/use-value`、`use-menu`、`src/lib/react-mount-after` 仍被其他腳本使用，不刪。

### 4.1 使用者決定（2026-12-05）

1. 改名（重新安裝，不移轉舊設定）→ 「愛奇藝快轉」2.0.0。
2. 兩個站都有用就都加 → T304 確認台灣無法載入 www.iqiyi.com 播放頁、播放器結構也不同，只支援 www.iq.com。
3. 設定方式比照 main 的 Bilibili Native Enhancer：油猴選單開啟 Shadow DOM 原生 `<dialog>`，吐司不搶焦點。
4. 超過片長：跳到片尾前 1 秒。
5. 倒退鍵不做。
6. 完成後刪除 `src/iqiyi-tools.tsx`、`dist/src/iqiyi-tools.js`。
