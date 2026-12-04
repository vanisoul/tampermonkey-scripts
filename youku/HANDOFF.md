# 優酷原生 JS 整合評估 — HANDOFF

## 調度紀錄

| 項目 | 值 |
| --- | --- |
| ROOT_TASK_ID / ORCHESTRATION_ID | root-youku / orch-youku-20261205 |
| 原 repo（tsk project） | /home/ansible/repo/github/vanisoul/tampermonkey-typescript |
| 共用 worktree / branch | /home/ansible/.herdr/worktrees/tampermonkey-typescript/feat-youku-native / feat/youku-native |
| BASE_COMMIT | 4653af49eea3ae26c8c6f17394f3f175fb606ff7（main） |
| 調度者 | agent orch-youku-native，pane w3N:p1（tab w3N:t1，workspace w3N） |
| 看板 | pane w3N:p2（tsk TUI，已切到原 repo project） |
| Worker tab | w3N:t2「優酷 workers」 |
| Model / thinking | ltc-direct/gpt-6.1-sol / medium（調度者與所有 Workers） |

## 任務與 Workers

| 任務 | 內容 | Pane / agent | 寫入範圍 | 狀態 |
| --- | --- | --- | --- | --- |
| T292 | 舊碼行為與問題分析 | w3N:p3 / yk-legacy | youku/research/2026-12-05-legacy-behavior.md | review（調度者已驗證並提交） |
| T293 | 實站唯讀探查播放器緩衝設定 | w3N:p4 / yk-probe | youku/research/2026-12-05-site-probe.md、youku/research/site-probe/** | review（調度者已驗證並提交；實站被滑塊驗證擋，僅靜態分析） |
| T294 | 評估與功能盤點提案、SPEC 草案（after T292、T293） | 未建立 | youku/2026-12-05-youku-native-assessment.md、youku/SPEC.md | open |
| T295 | 獨立審查評估與 SPEC 草案（after T294） | 未建立 | 只讀 | open |

本檔只由調度者維護。

## 授權與界線

- 已授權：開本任務 worker panes 與新 Pi、處理 Pi 目錄信任提示、讀碼、公開網站唯讀觀察、在 youku/ 寫研究與規格。
- 未授權：使用者確認規格前寫正式 .user.js；改其他站、根目錄共用檔；登入、繞過驗證；merge/push/rebase/amend。
- 移除舊程式（src/youku-buffer-time-change.tsx、dist/src/youku-buffer-time-change.js）的實際範圍需先列給使用者確認。

## 待決事項

（待 T294 彙整後填入）

## Lessons

- tsk TUI 在 worktree 目錄啟動會把 worktree basename 當成另一個 project；需在 TUI 按 p 切回 tampermonkey-typescript。CLI 一律指向原 repo project。
