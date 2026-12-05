# HANDOFF：巴哈主站／論壇動畫瘋答題工具原生 JS 化（T262）

## 調度紀錄

| 項目 | 值 |
| --- | --- |
| ROOT_TASK_ID / ORCHESTRATION_ID | T262 / gamer-question-20261204-t262 |
| 調度者 | orch-gamer-question，pane w3H:p1，tab w3H:t1，workspace w3H，label「調度者:巴哈答題工具原生 JS 評估」 |
| 看板 pane | w3H:p2「看板:巴哈答題工具原生 JS 評估」 |
| Repository | /home/ansible/repo/github/vanisoul/tampermonkey-typescript（common git dir：該 repo/.git） |
| 共用 worktree / branch | /home/ansible/.herdr/worktrees/tampermonkey-typescript/feat-gamer-question-native / feat/gamer-question-native |
| BASE_COMMIT | 4653af49eea3ae26c8c6f17394f3f175fb606ff7（自 main） |
| Model / thinking | ltc-direct/gpt-6.1-sol / medium（調度者與所有 Workers） |
| tsk thread | gamer-question-native |

## 範圍與限制

- 成果只寫在 `gamer-question/`：一個主要可安裝 `.user.js`，加上 SPEC.md、README.md 等必要文件，author 為 Vanisoul。
- 目前是評估階段：規格經使用者確認前，不寫正式 JS、不刪舊檔，也不修改根目錄的 package、lock、rollup、README。
- 不自動送出答案、不 POST `animeAnsQuestion.php`、不操作帳號；有副作用的實測須先取得授權。
- 動畫瘋播放器屬於 orch-ani-gamer（w3G:p1）；Bilibili／LINE TV 屬於其他調度者，本任務不碰。
- 不 merge、push、rebase、amend；最終整合需使用者明確 finalize。

## 任務與 Workers

| T# | 工作 | Pane / agent | 寫入範圍 | 狀態 |
| --- | --- | --- | --- | --- |
| T262 | 主任務 | w3H:p1 / orch-gamer-question | gamer-question/ | started：SPEC r3 已確認；等使用者登入實測（Q10） |
| T280 | 實作原生 JS 單檔 | w3H:p7 / gq-impl（tab w3H:t3） | gamer-question.user.js、README.md、research/verification/impl-* | review：修正 3 回合 |
| T281 | 審查與獨立實測 | w3H:p8 / gq-verify（tab w3H:t3） | research/verification/review-* | review：3 輪通過，157/157（含未登入實站） |
| T326 | 查閱建議答案實作（2.1.0） | w3H:p9 / gq-hint（tab Workers:巴哈答題建議答案） | user.js、README、research/verification/hint-* | review |
| T327 | 查閱建議答案審查 | w3H:pA / gq-hint-review | research/verification/review-hint-* | review：無高風險，M1 已修 |
| T282 | 移除舊 TS 專用檔（Q9） | 調度者 | 舊 src/dist/docs 專用檔 | review：已刪除 7 檔（0508cb6） |
| T267 | 舊碼行為與依賴分析 | w3H:p3 / gq-legacy（tab w3H:t2） | research/2026-12-04-legacy-behavior-analysis.md | review：已核對，commit 5b5720c |
| T268 | 主站／論壇唯讀探查 | w3H:p4 / gq-probe（tab w3H:t2） | research/2026-12-04-live-site-probe.md、research/evidence/2026-12-04-probe/ | review：已核對，commit 5b5720c |
| T269 | SPEC 草稿獨立審查 | w3H:p5 / gq-review（tab w3H:t2） | 只讀 | review：3 輪審查，意見已併入 SPEC r2 |

注意：T267 研究檔引用的 `gamer-api.ts` 行號（24-27、29-35）有誤，正確為 30-33、36-42；SPEC 已改用正確行號。

## 待決事項

- 使用者決議（2026-12-04）：除 Q5（答題後倒數 5 秒自動關閉）、Q9（移除舊檔）、Q12（以吐司訊息顯示）、Q15（不處理更新來源）外，其餘照建議。
- 待使用者在登入的瀏覽器實測（Q10）：成功／已答過／答錯格式、B/C 頁 `.TOP-btn` 外觀。
- 一旦有實測需要登入或送出答案，須先請使用者授權。

## Lessons

- 新 Pi Worker 的第一則 prompt 可能停在佇列（畫面顯示 `↳`，狀態為 done）卻沒有開始執行；派工後要讀畫面確認已進入 Working，必要時補送一則簡短訊息推動。
- 驗收用的 GM stub 不經過頁面網路，`page.route` 攔不到；要斷言「不送答」，必須以 stub 的呼叫紀錄判斷。
- 有副作用的 POST（例如送答）不可因 timeout 或關閉 UI 而 abort 後當作失敗；應呈現「結果不明」並禁止重試。
- 不要在原地用不同參數重跑別人的驗收腳本：它會覆寫結果檔。需要重跑時，先複製到 /tmp，或改用相同的完整參數。
- 有 Worker 正在寫入時，調度者提交一律明確列出檔案路徑（`git add <path>`），不要用 `git commit -a`，以免把進行中的變更帶進去（2026-12-05 誤提交，已用 98db4a9 撤回）。
- 實站驗收會被 home.gamer.com.tw 限流（HTTP 429）；短時間內不要重複跑會抓文章的實站測試。
