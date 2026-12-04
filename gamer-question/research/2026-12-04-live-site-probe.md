# 巴哈主站與論壇答題掛載點唯讀探查（T268）

- 探查日期：2026-12-04（約 15:35–15:50 UTC+8，以本機時間為準）
- 任務：T268（ROOT T262，ORCHESTRATION_ID `gamer-question-20261204-t262`）
- 對照舊碼：`src/ani-gamer-question.tsx`（v1.3.0）、`src/service/gamer-api.ts`、`src/composable/use-fetch.ts`、`src/lib/react-mount-after.tsx`
- 工具：既有 Playwright 1.64.1 module（`/home/ansible/.npm/_npx/a834d668983c9b97/node_modules/playwright/index.mjs`）＋既有 Chromium（`chromium-1243`），headless、未登入、全新 context（無 cookie）。API 用法查自 Context7 `/microsoft/playwright`（`executablePath`、`waitForSelector`）。
- 安全措施：context 對 `**/animeAnsQuestion.php*` 設 `route().abort()`；全程只有 GET；未登入、未送答案、未輸出任何 cookie（API 回應的 `set-cookie` 欄位在寫檔前刪除，實測也沒有 `set-cookie`）。
- 未遇到 CAPTCHA、Cloudflare challenge 或地區限制。唯一的阻擋是場外休憩區（bsn=60076）的「兒少保護」登入閘門（詳見 §3）。

## 0. 結論摘要

| 項目 | 舊碼假設 | 2026-12-04 實測 | 影響 |
|---|---|---|---|
| 主站 `a[href="https://ani.gamer.com.tw"]` | 存在，`closest('li')` 後插入 | **存在 2 個**：#0 在展開抽屜 `.main-sidebar__left`，#1 在收合側欄 `.main-sidebar__brief` | `querySelector` 只取到 #0（抽屜）；在 1024–1440px 寬度下抽屜位於畫面外（x=-232），按鈕平常看不到，要點漢堡選單才會出現 |
| 主站 `.sidenav-section__item` / `.icon-ani` / `.sidenav-section__title` | 仍存在 | 仍存在，結構為 `ul.sidenav-section__row > li.sidenav-section__item > a.sidenav-section__link > div.sidenav__icon.service__icon.icon-ani + p.sidenav-section__title` | 舊樣式可沿用 |
| 主站備案 `.sidenav-section__row` | 服務列表 | 共 15 個；**第 1 個是 `div.sidenav-section__row.sidenav-section__menu-icon`（漢堡鈕列）** | 備案會掛到錯誤位置（漢堡鈕旁的 `div`，且非 `ul`） |
| 論壇首頁 `forum.gamer.com.tw/` 的 `.TOP-btn` | 存在 | **不存在**；首頁已改為 React＋Base UI＋Tailwind/CSS Modules 新版 | 舊碼每 3 秒重試、永遠掛不上 |
| 論壇 B/C 頁 `.TOP-btn` | 存在 | 未登入時**不存在**；依官方 `BH_topBar_noegg.js`，`.TOP-btn` 只在已登入（cookie `BAHAID` 存在）分支才 render | 已登入使用者推定仍可掛（未實測） |
| 論壇 `.topb5` | 舊碼把自己的按鈕命名為 `topb5` | 現況 `.topb5` 是搜尋鈕 `div.nav-search-button.topb5`（`#topBar_search` 內） | 舊碼的 `topb5` class 會和官方搜尋鈕撞名，可能套到搜尋鈕樣式／行為 |
| `animeGetQuestion.php` 未登入 GET | 回 JSON | HTTP 200、`content-type: text/html; charset=UTF-8`、body `{"error":1,"nologin":1,"msg":"請先登入"}` | 不能依 content-type 判斷，要自己 `JSON.parse`；錯誤結構多了 `nologin` |
| SPA／動態重繪 | 無處理 | 主站：jQuery 伺服器端渲染，未偵測到 React/Vue/Next/Nuxt，無 `pushState`；論壇首頁：React（偵測到 `__react*` fiber key、169 個 `data-base-ui-tooltip-trigger`），載入期間呼叫 `history.replaceState` 3 次；B/C 頁：舊版 jQuery 模板 | 論壇首頁屬 React 管理的 DOM，插入節點有被 reconciliation 移除的風險（6 秒觀察內未被移除，見 §2） |

