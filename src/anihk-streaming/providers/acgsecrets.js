import { matchScore, parseHtml, streamRecord } from "../core.js";
import { REGIONS, safeUrl } from "../config.js";
const ORIGIN = "https://acgsecrets.hk";
export function parseAcgDetail(doc, url, score) {
  const streams = [];
  for (const group of doc.querySelectorAll(".anime_streams")) {
    const name = group.querySelector(".stream-area")?.textContent.trim();
    const region = Object.keys(REGIONS).find((key) => REGIONS[key] === name) || "UNKNOWN";
    const holder = [...group.querySelectorAll(".stream-agents a")].map((a) => a.textContent.trim()).join("、") || null;
    for (const a of group.querySelectorAll("a.stream-site[href]")) {
      streams.push(
        streamRecord({
          url: a.getAttribute("href"),
          label: a.textContent.trim(),
          region,
          holder,
          provider: "ACG Secrets",
          source: url,
          score,
        }),
      );
    }
  }
  return streams.filter(Boolean);
}
export async function acgsecrets(anime, request) {
  if (!anime.year || !anime.season) return { streams: [], note: "缺少首播季度，請使用手動來源搜尋" };
  const month = { winter: "01", spring: "04", summer: "07", fall: "10" }[anime.season];
  const url = `${ORIGIN}/bangumi/${anime.year}${month}/`;
  const doc = parseHtml(await request(url));
  const candidates = [];
  for (const block of doc.querySelectorAll(".acgs-anime-block")) {
    const names = [...block.querySelectorAll(".entity_localized_name,.entity_original_name")].map((e) =>
      e.textContent.trim(),
    );
    if (!names.length) continue;
    const score = matchScore(anime, { titles: names, year: anime.year });
    if (score >= 80) {
      const a = [...block.querySelectorAll("a[href]")].find((e) => /\/anime\/\d+\//.test(e.getAttribute("href")));
      candidates.push({
        score,
        names,
        url: a ? safeUrl(new URL(a.getAttribute("href"), ORIGIN).href, ["acgsecrets.hk"]) : null,
      });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  if (!best?.url) return { streams: [], note: "本季度尚未找到相符作品" };
  if (best.score < 95 || (candidates[1]?.score === best.score && candidates[1].url !== best.url))
    return { streams: [], note: "作品配對待確認", candidates: candidates.slice(0, 5) };
  const detail = parseHtml(await request(best.url));
  const titles = [
    detail.querySelector("h1")?.textContent.trim(),
    detail.querySelector(".entity_original_name")?.textContent.trim(),
  ].filter(Boolean);
  const score = matchScore(anime, { titles });
  if (score < 95) return { streams: [], note: "詳細頁作品名稱不符，未採用連結" };
  return { streams: parseAcgDetail(detail, best.url, score), note: "已讀取公開季度表與作品頁", url: best.url };
}
