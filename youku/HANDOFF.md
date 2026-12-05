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
| T294 | 評估與功能盤點提案、SPEC 草案（after T292、T293） | w3N:p5（未取得 herdr 名稱，以 pane ID 指定） | youku/2026-12-05-youku-native-assessment.md、youku/SPEC.md | review（三輪修正，T295 兩輪審查通過，已提交） |
| T295 | 獨立審查評估與 SPEC 草案（after T294） | w3N:p6 / yk-review | youku/research/2026-12-05-spec-review.md | review（兩輪，已提交） |
| T322 | SPEC 2.0.0 定稿與使用者決定紀錄 | w3N:p5 | youku/SPEC.md、youku/2026-12-05-youku-native-assessment.md | review（已提交） |
| T323 | 實作 2.0.0 腳本、測試、README | w3N:p8 / yk-impl（tab w3N:t3） | youku/youku-buffer.user.js、youku/tests/**、youku/README.md | review（兩輪修正，59 測試通過，已提交） |
| T324 | 獨立審查 2.0.0 腳本與測試 | w3N:p9 / yk-codereview | youku/research/2026-12-05-code-review.md | review（兩輪通過，已提交；N2 吐司與選單無效值格式小差異未修，屬外觀） |
| T325 | 移除舊程式（2 檔） | 調度者 | src/youku-buffer-time-change.tsx、dist/src/youku-buffer-time-change.js | done 待使用者確認（使用者接受只模擬，已於 7fb80f4 移除） |

本檔只由調度者維護。

## 授權與界線

- 已授權：開本任務 worker panes 與新 Pi、處理 Pi 目錄信任提示、讀碼、公開網站唯讀觀察、在 youku/ 寫研究與規格。
- 未授權：使用者確認規格前寫正式 .user.js；改其他站、根目錄共用檔；登入、繞過驗證；merge/push/rebase/amend。
- 移除舊程式（src/youku-buffer-time-change.tsx、dist/src/youku-buffer-time-change.js）的實際範圍需先列給使用者確認。

## 待決事項

- 使用者 2026-12-05 決定：腳本標示「尚未實站測試，待訂閱後驗證」，移除舊程式並合併回 main（已授權 merge，未授權 push）。
- 後續：訂閱優酷後做實站驗收（README「實站驗收步驟」），另建任務追蹤。
- 使用者 2026-12-05 確認 D1–D17 全部照推薦（含 D7 移除範圍、D10 由使用者瀏覽器實站驗收）。

## Lessons

- tsk TUI 在 worktree 目錄啟動會把 worktree basename 當成另一個 project；需在 TUI 按 p 切回 tampermonkey-typescript。CLI 一律指向原 repo project。
- 新 split 出來的 pane 在 shell（conda 初始化）還沒就緒前執行 `agent start`，會逾時，而且 pi 指令會延後才執行，herdr 也不會綁定 agent name。應先用 `pane wait-output` 等提示字元出現，再啟動 agent。
