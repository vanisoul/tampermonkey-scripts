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

| T277 | 實作 2.0.0 單檔腳本、README、驗證 | `w3G:p7` `impl-ani-t277` | `ani-gamer/ani-gamer-player.user.js`、`README.md`、`research/verify/`、`research/2026-12-05-implementation-verification.md` | review（共 3 回合：初版、修正回合 1、R1；A2 105/105、A3 20/20，調度者已重跑） |
| T278 | 獨立審查 2.0.0 | `w3G:p8` `rev-ani-t278` | `ani-gamer/research/2026-12-05-code-review.md` | review（2 輪審查：第 1 輪 H1/H2 等已修；第 2 輪通過，R1 已修，R2/R3 捨棄） |

調度者自己的檔案：`ani-gamer/SPEC.md`、`ani-gamer/HANDOFF.md`、`ani-gamer/2026-12-04-ani-gamer-native-assessment.md`。

## 範圍與授權

- 成果只寫 `ani-gamer/`：最終交付一個主要 `.user.js` 加上 `SPEC.md`/`README.md`；author 為 Vanisoul。
- 目前處於**評估階段**：規格經使用者確認前，不寫正式 JS、不刪舊檔、不改根目錄設定或其他站的資料夾。
- 只做公開頁唯讀觀察；不登入、不替使用者同意條款或年齡確認、不繞過地區、付費或廣告限制。
- Git：由調度者做聚焦提交；不 merge、push、rebase、amend。最終整合需使用者明確要求 finalize。

## 目前狀態（2026-12-05）

- 已提交：`5a66d71` 正式腳本與 README、`1903c62` 驗證腳本與審查紀錄、`764afad` 刪除舊檔（`src/ani-gamer-tools.tsx`、`dist/src/ani-gamer-tools.js`、`src/lib/ani-gamer-player.ts`）。
- 等待使用者在已登入的瀏覽器跑 README 的 A4 檢查清單（15 項）；有問題的項目建成新任務。
- 未 merge 或 push；最終整合需使用者明確要求 finalize。

## Lessons

- 用 `herdr agent prompt` 交付時，新 Pi 偶爾會把訊息留在佇列（`↳`）但狀態停在 done、沒有開始執行；送一句短指示即可觸發處理。交付後要讀畫面確認確實在執行。
- 模擬站方行為的 fixture 必須照站方原始碼的事件順序（class 加上的時機、速度還原），只模擬靜態 DOM 會漏掉主流程的 bug；審查時要讀站方 JS 核對。
