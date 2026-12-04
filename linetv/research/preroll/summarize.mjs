// 彙整 runs/*.json 成比較表（輸出 Markdown 表格與重點事件到 stdout，並寫 runs-summary.json）
// 用法：node linetv/research/preroll/summarize.mjs
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const DIR = new URL("./runs/", import.meta.url).pathname;
const rows = [];
for (const f of readdirSync(DIR).filter((f) => f.endsWith(".json")).sort()) {
  const d = JSON.parse(readFileSync(DIR + f, "utf8"));
  const s = d.summary;
  const ev = d.events;
  const firstMs = (pred) => ev.find(pred)?.ms ?? null;
  const adLoadingMs = firstMs((e) => e.type === "vjs-class" && /vjs-ad-loading|vjs-ad-playing/.test(e.cls || ""));
  const lastCls = [...ev].reverse().find((e) => e.type === "vjs-class")?.cls ?? null;
  const removals = ev.filter((e) => e.type === "legacy-remove").map((e) => `${e.ms}ms ${e.cls}`);
  const adMaxT = Math.max(0, ...d.samples.flatMap((x) => (x.ads || []).map((a) => a.t)));
  const adPlayingWhileHidden = d.samples.some(
    (x) => x.ima && x.ima !== "absent" && x.ima.display === "none" && (x.ads || []).some((a) => !a.paused),
  );
  rows.push({
    run: `${d.scenario}-${d.runNo}`,
    adLoadingMs,
    firstAdPlayingMs: s.firstAdPlayingMs,
    adDurations: s.adDurations.join("/"),
    adMaxT,
    mainFirstPlayingMs: s.mainFirstPlayingMs,
    mainStartAfterAdLoadingMs: s.mainFirstPlayingMs != null && adLoadingMs != null ? s.mainFirstPlayingMs - adLoadingMs : null,
    finalMain: s.finalMain,
    lastVjsClass: lastCls,
    adMutedEver: s.adMutedEver,
    adPlayedWhileDisconnected: s.adPlayedWhileDisconnected,
    adPlayingWhileHidden,
    removals,
    pauseAdWhenPaused: s.pauseAdVisibleWhenPaused ?? null,
    resumeAdvanced: s.resumeAdvanced,
    pageErrors: s.pageErrors,
    consoleErrorTexts: [...new Set(d.console.filter((m) => m.type !== "warning").map((m) => m.text.split("\n")[0].slice(0, 120)))],
    ptWarnings: [...new Set(d.console.filter((m) => /VIDEOJS|ima/i.test(m.text) && m.type === "warning").map((m) => m.text.split("\n")[0].slice(0, 120)))].filter((t) => !/deprecated/.test(t)),
    vjsClassTimeline: s.vjsClassTimeline,
    adRequestCount: s.adRequestCount,
    gampadAds: d.network.adRequests.filter((x) => /gampad\/ads/.test(x.url)).map((x) => x.ms),
  });
}
writeFileSync(new URL("./runs-summary.json", import.meta.url).pathname, JSON.stringify(rows, null, 2));
console.log("| run | ad-loading 起 | 廣告開始播 | 廣告長度 | 廣告最大 t | 主片開始播 | 主片-ad-loading | 結束時主片 | 最後 vjs class | 移除 | 暫停廣告 | 恢復播放 |");
console.log("|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const r of rows) {
  const fm = r.finalMain ? `${r.finalMain.paused ? "paused" : "playing"} t=${r.finalMain.t}` : "-";
  console.log(
    `| ${r.run} | ${r.adLoadingMs} | ${r.firstAdPlayingMs} | ${r.adDurations || "-"} | ${r.adMaxT} | ${r.mainFirstPlayingMs} | ${r.mainStartAfterAdLoadingMs} | ${fm} | ${r.lastVjsClass} | ${r.removals.length} | ${r.pauseAdWhenPaused} | ${r.resumeAdvanced} |`,
  );
}
for (const r of rows) {
  console.log(`\n## ${r.run}`);
  console.log("class:", r.vjsClassTimeline.join(" → "));
  console.log("removals:", r.removals.join("; "));
  console.log("muted/disconnected/hiddenPlaying:", r.adMutedEver, r.adPlayedWhileDisconnected, r.adPlayingWhileHidden);
  console.log("pageErrors:", r.pageErrors, "consoleErrors:", r.consoleErrorTexts);
  console.log("player warnings:", r.ptWarnings);
  console.log("gampad/ads ms:", r.gampadAds.join(","));
}
