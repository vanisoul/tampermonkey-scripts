import { matchScore, parseHtml, streamRecord } from "../core.js";
import { safeUrl, YOUTUBE_CHANNELS } from "../config.js";

export function isPlayable(stream) {
  return (
    ["series", "episode", "playlist"].includes(stream.urlType) && (stream.status === "source_reported" || stream.manual)
  );
}
export function hasPlatform(streams, id) {
  return streams.some(
    (s) =>
      isPlayable(s) && (id === "youtube" ? Boolean(safeUrl(s.url, ["youtube.com", "youtu.be"])) : s.platformId === id),
  );
}
function reported(url, label, provider, type) {
  const record = streamRecord({ url, label, region: "UNKNOWN", provider, source: url, score: 100 });
  if (!record) return null;
  record.status = "source_reported";
  record.urlType = type;
  return record;
}
export function parseBahamut(doc, anime) {
  return [...doc.querySelectorAll("a.theme-list-main[href]")]
    .map((a) => {
      const title = a.querySelector(".theme-name")?.textContent.trim();
      const year = Number(a.querySelector(".theme-time")?.textContent.match(/(20\d{2})/)?.[1]) || null;
      if (matchScore(anime, { titles: [title], year }) < 95) return null;
      const url = safeUrl(new URL(a.getAttribute("href"), "https://ani.gamer.com.tw/").href, ["ani.gamer.com.tw"]);
      if (!url || !/\/animeRef\.php\?sn=\d+$/.test(url)) return null;
      return reported(url, "巴哈姆特動畫瘋", "巴哈姆特動畫瘋", "series");
    })
    .filter(Boolean)
    .slice(0, 1);
}
export async function bahamut(anime, request) {
  const url = `https://ani.gamer.com.tw/search.php?${new URLSearchParams({ keyword: anime.titles[0] })}`;
  const doc = parseHtml(await request(url));
  return { streams: parseBahamut(doc, anime), note: "已搜尋動畫瘋公開作品列表；地區未確認", url };
}
export function youtubeData(doc) {
  for (const script of doc.querySelectorAll("script")) {
    const text = script.textContent.trim();
    if (!text.startsWith("var ytInitialData = ")) continue;
    const start = text.indexOf("{");
    try {
      return JSON.parse(text.slice(start, text.lastIndexOf("}") + 1));
    } catch {
      /* Never evaluate site scripts. */
    }
  }
  return null;
}
export function youtubeTitle(title) {
  if (/\bPV\d*\b|trailer|teaser|shorts|預告|宣傳|精華|剪輯|解說|解析|反應|reaction|片頭|片尾|主題曲/i.test(title))
    return null;
  const clean = title
    .replace(/^【(?:全集馬拉松|全集線上看|全集)】\s*/, "")
    .split(/[｜|]/)[0]
    .trim();
  // Only an explicit episode/full-season publication is accepted, never a title mention.
  const episode = clean.match(/\s*第\s*\d+(?:\s*[-~～]\s*\d+)?\s*[話集]/);
  return episode ? clean.slice(0, episode.index).trim() : null;
}
export function parseYoutube(data, anime) {
  const rows = [];
  const walk = (value) => {
    if (!value || typeof value !== "object") return;
    if (value.videoRenderer) rows.push(value.videoRenderer);
    for (const child of Object.values(value)) if (typeof child === "object") walk(child);
  };
  walk(data);
  const found = [];
  for (const row of rows) {
    const owner = row.ownerText?.runs?.[0] || row.longBylineText?.runs?.[0];
    const channel = YOUTUBE_CHANNELS.find((c) => c.id === owner?.navigationEndpoint?.browseEndpoint?.browseId);
    if (!channel || !/^[\w-]{11}$/.test(row.videoId || "")) continue;
    const title = row.title?.simpleText || row.title?.runs?.map((r) => r.text).join("") || "";
    const seriesTitle = youtubeTitle(title);
    if (!seriesTitle || matchScore(anime, { titles: [seriesTitle] }) < 95) continue;
    const record = reported(`https://www.youtube.com/watch?v=${row.videoId}`, channel.name, "YouTube", "episode");
    if (!record) continue;
    record.platformId = channel.platformId;
    record.platformName = channel.name;
    record.channelId = channel.id;
    found.push(record);
  }
  // One entry per official channel is enough for the unobtrusive link list.
  return [...new Map(found.map((record) => [record.channelId, record])).values()];
}
export async function youtube(anime, request) {
  const url = `https://www.youtube.com/results?${new URLSearchParams({ search_query: `${anime.titles[0]} 動畫 線上看` })}`;
  const doc = parseHtml(await request(url));
  const data = youtubeData(doc);
  if (!data) return { streams: [], note: "YouTube 未提供可解析的公開搜尋資料，請手動搜尋", url };
  return { streams: parseYoutube(data, anime), note: "已比對官方頻道 ID、作品季數與正片標題；地區未確認", url };
}
export async function crunchyroll(anime, request) {
  const english = anime.titles.find((title) => /^[\x20-\x7e]+$/.test(title)) || anime.slug.replaceAll("-", " ");
  const url = `https://www.crunchyroll.com/search?${new URLSearchParams({ q: english })}`;
  let html;
  try {
    html = await request(url);
  } catch (error) {
    if ([401, 403, 429].includes(error.status))
      return { streams: [], note: "Crunchyroll 限制自動存取，請手動開啟官方搜尋", url };
    throw error;
  }
  const doc = parseHtml(html);
  const text = doc.body?.textContent || "";
  if (/security verification|just a moment|cf-chl|captcha|verify you are|turnstile/i.test(text))
    return { streams: [], note: "Crunchyroll 要求安全驗證，已停止自動查詢；可手動開啟官方搜尋", url };
  // Public search currently requires client rendering. Do not invent an authenticated API or selectors.
  return { streams: [], note: "Crunchyroll 公開頁面沒有可確認的作品結果；可手動開啟官方搜尋", url };
}
export const OFFICIAL_PROVIDERS = { bahamut, youtube, crunchyroll };
