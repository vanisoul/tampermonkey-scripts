import { mergeStreams } from "./core.js";
import { PROVIDER_NAMES } from "./config.js";
import { acgsecrets } from "./providers/acgsecrets.js";
import { animeLibrary } from "./providers/anime-library.js";
import { OFFICIAL_PROVIDERS, hasPlatform } from "./providers/official.js";

const DEFAULT_PROVIDERS = { acgsecrets, library: animeLibrary };
export function createService(
  cache,
  request,
  providers = DEFAULT_PROVIDERS,
  fallbacks = providers === DEFAULT_PROVIDERS ? OFFICIAL_PROVIDERS : {},
) {
  const running = new Map();
  return (anime, settings, force = false, progress = () => {}) => {
    if (running.has(anime.slug)) return running.get(anime.slug);
    const execute = async () => {
      let previous = null;
      try {
        previous = cache.get(anime.slug);
      } catch (error) {
        if (!force) throw error;
      }
      if (previous && !force) return { data: previous, stored: true, cached: true };
      const data = {
        schemaVersion: 1,
        anime,
        fetchedAt: new Date().toISOString(),
        streams: previous?.streams.filter((s) => s.manual) || [],
        providers: [],
        pending: true,
      };
      const stored = cache.set(anime.slug, data);
      if (!stored && !force)
        throw new Error("localStorage 無法寫入；已停止自動查詢。可手動重新查詢，但關閉分頁後可能無法保留結果。");
      const collect = async (entries, target) => {
        const results = await Promise.allSettled(entries.map(([, provider]) => provider(target, request)));
        const streams = [...data.streams];
        for (let i = 0; i < results.length; i++) {
          const id = entries[i][0];
          const result = results[i];
          if (result.status === "fulfilled") {
            streams.push(...result.value.streams);
            data.providers.push({ id, status: "ok", ...result.value, streams: undefined });
          } else {
            data.providers.push({ id, status: "error", note: String(result.reason?.message || "查詢失敗") });
            streams.push(
              ...(previous?.streams || [])
                .filter((s) => !s.manual && s.sources.some((source) => source.provider === PROVIDER_NAMES[id]))
                .map((s) => ({ ...s, stale: true })),
            );
          }
        }
        data.streams = mergeStreams(streams);
      };
      await collect(
        Object.entries(providers).filter(([id]) => settings[id]),
        anime,
      );
      cache.set(anime.slug, data);
      progress(data);
      const titles = [...new Set([...anime.titles, ...data.providers.flatMap((p) => p.aliases || [])])];
      const missing = Object.entries(fallbacks).filter(([id]) => !hasPlatform(data.streams, id));
      await collect(missing, { ...anime, titles });
      data.pending = false;
      return { data, stored: cache.set(anime.slug, data), cached: false };
    };
    const work = (
      globalThis.navigator?.locks ? navigator.locks.request(`anihk-se:${anime.slug}`, execute) : execute()
    ).finally(() => running.delete(anime.slug));
    running.set(anime.slug, work);
    return work;
  };
}
