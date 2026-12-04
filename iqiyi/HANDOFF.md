# HANDOFF：愛奇藝影片快轉工具原生 JS 化（T284）

## 調度紀錄

| 項目 | 值 |
| --- | --- |
| ORCHESTRATION_ID | `orch-iqiyi-20261205`（ROOT_TASK_ID `root-iqiyi`） |
| 主任務 | T284（thread `iqiyi-native`，project `/home/ansible/repo/github/vanisoul/tampermonkey-typescript`） |
| 調度者 | `w3M:p1`「調度者:愛奇藝原生 JS 整合評估」，agent `orch-iqiyi-native` |
| 看板 pane | `w3M:p2`「看板:愛奇藝 tsk」 |
| Worker tab | `w3M:t2`「愛奇藝 Workers」 |
| Worktree | `/home/ansible/.herdr/worktrees/tampermonkey-typescript/feat-iqiyi-native` |
| Branch / base | `feat/iqiyi-native` / `4653af49eea3ae26c8c6f17394f3f175fb606ff7`（從 main） |
| 模型 | `ltc-direct/gpt-6.1-sol`、thinking `medium`（使用者指定，Workers 相同） |

## 子任務與 Workers

| 任務 | 內容 | Pane / agent | 寫入範圍 | 狀態 |
| --- | --- | --- | --- | --- |
| T288 | www.iq.com 播放頁唯讀探查 | `w3M:p3` `probe-iqiyi-t288` | `iqiyi/research/2026-12-05-site-probe.md`、`iqiyi/research/site-probe/` | review（已驗收，commit 3e089fe） |

調度者自己的檔案：`iqiyi/2026-12-05-iqiyi-native-assessment.md`、`iqiyi/HANDOFF.md`、之後的 `iqiyi/SPEC.md`。

## 範圍與授權

- 只處理愛奇藝；成果只寫 `iqiyi/`，最後刪除舊檔（範圍待確認）。
- 評估階段：使用者確認前不寫正式 JS、不刪舊檔。
- Git：調度者聚焦提交；不 merge、push、rebase、amend。

## 待決事項

- 評估文件 §4 六項確認。

## Lessons

- `herdr tab create` 後 shell 需數秒初始化，立即 `agent start` 會回 `agent_pane_busy`，稍候重試即可。
- 主機記憶體吃緊（swap 滿）時，headless 長時間播放會 renderer crash；限制重跑次數，必要時擋圖片／字型（LITE 模式）。
