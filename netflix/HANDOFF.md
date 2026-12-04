# Netflix 原生 JS 整合評估 — HANDOFF

## 調度紀錄

| 項目 | 值 |
| --- | --- |
| ROOT_TASK_ID / ORCHESTRATION_ID | root-netflix（tsk T289）/ orch-netflix-20261205 |
| 原 repo（tsk project） | /home/ansible/repo/github/vanisoul/tampermonkey-typescript |
| 共用 worktree / branch | /home/ansible/.herdr/worktrees/tampermonkey-typescript/feat-netflix-native / feat/netflix-native |
| BASE_COMMIT | 4653af49eea3ae26c8c6f17394f3f175fb606ff7（main） |
| 調度者 | agent orch-netflix-native，pane w3K:p1（tab w3K:t1，workspace w3K） |
| 看板 | pane w3K:p2（tsk TUI，cwd 為原 repo） |
| Worker tab | w3K:t2 |
| Model / thinking | ltc-direct/gpt-6.1-sol / medium（調度者與所有 Workers） |

## 任務與 Workers

| 任務 | 內容 | Pane / agent | 寫入範圍 | 狀態 |
| --- | --- | --- | --- | --- |
| T289 | 根任務 | w3K:p1 / orch-netflix-native | netflix/HANDOFF.md | started |
| T290 | 舊碼行為與問題分析 | w3K:p3 / nf-legacy | netflix/research/2026-12-05-legacy-behavior.md | review（調度者已驗證並提交） |
| T291 | 現行播放器 DOM／選擇器公開資料研究 | w3K:p4 / nf-dom | netflix/research/2026-12-05-player-dom-research.md、netflix/research/dom-evidence/** | review（調度者已驗證並提交） |

後續（使用者確認範圍後才建立）：SPEC 定稿 → 實作與自動測試 → 獨立審查 → 實站驗收 → 移除舊程式。

## 授權與界線

- 已授權：本任務 worker panes 與新 Pi、Pi 目錄信任提示、讀碼、公開網站唯讀觀察、在 netflix/ 寫研究與規格。
- 未授權：使用者確認前實作正式 .user.js 或移除舊程式；修改其他站點與其他分支；登入或輸入憑證；merge/push/rebase/amend。

## 待決事項

- 功能盤點後向使用者確認保留／修正／擴充項目、實站驗收方式（Netflix 需登入付費帳號）。

## Lessons

- tsk CLI 的 `status` 不接受 `-p`；需在原 repo 目錄執行。tsk TUI 也要在原 repo 目錄啟動，否則會把 worktree 當成另一個 project。
- Thread 名稱只能用英數、連字號與點（本任務用 `netflix-native`）。
