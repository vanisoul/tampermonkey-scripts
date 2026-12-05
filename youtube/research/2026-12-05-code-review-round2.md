# T301 YouTube Enhancer 程式審查（第 2 輪）

第 2 輪複核完成，範圍是 `a80dc4d..71abfea`，全程只讀。保留的 6 項都已正確修正，程式沒有回歸；剩下 1 項 P2 只需要補 SPEC，程式碼不用動。`node --test youtube/tests` 跑出 89/89 pass，沒有 skip；新增的 5 個瀏覽器測試連跑 3 次都通過。

## P1
無。

## P2
**P2-1：`computeSeekTarget` 的新分支和 SPEC §6 不一致，SPEC 沒有跟著改**
- `youtube/youtube-enhancer.user.js:158` 新增了 `if (!(target > currentTime)) return null;`。
- SPEC §6:200 寫的是「`seekable` 有值且超過結尾就夾到結尾」，沒有例外。
- 因此有兩個情況的實際行為和 SPEC 不同：
  - 影片已在結尾（例如播完）時按 `h`：不 seek，也不顯示吐司。修正前會原地 seek 並顯示「+90 秒」。
  - `seekable` 結尾早於目前時間：直接略過。照 SPEC 的寫法會往回跳。
- 新行為比較合理，只需要讓 SPEC 對齊：建議 §6 補上「夾值後目標不晚於目前時間 → 不 seek、不顯示吐司」，§4 第 11 步也註明「目標無效」包含這種情況。

## 指定重點複核結果
- **P2-1（`İ` 觸發鍵）**：轉小寫後再檢查一次長度（`:90-91`），SPEC §3.2 第 4 點已同步。新的 unit 測試（`É`→`é`、`Σ`→`σ`）和瀏覽器的 `İ` 測試都有實際驗到。
- **`updateMenus` 的 id 判斷**：兩次註冊各自用 `try/catch` 包起來，`hasMenuId` 確認有 id 才更新。啟動時沒拿到 id 的項目之後不會再註冊，所以不會重複；id 是 `0` 也能正確更新。測試涵蓋「兩項都失敗」和「只有第一項失敗」。
- **`guarded` 包裝後的選單 callback 參數**：TM 會傳入 MouseEvent 或 KeyboardEvent，`guarded` 直接忽略它。原本的兩個選單 callback 都不需要參數，所以相容。測試讓 `prompt` 丟出例外，如果沒攔下，`evaluate` 就會 reject，測試有效。
- **`page.clock` 測試可靠性**：`page.clock.install()` 在 `goto` 之前執行，腳本的 `setTimeout` 會被假時鐘接管。時間點 1000ms 再按一次 `h`，2500ms 還剩 1 則吐司，3100ms 變成 0 則，正好驗到「新吐司重新計時」，結果穩定。
- **#5 門檻放寬到 2500ms**：仍然有效。如果有 3 秒延遲，前面的時間斷言就會先失敗。
- **P3-8**：Playwright 和 Chromium 路徑改成可用環境變數覆寫，沒問題。

## P3（列出即可）
- 啟動時註冊失敗的選單項目之後不會重試，在這次頁面期間不會出現在選單裡。可以接受。
- 「已在結尾按 `h`」這個情況只有 unit 測試，瀏覽器測試只驗了 `seekable` 結尾早於目前時間。可以接受。

tsk T301 已設為 review，並已回報到 w3J:p1，現在留在 pane 待命。

> 調度者處理：P2-1 已於 e93a283 補定 SPEC §4 第 11 步與 §6。
