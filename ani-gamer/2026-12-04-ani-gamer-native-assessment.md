# 2026-12-04 動畫瘋播放器增強工具：舊 TS 評估與原生 JS 規格草案

> 狀態：**評估完成，等待使用者確認規格**。確認前不寫正式 `.user.js`、不刪舊檔。
> 詳細證據：
> - [`research/2026-12-04-legacy-code-review.md`](research/2026-12-04-legacy-code-review.md)（T266：舊碼與 git 歷史的獨立審查）
> - [`research/2026-12-04-public-page-observation.md`](research/2026-12-04-public-page-observation.md)（T265：未登入的公開頁唯讀觀察，未點同意）

## 1. 一句話結論

舊版 1.1.3 只為 7 個 effect 就打包了 React（約 8,100 行），而且有三個使用者看得到的問題：全螢幕鍵失效、J 鍵在輸入框也會誤觸、速度在換集後失效。另一個問題是：**動畫瘋換集是 SPA**，腳本只會在第一次進站時初始化。站方現在已內建 F 全螢幕、Shift+,/. 調速，以及片尾 5 秒自動下一集，因此新版應該縮減成「站方沒有的功能」，並改用事件驅動。

## 2. 舊版功能：說明文字、實際行為與站上現況

| 功能 | 舊版預設 | 1.1.3 實際行為 | 站上現況（T265） | 判定 |
| --- | --- | --- | --- | --- |
| J 鍵跳過 | `j`、90 秒 | `e.key === "j"` 區分大小寫；沒有排除輸入框與 Ctrl/Meta；不會夾在片長內；長按會連跳 | 站方沒有 J 鍵；彈幕輸入框是 `#danmutxt` | **保留並修正** |
| 播放速度 | 1.5 | 找到 video 時只設定一次 | 整頁共用同一個 `<video>`，但廣告結束、SPA 換集都會換 `blob:` src，依規格會重設速度；站方已有 Shift+,/. 調速 | **保留並修正**（每次換 src 都重新套用） |
| 全螢幕鍵 | `f` | 1.1.0 起只剩選單，沒有處理程式（回歸） | 站方已內建 F 鍵（整頁全螢幕）；舊版做法會和站方重複切換而抵銷 | **建議刪除** |
| 自動下一集 | 開 | 每秒輪詢，`#nextEpisode` 可見就點；結束判斷被註解掉 | 按鈕平常隱藏，只在片尾顯示；站方的 `#autoPlay` 勾選時，本來就會倒數 5 秒自動下一集；**閒置過久時同一顆按鈕會變成「繼續播放」**，舊版會替使用者略過閒置確認 | **待決定** |
| 隱藏觀看紀錄 | `[]` | 進站後 3 秒內每 10ms 輪詢；href 沒有 `=` 時丟 TypeError | 未登入時沒有這塊 DOM，結構**未驗證**；SPA 環境下 3 秒後就不再處理 | **待決定**（需要使用者提供已登入的 DOM 片段） |
| 自動同意播放 | 關 | `#adult` 存在就每秒點擊；判斷 `style.display` 無效 | `#adult` 是分級遮罩（普遍級也會出現），按下同意後遮罩被 remove；點集數清單換集時會再次出現 | **待決定**（替使用者做年齡確認） |
| GM 選單 | 7 項 | 阻塞式 `prompt/alert/confirm`；每次 React 重繪都重新註冊 | — | **改寫** |

其他確認事項：
- `src/lib/ani-gamer-player.ts` 從未被匯入；站上也已經沒有 `requirejs`／`window.videojs`，屬於死碼，新版不搬入。
- updateHistory 有多處與實際碼不符：1.1.0 寫「MUI」但程式沒用 MUI；1.1.2 寫「只執行一次」；1.1.2 寫「影片結束時」。新版會重寫變更紀錄。
- 舊版沒有 `@noframes`，`@grant` 是靠 rollup 從 composable 合併進來；原生版必須明確列出。

## 3. 新版原生 JS 草案（待確認）

### 3.1 交付形式

- `ani-gamer/ani-gamer-player.user.js`：單一檔案，不需要建置；`@author Vanisoul`、`@match https://ani.gamer.com.tw/*`、`@noframes`、`@run-at document-idle`。
- `@grant`：`GM_getValue`、`GM_setValue`、`GM_registerMenuCommand`、`GM_unregisterMenuCommand`，視需要加 `GM_addValueChangeListener`。不需要 `unsafeWindow` 或 jQuery。
- `ani-gamer/SPEC.md`（規格與驗收）、`ani-gamer/README.md`（安裝、設定、變更紀錄）。
- 版本號建議為 **2.0.0**（技術棧與行為都有改變），`@name` 沿用 `ani gamer video`，Tampermonkey 才會把它視為同一支腳本並升級（需確認）。

### 3.2 行為設計