## 1. 主站 www.gamer.com.tw

證據：`evidence/2026-12-04-probe/probe-result.json`（`www-home`）、`probe2-result.json`（`www-home-2`）、`probe3-result.json`（`www-*`）、截圖 `www-home.png`、`www-home-2.png`、`www-home-anilink.png`、`www-1440-rail.png`、`www-home-800px.png`。

### 1.1 Selector 存在數（1440×900、未登入、load 後再等 8 秒）

| selector | 數量 |
|---|---|
| `a[href="https://ani.gamer.com.tw"]` | 2 |
| `a[href^="https://ani.gamer.com.tw"]` | 12（含首頁內容區 `section.section-anime` 的影片連結與標題連結） |
| `.sidenav-section__row` | 15 |
| `.sidenav-section__item` | 46 |
| `.sidenav-section__link` | 73 |
| `.sidenav-section__title` | 40 |
| `.service__icon.icon-ani` / `.icon-ani` | 2 |
| `.TOP-btn` / `.topb5` | 0 / 0 |

### 1.2 動畫瘋項目原始結構（逐字節錄）

```html
<li class="sidenav-section__item"><a class="sidenav-section__link" href="https://ani.gamer.com.tw" target="_blank" data-gtm-page="新首頁" data-gtm-link-click="點擊服務" data-gtm-area="左側欄_服務入口" data-collapse-tippy="動畫瘋" data-gtm-type="動畫瘋"><div class="sidenav__icon service__icon icon-ani"></div><p class="sidenav-section__title">動畫瘋</p></a></li>
```

祖先鏈：`a.sidenav-section__link < li.sidenav-section__item < ul.sidenav-section__row < div.sidenav-section__container < div.sidenav-section < div.simplebar-content < … < div.main-sidebar__left|div.main-sidebar__brief < div.main-container < div.global-container`。

`data-collapse-tippy` 屬性看起來是收合側欄 hover 提示用的文字（依屬性名稱與值推定，未逆向其 JS）。

### 1.3 兩個動畫瘋連結與可見性（`probe3-result.json`）

| 視窗寬度 | #0 `.main-sidebar__left`（展開抽屜） | #1 `.main-sidebar__brief`（收合圖示列） |
|---|---|---|
| 1920 | x=8，224×40（可見） | 0×0（隱藏） |
| 1440 | x=-232（畫面外） | x=8，47×40（可見） |
| 1024 | x=-232（畫面外） | x=8，47×40（可見） |
| 390 | x=-232（畫面外） | 0×0（隱藏） |

- 舊碼 `document.querySelector('a[href="https://ani.gamer.com.tw"]')` 只會取到 #0，所以 1024–1440px 時答題按鈕只出現在要點漢堡鈕才展開的抽屜，收合圖示列看不到。`www-1440-rail.png` 可看到收合列只有圖示。
- `elementFromPoint` 命中測試在 www 兩個連結都回 false；截圖整頁偏灰，推定載入時有遮罩（廣告／彈窗）蓋住，**未確認遮罩來源**。

### 1.4 時序與重繪

- MutationObserver 從 `documentElement` 建立時起算，所有側欄 selector 首次出現時間約 **682 ms**（同一批，代表是伺服器端 HTML 直接帶出，非延遲注入）；DOMContentLoaded 約 2.7 s、load 約 2.9–4.5 s。
- 觀察到 115 次 mutation；其中 2 次移除含 `.sidenav-section__row/.sidenav-section__item` 的節點，但所有 selector 都沒有「出現後又消失」（`lostAfterSeen` 為空）。推定是 simplebar 初始化搬移節點，**未確認**。
- 無 `pushState`／`replaceState`／`popstate`；`jQuery` 存在；未偵測到 React/Vue/Next/Nuxt。
- 存活測試：在 #0 的 `li` 後插入一個 `li#t268-marker`（只在本機 headless DOM），6 秒後仍在，沒有被移除。漢堡鈕點擊後的存活測試因點擊前後截圖完全一樣，**判定無效**（可能點到隱藏的那顆），不採計。

