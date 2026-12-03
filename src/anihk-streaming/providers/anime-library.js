import { matchScore, parseHtml, structuredAnime, streamRecord } from "../core.js";
import { REGIONS } from "../config.js";
const ORIGIN = "https://anime.kaistarstudio.me";
export function parseLibraryDetail(doc, url, score) {
  const heading = [...doc.querySelectorAll("h2")].find((h) => h.textContent.trim() === "線上觀看");
  if (!heading) return [];
  return [...heading.closest("section").querySelectorAll("a[href]")]
    .map((a) => {
      const regionName = a.querySelector("span:last-child")?.textContent.trim();
      const region = Object.keys(REGIONS).find((key) => REGIONS[key] === regionName) || "UNKNOWN";
      return streamRecord({
        url: a.getAttribute("href"),
        label: a.textContent.trim(),
        region,
        provider: "Anime Library",
        source: url,
        score,
      });
    })
    .filter(Boolean);
}
export async function animeLibrary(anime, request) {
  const query = new URLSearchParams({ q: anime.titles[0], page: "1", per_page: "40" });
  const data = JSON.parse(await request(`${ORIGIN}/api/anime/summaries?${query}`));
  if (!Array.isArray(data.items)) throw new Error("搜尋資料格式已改變");
  const matches = data.items
    .map((item) => ({ ...item, score: matchScore(anime, { titles: [item.name], year: item.season_year }) }))
    .filter((item) => item.score >= 80)
    .sort((a, b) => b.score - a.score);
  const best = matches[0];
  if (!best || !Number.isInteger(best.id)) return { streams: [], note: "尚未找到相符作品" };
  if (best.score < 95 || matches[1]?.score === best.score)
    return {
      streams: [],
      note: "作品配對待確認",
      candidates: matches.slice(0, 5).map((x) => ({ names: [x.name], score: x.score, url: `${ORIGIN}/anime/${x.id}` })),
    };
  const url = `${ORIGIN}/anime/${best.id}`;
  const doc = parseHtml(await request(url));
  const meta = structuredAnime(doc);
  const score = matchScore(anime, {
    titles: [meta?.name || doc.querySelector("h1")?.textContent.trim(), ...[meta?.alternateName || []].flat()].filter(
      Boolean,
    ),
    year: Number(meta?.datePublished?.slice(0, 4)) || null,
  });
  if (score < 95) return { streams: [], note: "詳細頁作品名稱不符，未採用連結" };
  return {
    streams: parseLibraryDetail(doc, url, score),
    note: "已讀取公開搜尋與作品頁",
    aliases: [meta?.alternateName || []].flat().filter((title) => typeof title === "string"),
    url,
  };
}
