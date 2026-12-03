import { mergeStreams } from "./core.js";
import { acgsecrets } from "./providers/acgsecrets.js";
import { animeLibrary } from "./providers/anime-library.js";

export function createService(cache, request, providers = { acgsecrets, library: animeLibrary }) {
  const running = new Map();
  return (anime, settings, force = false) => {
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
      // Persist the attempt before any traffic, including negative/error results.
      const stored = cache.set(anime.slug, data);
      if (!stored && !force)
        throw new Error("localStorage 無法寫入；已停止自動查詢。可手動重新查詢，但關閉分頁後可能無法保留結果。");
      const enabled = Object.entries(providers).filter(([id]) => settings[id]);
      const results = await Promise.allSettled(enabled.map(([, provider]) => provider(anime, request)));
      const streams = [...data.streams];
      for (let i = 0; i < results.length; i++) {
        const result = results[i];
        if (result.status === "fulfilled") {
          streams.push(...result.value.streams);
          data.providers.push({ id: enabled[i][0], status: "ok", ...result.value, streams: undefined });
        } else {
          data.providers.push({
            id: enabled[i][0],
            status: "error",
            note: String(result.reason?.message || "查詢失敗"),
          });
          // A failed refresh must not erase previously reported data.
          const providerName = enabled[i][0] === "acgsecrets" ? "ACG Secrets" : "Anime Library";
          streams.push(
            ...(previous?.streams || [])
              .filter((s) => !s.manual && s.sources.some((source) => source.provider === providerName))
              .map((s) => ({ ...s, stale: true })),
          );
        }
      }
      data.streams = mergeStreams(streams);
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
