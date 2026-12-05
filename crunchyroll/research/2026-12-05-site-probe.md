# Crunchyroll 已登入播放器調查與實站驗證

## 授權與方法

使用者明確指定 `win11-hack`，已自行登入並開啟影片，授權代理自行調查、實作及測試；黑畫面不處理。

利用既有 Sunshine 操作此主機，開啟 Chrome 現有實例的 remote debugging，再由限於指定主機／本機的暫時橋接存取 CDP。未匯出帳號 session、Cookie、Token、HAR 或完整站點儲存。本文只記錄可公開的 DOM／方法形狀、影片 ID 與測試結果，不包含授權網址。

正式腳本以記憶體轉換的測試入口注入主頁；正式檔沒有暴露測試 API。實站使用 GM 模擬選單／設定，當時 Chrome 擴充套件清單沒有 Tampermonkey，因此本輪不構成完整 Tampermonkey sandbox 相容性認證。

## 1. 現站不是舊 iframe

初始頁面：

```text
https://www.crunchyroll.com/zh-tw/watch/GE00378297JAJP/beyond-the-stage-of-dreams
```

- 主文件內有 `#player-container`，computed position 為 relative。
- 子元素 `.bitmovinplayer-container` 內有 `video#bitmovinplayer-video-null`。
- `video.textTracks` 為空，字幕不能假設透過原生 TextTrack 調整。
- 下一集按鈕：`button[data-testid="next-episode-button"]`，aria-label 為「下一集」。
- 片頭按鈕 aria-label 為「跳過片頭」，內有 `svg[data-testid="skip-intro-icon"]`。官方會保留按鈕，但將其 `aria-hidden`／opacity 改為隱藏，不能只靠 DOM 存在判斷。

React Fiber 在 `#player-container` 的祖先 class instance 上找到 Desktop Player：

```text
desktop._katamariPlayer.playerOrchestrator._mediaEngine
```

沒有讀取祖先 props 的登入設定、tokenProvider 或其他帳號狀態。

## 2. 跳過與下一集

官方 skipEventVM 註記：

| subtype | start | end | label |
| --- | ---: | ---: | --- |
| intro | 108 | 198 | 跳過片頭 |
| credits | 1332 | 1420 | 跳過片尾名單 |

片長最初約 1420.002 秒。`skipEventVM.skip()` 將註記終點換算後交給官方 seek，未必立刻更新 video.currentTime。實站暫停／seek 未完成時第一次點擊可能沒有移動；播放恢復後的有限重試有成功。

`nextEpisodeVM.loadNextEpisode()` 只在存在下一集 GUID 時請求 `requestAssetQueueUpdate({ jump: 1 })`，可作為控制列 DOM 卸載的 fallback。

### 實際發現：尾端停在最後影格

第二個受測集數以官方 Bitmovin seek 接近尾端後，觀察到：

```text
currentTime ≈ 1419.946666
總長 ≈ 1420.095999（站方會微調）
paused = true
ended = false
seeking = false
readyState = 4
```

因此單靠 ended 或「!paused 且接近結尾」會漏掉真實情境。實作加入最近五秒播放紀錄及常用手動暫停意圖辨識。此修正另有瀏覽器 fixture 回歸測試。

## 3. 字幕其實有乾淨影像與 ASS

官方選擇的繁體中文軌道：

```text
language: zh-HK
role: 2
format: 2
具有 videoUrl，沒有 externalTextUrl
```

同一 model 的 `manifest.stitchedElements[].textTracks` 同時存在：

- format 2 的多語系影像內字幕。
- format 1、同語系／角色、具有 externalTextUrl 的 ASS。
- `none` 及對應乾淨影像。

繁體中文 external 軌道的 videoUrl 與 `none` 的乾淨影像一致。字幕從官方 `*.crunchyrollcdn.com` 取得，HTTP 200，原檔約 27,688 字元、435 個 Dialogue 事件；本腳本排除無可見文字等項目後有 434 條有效 cues。

ASS 原始設定解析到 640×360，主要樣式有 Default／OS／Italics；因此可以保留基本對齊、位置與斜體，但完整特效仍不在本版範圍。

實測直接讓 mediaEngine 選擇同語系但使用乾淨影像的 track copy，可以保持 `tracksOrchestrator._currentTextTrack.language === "zh-HK"`，不把官方語系選擇改成 none；歸零後可以還原原 track。