## 2. 論壇首頁 forum.gamer.com.tw/

證據：`probe-result.json`（`forum-home`）、`probe2-result.json`（`forum-home-2`）、`probe3-result.json`（`forum-*`）、截圖 `forum-home.png`、`forum-home-2.png`、`forum-home-anilink.png`、`forum-1440-rail.png`。

- 首頁已是**新版 React 前端**：偵測到 `__react*` fiber key、169 個 `[data-base-ui-tooltip-trigger]`（Base UI tooltip）、Tailwind utility class 與 CSS Modules hash class（如 `_navBtn_1mt2g_9`、`_aside_1mt2g_1`、`_compact_1mt2g_5`）。沒有 `header` 元素，有 2 個 `nav`。
- `.TOP-btn`、`.topb5`、`.sidenav-section__*`、`.icon-ani` 全部是 0 → 舊碼 `mountToForumSite()` 在論壇首頁永遠失敗，`setInterval` 每 3 秒印一次 log、永不停止。
- 動畫瘋連結有 2 個，結構：`li > span#base-ui-…[data-base-ui-tooltip-trigger] > a[href="https://ani.gamer.com.tw"]._navBtn_1mt2g_9 > svg`（內嵌 SVG，無文字）。
  - #0 在 `aside._aside_1mt2g_1._compact_1mt2g_5`（收合列，`div.sticky … md-max:hidden big-screen:hidden`）：1024/1440 可見（48×40），1920/390 為 0×0。
  - #1 在 `aside._aside_1mt2g_1`（`div.h-full.fixed.z-50`，展開抽屜）：1920 可見（224×40），其他寬度位於 x=-256 畫面外。
  - 論壇首頁的 `#0/#1` 順序與主站相反（主站是抽屜在前）。
- `span#base-ui-_r_n_`／`_R_1lm6bd5_` 這類 id 每次載入都不同，不可當 selector；CSS Modules hash（`_1mt2g_`）也可能隨部署變動。
- 時序：動畫瘋連結首次出現約 **425 ms**；載入期間 283 次 mutation；`history.replaceState` 被呼叫 3 次（無 `pushState`）。
- 存活測試：在 #0 的 `li` 後插入 `li#t268-marker`，6 秒內未被移除。但 React 之後重新 render 該清單（例如登入狀態變更、路由切換）時仍可能移除外來節點，**長時間與互動後的存活未驗證**。
- console error 3 筆（內容未保存，與本任務無關的推定）。

## 3. 論壇 B/C 頁（舊版 jQuery 模板）

證據：`probe2-result.json`（`forum-B-7650`、`forum-C-7650`、`forum-B-60030`、`forum-C-60030`）、`probe-result.json`（`forum-B-60076`）、截圖 `forum-B-*.png`、`forum-C-*.png`、官方腳本節錄 `BH_topBar_noegg-TOP-btn-excerpt.txt`。

| 頁面 | 標題 | `.TOP-btn` | `.topb5` | `#BH-top-data` | `.TOP-bh` | 動畫瘋連結 |
|---|---|---|---|---|---|---|
| `B.php?bsn=60076` | 兒少保護警示（未登入被擋） | 0 | 1 | — | — | 0 |
| `B.php?bsn=7650` | 新楓之谷 哈啦板 | 0 | 1 | 1 | 1 | 0 |
| `C.php?bsn=07650&snA=1034298` | 【大聲公】大聲公用連結文章 | 0 | 1 | 1 | 1 | 0 |
| `B.php?bsn=60030` | 電腦應用綜合討論 哈啦板 | 0 | 1 | 1 | 1 | 0 |
| `C.php?bsn=60030&snA=518915&tnum=46` | 【板務】板上建議… | 0 | 1 | 1 | 1 | 0 |

- 未登入時頂列只有 `div.TOP-my.TOP-nologin`（我要登入／註冊／更多）與 `#topBar_search > div.nav-search-button.topb5`（搜尋鈕）。逐字節錄：

