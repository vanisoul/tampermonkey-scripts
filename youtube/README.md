# YouTube

## 現況

- **評估中，尚無可安裝的腳本。** 舊版是 `src/youtube-video-skip.tsx`（TypeScript＋React，Tampermonkey 名稱 `youtube Video Skip`，按 `h` 跳 90 秒）。
- 未來會改寫成單檔原生 JS：`youtube/youtube-enhancer.user.js`（author Vanisoul）。必須等使用者回答待決題、SPEC 定案後才會撰寫。

## 安裝注意（新版完成後適用）

- 新舊腳本**不要同時啟用**。如果新版用新名稱（評估報告 Q19 選 A 或 C），Tampermonkey 會把它當成另一支腳本（推論，未驗證），舊的 `youtube Video Skip` 仍在執行時，按一次 `h` 兩支都會動作，等於跳 180 秒。
- 因此安裝新版前，請先在 Tampermonkey 停用或刪除 `youtube Video Skip`。若 Q19 選 B（沿用舊名稱覆蓋安裝），就不需要這一步。
- 對應驗收情境：[`SPEC.md`](SPEC.md) §7 #36。

## 文件導覽

| 檔案 | 用途 |
| --- | --- |
| [`2026-12-04-youtube-native-assessment.md`](2026-12-04-youtube-native-assessment.md) | 評估報告：舊行為摘要、問題嚴重度、重寫建議、待決清單（Q1～Q22，另有子題 Q9a、Q11a）。**使用者請從 §0「快速確認」開始看。** |
| [`SPEC.md`](SPEC.md) | 規格草案（DRAFT，未實作）。尚未決定的項目以 `⟨待決 Qn⟩` 標記，題號與評估報告相同。 |
| [`research/2026-12-04-legacy-behavior.md`](research/2026-12-04-legacy-behavior.md) | T271：舊碼逐行分析、metadata、發布狀態。 |
| [`research/2026-12-04-site-probe.md`](research/2026-12-04-site-probe.md) | T272：YouTube 公開頁實測，包括快捷鍵、監聽階段、Shorts、廣告、直播、embed。 |
| `research/site-probe/` | T272 的探查腳本、原始結果 JSON 與截圖。 |
| `HANDOFF.md` | 調度紀錄（由調度者維護）。 |

## 重跑研究

站點觀察的重跑指令、環境需求與限制，請見 [`research/2026-12-04-site-probe.md`](research/2026-12-04-site-probe.md) §10「重跑方式」與 §1「方法與環境」。搜尋結果、廣告與 Shorts 推薦內容會隨時間變動，所以重跑後的數值不會完全相同。
