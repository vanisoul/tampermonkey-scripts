# 優酷「影片緩衝時間調整」舊碼行為與問題分析（T292）

- 日期：2026-12-05
- 工作：T292（ORCHESTRATION_ID=orch-youku-20261205），作者：Worker yk-legacy（w3N:p3）
- 分析基準：branch `feat/youku-native`，HEAD `4653af49eea3ae26c8c6f17394f3f175fb606ff7`
- 範圍：只研究，不寫正式腳本。實站播放器結構（`videoPlayer` 物件路徑是否仍存在、單位、換集行為）由 T293 探查，本文件凡涉及實站的推論都標成 **〔推測〕**。

## 0. 證據來源

| 代號 | 檔案 | 說明 |
| --- | --- | --- |
| S | `src/youku-buffer-time-change.tsx`（185 行） | 舊 TS 原始碼，下文 `S:行號` |
| D | `dist/src/youku-buffer-time-change.js`（8066 行） | 建置產物；腳本本體在 `D:7966-8065`，跟 S 邏輯一致 |
| V | `src/composable/use-value.ts` | `useGmValue` |
| M | `src/composable/use-menu.ts` | `useGmMenu` |
| R | `src/lib/react-mount-after.tsx` | `appendComponentToElement` |
| SIM | `/tmp/t292-sim/sim.mjs`（不在 repo 內，全文見附錄 A） | 用 jsdom 和假的 `unsafeWindow.videoPlayer` 直接執行 **D 的完整建置產物**（內含打包的 React）；把 `setInterval` 時間縮成 1/30，模擬 180 秒 |

Git 歷史：只有兩個 commit，都在 2024-02-14：`0be8b58 Add youku BufferTime Change script`、`a45c462 Refactor video initialization and status change handling`。a45c462 把 `isVideoInit`（只觸發一次）改成 `statusChange` 計數器，並加上 `core.state === "playing"` 條件，下面提到的「無限包裝」問題就是從這次改動開始的（`git show a45c462`）。

## 1. Metadata 與 GM grants

| 欄位 | 值 | 證據 |
| --- | --- | --- |
| `@name` | `youku BufferTime Change` | S:2 |
| `@version` | `1.0.0` | S:3 |
| `@description` | `BufferTime Set 800s`（**跟預設值 250 不一致**，見問題 P8） | S:4 |
| `@author` | `Vanisoul` | S:5 |
| `@match` | 只有 `https://v.youku.com/*` | S:6 |
| `@namespace` | `https://greasyfork.org/users/429936` | S:8 |
| `@license` | MIT | S:7 |
| `@updateHistory` | `1.0.0 (2024-02-14) 建立 youku BufferTime Change` | S:10 |
| `@run-at` | 沒寫（Tampermonkey 預設是 `document-idle`） | S:1-11 |
| `@grant`（S 裡手寫的） | `unsafeWindow` | S:9 |
| `@grant`（D 裡由建置合併的） | `unsafeWindow`、`GM_setValue`、`GM_getValue`、`GM_registerMenuCommand`、`GM_unregisterMenuCommand` | D:9-14；來源是 V:1-4、M:1-4 的 metadata |

改寫成原生 JS 時沒有建置流程幫忙合併 grants，必須自己完整列出。

## 2. 功能清單

