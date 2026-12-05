# 第三方原始碼與議題來源索引（T291）

- 取得時間：2026-12-05（Asia/Taipei），以 `gh api`（已登入 GitHub 讀取公開 repo）與 Greasy Fork 公開 API（`api.greasyfork.org`）唯讀抓取。
- 原始檔只下載到 `/tmp/nfr/`，**沒有**複製進 repo；這裡只保留 URL、commit SHA、日期與最短必要摘錄。
- 引用格式：`repo@sha（檔案最後一次 commit 日期，UTC）`。永久連結：`https://github.com/<repo>/blob/<sha>/<path>`。

## S1. 原始碼（依可信度與維護活躍度排序）

| ID | 來源 | 最後 commit | 與本研究相關的內容 |
| --- | --- | --- | --- |
| S1a | `Dreamlinerm/Netflix-Prime-Auto-Skip` `src/content-script/netflix.ts` @ `863f01f2a56ab4740b94a58af9e16f1b1ebd7b62` | 2026-11-29 | `[data-uia="player-skip-intro"]`、`player-skip-recap`、`player-skip-preplay`（皆視為 recap）、`next-episode-seamless-button-draining`（skipCredits）、`watch-credits-seamless-button`、`interrupt-autoplay-continue`、`video-title`、`controls-standard`、`control-speed`（註解：「only add speed slider on lowest subscription tier」）；直接 `video.playbackRate`；`d`/`s` 鍵調速；MutationObserver 監看 `document`。 |
| S1b | `jonluca/never-ending-netflix` `entrypoints/content.ts` @ `c8241bc30a3ded08b87cc853328009f705f61f63` | 2026-11-03 | 多層 fallback 選擇器；`isClickable()` 可見性判定；`END_OF_EPISODE_WINDOW_S = 10`，只在影片剩 ≤10 秒時才點下一集；同一元素不重複點擊、2 秒 action lock、4 秒 advance lock；換 `video`／路徑／`currentSrc` 時重設；監聽 `timeupdate` 等 media 事件（capture）。 |
| S1c | `jonluca/never-ending-netflix` `entrypoints/player-main.content.ts` @ `a16f83ef` | 2026-11-03 | MAIN world：讀 `__reactProps$`／`__reactFiber$`，若元件用 `onPointerDown` 就送 `pointerdown`，否則 `element.click()`；註解：「A click plus pointerdown, a second lookup, or a retry can skip an episode.」 |
| S1d | `jonluca/never-ending-netflix` issue #22 | 2026-11-03 | 3.0.0 版「一集結束會連跳兩集」根因：同一動作命中多個元素各點一次＋重試，下一集掛載後重試又點到新一集的按鈕。 |
| S1e | `jonluca/never-ending-netflix` 舊 `js/selectors.js` 歷史 | 2020-01-09 `da0631f0`（加入 `.draining`）、2021-10-06 `70703943`（加入 `[data-uia="player-skip-intro"]`、`.watch-video--skip-content > button`）、2022-05-13 `d8fd4167`（加入 `interrupt-autoplay-continue`）、2022-05-14 `17f2dc93`（`.watch-video--player-view-minimized > div`） | data-uia 選擇器出現時間線。 |
| S1f | `bezoski/watch-tracker-extension` `docs/selectors-netflix.md` @ `b7a874803c48d4e9776dc573ec4e78e24c9bd9eb` | 2026-09-21 | 在實際播放中（波蘭語介面）擷取的 data-uia 全清單（見主報告 §1.3）；片尾出現 `next-episode-seamless-button` + `watch-credits-seamless-button`；電影沒有這兩顆，改出現 `postplay-*`、`countdown-timer`；`video.ended` 在電影片尾沒有觸發；控制列約數秒無滑鼠移動後卸載；整站 SPA。 |
| S1g | `joaocaioo/netflix-nomad` `src/lib/selectors.ts`、`src/lib/netflix-api.ts`、`src/entrypoints/netflix-api.ts`、`src/lib/autoplay.ts`、`src/lib/skip.ts` @ `f5d0ef189ccaade9dad42225591d560147fc45ca` | 2026-11-09 | 透過 `netflix.appContext.state.playerApp.getAPI().videoPlayer` 取 player；`setPlaybackRate`、`getTimeCodes()`（type：`recap`／intro／`start`／`ending`）；註解：換集不重載時前一集 session 可能仍在清單中，需依 URL id 挑 player；`.watch-video--skip-content` 類別。 |
| S1h | `jgreen417/streambuddy` `src/playback/sites/netflix.ts` @ `349287566235b22a21a88859276459e87afff872` | 2026-10-26 | `recap: player-skip-recap, player-skip-preplay`；`credits: next-episode-seamless-button-draining, next-episode-seamless-button`；`stillWatching: interrupt-autoplay-continue`；註解「Netflix has its own speed menu (up to 1.5×)」；`ads-info-time-remaining`。 |
| S1i | `aminomancer/Netflix-Marathon-Pausable` `marathon.user.js` @ `8f16434be4f3c22f985933cf5479b878fda44e0c`（Greasy Fork #420475，安裝 11,372） | 2026-03-31 | 下一集與觀看片尾按鈕是取 React fiber `memoizedProps.onClick()` 呼叫，而非 `.click()`；跳過簡介改用 `.watch-video--skip-content-button`；另有 `.watch-video--skip-preplay-button`。 |
| S1j | `PoKeRGT/userscripts` `scripts/netflix-auto-skip.user.js` @ `c2638eafec820ecfe6a7e7a22f360faec25bc123`（Greasy Fork #495694） | 2026-05-08 | 最小實作：`player-skip-intro`、`player-skip-recap`、`next-episode-seamless-button-draining`；`offsetParent !== null` 判定可見、每鍵 2 秒冷卻、500 ms 輪詢；`@match https://www.netflix.com/watch/*`。 |
| S1k | `n3cr0cr0w/userscripts` `Streaming.Skips.user.js` @ `ce2a09ae05e66f32a6906bbe1085b1464c79ba9f` | 2026-09-04 | 同 S1a 的 data-uia 集合，另含 `pause-ad-expand-button`。 |
| S1l | `hun8902/flowskip` `source/engine/netflix.ts` @ `fabdc03ee6e516ab9788dc0a001ec7b5825ca9ff` | 2026-10-10 | S1a 的衍生；廣告處理時保存並還原 `playbackRate`。 |
| S1m | `u61d/netflix-linux` `src/config/selectors.js` @ `7cc8b049258397244c5298f54e4581ed7e0e5037` | 2026-10-25 | fallback 中仍列 `aria-label="Skip Intro"` 等英文 aria-label，以及 `control-next`。 |
| S1n | Greasy Fork #567750「Netflix Helper Pro+」v15.4.1（`https://update.greasyfork.org/scripts/567750/Netflix%20Helper%20Pro%2B.user.js`） | code_updated 2026-11-26 | 油猴腳本，`@grant unsafeWindow`；`win.netflix?.appContext?.state?.playerApp?.getAPI?.()?.videoPlayer`；下一集候選另含 `next-episode-button`；速度直接寫 `v.playbackRate` 並在 `loadstart`（延遲 600 ms）、`loadedmetadata`、`playing`、`seeked` 重新套用；video 取得順序 `[data-uia="video-canvas"] video, .watch-video video, video`。 |
| S1o | Greasy Fork #589981「Binge Watching (Netflix & Disney+)」v1.2.0 | code_updated 2026-08-05 | `next-episode-seamless-button`、`-draining`、`.skip-credits`。 |
| S1p | `igrigorik/videospeed` `src/site-handlers/scripts/netflix.js` @ `cb8582ea62bf8bb15bebcce019dc48f745bed95c`（2026-03-27）、`src/site-handlers/netflix-handler.js` @ `8846c243679be526c8027d80c0cf9cbdb615c9d7`（2025-08-10） | — | 只有「seek」走 Netflix API（`getAllPlayerSessionIds()[0]` + `seek`），速度仍直接寫 `<video>`；忽略 `.preview-video` 與 `.billboard-row` 內的 video。 |
| S1q | `polywock/globalSpeed` `src/contentScript/main/utils/seekNetflix.ts`、`src/contentScript/isolated/utils/applyMediaEvent.ts` @ `e7caaaa459d78d8f915b2ec889e96eb4cb92ce17` | 2026-11-22 | 同上：seek 走 API（`isReady()`／`isPlaying()` 過濾 session），速度直接 `elem.playbackRate = value`。 |

