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
| T262 | 主任務 | w3H:p1 / orch-gamer-question | gamer-question/ | started |
| T267 | 舊碼行為與依賴分析 | w3H:p3 / gq-legacy（tab w3H:t2） | gamer-question/research/2026-12-04-legacy-behavior-analysis.md | started |
| T268 | 主站／論壇唯讀探查 | w3H:p4 / gq-probe（tab w3H:t2） | gamer-question/research/2026-12-04-live-site-probe.md、research/evidence/2026-12-04-probe/ | started |
| T269 | 規格草稿獨立審查 | 尚未建立 | 只讀 | 等待 T267、T268 完成 |

## 待決事項

- 規格待使用者確認：功能清單、預設值、掛載位置、UI 形式、選單設定。
- 一旦有實測需要登入或送出答案，須先請使用者授權。

## Lessons

- 新 Pi Worker 的第一則 prompt 可能停在佇列（畫面顯示 `↳`，狀態為 done）卻沒有開始執行；派工後要讀畫面確認已進入 Working，必要時補送一則簡短訊息推動。