```html
<div id="topBar_search" class="mobileshow nav-search"><div class="nav-search-button topb5" style="display: block;" onclick="TopBar.showSearchBar();"><i class="nav-search-icon"></i></div></div>
```

- 官方 `https://i2.bahamut.com.tw/js/BH_topBar_noegg.js`（sha256 `ea0e6065…f0a5`，2026-12-04 抓取）中，`TopBar.render` 先讀 `o=Cookies.get("BAHAID")`，`if(o){ … a+='<p class="TOP-btn">' … }`，裡面依序是 `a#topBar_light_0.topb1`（通知）、`a#topBar_light_1.topb2.mobilehide`（訂閱）、`a#topBar_light_2.topb3.mobilehide`（推薦）、`a#topBar_hahamut.topb4`（聊天，預設 `display:none`），各帶 `data-tooltiptext` 與 `span.text-tooltip`。→ **`.TOP-btn` 只在已登入時出現**。本次未登入，所以已登入的實際 DOM **未實測**。
- 同一支腳本的 `closeMenu` 使用 `.TOP-btn a.is-open`，`body.click` 也依 `.TOP-btn` 判斷；舊碼插入的 `a` 在 `.TOP-btn` 內，點擊時可能觸發官方的關閉選單邏輯（推定，未實測）。
- B/C 頁是傳統整頁載入（jQuery 4.1.0、`BH_topBar_noegg.js`、`BH_mainmenu.js` 等），無 SPA 跡象；頂列由 jQuery 在執行時注入（`p.html(a)`），屬「延遲出現」，時間依登入狀態與腳本載入而定，本次無法量測 `.TOP-btn` 的出現時間。
- B/C 頁沒有任何 `a[href="https://ani.gamer.com.tw"]`，也沒有主站式側欄。
- 場外休憩區（bsn=60076）未登入會被「兒少保護」頁擋下（`B.php` 回 200，但內容只有登入提示），不是 CAPTCHA。

## 4. `animeGetQuestion.php` 未登入 GET

證據：`probe-result.json` 的 `apiGetQuestion`、`apiGetQuestionNoReferer`。

| 條件 | HTTP | content-type | body（逐字） |
|---|---|---|---|
| `Referer: https://www.gamer.com.tw/`，無 cookie | 200 | `text/html; charset=UTF-8` | `{"error":1,"nologin":1,"msg":"\u8acb\u5148\u767b\u5165"}`（＝「請先登入」） |
| 不帶 Referer，無 cookie | 200 | `text/html; charset=UTF-8` | 同上 |

- `server: cloudflare`，無 `set-cookie`，body 長度 56 bytes。
- 未登入是 HTTP 200＋錯誤 JSON，不是 401/403。
- 已登入的成功格式（`game`、`question`、`a1`–`a4`、`userid`、`token`）**未實測**，只能沿用舊碼 `QuestionResult` 介面；已答過題、題目過期等其他錯誤格式也未實測。
- `animeAnsQuestion.php` 完全沒有呼叫（route 層已 abort）。

## 5. 對照舊碼發現的問題（給 SPEC 用）