| # | 功能 | 行為 | 證據 |
| --- | --- | --- | --- |
| F1 | 覆寫播放器緩衝上限 | 走訪 `unsafeWindow.videoPlayer.context.core._proxy.player.mainController.timelineList[]`，只要 `item.config` 不是空物件，就把**原本已存在的** `maxBufferLength`、`maxDecodeBufferLength` 都設成 `bufferTime`；屬性不存在的話不新增 | S:61-77 |
| F2 | 反覆套用 | `bufferTime` 或 `statusChange` 改變時呼叫 F1 | S:159-161 |
| F3 | 掛勾 `onPlaying` 偵測播放 | 每 3 秒檢查 `videoPlayer._player.onPlaying`，存在就換成包裝函式（先呼叫原函式，再執行 `triggerStatusChange(statusChange + 1)`），完成後停止檢查 | S:84-104、S:116 |
| F4 | 主動觸發 `onPlaying` | 每 3 秒檢查一次，`core.state === "playing"` 時**由腳本主動呼叫** `videoPlayer._player.onPlaying()` | S:108-113、S:117 |
| F5 | 快捷鍵顯示目前緩衝量 | 在 `document` 監聽 `keydown`；`event.key` 不分大小寫等於設定鍵時，以 `alert("Now BufferLength : N")` 顯示 `mediaEngine.lastBufferInfo.video.bufferLength`，讀不到時顯示 `-1` | S:53-59、S:164-175 |
| F6 | 選單「設定查看目前 video buffer 按鈕」 | 以 `prompt` 輸入；長度超過 1 時 `alert("只能輸入一個字")`；成功後存檔並 `alert` | S:128-139 |
| F7 | 選單「設定Buffer時間」 | 以 `prompt` 輸入；`parseInt` 結果是 NaN 時 `alert("請輸入數字")`；成功後存檔並 `alert`，另外會經由 F2 立刻套用 | S:143-155 |
| F8 | 設定持久化 | `GM_getValue`／`GM_setValue`，見第 4 節 | V:8-17 |
| F9 | 掛載 | 每 3 秒嘗試把 React App 以 portal 掛到 `body`，成功後停止；App 只渲染一個空的 `<div/>` | S:177、S:180-185、R:5-26 |

這個腳本**沒有**畫面上的 UI（只有空 div）、沒有吐司、沒有即時顯示，也沒有開關。

## 3. 執行流程

1. 腳本在 document-idle 執行，`setInterval(…, 3000)` 要等**第 3 秒**才第一次嘗試掛載（S:180-185）。
2. 掛載成功後，App 的第一次 render 會：
   - 註冊兩個選單（M:9-14）；
   - effect A（S:82-124）建立 `checkInterval`、`triggerInterval`，兩者都是 3 秒；
   - effect B（S:159-161）**立刻**呼叫 `updateBufferLength(bufferTime)`；
   - effect C（S:164-175）註冊 `keydown`。
3. 3 秒後 `checkAndSetOnPlaying` 包裝 `onPlaying`，`triggerPlaying` 在播放中時呼叫它，於是 `statusChange` 加一，App 重新 render。
4. `statusChange` 改變後 effect A、B、C 全部重跑，effect A 又建立新的 `checkInterval`，3 秒後**再包一層**，循環不停（見 P1）。

## 4. 設定鍵與預設值

| GM key | 意義 | 預設 | 驗證 | 證據 |
| --- | --- | --- | --- | --- |
| `key` | 顯示緩衝量的快捷鍵 | `"v"` | `prompt` 有輸入且 `length <= 1`；空字串或取消時不改 | S:126-139 |
| `bufferTime` | 寫入 `maxBufferLength`／`maxDecodeBufferLength` 的值 | `250` | `parseInt(time, 10)` 不是 NaN | S:141-155 |

- 單位：程式碼沒寫。依 hls.js／dash 類播放器的慣例推斷是**秒**，description 也寫「800s」——**〔推測〕**，需要 T293 實站確認。
- `useGmValue` 只在第一次 render 時拿 `GM_getValue` 當初始 state（V:9），其他分頁改了設定不會同步。
- **相容性**：已經安裝舊版的使用者，資料就存在 `key`、`bufferTime` 這兩個 key 下。新版沿用同樣的 key 名稱才能保留使用者的設定（待決事項 Q3）。

## 5. 已知問題（逐項查證）

嚴重度：高＝功能失效或資源持續累積；中＝干擾使用者；低＝品質或一致性問題。

