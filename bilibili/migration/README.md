# 舊 Bilibili 專案導流版

2026-12-05 已發佈：394445 聚合版 4.0.0；以下三個原專案已更新導流版，設定 GitHub Raw 同步與推薦目標 394445。線上說明已依使用者要求精簡為摘要與原始碼連結。下方保留維護與操作參考。

使用者已確認：聚合版承接**累計安裝人數最多**的 [394445](https://greasyfork.org/zh-TW/scripts/394445)（查詢時 718 次），另外三個舊專案先導流，不直接刪除。

這三支檔案不是要安裝到新專案，也不是正式聚合版的副本；它們是給原專案發佈的最後一版更新。刻意保留舊 `@name` 與 `@namespace`，讓舊安裝可以更新成不再修改播放器的過渡版。除了兩項選單外，不包含任何播放器掛勾、計時器、網路請求或自動跳轉。

| 原專案 | 累計安裝 | 線上版號 → 導流版號 | 更新用檔案 |
| --- | --- | --- | --- |
| [472477 — bilibili Video CDN](https://greasyfork.org/zh-TW/scripts/472477) | 546 | 1.1.5 → 1.1.6 | [472477.retired.user.js](472477.retired.user.js) |
| [472929 — bilibili Setting Video Quality](https://greasyfork.org/zh-TW/scripts/472929) | 100 | 1.1.0 → 1.1.1 | [472929.retired.user.js](472929.retired.user.js) |
| [472475 — bilibili BufferTime Change](https://greasyfork.org/zh-TW/scripts/472475) | 29 | 1.1.1 → 1.1.2 | [472475.retired.user.js](472475.retired.user.js) |

## 發佈順序

1. 先將 `bilibili/bilibili-enhancer.user.js` 發佈到 **394445**，確認新版頁面與安裝正常。
2. 再把上述三支導流版分別發佈到對應舊 ID；**不要互相貼錯**。
3. 每個舊專案的說明與更新紀錄放下方公告，移除已不適用的舊功能使用說明；專案名稱先保留，避免再次改變安裝身分。
4. 使用者更新後，舊功能停止執行；可透過選單「已整合：安裝 Bilibili 播放增強」手動開啟新版頁面。最後一項仍為「贊助」。
5. 舊使用者不一定會及時更新，網站退役也不會卸載舊腳本，公告必須提醒手動停用。等遷移穩定後再由使用者決定是否刪除舊頁面，不在本次擅自刪除。

如果要讓導流版日後也能同步，三個原專案的同步來源各自改指向本資料夾對應檔案，**不要全指向聚合版**，否則會讓舊身分失效且可能重複安裝聚合版。

## 可直接貼到三個舊專案的公告

> 本腳本已整合至 **[Bilibili 播放增強](https://greasyfork.org/zh-TW/scripts/394445)**，後續功能更新集中在該專案。
>
> 本版是導流版本，不再修改播放器的緩衝、畫質或 CDN，也不會自動跳轉。請在 Tampermonkey 選單點「已整合：安裝 Bilibili 播放增強」，或直接點上方連結安裝新版。
>
> 請停用或刪除原本的 Bilibili 快轉、緩衝、畫質、CDN 舊腳本，避免新舊版重複執行。舊設定不會自動搬移；聚合版四項功能預設全關，安裝後請重新設定。

## 驗證

```sh
node --test bilibili/tests/migration.test.mjs
```

測試以無 DOM、無網路、無播放器的 VM 執行導流版，確認只有選單註冊、無自動開頁，點擊後開正確目標，且贊助始終置底。線上版號已由 `https://update.greasyfork.org/scripts/<ID>/script.meta.js` 公開資料核對。