1. **論壇首頁完全失效**：`.TOP-btn` 不存在，舊碼無止境 `setInterval`（3 秒）並持續印 log。新版論壇首頁應改掛到 React 側欄的動畫瘋 `li` 後，或改用自建浮動按鈕。
2. **論壇 B/C 未登入不掛**：`.TOP-btn` 依賴登入。未登入本來也無法答題（API 回 `nologin`），所以不掛可以接受，但應停止重試或顯示「請先登入」。
3. **`topb5` 撞名**：舊碼按鈕 class `topb5` 與官方搜尋鈕 `div.nav-search-button.topb5` 相同，`TopBar.showSearchBar/hideSearchBar` 用的是 `.nav-search-button`，不會直接選到舊按鈕；但 CSS `.topb5` 樣式會套用到舊按鈕（推定，未實測樣式內容）。新版應改用自有 class。
4. **主站只掛抽屜**：舊碼只插入第一個符合的動畫瘋 `li`（`.main-sidebar__left`），1024–1440px 收合列看不到。新版建議兩個側欄都插入（收合列只顯示圖示＋`data-collapse-tippy` 類提示）。
5. **主站備案 selector 錯位**：`.sidenav-section__row` 第一個是漢堡鈕列 `div`，備案應改為 `ul.sidenav-section__row:has(a[href="https://ani.gamer.com.tw"])` 或直接移除備案。
6. **通用回退掛到 `body`**：`@match` 只有 www 與 forum，`unknown` 分支理論上不會進入，可刪除。
7. **API 解析脆弱**：`UseFetch.get` 在 `onload` 直接 `JSON.parse(responseText)`，若回 Cloudflare HTML，`JSON.parse` 例外發生在 callback 內，Promise 永遠不 resolve/reject（UI 卡在 loading）；也沒有 `ontimeout`、不檢查 HTTP status。另外 `console.log` 會印出完整 responseText（含答題 `token`）。
8. **錯誤型別不完整**：實際錯誤多了 `nologin: 1`，可用來顯示「請先登入」並導向登入。
9. **重複掛載防護**：舊碼沒有掛載前檢查自身節點是否已存在；論壇首頁屬 React DOM，若之後改用 MutationObserver 重掛，需以自有 id/data 屬性防重複。

## 6. 風險與限制

- 全部探查為**未登入**狀態；已登入時主站側欄、論壇 B/C 的 `.TOP-btn`、論壇首頁 React 側欄可能不同，需要使用者以登入瀏覽器補驗（不可由 Worker 登入）。
- headless Chromium 的 UA／視窗與真實使用者不同；遮罩、A/B 測試、廣告可能影響結果。
- 只觀察單次載入＋約 6–8 秒；React 長時間重繪、主題切換、登入狀態變化下的節點存活未驗證。
- CSS Modules hash 與 Base UI 動態 id 不穩定，SPEC 不應依賴。
- 網站隨時可能改版，本報告只代表 2026-12-04 的狀態。

## 7. 待決問題（請調度者／使用者決定）

1. 論壇首頁（React 新版）要掛在側欄動畫瘋項目後，還是改成全站統一的浮動按鈕？
2. 論壇 B/C 頁未登入時：不掛、掛但顯示「請先登入」，還是改用不依賴 `.TOP-btn` 的位置？
3. 主站要同時掛收合列與展開抽屜兩處嗎？
4. 是否需要使用者提供已登入狀態下的 DOM 節錄（手動複製 outerHTML，不含 cookie）來補驗 `.TOP-btn` 與成功題目格式？

## 8. 證據清單（`gamer-question/research/evidence/2026-12-04-probe/`）

| 檔案 | 內容 |
|---|---|
| `probe.mjs.txt`、`probe2.mjs.txt`、`probe3.mjs.txt` | 三輪探查腳本原文（唯讀、含 `animeAnsQuestion` abort 防護） |
| `probe-result.json` | 第一輪：selector 數量、樣本 outerHTML、可見性、首次出現時間、框架跡象、API GET 回應 |
| `probe2-result.json` | 第二輪：B/C 頁（7650、60030）、頂列 HTML、載入 script 清單、插入節點存活 |
| `probe3-result.json` | 第三輪：主站／論壇首頁在 1920/1440/1024/390 寬度下兩個動畫瘋連結的位置與祖先鏈 |
| `BH_topBar_noegg-TOP-btn-excerpt.txt` | 官方 `BH_topBar_noegg.js` 的 `.TOP-btn` 片段與 sha256 |
| `www-home.png`、`www-home-2.png`、`www-home-anilink.png`、`www-1440-rail.png`、`www-home-800px.png` | 主站截圖（已縮成寬 960、128 色） |
| `forum-home.png`、`forum-home-2.png`、`forum-home-anilink.png`、`forum-1440-rail.png` | 論壇首頁截圖 |
| `forum-B-60076.png`、`forum-B-7650.png`、`forum-C-7650.png`、`forum-B-60030.png`、`forum-C-60030.png` | 論壇 B/C 頁截圖（60076 為兒少保護閘門） |
