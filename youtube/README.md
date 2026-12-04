# YouTube

## 現況

- **規格已確認（2026-12-05），實作中；尚無可安裝的腳本。**
- 新版會是單檔原生 JS：`youtube/youtube-enhancer.user.js`（`@name YouTube Enhancer`、1.0.0、author Vanisoul）。
- 舊版是 `src/youtube-video-skip.tsx`（TypeScript＋React，Tampermonkey 名稱 `youtube Video Skip`），新版不會覆蓋它，也不會讀取它的設定。
- 功能摘要：
  - 按 `h` 讓影片往後跳 90 秒，觸發鍵與秒數都能在 Tampermonkey 選單修改，跳轉成功時顯示「+90 秒」小提示。
  - 廣告中不動作並提示；直播與 Shorts 不動作。
  - 詳細規格見 [`SPEC.md`](SPEC.md)。

## 安裝注意

- 新版是另一支腳本，使用新的設定 key，舊設定不會帶過來，觸發鍵與秒數會回到預設 `h`／90 秒。
- 安裝新版前，請先在 Tampermonkey **停用或刪除** `youtube Video Skip`。兩支同時啟用時，按一次 `h` 兩支都會動作，等於跳 180 秒（SPEC §7 #33）。

## 文件導覽

| 檔案 | 用途 |
| --- | --- |
| [`SPEC.md`](SPEC.md) | 定案規格（已確認，待實作）：metadata、設定 key、事件流程、驗收情境。 |
| [`2026-12-04-youtube-native-assessment.md`](2026-12-04-youtube-native-assessment.md) | 評估報告。開頭「使用者決定」記錄各題的最終選擇；其餘保留評估當時的分析與選項，供追溯理由。 |
| [`research/2026-12-04-legacy-behavior.md`](research/2026-12-04-legacy-behavior.md) | T271：舊碼逐行分析、metadata、發布狀態。 |
| [`research/2026-12-04-site-probe.md`](research/2026-12-04-site-probe.md) | T272：YouTube 公開頁實測，包括快捷鍵、監聽階段、Shorts、廣告、直播、embed。 |
| `research/site-probe/` | T272 的探查腳本、原始結果 JSON 與截圖。 |
| `research/2026-12-04-spec-review-round*.md` | T274 對評估與規格草案的審查紀錄。 |
| `HANDOFF.md` | 調度紀錄（由調度者維護）。 |

## 重跑研究

站點觀察的重跑指令、環境需求與限制，請見 [`research/2026-12-04-site-probe.md`](research/2026-12-04-site-probe.md) §10「重跑方式」與 §1「方法與環境」。搜尋結果、廣告與 Shorts 推薦內容會隨時間變動，所以重跑後的數值不會完全相同。