## S2. 議題與實測紀錄

| ID | 來源 | 日期 | 摘要 |
| --- | --- | --- | --- |
| S2a | `sebvillanueva9/ensemble` issue #13 Resolution：https://github.com/sebvillanueva9/ensemble/issues/13#issuecomment-6379338323（probe：branch `prototype/netflix-player-probe` @ `c72dd7b8f2dd457f06b30c9f595d3c42647464f9`） | 2026-10-24（實測 2026-10-23，Windows Chrome 156） | 換集：Navigation API **`replace`** 到 `/watch/<next>`，無整頁載入，包裝 `history.pushState/replaceState` 偵測不到；**每集新的 `<video>` 元素**，舊的觸發 `emptied`，`ended` 不觸發；換集空窗：自動播放約 0.1 秒、手選集數最長約 2.3 秒；倒數 hook：`next-episode-seamless-button-draining` → `next-episode-seamless-button`，另有 `watch-credits-seamless-button`；`control-next` 只代表控制列可見。 |
| S2b | 同 repo issue #4 Resolution：https://github.com/sebvillanueva9/ensemble/issues/4#issuecomment-6091992452；研究文件 `research/netflix-player-control.md` @ `f8e0524a7b5a59b11641a82dab06217ce21bd500` | 2026-10-10 | 內部 API 呼叫鏈約 8 年穩定但無文件；**寫 `video.currentTime` 會觸發 M7375**（2016–2026 多個專案議題）；Netflix 可能預載下一集 session，不可用 `getAllPlayerSessionIds()[0]`。 |
| S2c | `igrigorik/videospeed` issue #1429：https://github.com/igrigorik/videospeed/issues/1429 | 2026-03（維護者回覆 2026-03-22） | 使用者回報 Netflix 會把速度立即拉回 1.00x；維護者：「streaming sites (Netflix …) actively listen for `ratechange` events and force playback back to 1.0x」，差異可能來自 Chrome 版本、DRM 路徑或 Netflix A/B 分組。 |
| S2d | `igrigorik/videospeed` PR #1443：https://github.com/igrigorik/videospeed/issues/1443 | 2026-03-26 | 「e.g., Netflix resetting to 1x during ad transitions」；以 cooldown＋指數退避、5 次後放棄的方式「反制」站方重設速度。 |
| S2e | `Dreamlinerm/Netflix-Prime-Auto-Skip` PR #263：https://github.com/Dreamlinerm/Netflix-Prime-Auto-Skip/issues/263 | 2026-09-10 | 「ignore speed keys during text entry」、「restore Netflix mute/rate/opacity after ad handling」；作者表示 intro/ads/credits 行為未對真實串流全面驗證。 |
| S2f | `TomaszJanusz/Theater-Mode-Everywhere` PR #395：https://github.com/TomaszJanusz/Theater-Mode-Everywhere/pull/395 | 2026-10-31 | Netflix post-play 偵測：`next-episode-seamless-button[-draining]`、`next-episode-btn`、`postplay-preview-action`；作者註明是 fixture 而非實站驗證。 |
| S2g | `gmertes/NflxIntroSkip` issue #2 | 2025-03-15 | 使用者要求加入 `next-episode-seamless-button-draining`。 |

## S3. 官方來源

見 `help-center-excerpts.md`（快捷鍵、播放速度、自動播放下一集、觀看片尾、「您還在看嗎？」、使用條款）與 About Netflix「Player Control Tests」。