### P1（高）`onPlaying` 每約 3 秒多包一層，數量無上限

- 機制：effect A 依賴 `[statusChange]`（S:124）。每次包裝函式被呼叫，`statusChange` 就加一（S:96），effect 重跑後建立新的 `checkInterval`（S:116）。這時 `onPlaying` 已經是上一層包裝函式，`typeof !== 'undefined'` 成立（S:87），所以會再包一層（S:89-100）。F4 每 3 秒主動呼叫一次（S:110-111），整個循環就自己一直轉下去。
- SIM 實測（normal 情境，播放狀態固定為 playing）：

  | 模擬秒數 | 原始 `onPlaying` 被呼叫次數 | 包裝層數 | config 寫入次數 | 選單註冊／取消次數 |
  | --- | --- | --- | --- | --- |
  | 15 | 3 | 3 | 4 | 8 / 6 |
  | 60 | 18 | 18 | 19 | 38 / 36 |
  | 180 | 57 | 57 | 58 | 116 / 114 |

  也就是每約 3.2 秒多一層。換算播放 1 小時大約 1100 層，每次呼叫 `onPlaying` 都要穿過整條呼叫鏈，並排入同樣數量的 `setState`。**〔推測〕** 長時間播放後 CPU 與記憶體負擔會持續增加，到數小時等級可能接近呼叫堆疊上限。
- 播放暫停時 F4 不會呼叫，所以不會繼續增加；但已經包上去的層數不會減少。

### P2（高）`statusChange` 閉包錯誤造成的連鎖效果

- 包裝函式記住的是**建立當下**的 `statusChange`（S:96 用 `statusChange + 1`，沒有用 functional update）。多層包裝時，每一層都用自己的舊值呼叫 `setState`，最後由最外層的值勝出，所以計數「剛好」一直往上加，P1 才能持續發生。
- 如果網站本身持有某個舊的包裝函式參照並呼叫它，就會把 state 設回舊值，造成不必要的 render。**〔推測〕**，取決於網站怎麼呼叫 `onPlaying`。

### P3（高）`videoPlayer` 比 App 晚出現時，整個腳本當掉（選單也會消失）

- `updateBufferLength` 直接讀 `timelineList.context`，`videoPlayer` 本身沒有 `?.` 保護（S:63-65）。effect B 在第一次 render 時就立刻執行（S:159-161）。
- 這時如果 `unsafeWindow.videoPlayer` 還是 `undefined`，effect 裡會丟出 TypeError；React 18 沒有 error boundary，整棵樹會被卸載，所有 interval、listener、選單都跟著清除。
- SIM 實測（late 情境，`videoPlayer` 在第 10 秒才出現）：錯誤 `TypeError: Cannot read properties of undefined (reading 'context')`；選單註冊 2 次、取消 2 次（全部消失）；之後 180 秒內 config 一次都沒有被寫入，`maxBufferLength` 一直維持 30。
- 實站上會不會發生取決於播放器在第 3 秒前有沒有建立好——**〔推測〕**，網路慢或廣告前置時很可能晚於 3 秒。`getLastVideoBufferInfo` 也有同樣的寫法（S:55-58），不過它在事件處理器裡，只會讓那一次按鍵出錯。

### P4（高，〔推測〕）換集或播放器重建後不再套用

- `checkInterval` 包好一次後就自行清除（S:103）。如果網站換集時建立新的 `videoPlayer`／`_player`，新的 `onPlaying` 沒有被包裝，F4 呼叫它也不會增加 `statusChange`，effect 就不會重跑，新的 timelineList config 不會被寫入。
- 是否成立取決於優酷換集時會不會換掉播放器實例，需要 T293 實站確認。

### P5（中）腳本主動呼叫網站的 `onPlaying`

