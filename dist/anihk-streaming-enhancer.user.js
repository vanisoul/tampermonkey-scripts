// ==UserScript==
// @name         ANIHK Streaming Enhancer
// @namespace    anihk-streaming-enhancer
// @version      0.1.0
// @description  整合正版觀看平台與地區資料，永久本地快取並支援手動重抓
// @match        https://anihk.com/*
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @connect      acgsecrets.hk
// @connect      anime.kaistarstudio.me
// @noframes
// ==/UserScript==

(() => {
  // src/anihk-streaming/config.js
  var PREFIX = "anihk:stream:v1:";
  var REGIONS = {
    TW: "台灣",
    HK: "香港",
    MO: "澳門",
    JP: "日本",
    CN: "中國大陸",
    SEA: "東南亞",
    GLOBAL: "全球",
    UNKNOWN: "地區未知"
  };
  var PLATFORMS = [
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
    ["unext", "U-NEXT", ["video.unext.jp"]]
  ].map(([id, name, domains]) => ({ id, name, domains }));
  var SOURCE_HOSTS = ["acgsecrets.hk", "anime.kaistarstudio.me"];
  var DEFAULT_SETTINGS = { acgsecrets: true, library: true, hideCandidates: false, showAdSlot: true };
  function safeUrl(value, hosts) {
    try {
      const url = new URL(value);
      if (url.protocol !== "https:" || url.username || url.password || url.port && url.port !== "443")
        return null;
      if (!hosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`)))
        return null;
      url.hash = "";
      return url.href;
    } catch {
      return null;
    }
  }
  function platformFor(url, label = "") {
    const matches = PLATFORMS.filter((p) => safeUrl(url, p.domains));
    if (matches.length === 1)
      return matches[0];
    return matches.find((p) => label.toLowerCase().includes(p.name.toLowerCase())) || matches.find((p) => label.toLowerCase().includes(p.id.replaceAll("_", " "))) || (matches.length ? { id: "youtube", name: "YouTube（頻道待確認）", domains: ["youtube.com", "youtu.be"] } : null);
  }
  function urlType(value) {
    const u = new URL(value);
    if (u.pathname === "/")
      return "homepage";
    if (/search|results/i.test(u.pathname) || u.searchParams.has("search_query"))
      return "search";
    if (u.hostname === "ani.gamer.com.tw") {
      if (/\/animeRef\.php$/.test(u.pathname) && /^\d+$/.test(u.searchParams.get("sn") || ""))
        return "series";
      if (/\/animeVideo\.php$/.test(u.pathname) && /^\d+$/.test(u.searchParams.get("sn") || ""))
        return "episode";
    }
    if (/youtube\.com$/.test(u.hostname) || u.hostname === "youtu.be")
      return "unknown";
    if (/\/(title|series|detail|details|play|watch|video|videos|bangumi)\//i.test(u.pathname))
      return "series";
    return "unknown";
  }

  // src/anihk-streaming/core.js
  var digits = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  function number(value) {
    return Number(value) || digits[value] || null;
  }
  function identity(title) {
    let text = String(title || "").normalize("NFKC").toLowerCase();
    let season = 1;
    text = text.replace(/第\s*([一二三四五六七八九十\d]+)\s*[季期]|\bseason\s*(\d+)|\b(\d+)(?:st|nd|rd|th)\s*season\b|\bs(\d+)\b/g, (_, a, b, c, d) => {
      season = number(a || b || c || d);
      return " ";
    });
    let part = null;
    text = text.replace(/\b(?:part|cour)\s*(\d+)|\b(\d+)(?:st|nd|rd|th)\s*cour\b|第\s*([一二三四五六七八九十\d]+)\s*(?:部分|季度)|([上下前後])半(?:部)?/g, (_, a, b, c, d) => {
      part = d ? /上|前/.test(d) ? 1 : 2 : number(a || b || c);
      return " ";
    });
    const type = /劇場版|映画|\bmovie\b|\bfilm\b/.test(text) ? "movie" : /\bova\b|\boad\b/.test(text) ? "ova" : "series";
    const remake = /重製|remake/.test(text);
    return { season, part, type, remake, base: text.replace(/[\p{P}\p{S}\s]/gu, "") };
  }
  function matchScore(a, b) {
    let best = 0;
    for (const x of a.titles || [])
      for (const y of b.titles || []) {
        const left = identity(x);
        const right = identity(y);
        if (left.season !== right.season || left.part !== right.part || left.type !== right.type || left.remake !== right.remake)
          continue;
        if (!left.base || !right.base)
          continue;
        if (a.year && b.year && a.year !== b.year)
          continue;
        if (left.base === right.base)
          best = Math.max(best, 100);
        else {
          const grams = (s) => new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)));
          const l = grams(left.base);
          const r = grams(right.base);
          const overlap = [...l].filter((g) => r.has(g)).length;
          best = Math.max(best, Math.min(94, Math.round(200 * overlap / (l.size + r.size || 1))));
        }
      }
    return best;
  }
  function parseHtml(html) {
    return new DOMParser().parseFromString(html, "text/html");
  }
  function structuredAnime(doc) {
    for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const data = JSON.parse(script.textContent);
        const nodes = Array.isArray(data) ? data : data["@graph"] || [data];
        const found = nodes.find((x) => ["TVSeries", "Movie", "TVSeason"].includes(x["@type"]));
        if (found)
          return found;
      } catch {}
    }
    return null;
  }
  function readAnime(doc, slug) {
    const data = structuredAnime(doc);
    const title = data?.name || doc.querySelector("h1")?.textContent?.trim();
    if (!title)
      return null;
    const aliases = [data?.alternateName || []].flat();
    const info = doc.querySelector("#basic-info")?.textContent || "";
    const year = Number(data?.datePublished?.slice(0, 4) || info.match(/(20\d{2})年/)?.[1]) || null;
    const season = info.match(/(春|夏|秋|冬)季/)?.[1];
    return {
      slug,
      titles: [title, ...aliases].filter((x) => typeof x === "string" && x),
      year,
      season: { 春: "spring", 夏: "summer", 秋: "fall", 冬: "winter" }[season] || null
    };
  }
  function streamRecord({ url, label, region, holder = null, provider, source, score }) {
    const platform = platformFor(url, label);
    if (!platform)
      return null;
    const clean = safeUrl(url, platform.domains);
    const type = urlType(clean);
    return {
      platformId: platform.id,
      platformName: platform.name,
      regions: [region || "UNKNOWN"],
      licenseHolder: holder,
      url: clean,
      urlType: type,
      status: score >= 95 && platform.id !== "youtube" && !platform.domains.includes("youtube.com") ? "source_reported" : "candidate",
      matchScore: score,
      sources: [{ provider, url: source, fetchedAt: new Date().toISOString(), licenseHolder: holder }],
      manual: false,
      checkedAt: null
    };
  }
  function mergeStreams(streams) {
    const merged = new Map;
    for (const stream of streams.filter(Boolean)) {
      const key = `${stream.platformId}|${[...stream.regions].sort()}|${stream.url}`;
      const old = merged.get(key);
      if (!old)
        merged.set(key, { ...stream, sources: [...stream.sources] });
      else {
        old.sources = [
          ...new Map([...old.sources, ...stream.sources].map((s) => [`${s.provider}|${s.url}|${s.licenseHolder}`, s])).values()
        ];
        old.manual ||= stream.manual;
        old.matchScore = Math.max(old.matchScore, stream.matchScore);
        old.conflict = new Set(old.sources.map((s) => s.licenseHolder).filter(Boolean)).size > 1;
      }
    }
    return [...merged.values()].sort((a, b) => Number(b.manual) - Number(a.manual));
  }
  function validCache(value, slug) {
    if (!value || value.schemaVersion !== 1 || value.anime?.slug !== slug || !Array.isArray(value.streams) || !Array.isArray(value.providers) || typeof value.fetchedAt !== "string")
      return false;
    const string = (v) => typeof v === "string" && v.length <= 2000;
    if (!Number.isFinite(Date.parse(value.fetchedAt)) || value.streams.length > 500 || value.providers.length > 10)
      return false;
    if (!value.providers.every((p) => p && string(p.id) && string(p.note) && (!p.candidates || Array.isArray(p.candidates) && p.candidates.length <= 10 && p.candidates.every((c) => c && Array.isArray(c.names) && c.names.every(string) && Number.isFinite(c.score) && safeUrl(c.url, SOURCE_HOSTS)))))
      return false;
    return value.streams.every((s) => s && string(s.platformId) && string(s.platformName) && platformFor(s.url) && Number.isFinite(s.matchScore) && typeof s.manual === "boolean" && ["series", "episode", "playlist", "redirect", "search", "homepage", "unknown"].includes(s.urlType) && ["source_reported", "candidate", "unknown", "unavailable"].includes(s.status) && Array.isArray(s.regions) && s.regions.length > 0 && s.regions.every((r) => typeof r === "string" && /^[A-Z]{2,10}$/.test(r)) && Array.isArray(s.sources) && s.sources.every((p) => p && string(p.provider) && safeUrl(p.url, SOURCE_HOSTS) && (!p.licenseHolder || string(p.licenseHolder))));
  }
  function createCache(storage) {
    const memory = new Map;
    return {
      get(slug) {
        if (memory.has(slug))
          return memory.get(slug);
        let raw;
        try {
          raw = storage.getItem(PREFIX + slug);
        } catch {
          throw new Error("localStorage 無法讀取；已停止自動查詢，請允許儲存後再試。");
        }
        if (!raw)
          return null;
        try {
          const value = JSON.parse(raw);
          if (validCache(value, slug)) {
            memory.set(slug, value);
            return value;
          }
        } catch {}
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
        for (let i = storage.length - 1;i >= 0; i--) {
          const key = storage.key(i);
          if (key?.startsWith(PREFIX))
            storage.removeItem(key);
        }
        memory.clear();
      }
    };
  }

  // src/anihk-streaming/request.js
  function createRequester(gmRequest = GM_xmlhttpRequest, { timeout = 15000, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    let active = 0;
    const queue = [];
    const drain = () => {
      while (active < 3 && queue.length)
        queue.shift()();
    };
    const once = (url) => new Promise((resolve, reject) => {
      queue.push(() => {
        active++;
        let handle;
        let finished = false;
        const finish = (error, result) => {
          if (finished)
            return;
          finished = true;
          clearTimeout(timer);
          active--;
          drain();
          if (error)
            reject(error);
          else
            resolve(result);
        };
        const timer = setTimeout(() => {
          finish(new Error("請求逾時"));
          handle?.abort();
        }, timeout);
        try {
          handle = gmRequest({
            method: "GET",
            url,
            anonymous: true,
            timeout,
            onload(response) {
              if (!safeUrl(response.finalUrl || url, SOURCE_HOSTS))
                return finish(new Error("來源轉址至未允許的網域"));
              if (response.status >= 200 && response.status < 300)
                finish(null, response.responseText);
              else {
                const error = new Error(`HTTP ${response.status}`);
                error.status = response.status;
                error.headers = response.responseHeaders;
                finish(error);
              }
            },
            onerror: () => finish(new Error("網路連線失敗")),
            ontimeout: () => finish(new Error("請求逾時")),
            onabort: () => finish(new Error("請求已取消"))
          });
        } catch (error) {
          finish(error);
        }
      });
      drain();
    });
    return async (url) => {
      if (!safeUrl(url, SOURCE_HOSTS))
        throw new Error("不允許的來源網址");
      for (let attempt = 0;; attempt++) {
        try {
          return await once(url);
        } catch (error) {
          const retryable = !error.status || error.status === 429 || error.status >= 500;
          if (!retryable || attempt >= 2)
            throw error;
          const retry = error.headers?.match(/^retry-after:\s*(.+)$/im)?.[1]?.trim();
          const delay = retry ? /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now() : 1000 * 2 ** attempt;
          if (!Number.isFinite(delay) || delay > 60000)
            throw error;
          await wait(Math.max(1000, delay));
        }
      }
    };
  }

  // src/anihk-streaming/providers/acgsecrets.js
  var ORIGIN = "https://acgsecrets.hk";
  function parseAcgDetail(doc, url, score) {
    const streams = [];
    for (const group of doc.querySelectorAll(".anime_streams")) {
      const name = group.querySelector(".stream-area")?.textContent.trim();
      const region = Object.keys(REGIONS).find((key) => REGIONS[key] === name) || "UNKNOWN";
      const holder = [...group.querySelectorAll(".stream-agents a")].map((a) => a.textContent.trim()).join("、") || null;
      for (const a of group.querySelectorAll("a.stream-site[href]")) {
        streams.push(streamRecord({
          url: a.getAttribute("href"),
          label: a.textContent.trim(),
          region,
          holder,
          provider: "ACG Secrets",
          source: url,
          score
        }));
      }
    }
    return streams.filter(Boolean);
  }
  async function acgsecrets(anime, request) {
    if (!anime.year || !anime.season)
      return { streams: [], note: "缺少首播季度，請使用手動來源搜尋" };
    const month = { winter: "01", spring: "04", summer: "07", fall: "10" }[anime.season];
    const url = `${ORIGIN}/bangumi/${anime.year}${month}/`;
    const doc = parseHtml(await request(url));
    const candidates = [];
    for (const block of doc.querySelectorAll(".acgs-anime-block")) {
      const names = [...block.querySelectorAll(".entity_localized_name,.entity_original_name")].map((e) => e.textContent.trim());
      if (!names.length)
        continue;
      const score = matchScore(anime, { titles: names, year: anime.year });
      if (score >= 80) {
        const a = [...block.querySelectorAll("a[href]")].find((e) => /\/anime\/\d+\//.test(e.getAttribute("href")));
        candidates.push({
          score,
          names,
          url: a ? safeUrl(new URL(a.getAttribute("href"), ORIGIN).href, ["acgsecrets.hk"]) : null
        });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    if (!best?.url)
      return { streams: [], note: "本季度尚未找到相符作品" };
    if (best.score < 95 || candidates[1]?.score === best.score && candidates[1].url !== best.url)
      return { streams: [], note: "作品配對待確認", candidates: candidates.slice(0, 5) };
    const detail = parseHtml(await request(best.url));
    const titles = [
      detail.querySelector("h1")?.textContent.trim(),
      detail.querySelector(".entity_original_name")?.textContent.trim()
    ].filter(Boolean);
    const score = matchScore(anime, { titles });
    if (score < 95)
      return { streams: [], note: "詳細頁作品名稱不符，未採用連結" };
    return { streams: parseAcgDetail(detail, best.url, score), note: "已讀取公開季度表與作品頁", url: best.url };
  }

  // src/anihk-streaming/providers/anime-library.js
  var ORIGIN2 = "https://anime.kaistarstudio.me";
  function parseLibraryDetail(doc, url, score) {
    const heading = [...doc.querySelectorAll("h2")].find((h) => h.textContent.trim() === "線上觀看");
    if (!heading)
      return [];
    return [...heading.closest("section").querySelectorAll("a[href]")].map((a) => {
      const regionName = a.querySelector("span:last-child")?.textContent.trim();
      const region = Object.keys(REGIONS).find((key) => REGIONS[key] === regionName) || "UNKNOWN";
      return streamRecord({
        url: a.getAttribute("href"),
        label: a.textContent.trim(),
        region,
        provider: "Anime Library",
        source: url,
        score
      });
    }).filter(Boolean);
  }
  async function animeLibrary(anime, request) {
    const query = new URLSearchParams({ q: anime.titles[0], page: "1", per_page: "40" });
    const data = JSON.parse(await request(`${ORIGIN2}/api/anime/summaries?${query}`));
    if (!Array.isArray(data.items))
      throw new Error("搜尋資料格式已改變");
    const matches = data.items.map((item) => ({ ...item, score: matchScore(anime, { titles: [item.name], year: item.season_year }) })).filter((item) => item.score >= 80).sort((a, b) => b.score - a.score);
    const best = matches[0];
    if (!best || !Number.isInteger(best.id))
      return { streams: [], note: "尚未找到相符作品" };
    if (best.score < 95 || matches[1]?.score === best.score)
      return {
        streams: [],
        note: "作品配對待確認",
        candidates: matches.slice(0, 5).map((x) => ({ names: [x.name], score: x.score, url: `${ORIGIN2}/anime/${x.id}` }))
      };
    const url = `${ORIGIN2}/anime/${best.id}`;
    const doc = parseHtml(await request(url));
    const meta = structuredAnime(doc);
    const score = matchScore(anime, {
      titles: [meta?.name || doc.querySelector("h1")?.textContent.trim(), ...[meta?.alternateName || []].flat()].filter(Boolean),
      year: Number(meta?.datePublished?.slice(0, 4)) || null
    });
    if (score < 95)
      return { streams: [], note: "詳細頁作品名稱不符，未採用連結" };
    return { streams: parseLibraryDetail(doc, url, score), note: "已讀取公開搜尋與作品頁", url };
  }

  // src/anihk-streaming/service.js
  function createService(cache, request, providers = { acgsecrets, library: animeLibrary }) {
    const running = new Map;
    return (anime, settings, force = false) => {
      if (running.has(anime.slug))
        return running.get(anime.slug);
      const execute = async () => {
        let previous = null;
        try {
          previous = cache.get(anime.slug);
        } catch (error) {
          if (!force)
            throw error;
        }
        if (previous && !force)
          return { data: previous, stored: true, cached: true };
        const data = {
          schemaVersion: 1,
          anime,
          fetchedAt: new Date().toISOString(),
          streams: previous?.streams.filter((s) => s.manual) || [],
          providers: [],
          pending: true
        };
        const stored = cache.set(anime.slug, data);
        if (!stored && !force)
          throw new Error("localStorage 無法寫入；已停止自動查詢。可手動重新查詢，但關閉分頁後可能無法保留結果。");
        const enabled = Object.entries(providers).filter(([id]) => settings[id]);
        const results = await Promise.allSettled(enabled.map(([, provider]) => provider(anime, request)));
        const streams = [...data.streams];
        for (let i = 0;i < results.length; i++) {
          const result = results[i];
          if (result.status === "fulfilled") {
            streams.push(...result.value.streams);
            data.providers.push({ id: enabled[i][0], status: "ok", ...result.value, streams: undefined });
          } else {
            data.providers.push({
              id: enabled[i][0],
              status: "error",
              note: String(result.reason?.message || "查詢失敗")
            });
            const providerName = enabled[i][0] === "acgsecrets" ? "ACG Secrets" : "Anime Library";
            streams.push(...(previous?.streams || []).filter((s) => !s.manual && s.sources.some((source) => source.provider === providerName)).map((s) => ({ ...s, stale: true })));
          }
        }
        data.streams = mergeStreams(streams);
        data.pending = false;
        return { data, stored: cache.set(anime.slug, data), cached: false };
      };
      const work = ((globalThis.navigator?.locks) ? navigator.locks.request(`anihk-se:${anime.slug}`, execute) : execute()).finally(() => running.delete(anime.slug));
      running.set(anime.slug, work);
      return work;
    };
  }

  // src/anihk-streaming/panel.js
  function element(tag, text, attrs = {}) {
    const node = document.createElement(tag);
    if (text)
      node.textContent = text;
    for (const [name, value] of Object.entries(attrs))
      node.setAttribute(name, value);
    return node;
  }
  function link(text, url, hosts) {
    const safe = safeUrl(url, hosts);
    return safe ? element("a", text, { href: safe, target: "_blank", rel: "noopener noreferrer", referrerpolicy: "no-referrer" }) : element("span", "來源網址無效");
  }
  function createPanel(host, actions) {
    const root = host.attachShadow({ mode: "open" });
    root.append(element("style", `
    :host{display:block;min-width:0;margin:0 0 28px;color:var(--text-1,#242637);font:14px/1.65 system-ui,"Microsoft JhengHei",sans-serif;color-scheme:light dark}
    *{box-sizing:border-box}section{background:var(--se-bg,#fff);border:1px solid var(--se-line,#e3e5eb);border-radius:18px;padding:20px;box-shadow:0 3px 16px #00000005}
    :host([data-dark]){--se-bg:#18181d;--se-line:#34343f;color:#eee}h2{font-size:20px;margin:0;font-weight:750}h3{font-size:15px;margin:18px 0 8px}p{margin:8px 0}.muted,small{color:inherit;opacity:.72}.bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:space-between}.buttons{display:flex;gap:8px;flex-wrap:wrap}
    button,a{font:inherit;min-height:40px;border-radius:9px;padding:7px 12px}button{cursor:pointer;border:1px solid var(--se-line,#d8dce6);color:inherit;background:transparent}button:hover,a:hover{background:#9575cd20}button:disabled{opacity:.5;cursor:wait}a{color:#8860cd;display:inline-block;text-decoration:none;overflow-wrap:anywhere}button:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid #a78bfa;outline-offset:2px}
    .card{border:1px solid var(--se-line,#e3e5eb);padding:12px;border-radius:12px;margin:8px 0}.badge{font-size:12px;padding:2px 7px;background:#8860cd19;border-radius:6px;display:inline-block}.error{color:#be6b29}.ad{margin-top:20px;padding:14px;border:1px dashed var(--se-line,#ccc);border-radius:10px;text-align:center;font-size:12px;opacity:.65}.status{padding:10px 0}details{margin-top:12px}summary{cursor:pointer;padding:7px 0}label{display:flex;gap:8px;align-items:center;margin:8px 0}input{min-height:24px}hr{border:0;border-top:1px solid var(--se-line,#ddd);margin:16px 0}
    @media(max-width:480px){section{padding:14px}.bar{align-items:flex-start}h2{font-size:18px}button,a{min-height:44px}}
  `));
    const section = element("section", "", { "aria-label": "正版觀看平台" });
    const header = element("div", "", { class: "bar" });
    const refresh = element("button", "↻ 重新查詢", { type: "button" });
    refresh.onclick = () => actions.refresh();
    header.append(element("h2", "正版觀看平台"), refresh);
    const status = element("div", "", { role: "status", "aria-live": "polite", class: "status" });
    const filters = element("div", "", { class: "buttons", "aria-label": "地區篩選" });
    const content = element("div");
    const footer = element("div", "", { class: "buttons" });
    for (const [label, action] of [
      ["搜尋更多平台", "search"],
      ["手動新增", "manual"],
      ["匯出 JSON", "export"],
      ["匯入 JSON", "import"]
    ]) {
      const button = element("button", label, { type: "button" });
      button.onclick = () => actions[action]();
      footer.append(button);
    }
    const settings = element("details");
    settings.append(element("summary", "設定與快取管理"));
    for (const [key, title] of [
      ["acgsecrets", "啟用 ACG Secrets"],
      ["library", "啟用 Anime Library"],
      ["hideCandidates", "隱藏待確認候選"],
      ["showAdSlot", "顯示廣告預留版位"]
    ]) {
      const label = element("label");
      const input = element("input", "", { type: "checkbox" });
      input.checked = actions.settings[key];
      input.onchange = () => actions.setting(key, input.checked);
      label.append(input, document.createTextNode(title));
      settings.append(label);
    }
    settings.append(element("p", "設定只影響下次手動查詢；已查過的作品不會自動重抓。", { class: "muted" }));
    const clear = element("button", "清除全部作品快取", { type: "button" });
    clear.onclick = actions.clear;
    settings.append(clear);
    const ad = element("aside", "廣告／贊助預留版位 · 尚未啟用廣告服務", { class: "ad", "aria-label": "廣告預留版位" });
    section.append(header, status, filters, content, element("hr"), footer, settings, ad);
    root.append(section);
    let current = null;
    let region = "ALL";
    const render = () => {
      content.replaceChildren();
      filters.replaceChildren();
      ad.hidden = !actions.settings.showAdSlot;
      if (!current)
        return;
      for (const [id, name] of [
        ["ALL", "全部"],
        ["TW", "台灣"],
        ["HK", "香港"],
        ["JP", "日本"],
        ["OTHER", "其他"]
      ]) {
        const button = element("button", name, { type: "button", "aria-pressed": String(region === id) });
        button.onclick = () => {
          region = id;
          render();
        };
        filters.append(button);
      }
      const streams = current.streams.filter((s) => !actions.settings.hideCandidates || s.status !== "candidate");
      const codes = [...new Set(streams.flatMap((s) => s.regions))].sort((a, b) => {
        const order = (x) => ({ TW: 0, HK: 1, JP: 2 })[x] ?? 3;
        return order(a) - order(b);
      });
      let count = 0;
      for (const code of codes) {
        if (region !== "ALL" && region !== code && !(region === "OTHER" && !["TW", "HK", "JP"].includes(code)))
          continue;
        content.append(element("h3", REGIONS[code] || code));
        for (const stream of streams.filter((s) => s.regions.includes(code))) {
          count++;
          const card = element("article", "", { class: "card" });
          const row = element("div", "", { class: "bar" });
          row.append(element("strong", stream.platformName), element("span", stream.manual ? "手動設定・未驗證" : stream.status === "source_reported" ? "第三方資料庫收錄" : "候選・待確認", { class: "badge" }));
          card.append(row);
          const holders = [...new Set(stream.sources.map((s) => s.licenseHolder).filter(Boolean))];
          if (holders.length)
            card.append(element("p", `版權持有人：${holders.join(" ／ ")}${holders.length > 1 ? "（來源有差異）" : ""}`));
          if (stream.stale)
            card.append(element("p", "重抓失敗，保留先前資料", { class: "error" }));
          const controls = element("div", "", { class: "buttons" });
          const isPlayable = ["series", "episode", "playlist"].includes(stream.urlType) && stream.status === "source_reported" && !stream.manual;
          controls.append(link(isPlayable ? "前往觀看（來源提供）" : "查看候選連結", stream.url, PLATFORMS.flatMap((p) => p.domains)));
          for (const source of stream.sources) {
            const a = link(`來源：${source.provider}`, source.url, SOURCE_HOSTS);
            a.title = `${source.fetchedAt || ""}${source.licenseHolder ? `・${source.licenseHolder}` : ""}`;
            controls.append(a);
          }
          if (stream.manual) {
            const remove = element("button", "刪除手動連結", { type: "button" });
            remove.onclick = () => actions.remove(stream);
            controls.append(remove);
          }
          card.append(controls);
          content.append(card);
        }
      }
      if (!count)
        content.append(element("p", current.streams.length ? "此篩選條件下沒有觀看資訊" : "尚未找到正版觀看資訊"));
      const sources = element("details");
      sources.append(element("summary", "資料來源與查詢結果"));
      for (const provider of current.providers) {
        sources.append(element("p", `${provider.id === "acgsecrets" ? "ACG Secrets" : "Anime Library"}：${provider.note}`, {
          class: provider.status === "error" ? "error" : "muted"
        }));
        for (const candidate of provider.candidates || [])
          if (candidate.url)
            sources.append(link(`待確認：${candidate.names.join(" ／ ")}（${candidate.score}）`, candidate.url, SOURCE_HOSTS));
      }
      content.append(sources, element("small", `最後查詢：${new Date(current.fetchedAt).toLocaleString("zh-TW")} · 僅手動更新；授權可能變動`));
    };
    return {
      busy(value) {
        refresh.disabled = value;
        section.setAttribute("aria-busy", String(value));
      },
      message(text) {
        status.textContent = text;
      },
      show(data) {
        current = data;
        render();
      },
      rerender: render
    };
  }

  // src/anihk-streaming/main.js
  var settings = { ...DEFAULT_SETTINGS };
  try {
    const saved = GM_getValue("anihk-se:settings", DEFAULT_SETTINGS);
    for (const key of Object.keys(DEFAULT_SETTINGS))
      if (typeof saved?.[key] === "boolean")
        settings[key] = saved[key];
  } catch {}
  var cache = createCache({
    getItem: (key) => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: (key) => window.localStorage.removeItem(key),
    key: (index) => window.localStorage.key(index),
    get length() {
      return window.localStorage.length;
    }
  });
  var query = createService(cache, createRequester());
  var active = null;
  var lastIdentity = "";
  var scheduled = false;
  function report(error) {
    active?.panel.message(error instanceof Error ? error.message : "操作失敗");
  }
  function download(data) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const a = element("a", "", { href: url, download: "anihk-streaming.json" });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function refresh(state, force = false) {
    if (state.loading)
      return;
    state.loading = true;
    state.panel.busy(true);
    state.panel.message("正在查詢正版觀看資訊…");
    try {
      const result = await query(state.anime, settings, force);
      state.data = result.data;
      if (active !== state)
        return;
      state.panel.show(result.data);
      state.panel.message(!result.stored ? "儲存空間不足，結果僅保留於本分頁。" : result.data.pending ? "前次查詢未完成；請手動重新查詢。" : result.cached ? "已讀取 localStorage 快取，未發送查詢。" : "查詢完成；第三方資料不等於官方授權驗證。");
    } catch (error) {
      if (active === state)
        report(error);
    } finally {
      state.loading = false;
      state.panel.busy(false);
    }
  }
  function manual(state) {
    if (!state.data || state.loading)
      return state.panel.message("請等候查詢完成，再新增手動連結。");
    const url = prompt("輸入官方影音平台的 HTTPS 網址（手動資料不會標示為官方驗證）");
    if (!url)
      return;
    const region = prompt(`輸入地區代碼：${Object.keys(REGIONS).join("、")}`, "UNKNOWN");
    if (!Object.hasOwn(REGIONS, region || ""))
      return state.panel.message("地區代碼無效。");
    const label = prompt("平台名稱或官方 YouTube 頻道名稱", "") || "";
    const record = streamRecord({
      url,
      region,
      label,
      provider: "手動設定",
      source: `https://anihk.com/anime/${encodeURIComponent(state.anime.slug)}`,
      score: 0
    });
    if (!record)
      return state.panel.message("網址不在官方平台白名單中。");
    record.manual = true;
    record.sources = [];
    state.data.streams = mergeStreams([record, ...state.data.streams]);
    save(state);
  }
  function save(state) {
    const stored = cache.set(state.anime.slug, state.data);
    state.panel.show(state.data);
    state.panel.message(stored ? "已儲存於 localStorage。" : "localStorage 無法寫入，僅保留於本分頁。");
  }
  function search(state) {
    let area = state.host.shadowRoot.querySelector("[data-search]");
    if (area) {
      area.remove();
      return;
    }
    area = element("div", "", { "data-search": "", class: "card" });
    area.append(element("p", "手動搜尋：開啟搜尋頁不會自動加入授權資訊。YouTube 仍須自行確認官方頻道、季數與集數。"));
    const targets = [
      ["ACG Secrets", "acgsecrets.hk"],
      ["Anime Library", "anime.kaistarstudio.me"],
      ...PLATFORMS.map((p) => [p.name, p.domains[0]])
    ];
    for (const [name, domain] of targets) {
      const url = `https://www.google.com/search?${new URLSearchParams({ q: `${state.anime.titles[0]} site:${domain} ${name}` })}`;
      area.append(element("a", name, { href: url, target: "_blank", rel: "noopener noreferrer", referrerpolicy: "no-referrer" }));
    }
    state.host.shadowRoot.querySelector("section").append(area);
  }
  function importData(state) {
    const input = element("input", "", { type: "file", accept: "application/json,.json" });
    input.onchange = async () => {
      try {
        const file = input.files[0];
        if (!file)
          return;
        if (file.size > 2 * 1024 * 1024)
          throw new Error("檔案超過 2 MB。");
        const data = JSON.parse(await file.text());
        if (!validCache(data, state.anime.slug))
          throw new Error("資料版本、作品或網址格式不符，未匯入。");
        if (!confirm("匯入將取代本作品資料。所有匯入連結會標示為手動、未驗證。確定繼續？"))
          return;
        for (const stream of data.streams) {
          stream.manual = true;
          stream.status = "candidate";
        }
        state.data = data;
        save(state);
      } catch (error) {
        if (active === state)
          report(error);
      }
    };
    input.click();
  }
  function mount() {
    scheduled = false;
    const slug = location.pathname.match(/^\/anime\/([^/]+)\/?$/)?.[1];
    const anchor = document.querySelector("#basic-info");
    if (!slug || !anchor) {
      if (!slug) {
        active?.host.remove();
        active = null;
        lastIdentity = "";
      }
      return;
    }
    const anime = readAnime(document, slug);
    if (!anime || document.querySelector('script[type="application/ld+json"]') && !document.querySelector("h1"))
      return;
    const canonical = document.querySelector('link[rel="canonical"]')?.href;
    const metadataUrl = structuredAnime(document)?.url;
    for (const url of [canonical, metadataUrl].filter(Boolean)) {
      if (new URL(url, location.href).pathname.replace(/\/$/, "") !== location.pathname.replace(/\/$/, ""))
        return;
    }
    const key = `${slug}|${anime.titles[0]}`;
    if (active?.host.isConnected && lastIdentity === key)
      return;
    active?.host.remove();
    const host = element("div", "", { id: "anihk-streaming-enhancer" });
    if (document.documentElement.classList.contains("dark"))
      host.setAttribute("data-dark", "");
    const state = { anime, host, panel: null, data: null, loading: false };
    state.panel = createPanel(host, {
      settings,
      refresh: () => refresh(state, true),
      search: () => search(state),
      manual: () => manual(state),
      export: () => state.data && download(state.data),
      import: () => importData(state),
      remove: (stream) => {
        state.data.streams = state.data.streams.filter((s) => s !== stream);
        save(state);
      },
      setting: (key, value) => {
        settings[key] = value;
        try {
          GM_setValue("anihk-se:settings", settings);
        } catch {
          state.panel.message("設定無法永久儲存。");
        }
        state.panel.rerender();
      },
      clear: () => {
        if (state.loading)
          return state.panel.message("請等候查詢完成再清除快取。");
        if (confirm("清除全部作品快取（包含手動資料）？本頁不會立即自動重抓。")) {
          try {
            cache.clear();
            state.data = null;
            state.panel.show({ streams: [], providers: [], fetchedAt: new Date().toISOString() });
            state.panel.message("快取已清除；按重新查詢可重抓本作品。");
          } catch (error) {
            report(error);
          }
        }
      }
    });
    active = state;
    lastIdentity = key;
    anchor.before(host);
    refresh(state);
  }
  function schedule() {
    if (!scheduled) {
      scheduled = true;
      setTimeout(mount, 150);
    }
  }
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  new MutationObserver(() => {
    active?.host.toggleAttribute("data-dark", document.documentElement.classList.contains("dark"));
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("popstate", schedule);
  window.addEventListener("hashchange", schedule);
  setInterval(() => {
    if (active && location.pathname.match(/^\/anime\/([^/]+)\/?$/)?.[1] !== active.anime.slug)
      schedule();
  }, 750);
  GM_registerMenuCommand("ANIHK：重新查詢目前作品", () => active && refresh(active, true));
  GM_registerMenuCommand("ANIHK：匯出目前作品", () => active?.data && download(active.data));
  schedule();
})();
