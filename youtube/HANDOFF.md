# YouTube 原生 JS 整合評估 — HANDOFF

## 調度紀錄

| 項目 | 值 |
| --- | --- |
| ROOT_TASK_ID / ORCHESTRATION_ID | T270 / youtube-native-20261204-t270 |
| 原 repo（tsk project） | /home/ansible/repo/github/vanisoul/tampermonkey-typescript |
| 共用 worktree / branch | /home/ansible/.herdr/worktrees/tampermonkey-typescript/feat-youtube-native / feat/youtube-native |
| BASE_COMMIT | 4653af49eea3ae26c8c6f17394f3f175fb606ff7（main） |
| 調度者 | agent orch-youtube-native，pane w3J:p1（tab w3J:t1，workspace w3J） |
| 看板 | pane w3J:p2（tsk TUI，已切到原 repo project） |
| Model / thinking | ltc-direct/gpt-6.1-sol / medium（調度者與所有 Workers） |

## 任務與 Workers

| 任務 | 內容 | Pane / agent | 寫入範圍 | 狀態 |
| --- | --- | --- | --- | --- |
| T271 | 舊碼行為與發布狀態逐行分析 | w3J:p3 / yt-legacy | youtube/research/2026-12-04-legacy-behavior.md | review（調度者已驗證並提交） |
| T272 | 公開頁唯讀觀察與原生快捷鍵研究 | w3J:p4 / yt-probe | youtube/research/2026-12-04-site-probe.md、youtube/research/site-probe/** | review（調度者已驗證並提交） |
| T273 | 評估報告與 SPEC 草案（after T271、T272） | 未建立 | youtube/2026-12-04-youtube-native-assessment.md、youtube/SPEC.md、youtube/README.md | open |
| T274 | 獨立審查評估與 SPEC 草案（after T273） | 未建立 | 只讀 | open |

本檔（youtube/HANDOFF.md）只由調度者維護。

## 授權與界線

- 已授權：開本任務 worker panes 與新 Pi、處理 Pi 目錄信任提示、讀碼、公開網站唯讀觀察、在 youtube/ 寫評估與規格。
- 未授權：使用者確認規格前寫正式 youtube/youtube-enhancer.user.js；改舊 src/dist/docs/specs、根目錄共用檔與其他站；登入、繞過 CAPTCHA、帳號副作用；merge/push/rebase/amend/清理 worktree。
- 「可以」只代表同意開始 YouTube 評估，不代表所有優化行為都已核准。

## 待決事項

（待 T273 彙整後填入）

## Lessons

- tsk TUI 在 worktree 目錄啟動時，會把 worktree basename 當成另一個 project；需手動切回原 repo project。CLI 一律加 `-p <原 repo 絕對路徑>`。
- `--after` 要等上游變成 done 才會解除，而 done 只能由使用者設定；下游任務若要在上游 review 後開始，需用 `start --no-dispatch --force`，並在任務紀錄說明原因。