- F4 每 3 秒以腳本身分呼叫網站內部的 `onPlaying`（S:110-111）。原函式在 SIM 中每 3 秒被呼叫一次（P1 表格）。**〔推測〕** 這個函式可能有統計回報、UI 更新等副作用，重複呼叫可能造成重複事件。這個機制原本只是為了驅動 `statusChange`，其實不需要。

### P6（中）快捷鍵沒有排除輸入框與組合鍵

- `triggerKeyFunc` 只比對 `event.key`（S:166），沒有檢查 `event.target` 是不是 input／textarea／contenteditable，也沒有檢查 `ctrlKey`／`metaKey`／`altKey`、`isComposing`、`repeat`。
- SIM 實測（keys 情境）：焦點在 `<input>` 時送出 `Ctrl+V`、`V`，**兩次都跳出** `alert("Now BufferLength : 42.5")`。預設鍵是 `v`，所以在留言框貼上（Ctrl+V）或打字時都會被打斷。
- SIM 另外送出一個沒有 `key` 的 `keydown`（例如瀏覽器自動填入時會出現），結果是 `TypeError: Cannot read properties of undefined (reading 'toLocaleLowerCase')`（D:8048 / S:166）。

### P7（中）`alert`／`prompt` 會擋住頁面

- 快捷鍵結果（S:168）、驗證錯誤（S:133、S:148）、設定成功（S:137、S:153）全部都用 `alert`，會暫停頁面 JS，播放中也會干擾操作。規格要求改成吐司。

### P8（低）description 跟預設值不一致

- `@description BufferTime Set 800s`（S:4）跟 `defaultBufferTime = 250`（S:141）不一致。

### P9（低）選單一直重新註冊

- `useGmMenu` 的 effect 依賴 `[menuText, onTriggerMenu]`（M:14），呼叫端每次 render 都傳入新的 inline 函式（S:128、S:143），所以每次 render 都會取消再註冊。SIM：180 秒內註冊 116 次、取消 114 次。**〔推測〕** 使用者打開選單的瞬間可能看到項目閃爍或順序改變。

### P10（低）輸入驗證太寬鬆

- `bufferTime`：`parseInt("12abc")` 會被接受成 12；0、負數、極大值都不會被擋（S:147-151）。
- `key`：只檢查 `length > 1`（S:132），空白字元可以設定；emoji 這類 surrogate pair 的長度是 2 會被拒絕；`Enter`、`F2` 這類具名按鍵沒辦法設定。
- 選單文字看不到目前的值（S:128、S:143）。

### P11（低）其他

- 每次 render 都會重新註冊 `keydown`，因為 effect C 依賴多了 `statusChange`（S:175）。
- `checkAndSetOnPlaying` 用 `!== 'undefined'` 判斷（S:87），`triggerPlaying` 卻用 `=== 'function'`（S:110），兩邊不一致；`null` 也會被包裝。
- 掛載時找不到 `body` 會每 3 秒 `console.error` 一次（R:6-9），實際上幾乎不會發生。
- App 會在 `body` 裡留下一個空的 `<div>`（S:177）。
- 第 3 秒才開始動作（S:180-185），在這之前播放器用的是網站預設的緩衝設定。
- 讀不到緩衝量時顯示 `-1`，沒有說明原因（S:58）。
- 只匹配 `v.youku.com`（S:6）。其他播放頁網域是否需要支援，交給 T293／使用者決定。

## 6. 改寫成原生 JS 的建議（尚未實作，需要使用者確認）

