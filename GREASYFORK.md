# Greasy Fork 發佈與同步

## 已完成（2026-12-05）

正式儲存庫：`git@github.com:vanisoul/tampermonkey-scripts.git`，主要／發佈分支：`main`。

已將 `4c8af87` 合併並推送至 `main`，核對 GitHub Raw 檔案與本機一致後，完成以下線上更新：

| Greasy Fork 專案 | 版本 | 同步來源（repo 相對路徑） |
| --- | --- | --- |
| [609243 — Crunchyroll 播放增強](https://greasyfork.org/zh-TW/scripts/609243) | 1.0.0 | `crunchyroll/crunchyroll-enhancer.user.js` |
| [609167 — ANIHK 正版平台查詢](https://greasyfork.org/zh-TW/scripts/609167) | 0.3.0 | `anihk/anihk-streaming-enhancer.user.js` |
| [394445 — Bilibili 播放增強](https://greasyfork.org/zh-TW/scripts/394445) | 4.0.0 | `bilibili/bilibili-enhancer.user.js` |
| [476482 — 動畫瘋播放增強](https://greasyfork.org/zh-TW/scripts/476482) | 2.1.0 | `ani-gamer/ani-gamer-player.user.js` |
| [483632 — 愛奇藝快轉](https://greasyfork.org/zh-TW/scripts/483632) | 2.1.0 | `iqiyi/iqiyi-skip.user.js` |
| [483700 — 巴哈動畫瘋答題](https://greasyfork.org/zh-TW/scripts/483700) | 2.2.0 | `gamer-question/gamer-question.user.js` |
| [472475 — 舊緩衝導流版](https://greasyfork.org/zh-TW/scripts/472475) | 1.1.2 | `bilibili/migration/472475.retired.user.js` |
| [472477 — 舊 CDN 導流版](https://greasyfork.org/zh-TW/scripts/472477) | 1.1.6 | `bilibili/migration/472477.retired.user.js` |
| [472929 — 舊畫質導流版](https://greasyfork.org/zh-TW/scripts/472929) | 1.1.1 | `bilibili/migration/472929.retired.user.js` |

- 九個專案都已設定 GitHub Raw 自動同步，來源前綴為 `https://raw.githubusercontent.com/vanisoul/tampermonkey-scripts/main/`，並從管理頁讀回確認。
- 九個專案的公開安裝 metadata 已核對名稱及版本；說明依使用者要求只保留「腳本摘要＋原始碼連結」。導流版摘要包含聚合新版連結。
- Bilibili 以累計安裝最多的 394445（查詢時 718 次）承接。其餘三個原頁保留並發佈無播放器掛勾的導流版，另設網站「推薦的腳本」為 394445，不直接刪除。
- [483633 — rotate-screen](https://greasyfork.org/zh-TW/scripts/483633) 與 [483634 — auto-qidian-login](https://greasyfork.org/zh-TW/scripts/483634) 已刪除並移出公開列表。採可復原、保留舊程式碼的刪除方式，未請求永久刪除，也未強制發布空白程式碼。
- GitHub webhook 已建立並啟用：事件 `push`、Content-Type `application/json`、設定簽章 secret、保留 TLS 驗證。Greasy Fork 回應 ping 為 HTTP 200。Secret 不寫入 repo 或操作紀錄。

## 之後如何更新

```text
修改各站 .user.js → 升版 → 測試 → 提交 → 合併／推送 main
→ GitHub webhook → Greasy Fork 檢查同步來源 → 核對公開版本
```

不需逐支手動貼上程式碼。更改檔案路徑時，必須一併更新 Greasy Fork 的同步來源。

GitHub「Webhooks → Recent deliveries」可檢查傳遞結果；Greasy Fork 管理頁可核對同步狀態。首次相關 webhook 觸發前，網站的同步類型仍可能顯示「自動」。

## 身分與遷移

正式腳本統一 namespace 為 `https://github.com/vanisoul/tampermonkey-scripts`；改名或改 namespace 可能被腳本管理器視為另一支安裝。保留 Greasy Fork 原頁 ID 不等於使用者端一定原地升級，請停用舊版、重新安裝及設定。三支導流版刻意保留舊名稱及 namespace，供舊安裝接收過渡更新。

刪除 Greasy Fork 頁面不會卸載使用者已安裝的副本。Bilibili 舊專案不自動跳頁、不自動安裝聚合版，詳細資料見 [migration/README.md](bilibili/migration/README.md)。

## 新增腳本的首次發佈

Crunchyroll 已於 2026-12-05 透過 Greasy Fork MCP 建立為 [609243](https://greasyfork.org/zh-TW/scripts/609243)，版本 1.0.0、MIT 授權；建立結果為 `verified`，提交原始碼 SHA-256 為 `594a09052712b42a13d7dc962a51ff3cce75cc4aa11398d11b1f1cbec344f006`，與本機及 GitHub Raw 一致。說明僅包含摘要與原始碼連結。已設定 GitHub `main` Raw 自動同步並執行立即同步；管理頁讀回正確來源、automatic 與當日成功同步紀錄。同步工具回報 `partial`（設定已讀回，需另驗公開檔），因此另行下載公開安裝檔核對：只多出 Greasy Fork 的 `@downloadURL`／`@updateURL`，移除後與本機逐字一致。發佈不代表額外完成 Tampermonkey sandbox 驗收，驗證界線仍依 [Crunchyroll README](crunchyroll/README.md)。

ANIHK 已於 2026-12-05 透過 `greasyfork-mcp@0.1.3` 建立為 609167，MCP 讀回狀態為 `verified`，提交原始碼 SHA-256 與本機一致；說明僅包含摘要與原始碼連結。補上與專案一致的 `@license MIT`，不略過缺少授權的警告。已設定自動同步並立即同步；管理頁顯示當日成功同步。公開安裝檔只多了 Greasy Fork 注入的 `@downloadURL`／`@updateURL`，移除這兩行後與本機正式檔逐字一致。

### YouTube（2026-12-06）

YouTube 快轉 1.1.0 已透過 Greasy Fork MCP 建立為 [609307](https://greasyfork.org/zh-TW/scripts/609307)，MIT 授權，建立結果為 `verified`。說明僅包含摘要與原始碼連結。提交原始碼 SHA-256 為 `cb0b1ca2e57b4cb537d613993c3b19d74803a8e1e0ee1d651b7f30dba2899a69`，與本機及 GitHub `main` Raw 一致。

已設定 `https://raw.githubusercontent.com/vanisoul/tampermonkey-scripts/main/youtube/youtube-enhancer.user.js` 自動同步並執行立即同步；管理頁讀回 `automatic` 與 2026-12-06 成功同步紀錄。工具回報 `partial`（設定已讀回，需另驗公開檔）；另行下載公開安裝檔，移除站方注入的 `@downloadURL`／`@updateURL` 後與本機逐字一致。`node --check` 與 89 項自動測試通過，0 失敗、0 跳過；本次未重新執行真正 Tampermonkey 手測，既有驗收紀錄見 [YouTube README](youtube/README.md)。

## 其他尚未發佈的腳本

Netflix、LINE TV、Anime1、Bilibili 漫畫、優酷未出現在原先公開清單，未擅自建立新專案；需確認後再新增。

## 官方資料

- [Vanisoul 腳本列表](https://greasyfork.org/zh-TW/users/429936-vanisoul)
- [API／Webhook 說明](https://greasyfork.org/zh-TW/help/api)
- [Webhook 設定](https://greasyfork.org/zh-TW/users/webhook-info)（需登入）
- [Metadata 規則](https://greasyfork.org/zh-TW/help/meta-keys)

JSON API 是唯讀；本次使用使用者授權的 session，透過網站原有表單操作與 CSRF 驗證。沒有將 Cookie、session 或 webhook secret 寫入 repo。操作完成後清理暫存工具；已貼在對話內的 session 無法靠刪除暫存撤回，建議完成後由使用者登出或撤銷。
