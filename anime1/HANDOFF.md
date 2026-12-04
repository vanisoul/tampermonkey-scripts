# HANDOFF：Anime1 原生 JS 整合評估（T285）

## 調度紀錄

| 項目 | 值 |
| --- | --- |
| ORCHESTRATION_ID | `orch-anime1-20261205`（ROOT_TASK_ID `root-anime1`） |
| 主任務 | T285（thread `anime1-native`，project `/home/ansible/repo/github/vanisoul/tampermonkey-typescript`） |
| 調度者 | `w3P:p1`「調度者:Anime1 原生 JS 整合評估」，agent `orch-anime1-native` |
| 看板 pane | `w3P:p2`「看板:Anime1 tsk」 |
| Worker tab | `w3P:t2`「Anime1 Workers」 |
| Worktree | `/home/ansible/.herdr/worktrees/tampermonkey-typescript/feat-anime1-native` |
| Branch / base | `feat/anime1-native` / `4653af49eea3ae26c8c6f17394f3f175fb606ff7`（從 main） |
| 模型 | `ltc-direct/gpt-6.1-sol`、thinking `medium`（使用者指定，Workers 相同） |

## 子任務與 Workers

| 任務 | 內容 | Pane / agent | 寫入範圍 | 狀態 |
| --- | --- | --- | --- | --- |
| T286 | 舊碼行為分析與實站唯讀探查 | `w3P:p3` `anime1-research-t286` | `anime1/research/` | 進行中 |

調度者自己的檔案：`anime1/HANDOFF.md`、之後的評估稿與 `anime1/SPEC.md`。

## 範圍與授權

- 只處理 Anime1；舊程式 `src/anime-video.ts`、`dist/src/anime-video.js`。
- 成果放 `anime1/`：一個主要 `.user.js` 加規格／使用文件；`@author Vanisoul`；原生 JS，無 React/MUI/打包。
- 評估階段：功能盤點經使用者確認前不寫正式 JS、不刪舊檔。
- 移除舊程式的實際範圍須先列給使用者確認。
- Git：調度者聚焦提交；未經允許不 merge、rebase、push、amend。

## 待決事項

- 功能盤點與改寫建議待使用者確認。

## Lessons

- （待補）