1. **生命週期**：只在 `animeVideo.php` 啟用播放功能。用一個 `MutationObserver`（只觀察 `#ani_video` 的子樹）加上 video 標準事件（`loadedmetadata`、`emptied`、`play`、`ended`），取代所有 1 秒或 10ms 的輪詢。SPA 換集時，以 `location.search` 的 `sn` 為準。
2. **J 鍵跳過**：在 capture 階段監聽 keydown，不分大小寫。以下情況都略過：`input`、`textarea`、`select`、`contenteditable`、`isComposing`、Ctrl/Meta/Alt、`e.repeat`。只在命中時 `preventDefault`。跳過後的時間夾在 `duration - 1` 以內。**播廣告時（`#ani_video.vjs-ad-playing`）不作用。**
3. **速度**：每次 `loadedmetadata`／`play` 時，若當下不是廣告，就套用設定速度。使用者用 Shift+,/. 或播放器選單手動調整後，該集就尊重手動值，換集後再回到設定值。
4. **選單**：只在啟動時註冊一次。標題直接顯示目前值，例如「J 跳過秒數：90」「預設速度：1.5x」。開關類設定點一下就切換，並顯示非阻塞吐司；數值類設定開一個 Shadow DOM 小視窗，內含輸入框與確定、取消。不使用 `alert`/`confirm`。
5. **設定相容**：沿用 GM 鍵名 `gamerSkipKey`、`gamerOPTime`、`gamerVideoRate`、`autoNext`、`hideHistoryIds`、`autoPlay`，讀取時驗證型別與範圍。舊的 `fullScanKey` 如果決定刪除，就忽略不讀。
6. **不做的事**：不加速或跳過廣告；不呼叫站方私有方法；不依賴 jQuery、requirejs 或 video.js 全域；不把 Bilibili 專屬參數搬過來。

## 4. 待使用者確認的問題

| # | 問題 | 建議 |
| --- | --- | --- |
| Q1 | 全螢幕鍵：站方已內建 F 鍵，刪除這項設定嗎？ | **刪除**（站方 F 已可用；自己實作反而會互相抵銷） |
| Q2 | 自動下一集：站方 `#autoPlay` 已有 5 秒倒數。新版要 (a) 刪除，交給站方；(b) 保留，但只在片尾倒數狀態點擊、**閒置提示「繼續播放」不點**；(c) 照舊，連閒置也點 | **(b)**，預設開啟，維持舊版行為的意圖，同時不替使用者略過閒置確認 |
| Q3 | 自動同意分級遮罩（`#adult`）：保留嗎？預設值？ | 保留，**預設關閉**（同舊版）；開啟時在每次遮罩出現時點一次，選單標示「自動同意分級提示」 |
| Q4 | 隱藏觀看紀錄：仍需要嗎？若要，請在已登入的首頁或觀看紀錄頁，提供 `.user-watch-list` 的一段 DOM（或截圖），以及它出現在哪些頁面 | 先確認用途；若只是為了隱藏試看片段，可改成在觀看紀錄頁用 `MutationObserver` 即時隱藏、不閃爍 |
| Q5 | 速度：預設 1.5 是否維持？速度選項是否沿用站方的 0.5–2 共 7 級？手動調整後是否只在當集有效？ | 維持 1.5；可選 0.5–2；手動調整只限當集 |
| Q6 | J 鍵：預設 `j`、90 秒維持？是否允許設定負數（倒退）？ | 維持；只接受 1–600 秒的正整數 |
| Q7 | 腳本名稱與版本：沿用 `@name ani gamer video` 並升級到 2.0.0、`@namespace` 照舊？檔名用 `ani-gamer/ani-gamer-player.user.js`？ | 沿用名稱與 namespace（Tampermonkey 才會當成同一支腳本升級），版本設為 2.0.0 |
| Q8 | 舊的 `src/ani-gamer-tools.tsx`、`dist/src/ani-gamer-tools.js`、`src/lib/ani-gamer-player.ts`：新版完成後要刪除嗎？ | 新版驗證後再另外確認；`ani-gamer-player.ts` 沒有其他腳本依賴，可以一起刪除 |

## 4.1 使用者決定（2026-12-04）

| # | 決定 |
| --- | --- |
| Q1 | 刪除全螢幕鍵設定 |
| Q2 | 刪除自動下一集（交給站方 `#autoPlay` 倒數） |
| Q3 | 保留自動同意分級提示（預設值待確認） |
| Q4 | 刪除隱藏觀看紀錄 |
| Q5 | 速度預設 1.5，範圍改為 0.5–5（手動調整的處理方式待確認） |
| Q6 | J 鍵沿用 `j`、90 秒（使用者未提出異議） |
| Q7 | 可以更名，接受完全重新安裝 |
| Q8 | 新版開發完成後即刪除 `src/ani-gamer-tools.tsx`、`dist/src/ani-gamer-tools.js`、`src/lib/ani-gamer-player.ts`（共用的 composable/lib 仍有其他腳本使用，不刪） |

## 5. 驗收方式（實作階段）

- 本機用 Node 執行語法檢查；用 Playwright 在未登入的公開頁注入腳本（模擬 GM API），驗證：載入不報錯、J 鍵在播放器與 `#danmutxt` 的行為差異、SPA 換集後監聽器沒有重複、選單只註冊一次、沒有每秒輪詢。
- 正片、廣告、片尾倒數、閒置提示、觀看紀錄需要同意分級或登入，自動化無法驗證，**需使用者在自己的瀏覽器實測**，屆時會提供檢查清單。
