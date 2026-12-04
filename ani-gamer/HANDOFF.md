# HANDOFF：動畫瘋播放器增強工具原生 JS 化（T263）

## 調度紀錄

| 項目 | 值 |
| --- | --- |
| ORCHESTRATION_ID | `ani-gamer-20261204-t263` |
| 主任務 | T263（thread `ani-gamer-native`，project `/home/ansible/repo/github/vanisoul/tampermonkey-typescript`） |
| 調度者 | `w3G:p1`「調度者:動畫瘋播放器原生 JS 評估」，agent `orch-ani-gamer` |
| 看板 pane | `w3G:p2`「看板:動畫瘋播放器 tsk」 |
| Worker tab | `w3G:t2`「動畫瘋 Workers」 |
| Worktree | `/home/ansible/.herdr/worktrees/tampermonkey-typescript/feat-ani-gamer-native` |
| Branch / base | `feat/ani-gamer-native` / `4653af49eea3ae26c8c6f17394f3f175fb606ff7`（從 main） |
| 模型 | `ltc-direct/gpt-6.1-sol`、thinking `medium`（使用者指定，Workers 相同） |

## 子任務與 Workers

| 任務 | 內容 | Pane / agent | 寫入範圍 | 狀態 |
| --- | --- | --- | --- | --- |
| T265 | 動畫瘋公開頁唯讀觀察（Playwright，未登入） | `w3G:p3` `obs-ani-t265` | `ani-gamer/research/2026-12-04-public-page-observation.md`、`ani-gamer/research/assets/` | review（已驗收，未點同意、未登入） |
| T266 | 舊 TS 行為與問題獨立審查 | `w3G:p4` `rev-ani-t266` | `ani-gamer/research/2026-12-04-legacy-code-review.md` | review（已抽查 commit 引用） |

| T277 | 實作 2.0.0 單檔腳本、README、驗證 | `w3G:p7` `impl-ani-t277` | `ani-gamer/ani-gamer-player.user.js`、`README.md`、`research/verify/`、`research/2026-12-05-implementation-verification.md` | 進行中 |
| T278 | 獨立審查 2.0.0（排在 T277 之後） | 待開 | `ani-gamer/research/2026-12-05-code-review.md` | 等待 |

調度者自己的檔案：`ani-gamer/SPEC.md`、`ani-gamer/HANDOFF.md`、`ani-gamer/2026-12-04-ani-gamer-native-assessment.md`。

## 範圍與授權

- 成果只寫 `ani-gamer/`：最終交付一個主要 `.user.js` 加上 `SPEC.md`/`README.md`；author 為 Vanisoul。
- 目前處於**評估階段**：規格經使用者確認前，不寫正式 JS、不刪舊檔、不改根目錄設定或其他站的資料夾。
- 只做公開頁唯讀觀察；不登入、不替使用者同意條款或年齡確認、不繞過地區、付費或廣告限制。
- Git：由調度者做聚焦提交；不 merge、push、rebase、amend。最終整合需使用者明確要求 finalize。

## 待決事項

- 規格已經使用者確認（見評估文件 §4.1、`SPEC.md`）：刪除全螢幕鍵、自動下一集與隱藏觀看紀錄；J 鍵維持 90 秒；速度範圍 0.5–5，可設定手動調速是否存為預設；自動同意分級提示預設關閉；改名為「動畫瘋播放增強」2.0.0，使用者接受重新安裝。
- 開發完成後刪除 `src/ani-gamer-tools.tsx`、`dist/src/ani-gamer-tools.js`、`src/lib/ani-gamer-player.ts`（使用者已授權；共用的 composable/lib 不刪）。
- 未能自動驗證：正片、廣告、片尾、分級自動同意的實際效果，需使用者實測。

## Lessons

- 用 `herdr agent prompt` 交付時，新 Pi 偶爾會把訊息留在佇列（`↳`）但狀態停在 done、沒有開始執行；送一句短指示即可觸發處理。交付後要讀畫面確認確實在執行。
