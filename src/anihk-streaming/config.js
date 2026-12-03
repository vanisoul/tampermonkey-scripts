export const PREFIX = "anihk:stream:v1:";
export const REGIONS = {
  TW: "台灣",
  HK: "香港",
  MO: "澳門",
  JP: "日本",
  CN: "中國大陸",
  SEA: "東南亞",
  GLOBAL: "全球",
  UNKNOWN: "地區未知",
};
export const PLATFORMS = [
  ["bahamut", "巴哈姆特動畫瘋", ["ani.gamer.com.tw"]],
  ["muse_tw", "Muse 木棉花台灣", ["youtube.com", "youtu.be"]],
  ["muse_hk", "Muse 木棉花香港", ["youtube.com", "youtu.be"]],
  ["muse_asia", "Muse Asia", ["youtube.com", "youtu.be"]],
  ["anione", "Ani-One Asia", ["youtube.com", "youtu.be"]],
  ["netflix", "Netflix", ["netflix.com"]],
  ["crunchyroll", "Crunchyroll", ["crunchyroll.com"]],
  ["bilibili", "bilibili", ["bilibili.com", "bilibili.tv"]],
  ["myvideo", "MyVideo", ["myvideo.net.tw"]],
  ["friday", "friDay 影音", ["video.friday.tw"]],
  ["hami", "Hami Video", ["hamivideo.hinet.net"]],
  ["disneyplus", "Disney+", ["disneyplus.com"]],
  ["primevideo", "Prime Video", ["primevideo.com"]],
  ["viu", "Viu", ["viu.com"]],
  ["abema", "ABEMA", ["abema.tv"]],
  ["unext", "U-NEXT", ["video.unext.jp"]],
].map(([id, name, domains]) => ({ id, name, domains }));
export const SOURCE_HOSTS = ["acgsecrets.hk", "anime.kaistarstudio.me"];
export const DEFAULT_SETTINGS = { acgsecrets: true, library: true, hideCandidates: false, showAdSlot: false };
export function safeUrl(value, hosts) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return null;
    if (!hosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) return null;
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}
export function platformFor(url, label = "") {
  const matches = PLATFORMS.filter((p) => safeUrl(url, p.domains));
  if (matches.length === 1) return matches[0];
  return (
    matches.find((p) => label.toLowerCase().includes(p.name.toLowerCase())) ||
    matches.find((p) => label.toLowerCase().includes(p.id.replaceAll("_", " "))) ||
    (matches.length ? { id: "youtube", name: "YouTube（頻道待確認）", domains: ["youtube.com", "youtu.be"] } : null)
  );
}
export function urlType(value) {
  const u = new URL(value);
  if (u.pathname === "/") return "homepage";
  if (/search|results/i.test(u.pathname) || u.searchParams.has("search_query")) return "search";
  if (u.hostname === "ani.gamer.com.tw") {
    if (/\/animeRef\.php$/.test(u.pathname) && /^\d+$/.test(u.searchParams.get("sn") || "")) return "series";
    if (/\/animeVideo\.php$/.test(u.pathname) && /^\d+$/.test(u.searchParams.get("sn") || "")) return "episode";
  }
  if (/youtube\.com$/.test(u.hostname) || u.hostname === "youtu.be") return "unknown";
  if (/\/(title|series|detail|details|play|watch|video|videos|bangumi)\//i.test(u.pathname)) return "series";
  return "unknown";
}
