# Bilibili 播放增強 4.0.0

## 名稱與設定遷移（2026-12-05）

本版統一腳本顯示名稱與 `@namespace` 為 `https://github.com/vanisoul/tampermonkey-typescript`。Tampermonkey 可能視為另一支腳本；請先備份舊設定、停用或刪除舊版，再安裝新版並重新設定。GM Storage 不會自動跨腳本遷移；腳本內部儲存鍵不變，ANIHK 的同站 localStorage 快取也不變。以下舊版升級／沿用設定的敘述若與本節衝突，以本節為準。

油猴選單最後一項為「贊助」，點擊才會以 `GM_openInTab` 另開新分頁到 https://p.ecpay.com.tw/599195F；不會自動連線或開啟付款頁，不會自動付款。


原生 JavaScript userscript，主要原始碼與可安裝檔是同一個 [`bilibili-enhancer.user.js`](bilibili-enhancer.user.js)，不需要建置，也沒有 React、MUI 或外部執行階段依賴。

## 安裝

1. 安裝 Tampermonkey，依瀏覽器與擴充套件要求允許 userscript 執行。
2. 開啟本儲存庫 `bilibili/bilibili-enhancer.user.js` 的 **Raw** 版本，交由 Tampermonkey 安裝；也可將整份檔案貼入新增腳本後儲存。
3. 停用舊的四支 Bilibili 腳本：Video Skip、BufferTime Change、Setting Video Quality、Video CDN。**新舊版本不要同時啟用**，避免重複快捷鍵與播放器／XHR 攔截互相干擾。
4. 重新載入 `https://www.bilibili.com/`，從 Tampermonkey 選單選取「開啟 Bilibili 原生增強設定」。

本版本使用全新設定 key `bilibili-native-enhancer:v1:settings`，不讀取或遷移舊設定。第一次使用四項功能全關，兩個 CDN 候選也全未勾選。

## 使用

- **快轉**：啟用並儲存後，預設 `J` 向前 90 秒。
- **緩衝**：原站會在開播後動態調整緩衝。本腳本啟用時立即套用，並攔截目前播放器的向前緩衝設定，維持至少預設 250 秒（ahead 至少 260 秒）；若原站要求更高則保留較高值。停用時還原原站最後要求值，之後原站設定直接生效；後向緩衝不改動。`V` 以不搶焦點的短暫吐司顯示目前影像緩衝。這是設定目標，不保證網路或媒體實際可下載足量內容。
- **畫質**：依解析度優先序，再依同解析度 bitrate 選擇。只使用當下播放器可提供的品質，不解鎖會員或不存在的畫質。
- **CDN**：候選清單、勾選與功能開關分離，勾選不等於啟用。只改寫當前完整媒體資源已通過有限 Range 驗證的候選；未知、CORS 阻擋或不相容時沿用原站。
- **CDN 模式**：智慧分配採一小時實際時間半衰期的 discounted Thompson Sampling 工程適配；無權重輪詢不依效能加權。這不是持續下載速度保證。

修改後按「儲存設定」立即套用。按 `Esc` 或關閉對話框而不儲存不會改動設定；即使原站攔下 `Esc` 的預設行為，設定視窗仍會關閉。快捷鍵忽略輸入欄位、可編輯內容、IME、長按重複與 Ctrl／Alt／Meta／Shift 組合鍵，因此不攔截 `Ctrl+V`。

## 候選與限制

初始候選為 `upos-sz-mirrorcosov.bilivideo.com` 與 `upos-hz-mirrorakam.akamaized.net`。它們來自有限公開影片的相容性研究，不是所有地區、影片、codec 或時間都可用的承諾。Akamai 僅接受同 representation manifest 內完整 URL，不能任意替換 host 或重組簽章。DNS 解析、HTTP 200 與 MIME 標籤都不能單獨證明可用。

正式腳本只在記憶體暫存完整媒體 URL，不輸出 signed URL。測試候選會發出受限 Range 請求，跨來源使用 `strict-origin-when-cross-origin` 僅送來源 origin 級 Referer（不含頁面路徑或查詢參數），`credentials: omit` 不帶 Cookie，且拒絕重新導向；仍可能因 CORS、區域或簽章政策而顯示未知。停用、換播放器或離開頁面會移除本腳本緩衝攔截並還原原站最後要求值；ahead 即使沒有 getter 也會啟用，若從未觀察到原站 ahead 要求值，則依原站 stable + 10 推估還原並記錄於 diagnostics。後來第三方加入的 wrapper 不會被覆蓋。畫質仍需對應 getter 才套用，並盡量避免覆寫原站後續變更。

## 驗證

```sh
node --check bilibili/bilibili-enhancer.user.js
node --test bilibili/tests/*.test.mjs
node bilibili/tests/browser.test.mjs
```

瀏覽器測試使用既有本機 Playwright／Chromium，沒有下載瀏覽器；`CHROMIUM_PATH` 可覆寫 Chromium 執行檔。測試頁的 GM API 與播放器均為模擬，**不代表已實際安裝 Tampermonkey、通過 Firefox 或所有 Bilibili 頁面驗證**。bfcache 測試是合成生命週期事件，不是完整跨頁瀏覽器快取驗收。研究中的 getter 可讀不代表 setter／還原已於實站驗收。

詳見 [SPEC.md](SPEC.md)。

## 舊專案導流

聚合版承接 Greasy Fork 累計安裝最多的 **394445**，其餘三個專案先導流而非直接刪除。更新檔與可貼用公告見 [migration/README.md](migration/README.md)。
