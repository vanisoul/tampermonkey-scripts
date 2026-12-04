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
| T304 | www.iqiyi.com 播放頁唯讀探查 | `w3M:p5` `probe-iqiyi-t304` | `iqiyi/research/2026-12-05-iqiyi-com-probe.md`、`iqiyi/research/iqiyi-com-probe/` | review（已驗收，commit bec8a00；結論不加入 match） |
| T308 | 實作 2.0.0 單檔腳本、README、測試、實站驗證 | `w3M:p6` `impl-iqiyi-t308` | `iqiyi/iqiyi-skip.user.js`、`iqiyi/README.md`、`iqiyi/tests/**` | review（c53ba66、c2f89fc；修正輪 bb6b8ea、9ca0bfe） |
| T310 | 獨立程式審查（2 輪） | `w3M:p7` `rev-iqiyi-t310` | `iqiyi/research/2026-12-05-code-review.md` | review（8cb4d20、32b075f；必修 0） |

調度者自己的檔案：`iqiyi/2026-12-05-iqiyi-native-assessment.md`、`iqiyi/HANDOFF.md`、之後的 `iqiyi/SPEC.md`。

## 範圍與授權

- 只處理愛奇藝；成果只寫 `iqiyi/`，最後刪除舊檔（範圍待確認）。
- 實作、審查完成，等待使用者實機確認。
- Git：調度者聚焦提交；不 merge、push、rebase、amend。

## 待決事項

- 使用者決定已記錄於評估稿 §4.1；SPEC 定稿 c416c6f（只支援 www.iq.com）。
- 舊檔已刪除（d5fa635）。
- 待使用者 Tampermonkey 實機確認：安裝與停用舊版、J 快轉、設定視窗、全螢幕吐司（S5）、正片暫停中按 J 不被誤判為廣告（S6）。
- 未經使用者允許不 merge／push。

## Lessons

- `herdr tab create` 後 shell 需數秒初始化，立即 `agent start` 會回 `agent_pane_busy`，稍候重試即可。
- 主機記憶體吃緊（swap 滿）時，headless 長時間播放會 renderer crash；限制重跑次數，必要時擋圖片／字型（LITE 模式）。
- `git add iqiyi` 會把 Worker 進行中的未追蹤檔一起提交；調度者提交時只加自己擁有的檔案路徑。
- 窄 pane 啟動 Pi 會出現啟動畫面（Press any key），`agent start` 回 exit 1，等數秒消失即可。
