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
| T273 | 評估報告與 SPEC 草案（after T271、T272；上游 review 中，以 --force 開始） | w3J:p5 / yt-spec | youtube/2026-12-04-youtube-native-assessment.md、youtube/SPEC.md、youtube/README.md | review（經 T274 三輪審查後提交） |
| T274 | 獨立審查評估與 SPEC 草案（after T273；以 --force 開始） | w3J:p6 / yt-review | 只讀；報告由調度者存為 youtube/research/2026-12-04-spec-review-round{1,2,3}.md | review（3 輪：P1×1、P2×8、P3×16 全數處理，無剩餘 P1/P2） |
| T299 | 實作單檔 youtube-enhancer.user.js 與 youtube/tests | w3J:p8 / yt-impl | youtube/youtube-enhancer.user.js、youtube/tests/**、README 安裝/測試段 | review（5e4a62a、71abfea；89/89） |
| T300 | 實站驗收（Playwright 注入，after T299） | w3J:p9 / yt-live | youtube/research/live-test/**、youtube/research/2026-12-04-live-test.md | review（30 pass／0 fail，ab62201） |
| T301 | 獨立程式審查（after T299） | w3J:pA / yt-codereview | 只讀；紀錄 youtube/research/2026-12-05-code-review-round{1,2}.md | review（2 輪，無剩餘 P1/P2；e93a283 補 SPEC） |

本檔（youtube/HANDOFF.md）只由調度者維護。

## 授權與界線

- 已授權：開本任務 worker panes 與新 Pi、處理 Pi 目錄信任提示、讀碼、公開網站唯讀觀察、在 youtube/ 寫評估與規格。
- 未授權：使用者確認規格前寫正式 youtube/youtube-enhancer.user.js；改舊 src/dist/docs/specs、根目錄共用檔與其他站；登入、繞過 CAPTCHA、帳號副作用；merge/push/rebase/amend/清理 worktree。
- 「可以」只代表同意開始 YouTube 評估，不代表所有優化行為都已核准。
- T272 第 1 輪探查時，曾在未登入狀態下意外改動前置廣告 video 的時間（研究 §1 已記錄）；之後各輪遇到 `.ad-showing` 都不操作。

## 使用者決定（2026-12-05 台灣時間）

- Q16 改 B（每次快轉顯示吐司「+N 秒」）；其餘全照建議。SPEC 已定案 c505c8d，授權實作。
- T273 自訂的吐司文案、選單名稱與 GM key（youtubeEnhancer.triggerKey／skipSeconds）屬細節，交付時向使用者列出供調整。

## 收尾

- 使用者手測通過；首次合併 main e68b39a。之後移除舊 src/youtube-video-skip.tsx 與 dist/src/youtube-video-skip.js，再次合併，並關閉本次 worktree 與 Worker panes。

## 限制

- 待使用者手測：真正 Tampermonkey 中 +90 後續播、直播 unsafeWindow 判斷、選單名稱更新、登入後留言框、Firefox（README「待手測」）。
- 捨棄的審查意見：P3-3 吐司 aria-live 朗讀（影響低）、P3-7 迷你播放器假頁面測試（需實站；T300 以 i 鍵開啟迷你播放器實測 +90 正常）。

- 研究使用 headless Chromium，沒有實際以 Tampermonkey 安裝驗證，也沒有在 Firefox 驗收；未登入，所以未觀察留言 contenteditable。

## Lessons

- 實站探查腳本必須先檢查 `.ad-showing`，有廣告就不操作 video，避免改動廣告播放或讓測量結果失效。
- 新 split 的 pane，zsh 可能還沒畫出提示字元，此時 `agent start` 會回 `agent_pane_busy`；等幾秒、確認前景程序是 shell 後再重試。

- tsk TUI 在 worktree 目錄啟動時，會把 worktree basename 當成另一個 project；需手動切回原 repo project。CLI 一律加 `-p <原 repo 絕對路徑>`。
- `--after` 要等上游變成 done 才會解除，而 done 只能由使用者設定；下游任務若要在上游 review 後開始，需用 `start --no-dispatch --force`，並在任務紀錄說明原因。
