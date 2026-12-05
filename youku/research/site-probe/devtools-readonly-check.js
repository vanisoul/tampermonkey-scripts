// 優酷播放頁唯讀檢查片段（T293）
// 用法：在自己的瀏覽器開啟 v.youku.com/v_show/... 並開始播放，按 F12 → Console，貼上全部內容後按 Enter。
// 本片段只讀取，不修改任何播放器設定、不送出任何請求；結果會印成表格，並把 JSON 複製到剪貼簿（如果瀏覽器允許）。
// 換集後可再執行一次，比較 sameTimelineListAsLastRun 欄位，觀察 timeline 是否重建。
(() => {
  const vp = window.videoPlayer;
  const core = vp?.context?.core;
  const viaProxy = core?._proxy?.player;
  const viaCore = core?._core;
  const pick = (p) =>
    p && {
      hasMainController: !!p.mainController,
      timelines: (p.mainController?.timelineList || []).map((t) => ({
        type: t?.type,
        maxBufferLength: t?.config?.maxBufferLength,
        maxDecodeBufferLength: t?.config?.maxDecodeBufferLength,
      })),
      lastBufferInfo: p.mediaEngine?.lastBufferInfo ? JSON.parse(JSON.stringify(p.mediaEngine.lastBufferInfo)) : null,
    };
  const video = document.querySelector("#ykPlayer video") || document.querySelector("video");
  const ahead = (() => {
    if (!video) return null;
    const b = video.buffered;
    for (let i = 0; i < b.length; i++) {
      if (b.start(i) <= video.currentTime && video.currentTime <= b.end(i)) return +(b.end(i) - video.currentTime).toFixed(2);
    }
    return 0;
  })();
  const tl = (viaCore || viaProxy)?.mainController?.timelineList;
  const result = {
    at: new Date().toISOString(),
    url: location.href,
    hasVideoPlayer: !!vp,
    hasPlayerObj: !!vp?._player,
    onPlayingType: typeof vp?._player?.onPlaying,
    coreState: core?.state,
    hasProxy: !!core?._proxy,
    proxyHasPlayer: !!viaProxy,
    hasCoreCore: !!viaCore,
    proxyPlayerIsCoreCore: !!viaProxy && viaProxy === viaCore,
    p2pConfig: vp?.context?.config?.p2p,
    hasPCDNDataManager: typeof window.PCDNDataManager,
    viaCore: pick(viaCore),
    viaProxy: pick(viaProxy),
    videoCurrentTime: video?.currentTime,
    videoBufferedAhead: ahead,
    sameTimelineListAsLastRun: window.__ykProbeLastTl ? window.__ykProbeLastTl === tl : "first-run",
  };
  window.__ykProbeLastTl = tl; // 只存在本頁記憶體，重新整理即消失
  console.log("[T293 唯讀檢查]", result);
  console.table(result.viaCore?.timelines || result.viaProxy?.timelines || []);
  try {
    copy(JSON.stringify(result, null, 2));
    console.log("已複製 JSON 到剪貼簿");
  } catch {}
  return result;
})();
