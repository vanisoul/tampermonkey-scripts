# Greasy Fork 發佈與同步

此文件為發佈對照與操作說明，**不是已完成線上更新的紀錄**。

## 公開清單核對（2026-12-05）

資料來源：[Vanisoul 公開腳本列表](https://greasyfork.org/zh-TW/users/429936-vanisoul)。目前列出 9 支；不代表帳號沒有其他私人、未列出或已刪除腳本。

| 現有專案 ID | 原名稱 | 建議處理 | 對應本機檔案 |
| --- | --- | --- | --- |
| [394445](https://greasyfork.org/zh-TW/scripts/394445) | bilibili Video Skip | 保留原專案，更新成「Bilibili 播放增強」 | `bilibili/bilibili-enhancer.user.js` |
| [472475](https://greasyfork.org/zh-TW/scripts/472475) | bilibili BufferTime Change | 聚合版上線後先發佈導流版，保留舊頁導向 394445 | — |
| [472477](https://greasyfork.org/zh-TW/scripts/472477) | bilibili Video CDN | 聚合版上線後先發佈導流版，保留舊頁導向 394445 | — |
| [472929](https://greasyfork.org/zh-TW/scripts/472929) | bilibili Setting Video Quality | 聚合版上線後先發佈導流版，保留舊頁導向 394445 | — |
| [476482](https://greasyfork.org/zh-TW/scripts/476482) | ani gamer video | 保留原專案，更新成「動畫瘋播放增強」 | `ani-gamer/ani-gamer-player.user.js` |
| [483632](https://greasyfork.org/zh-TW/scripts/483632) | iqiyi video tools | 保留原專案，更新成「愛奇藝快轉」 | `iqiyi/iqiyi-skip.user.js` |
| [483700](https://greasyfork.org/zh-TW/scripts/483700) | ani-gamer-question | 保留原專案，更新成「巴哈動畫瘋答題」 | `gamer-question/gamer-question.user.js` |
| [483633](https://greasyfork.org/zh-TW/scripts/483633) | rotate-screen | 刪除／退役 | — |
| [483634](https://greasyfork.org/zh-TW/scripts/483634) | auto-qidian-login | 刪除／退役 | — |

選擇 394445 作為 Bilibili 聚合版承接頁的原因：建立最早（2019-12-30），公開累計安裝 718 次，高於另外三支（29／546／100）。公開版號是 3.1.0，因此聚合新版改用 **4.0.0**，避免用較低的 1.x 版號發佈。

其他現有專案的公開版號：476482 為 1.1.3、483632 為 1.0.1、483700 為 1.3.0。各新版都高於原版。

Netflix、YouTube、LINE TV、ANIHK、Anime1、Bilibili 漫畫、優酷沒有出現在上述公開清單；Dexscreener 與私人 Swagger 也未列出。發佈前先檢查登入後的全部腳本，找不到對應頁才新建，避免重複。

## 首次遷移順序

1. 先在本機完成測試，確認 `@version` 高於準備承接的原專案公開版號。
2. 合併並推送至 GitHub 的發佈分支；本次本機修改不會自動出現在 GitHub。
3. 登入 Greasy Fork，**進入既有專案新增版本**，不要把聚合版另建成第五個 Bilibili 專案。保留頁面 ID 可以承接原頁面與評價，但不等於使用者端一定會原地升級。
4. 描述與更新紀錄註明：名稱及 namespace 已變更，舊設定不會自動遷移；請備份、停用舊腳本、重新安裝並重新設定。Bilibili 聚合版四項功能預設全關，CDN 候選預設未勾。
5. 確認承接頁可安裝後，依 [Bilibili 導流版操作說明](bilibili/migration/README.md) 將三個過渡版發佈到各自舊專案，並貼上公告。先不刪除，讓舊安裝能更新成不再掛勾播放器的導流版；日後是否刪除再由使用者決定。
6. 刪除已退役的旋轉與起點專案。Greasy Fork 上刪除腳本**不會卸載**使用者已安裝的副本。

## 日常最快同步：GitHub 原始檔＋Webhook

每支保留的 Greasy Fork 專案，設定「程式碼同步」來源為其 GitHub Raw 檔案。以 `main` 為發佈分支時，例如：

```
https://raw.githubusercontent.com/vanisoul/tampermonkey-scripts/main/bilibili/bilibili-enhancer.user.js
https://raw.githubusercontent.com/vanisoul/tampermonkey-scripts/main/ani-gamer/ani-gamer-player.user.js
https://raw.githubusercontent.com/vanisoul/tampermonkey-scripts/main/iqiyi/iqiyi-skip.user.js
https://raw.githubusercontent.com/vanisoul/tampermonkey-scripts/main/gamer-question/gamer-question.user.js
```

正式 repo 為 `git@github.com:vanisoul/tampermonkey-scripts.git`，主要／發佈分支固定為 `main`。GitHub 預設分支與本機 `origin/HEAD` 都已核對為 `main`。必須先確認 `main` 的新路徑已推送並公開可讀，再設定同步，不使用舊 repo 或 `master`。

## 代操作的登入前提

目前 GitHub CLI 已登入 vanisoul，可操作此儲存庫；Greasy Fork 尚未取得可用登入瀏覽器。現有 Playwright MCP 以 `--headless --isolated` 啟動，而且所需 Chromium 版本未安裝，不能繼承使用者瀏覽器的登入。必須先接上可供使用者登入、且能持續由工具操作的瀏覽器，才可代填同步來源、更新導流版與取得帳號專屬 webhook 資訊。不要求使用者傳送密碼、Cookie 或驗證碼，不以擷取其他瀏覽器的登入檔案繞過此步驟。

接著登入 [Greasy Fork Webhook 說明](https://greasyfork.org/zh-TW/users/webhook-info)，依帳號頁提供的資訊設定 GitHub webhook（push 或 release）。Webhook 位址或驗證資料不要寫進公開儲存庫。之後流程為：

```
修改各站 .user.js → 升版 → 測試 → 提交 → 合併／推送發佈分支
→ GitHub webhook → Greasy Fork 檢查已設定同步的檔案 → 核對新版本已發佈
```

官方支援 webhook 觸發更新檢查；實際 payload、secret 與同步設定欄位需要登入後確認，不能在未登入時宣稱設定完成。

## API 與權限界線

[Greasy Fork API 文件](https://greasyfork.org/zh-TW/help/api)指出 JSON API 是唯讀，沒有一般用途的寫入 API。可用 `POST .../scripts/SCRIPTID/versions/prefill` 預填更新表單，但需要登入 session，仍由使用者檢視並送出；不要把 Cookie 貼進對話或寫入 repo。

本次只查公開頁面並整理對照，沒有在線上新增、更新或刪除腳本，也沒有設定 webhook。

## Metadata 與相容性

依 [Greasy Fork metadata 文件](https://greasyfork.org/zh-TW/help/meta-keys)：

- 使用者腳本管理器以 `@name`＋`@namespace` 識別腳本；修改 namespace 會出現警告。名稱統一是使用者明確選擇，不假設 GM Storage 能自動跨身分搬移。
- Greasy Fork 會移除作者提供的 `@updateURL`／`@downloadURL` 等欄位，讓從站上安裝的腳本由 Greasy Fork 更新。**GitHub → Greasy Fork 的程式碼同步，和 Greasy Fork → 使用者瀏覽器的更新，是兩件事。**
- 贊助功能只有使用者點選選單才開啟指定網址，不在頁面載入時送出付款網站請求。若未來要把贊助連結顯示於 Greasy Fork 回饋頁，可另外評估 `@contributionURL`。
