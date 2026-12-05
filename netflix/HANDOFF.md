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

| T302 | 撰寫 SPEC／README | w3K:p6 / nf-spec | netflix/SPEC.md、netflix/README.md | review（21b4ef6，三輪審查通過） |
| T303 | 獨立審查 SPEC | w3K:p7 / nf-spec-review | 只讀 | review（三輪完成，剩餘低風險項寫入 SPEC §12） |
| T315 | 實作 .user.js 與自動化測試 | w3K:p8 / nf-impl | netflix/netflix-enhancer.user.js、tests/netflix-native/**、package.json（僅新增兩個 test scripts）、README.md（必要時） | review（389ac15、6685db4；core 11/11、browser 36/36×3） |
| T316 | 程式獨立審查 | w3K:p9 / nf-code-review | 只讀 | review（兩輪，無中高剩餘；R1 playwright 未列 devDependency 不處理） |
| T317 | 使用者登入實測 SPEC §10.3 | 使用者 | — | 延後：使用者目前沒有訂閱帳號，決定先合併，之後再測（已在腳本註解、README、SPEC 註明尚未實測） |
| T318 | 移除舊程式 | 調度者 | src/netflix-enhancer.tsx、dist/src/netflix-enhancer.js、specs/2025-09-05-netflix-enhancer-spec.md | review（8adcf0e；A23 a/b/c 通過） |

後續：SPEC 撰寫 → SPEC 獨立審查 → 使用者確認 → 實作與自動測試 → 獨立審查 → 實站驗收 → 移除舊程式。

## 授權與界線

- 已授權：本任務 worker panes 與新 Pi、Pi 目錄信任提示、讀碼、公開網站唯讀觀察、在 netflix/ 寫研究與規格。
- 未授權：使用者確認前實作正式 .user.js 或移除舊程式；修改其他站點與其他分支；登入或輸入憑證；merge/push/rebase/amend。

## 使用者決定（2026-12-05）

使用者回覆：「速度範圍 0.5 ~ 5x 舊設定可以不繼承 Netflix 沒廣告. 其餘按照建議」。

| # | 決定 |
| --- | --- |
| Q1 | 自動下一集維持倒數一出現就點（會跳過片尾）；每集只點一次，修正連跳兩集 |
| Q2 | 跳過前情提要（player-skip-recap）與預告（player-skip-preplay）納入，與「跳過簡介」共用開關 |
| Q3 | 速度範圍 0.5x～5x（使用者改定）；段位已確認：0.5 → 0.75 → 1 → 1.25 → 1.5 → 1.75 → 2 → 2.5 → 3 → 4 → 5 → 回到 0.5 |
| Q4 | 選單單一「播放速度」項目，點一下循環到下一段，吐司提示 |
| Q5 | 同一集手動改速後不覆寫；換集後恢復預設 |
| Q6 | 不新增快捷鍵 |
| Q7 | 不繼承舊設定（使用者改定）；新版用新的 GM key，不做遷移 |
| Q8 | 自動化測試模擬 Netflix DOM＋使用者以登入帳號照清單實測 |
| Q9 | 新規格完成後刪除 specs/2025-09-05-netflix-enhancer-spec.md |
| Q10 | 關閉播放速度控制時恢復 1x |
| Q11 | 每次自動動作跳約 2 秒吐司 |
| Q12 | 多分頁設定同步（GM_addValueChangeListener） |
| Q13 | @name 維持「Netflix 增強器」、@match https://www.netflix.com/*、@noframes、版本 2.0.0、檔案 netflix/netflix-enhancer.user.js |
| Q14 | 使用者的 Netflix 沒有廣告：不處理廣告／含廣告方案情境（從範圍刪除） |
| Q15 | 優先用 Netflix 播放器 API 調速（需 unsafeWindow），失敗才直接改 video.playbackRate |

注意：Cadmium setPlaybackRate 預設 clamp 2x（T291），5x 需由 SPEC 設計 >2x 的套用方式並列為實測重點；瀏覽器高倍速可能靜音，需實測。

## 待決事項

- 2026-12-05 使用者已「確認」SPEC 第 3 版（21b4ef6）。實作 T315 → 程式審查 T316 → 使用者實測 T317 → 移除舊程式 T318。

## 合併準備

- 使用者 2026-12-05 指示「直接合併，但說明註解尚未測試，等之後有訂閱帳號再測試」。
- 合併前檢查：`git merge-tree main feat/netflix-native` 只有 package.json 衝突（main 已新增 test:bilibili 兩個 scripts，本分支新增 test:netflix 兩個），解法為兩邊 scripts 都保留。
- 合併與清理依 multi-agent-orchestrator-for-pi-finalize，需使用者明確呼叫。

## Lessons

- tsk CLI 的 `status` 不接受 `-p`；需在原 repo 目錄執行。tsk TUI 也要在原 repo 目錄啟動，否則會把 worktree 當成另一個 project。
- Thread 名稱只能用英數、連字號與點（本任務用 `netflix-native`）。