1. **結構**：`youku/` 裡放單一 IIFE `.user.js`，不使用 React／MUI／打包；完整列出 `@grant`（`unsafeWindow`、`GM_getValue`、`GM_setValue`、`GM_registerMenuCommand`，需要更新選單文字時再加 `GM_unregisterMenuCommand`）；`@author Vanisoul`。
2. **套用緩衝（取代 F2-F4）**：不包裝、也不主動呼叫 `onPlaying`。改成單一輪詢（或依 T293 結果改用事件／`MutationObserver`），每次安全取得 `unsafeWindow.videoPlayer?.context?.core?._proxy?.player?.mainController?.timelineList`，只有在數值跟設定不同時才寫入；輪詢會自然處理播放器晚出現和換集重建（解決 P1-P5）。如果真的需要掛勾，用標記（例如 Symbol）確保同一個函式只包一次。
3. **快捷鍵（F5）**：排除 input／textarea／select／contenteditable、`isComposing`、`repeat`，以及帶 Ctrl／Meta／Alt 的組合；`event.key` 不存在時直接忽略；結果改用吐司顯示（解決 P6、P7）。
4. **選單（F6、F7）**：只在啟動時註冊一次，選單文字帶出目前的值；輸入仍可以用 `prompt`（規格只規定提示要用吐司），驗證失敗或成功則用吐司（解決 P7、P9、P10）。
5. **驗證**：bufferTime 改用 `Number()`，只接受正整數並設定合理範圍（範圍由使用者決定）；快捷鍵限定單一可見字元。
6. **相容**：沿用 GM key `key`、`bufferTime`，保留既有使用者的設定（待確認）。
7. **Metadata**：修正 description（P8），版本號、`@updateHistory` 依使用者決定。

## 7. 待使用者決定事項

| # | 問題 | 建議 |
| --- | --- | --- |
| Q1 | 預設緩衝時間要用 250 還是 800？單位是不是秒？（需要 T293 確認單位） | 以 T293 結果為準；description 跟預設值保持一致 |
| Q2 | bufferTime 的允許範圍（例如 10-1800 秒）？ | 設上下限，避免 0 或極大值 |
| Q3 | 是否沿用舊 GM key（`key`、`bufferTime`）？ | 沿用 |
| Q4 | 是否保留「快捷鍵顯示緩衝量」？預設鍵 `v` 要不要改？ | 保留（不刪功能），排除輸入框後 `v` 可以沿用 |
| Q5 | 是否保留「主動呼叫網站 `onPlaying`」？ | 不保留；它只是內部驅動機制，不是使用者看得到的功能，改成輪詢 |
| Q6 | `@match` 是否擴大到其他優酷播放頁網域？ | 依 T293 結果決定，未確認前維持 `v.youku.com` |
| Q7 | 舊的 `src/youku-buffer-time-change.tsx`、`dist/src/youku-buffer-time-change.js` 怎麼處理？ | 依 HANDOFF，實際範圍需先列給使用者確認 |
| Q8 | 版本號：新原生版要從 2.0.0 開始，還是延續 1.x？ | 建議 2.0.0（實作方式大改） |

## 附錄 A：SIM 腳本與重現方式

重現（在 repo 外執行，不會改動 repo）：

```bash
mkdir -p /tmp/t292-sim && cd /tmp/t292-sim && bun init -y && bun add jsdom
# 把下方 sim.mjs 存進來後：
node sim.mjs normal 180   # P1/P9
node sim.mjs late 180     # P3
node sim.mjs keys 30      # P6
```

<details><summary>sim.mjs</summary>

