import { PREFIX, safeUrl, SOURCE_HOSTS, platformFor, urlType } from "./config.js";

const digits = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
function number(value) {
  return Number(value) || digits[value] || null;
}
export function identity(title) {
  let text = String(title || "")
    .normalize("NFKC")
    .toLowerCase();
  let season = 1;
  text = text.replace(
    /第\s*([一二三四五六七八九十\d]+)\s*[季期]|\bseason\s*(\d+)|\b(\d+)(?:st|nd|rd|th)\s*season\b|\bs(\d+)\b/g,
    (_, a, b, c, d) => {
      season = number(a || b || c || d);
      return " ";
    },
  );
  let part = null;
  text = text.replace(
    /\b(?:part|cour)\s*(\d+)|\b(\d+)(?:st|nd|rd|th)\s*cour\b|第\s*([一二三四五六七八九十\d]+)\s*(?:部分|季度)|([上下前後])半(?:部)?/g,
    (_, a, b, c, d) => {
      part = d ? (/上|前/.test(d) ? 1 : 2) : number(a || b || c);
      return " ";
    },
  );
  const type = /劇場版|映画|\bmovie\b|\bfilm\b/.test(text) ? "movie" : /\bova\b|\boad\b/.test(text) ? "ova" : "series";
  const remake = /重製|remake/.test(text);
  return { season, part, type, remake, base: text.replace(/[\p{P}\p{S}\s]/gu, "") };
}
export function matchScore(a, b) {
  let best = 0;
  for (const x of a.titles || [])
    for (const y of b.titles || []) {
      const left = identity(x);
      const right = identity(y);
      if (
        left.season !== right.season ||
        left.part !== right.part ||
        left.type !== right.type ||
        left.remake !== right.remake
      )
        continue;
      if (!left.base || !right.base) continue;
      if (a.year && b.year && a.year !== b.year) continue;
      if (left.base === right.base) best = Math.max(best, 100);
      else {
        const grams = (s) => new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)));
        const l = grams(left.base);
        const r = grams(right.base);
        const overlap = [...l].filter((g) => r.has(g)).length;
        best = Math.max(best, Math.min(94, Math.round((200 * overlap) / (l.size + r.size || 1))));
      }
    }
  return best;
}
export function parseHtml(html) {
  return new DOMParser().parseFromString(html, "text/html");
}
export function structuredAnime(doc) {
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const data = JSON.parse(script.textContent);
      const nodes = Array.isArray(data) ? data : data["@graph"] || [data];
      const found = nodes.find((x) => ["TVSeries", "Movie", "TVSeason"].includes(x["@type"]));
      if (found) return found;
    } catch {
      /* Ignore unrelated malformed site metadata. */
    }
  }
  return null;
}
export function readAnime(doc, slug) {
  const data = structuredAnime(doc);
  const title = data?.name || doc.querySelector("h1")?.textContent?.trim();
  if (!title) return null;
  const aliases = [data?.alternateName || []].flat();
  const info = doc.querySelector("#basic-info")?.textContent || "";
  const year = Number(data?.datePublished?.slice(0, 4) || info.match(/(20\d{2})年/)?.[1]) || null;
  const season = info.match(/(春|夏|秋|冬)季/)?.[1];
  return {
    slug,
    titles: [title, ...aliases].filter((x) => typeof x === "string" && x),
    year,
    season: { 春: "spring", 夏: "summer", 秋: "fall", 冬: "winter" }[season] || null,
  };
}
export function streamRecord({ url, label, region, holder = null, provider, source, score }) {
  const platform = platformFor(url, label);
  if (!platform) return null;
  const clean = safeUrl(url, platform.domains);
  const type = urlType(clean);
  return {
    platformId: platform.id,
    platformName: platform.name,
    regions: [region || "UNKNOWN"],
    licenseHolder: holder,
    url: clean,
    urlType: type,
    status:
      score >= 95 && platform.id !== "youtube" && !platform.domains.includes("youtube.com")
        ? "source_reported"
        : "candidate",
    matchScore: score,
    sources: [{ provider, url: source, fetchedAt: new Date().toISOString(), licenseHolder: holder }],
    manual: false,
    checkedAt: null,
  };
}
export function mergeStreams(streams) {
  const merged = new Map();
  for (const stream of streams.filter(Boolean)) {
    const key = `${stream.platformId}|${[...stream.regions].sort()}|${stream.url}`;
    const old = merged.get(key);
    if (!old) merged.set(key, { ...stream, sources: [...stream.sources] });
    else {
      old.sources = [
        ...new Map(
          [...old.sources, ...stream.sources].map((s) => [`${s.provider}|${s.url}|${s.licenseHolder}`, s]),
        ).values(),
      ];
      old.manual ||= stream.manual;
      old.matchScore = Math.max(old.matchScore, stream.matchScore);
      old.conflict = new Set(old.sources.map((s) => s.licenseHolder).filter(Boolean)).size > 1;
    }
  }
  return [...merged.values()].sort((a, b) => Number(b.manual) - Number(a.manual));
}
export function validCache(value, slug) {
  if (
    !value ||
    value.schemaVersion !== 1 ||
    value.anime?.slug !== slug ||
    !Array.isArray(value.streams) ||
    !Array.isArray(value.providers) ||
    typeof value.fetchedAt !== "string"
  )
    return false;
  const string = (v) => typeof v === "string" && v.length <= 2000;
  if (!Number.isFinite(Date.parse(value.fetchedAt)) || value.streams.length > 500 || value.providers.length > 10)
    return false;
  if (
    !value.providers.every(
      (p) =>
        p &&
        string(p.id) &&
        string(p.note) &&
        (!p.candidates ||
          (Array.isArray(p.candidates) &&
            p.candidates.length <= 10 &&
            p.candidates.every(
              (c) =>
                c &&
                Array.isArray(c.names) &&
                c.names.every(string) &&
                Number.isFinite(c.score) &&
                safeUrl(c.url, SOURCE_HOSTS),
            ))),
    )
  )
    return false;
  return value.streams.every(
    (s) =>
      s &&
      string(s.platformId) &&
      string(s.platformName) &&
      platformFor(s.url) &&
      Number.isFinite(s.matchScore) &&
      typeof s.manual === "boolean" &&
      ["series", "episode", "playlist", "redirect", "search", "homepage", "unknown"].includes(s.urlType) &&
      ["source_reported", "candidate", "unknown", "unavailable"].includes(s.status) &&
      Array.isArray(s.regions) &&
      s.regions.length > 0 &&
      s.regions.every((r) => typeof r === "string" && /^[A-Z]{2,10}$/.test(r)) &&
      Array.isArray(s.sources) &&
      s.sources.every(
        (p) => p && string(p.provider) && safeUrl(p.url, SOURCE_HOSTS) && (!p.licenseHolder || string(p.licenseHolder)),
      ),
  );
}
export function createCache(storage) {
  const memory = new Map();
  return {
    get(slug) {
      if (memory.has(slug)) return memory.get(slug);
      let raw;
      try {
        raw = storage.getItem(PREFIX + slug);
      } catch {
        throw new Error("localStorage 無法讀取；已停止自動查詢，請允許儲存後再試。");
      }
      if (!raw) return null;
      try {
        const value = JSON.parse(raw);
        if (validCache(value, slug)) {
          memory.set(slug, value);
          return value;
        }
      } catch {
        /* Preserve invalid data; never silently crawl again. */
      }
      throw new Error("快取格式不相容或已損毀，請手動按「重新查詢」。");
    },
    set(slug, value) {
      memory.set(slug, value);
      try {
        storage.setItem(PREFIX + slug, JSON.stringify(value));
        return true;
      } catch {
        return false;
      }
    },
    clear() {
      for (let i = storage.length - 1; i >= 0; i--) {
        const key = storage.key(i);
        if (key?.startsWith(PREFIX)) storage.removeItem(key);
      }
      memory.clear();
    },
  };
}
