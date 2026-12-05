# Crunchyroll 播放增強

原生 JavaScript 單檔 Tampermonkey 腳本，無建置流程。

## 安裝

安裝 Tampermonkey，前往 [Greasy Fork 安裝頁（609243）](https://greasyfork.org/zh-TW/scripts/609243) 點選「安裝腳本」。也可開啟 [`crunchyroll-enhancer.user.js`](crunchyroll-enhancer.user.js) 的 Raw 安裝，或新增腳本並貼入完整內容。首次安裝後重新整理已開啟的 Crunchyroll 頁面。

Greasy Fork 已設定從本儲存庫 `main` 的正式腳本自動同步。1.0.0 公開安裝檔已核對：移除站方加入的 `@downloadURL`／`@updateURL` 後，與本機及 GitHub Raw 一致。

匹配整個 `www.crunchyroll.com` 是為支援從首頁／作品頁的 SPA 導覽；只有觀看頁會操作影片。需要正常的訂閱與觀看權限，本腳本不處理 DRM、地區限制或影片黑畫面。

## 功能

- 自動點擊「跳過片頭」「跳過片尾名單」，可分別關閉。
- 預設距離結尾 0.5 秒換下一集，Tampermonkey 選單可循環設定 0／0.25／0.5／0.75／1 秒。
- 補查官方跳過片尾後停在結尾、或卡在通往結尾的 seek；有片尾後劇情時不依片尾按鈕直接換集。
- 字幕固定時序校正，依本集、音訊語系／角色、字幕語系／角色記錄在 `localStorage`；下次成功載入會顯示吐司。

### 字幕操作

| 操作 | 快捷鍵 | 效果 |
| --- | --- | --- |
| 提前 | `[` | 每次提前 0.1 秒 |
| 延後 | `]` | 每次延後 0.1 秒 |
| 歸零 | `\` | 刪除此集此語系偏移，還原官方字幕 |

也可從 Tampermonkey 選單操作。偏移限制 ±30 秒；若字幕太早出現就延後，太晚出現就提前。輸入框、可編輯文字、輸入法組字、修飾鍵及長按連發不觸發。

字幕校正為 0 時保留官方版本；非 0 時，本版針對已驗證的影像內字幕來源，使用站方同語系 ASS／VTT 與乾淨影像另行顯示字幕。不修改音訊時序。切換影像可能短暫重新緩衝。

## 儲存與隱私

- 功能設定：`GM_getValue`／`GM_setValue`，`crunchyroll-enhancer:v1:settings`。
- 偏移：站點 `localStorage`，`crunchyroll-enhancer:v1:offset:*`，只記索引與毫秒值。
- 不記錄登入憑證、帳號資料、字幕全文或帶授權的網址；不向第三方傳送影片／偏移。
- 清除網站資料會移除字幕校正，不會跨瀏覽器同步。同一瀏覽器跨分頁更新會重新載入偏移。
- 「贊助」只有點擊後才另開 https://p.ecpay.com.tw/599195F。

## 已知限制

1. 依賴 Crunchyroll 私有播放器結構，改版後字幕可能安全停用；不會回退到不受控的全頁狀態掃描。
2. 需要站方提供相同語系／角色的外掛字幕與乾淨影像；本版尚不處理原本已啟用的 external／embedded 字幕。
3. 非完整 ASS 引擎：支援對白、多行、粗斜體、基本位置與對齊；複雜動畫、卡拉 OK、字型、顏色與特效不保證還原，特殊畫面比例未驗證。
4. 固定偏移無法修正集內逐漸加大的漂移。
5. 不保證背景分頁被瀏覽器凍結時能在精確秒數換集；補查恢復後才執行。
6. 尾端暫停救援會辨識常用的滑鼠／空白鍵／K 暫停操作，但其他擴充功能或未觀察到的站方操作無法完全區分。

## 驗證

```sh
node --check crunchyroll/crunchyroll-enhancer.user.js
node --test crunchyroll/tests/*.test.mjs
```

只用本機既有 Playwright／Chromium，可透過 `PLAYWRIGHT_CORE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH` 指定；缺少時測試明確失敗，不自動下載或增加相依。

### 已完成的實站驗證

在使用者登入的 `win11-hack` Windows Chrome，透過記憶體測試入口注入正式程式：

- 片頭點擊確實讓官方引擎收到 198 秒的 seek，影片越過片頭。
- 繁體中文字幕延後 0.5 秒成功，434 條有效 cues；在原始與偏移後文字不同的時點，DOM 符合偏移後內容。
- 重新整理後讀回 0.3 秒，出現「已套用本集……延後 0.3 秒」吐司；歸零後儲存清除、覆蓋字幕移除並回到官方來源。
- 跳過片尾後成功從原本集數換至下一集，確認 URL、model 及新影片均更新。
- 不跳過片尾時，距離結尾約 0.108 秒觸發一次下一集，成功再換至下一集。

**驗證界線：尚未以真正安裝的 Tampermonkey sandbox 驗收**（該測試瀏覽器原本未安裝 Tampermonkey）；GM API 在實站測試以記憶體模擬。使用者事先告知虛擬機黑畫面，本輪以媒體狀態與 DOM 驗證，未認證影音對嘴與 ASS 視覺保真；Firefox、其他作品／配音與最終集未實站驗證。

完整規格見 [SPEC.md](SPEC.md)，去敏後的調查紀錄見 [research/2026-12-05-site-probe.md](research/2026-12-05-site-probe.md)。
