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
| T286 | 舊碼行為分析與實站唯讀探查 | `w3P:p3` `anime1-research-t286` | `anime1/research/` | review（已提交 4caae0f） |
| T319 | 1.0.0 實作與測試（含 R1–R9、N1 修正） | `w3P:p5` `anime1-impl-t319` | `anime1/anime1-player.user.js`、`anime1/README.md`、`anime1/tests/` | review（a560a52、54b59d9、72cc9bf；32/32 pass） |
| T320 | 獨立審查兩輪 | `w3P:p6` `anime1-review-t320` | `anime1/research/2026-12-05-code-review.md` | review（第 2 輪無必修） |
| T321 | 移除舊程式 | 調度者 | `src/anime-video.ts`、`dist/src/anime-video.js` | review（740a5f1） |

調度者自己的檔案：`anime1/HANDOFF.md`、之後的評估稿與 `anime1/SPEC.md`。

## 範圍與授權

- 只處理 Anime1；舊程式 `src/anime-video.ts`、`dist/src/anime-video.js`。
- 成果放 `anime1/`：一個主要 `.user.js` 加規格／使用文件；`@author Vanisoul`；原生 JS，無 React/MUI/打包。
- 功能盤點已經使用者確認（2026-12-05），決定記於 `SPEC.md` 第 1 節。
- 移除舊程式的實際範圍須先列給使用者確認。
- Git：調度者聚焦提交；未經允許不 merge、rebase、push、amend。

## 待決事項

- 已確認：分類頁跳下一集連結（a）；新增吐司、倒數、快退、預設速度，不做自動全螢幕；新名稱新 key、不遷移、不提醒；根目錄 README 不改。
- 數值設定採小型設定視窗（調度者選定，使用者未反對前照此實作）。
- Anime1.me 已停站（2026-12-05 起 522）；已在腳本與 README 註明「尚未實站驗證，如未來復站再行確認」。實站驗收待復站（README「待實站驗證」清單、`research/evidence/probe.cjs`）。
- 全部成果在 `feat/anime1-native`，未 merge／push。

## Lessons

- 新 Pi 收到 prompt 後畫面可能持續顯示 `↳` 佇列行，但實際已開始執行；以 Worker 回報與活動判斷，不重送。