```js
// T292 模擬：在 jsdom 中執行 dist/src/youku-buffer-time-change.js（含打包的 React），以假 videoPlayer 觀察行為
import { JSDOM } from "jsdom";
import fs from "node:fs";

const DIST = "/home/ansible/.herdr/worktrees/tampermonkey-typescript/feat-youku-native/dist/src/youku-buffer-time-change.js";
const code = fs.readFileSync(DIST, "utf8");
const scenario = process.argv[2];
const SCALE = 30; // 3000ms -> 100ms
const simSeconds = Number(process.argv[3] || 180);

const dom = new JSDOM("<!doctype html><html><body><input id=i></body></html>", { url: "https://v.youku.com/v_show/id_x.html" });
const w = dom.window;
const stats = { menuReg: 0, menuUnreg: 0, alerts: [], cfgSets: 0, origCalls: 0, maxDepth: 0, errors: [] };

function makePlayer() {
  const cfg = {};
  let v = 30;
  Object.defineProperty(cfg, "maxBufferLength", { get: () => v, set: (x) => { v = x; stats.cfgSets++; }, enumerable: true });
  cfg.maxDecodeBufferLength = 30;
  return {
    _player: { onPlaying() { stats.origCalls++; const d = (new Error().stack.match(/enhancedOnPlaying/g) || []).length; stats.maxDepth = Math.max(stats.maxDepth, d); } },
    context: { core: { state: "playing", _proxy: { player: { mainController: { timelineList: [{ config: cfg }] }, mediaEngine: { lastBufferInfo: { video: { bufferLength: 42.5 } } } } } } },
    cfg,
  };
}
const fakeUnsafe = {};
if (scenario !== "late") fakeUnsafe.videoPlayer = makePlayer();

const scaledSetInterval = (fn, ms) => setInterval(fn, ms / SCALE);
const g = {
  window: w, document: w.document, navigator: w.navigator, HTMLElement: w.HTMLElement, Node: w.Node,
  unsafeWindow: fakeUnsafe,
  GM_getValue: (k, d) => d, GM_setValue: () => {},
  GM_registerMenuCommand: () => ++stats.menuReg, GM_unregisterMenuCommand: () => stats.menuUnreg++,
  alert: (m) => stats.alerts.push(m), prompt: () => null,
  setInterval: scaledSetInterval, clearInterval, setTimeout, clearTimeout, MessageChannel, queueMicrotask,
  console: { ...console, error: (...a) => stats.errors.push(String(a[0]).slice(0, 160)), warn: () => {} },
};
Error.stackTraceLimit = Infinity;
process.on("uncaughtException", (e) => stats.errors.push("uncaught: " + String(e).slice(0, 160)));
w.reportError = (e) => stats.errors.push("reportError: " + String(e).slice(0, 160));
const fn = new Function(...Object.keys(g), "globalThis.reportError=window.reportError;" + code);
fn(...Object.values(g));

if (scenario === "late") setTimeout(() => { fakeUnsafe.videoPlayer = makePlayer(); }, 10000 / SCALE);

const snaps = [];
for (const t of [15, 30, 60, 120, 180]) {
  if (t > simSeconds) break;
  setTimeout(() => {
    const vp = fakeUnsafe.videoPlayer;
    snaps.push({ simSec: t, origCalls: stats.origCalls, wrapperDepth: stats.maxDepth, cfgSets: stats.cfgSets, menuReg: stats.menuReg, menuUnreg: stats.menuUnreg, maxBufferLength: vp?.cfg.maxBufferLength });
  }, (t * 1000) / SCALE);
}
setTimeout(() => {
  if (scenario === "keys") {
    const input = w.document.getElementById("i");
    input.focus();
    input.dispatchEvent(new w.KeyboardEvent("keydown", { key: "v", ctrlKey: true, bubbles: true }));
    input.dispatchEvent(new w.KeyboardEvent("keydown", { key: "V", bubbles: true }));
    w.document.dispatchEvent(new w.Event("keydown", { bubbles: true })); // 無 key 的 keydown（例如瀏覽器自動填入）
  }
  setTimeout(() => {
    console.log(JSON.stringify({ scenario, snaps, alerts: stats.alerts, errors: [...new Set(stats.errors)].slice(0, 8) }, null, 1));
    process.exit(0);
  }, 200);
}, (simSeconds * 1000) / SCALE + 50);
```

</details>

SIM 的限制：假的 `videoPlayer` 只模擬舊碼會讀寫的欄位，`core.state` 固定是 `"playing"`，計時器縮成 1/30；結果證明的是**舊碼本身的邏輯行為**，不代表實站播放器真的還有這些欄位（交給 T293）。