## 4. 已完成實站結果

| 項目 | 操作與證據 | 結果 |
| --- | --- | --- |
| 自動片頭 | 時間置於片頭區間；記錄真實 engine.seekTo 的參數 198；恢復播放後讀回約 201.928 秒 | 通過，官方 seek 與實際越過片頭均確認 |
| 字幕延後 | 設 +500 ms；status ready；434 cues；engine 來源為乾淨影像；官方語系仍 zh-HK | 通過 |
| 時間運算與 DOM | 媒體約 259.477 秒時，原始與 +500 ms 應顯示文字不同；DOM 與偏移後兩條 cues 相符 | 通過，非只檢查覆蓋層存在 |
| 偏移重載吐司 | 設 +300 ms，重新整理真實播放頁再注入；讀回 300，記錄「已套用本集中文 (繁體)字幕校正：延後 0.3 秒」 | 通過 |
| 歸零 | localStorage 此 key 刪除；覆蓋層移除；engine 返回官方 track 的來源 | 通過 |
| 片尾救援 | 開啟片尾與下一集；1335 秒附近的 seek 未完成；記錄「已跳過片尾名單」「正在切換下一集」及一次真實 next-button.click | 通過，原本集數換至下一集 |
| 下一集確實載入 | URL／model 變成 GE00378298JAJP，video 約 14.341 秒、readyState 4、偏移 0 | 通過，不只 URL 更新 |
| 正常尾端換集 | 關片尾跳過、開自動下一集；從結尾前三秒播放，按鈕 click 時剩約 0.10825 秒 | 通過，再次換至下一集 |
| 第三個受測集數確實載入 | URL／model 為 GE00378299JAJP，video 約 5.914 秒、readyState 4 | 通過 |

為辨識腳本是否真的呼叫下一集，只在測試期間包裝真實 DOM click 並記錄 next-button 呼叫；原方法照常執行。收尾已還原原方法、清除所有本輪測試偏移，回到使用者原本的影片頁面；重新整理後確認測試全域變數與字幕覆蓋層均不存在。播放器重新載入期間會自行恢復播放，最後再透過官方播放按鈕暫停（畫面顯示 4:05），不宣稱還原最初的精確播放位置。Chrome remote debugging 已關閉，暫時 PowerShell／Server 橋接與串流已停止。

## 5. 自動化與獨立審查

自動化 fixture 不使用來源網站字幕全文或帳號資料，所有 ASS 對白均為自製。測試載入正式單檔的記憶體副本。

獨立審查第一輪指出：

1. 字幕下載等待期間的音訊／來源競態，可能套用舊音軌的乾淨影像。
2. 短暫 null 快照會重設同集換集上限。

均修正並加入回歸測試，另補上來源切換中重設、跨分頁同步、殘留跳過按鈕、官方尾端暫停與使用者手動暫停的測試。第二輪另重現跨補查週期長按暫停的競態，改在 click capture 記錄意圖並補測；bfcache／離頁測試使用未轉換正式檔的 bootstrap 與模擬 PageTransitionEvent，不等同真實瀏覽器快取導航驗收。

最終 `node --check`、Biome 1.9.4 format／lint 通過，33 項測試全數通過。獨立審查第三輪重新執行相同 33 項測試通過，前兩輪阻擋項目皆解除，未發現新增阻擋問題。任務紀錄為 T368／T369；真正 Tampermonkey 實裝驗收另列 T370。

## 6. 尚未驗證

- 真正 Tampermonkey 安裝、sandbox 下的 unsafeWindow 物件存取及原生 GM 選單／儲存。
- 肉眼觀察 ASS 位置與聲音對嘴；依使用者要求不處理虛擬機黑畫面。
- Firefox、其他作品／配音、最終集、其他 UI 語系、特殊畫面比例。
- 完整 ASS 視覺效果，以及新版／舊版其他播放器結構。

參考文件：

- [Tampermonkey unsafeWindow 與選單 API](https://www.tampermonkey.net/documentation.php)
- [Playwright CDP 連線](https://playwright.dev/docs/api/class-browsertype#browser-type-connect-over-cdp)
- [Playwright 正式瀏覽器與媒體編解碼](https://playwright.dev/docs/browsers)
