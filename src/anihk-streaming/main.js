// ==UserScript==
// @name         ANIHK Streaming Enhancer
// @author       Vanisoul
// @namespace    anihk-streaming-enhancer
// @version      0.2.1
// @description  整合正版觀看平台與地區資料，永久本地快取並支援手動重抓
// @match        https://anihk.com/*
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @connect      acgsecrets.hk
// @connect      anime.kaistarstudio.me
// @connect      ani.gamer.com.tw
// @connect      www.youtube.com
// @connect      www.crunchyroll.com
// @noframes
// ==/UserScript==

import { DEFAULT_SETTINGS, REGIONS, PLATFORMS } from "./config.js";
import { createCache, readAnime, structuredAnime, validCache, streamRecord, mergeStreams } from "./core.js";
import { createRequester } from "./request.js";
import { createService } from "./service.js";
import { createPanel, element } from "./panel.js";
import { registerMenus } from "./menu.js";

const settings = { ...DEFAULT_SETTINGS };
try {
  const saved = GM_getValue("anihk-se:settings", DEFAULT_SETTINGS);
  for (const key of Object.keys(DEFAULT_SETTINGS)) if (typeof saved?.[key] === "boolean") settings[key] = saved[key];
} catch {
  /* Defaults remain usable. */
}
// Access storage lazily: browsers may throw even when reading window.localStorage.
const cache = createCache({
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
  removeItem: (key) => window.localStorage.removeItem(key),
  key: (index) => window.localStorage.key(index),
  get length() {
    return window.localStorage.length;
  },
});
const query = createService(cache, createRequester());
let active = null;
let lastIdentity = "";
let scheduled = false;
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
  if (state.loading) return;
  state.loading = true;
  state.panel.busy(true);
  state.panel.message("正在查詢正版觀看資訊…");
  try {
    const result = await query(state.anime, settings, force, (data) => {
      state.data = data;
      if (active === state) {
        state.panel.show(data);
        state.panel.message("已載入資料庫連結，正在補找缺少的平台…");
      }
    });
    state.data = result.data;
    if (active !== state) return;
    state.panel.show(result.data);
    state.panel.message(
      !result.stored
        ? "儲存空間不足，結果僅保留於本分頁。"
        : result.data.pending
          ? "前次查詢未完成；請手動重新查詢。"
          : result.cached
            ? "已讀取 localStorage 快取，未發送查詢。"
            : "查詢完成；第三方資料不等於官方授權驗證。",
    );
  } catch (error) {
    if (active === state) report(error);
  } finally {
    state.loading = false;
    state.panel.busy(false);
  }
}
function manual(state) {
  if (!state.data || state.loading) return state.panel.message("請等候查詢完成，再新增手動連結。");
  const url = prompt("輸入官方影音平台的 HTTPS 網址（手動資料不會標示為官方驗證）");
  if (!url) return;
  const region = prompt(`輸入地區代碼：${Object.keys(REGIONS).join("、")}`, "UNKNOWN");
  if (!Object.hasOwn(REGIONS, region || "")) return state.panel.message("地區代碼無效。");
  const label = prompt("平台名稱或官方 YouTube 頻道名稱", "") || "";
  const record = streamRecord({
    url,
    region,
    label,
    provider: "手動設定",
    source: `https://anihk.com/anime/${encodeURIComponent(state.anime.slug)}`,
    score: 0,
  });
  if (!record) return state.panel.message("網址不在官方平台白名單中。");
  record.manual = true;
  // Manual entries have no external provenance and must never impersonate a provider.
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
    ...PLATFORMS.map((p) => [p.name, p.domains[0]]),
  ];
  for (const [name, domain] of targets) {
    const url = `https://www.google.com/search?${new URLSearchParams({ q: `${state.anime.titles[0]} site:${domain} ${name}` })}`;
    area.append(
      element("a", name, { href: url, target: "_blank", rel: "noopener noreferrer", referrerpolicy: "no-referrer" }),
    );
  }
  state.host.shadowRoot.querySelector("#se-details").append(area);
}
function importData(state) {
  const input = element("input", "", { type: "file", accept: "application/json,.json" });
  input.onchange = async () => {
    try {
      const file = input.files[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) throw new Error("檔案超過 2 MB。");
      const data = JSON.parse(await file.text());
      if (!validCache(data, state.anime.slug)) throw new Error("資料版本、作品或網址格式不符，未匯入。");
      if (!confirm("匯入將取代本作品資料。所有匯入連結會標示為手動、未驗證。確定繼續？")) return;
      for (const stream of data.streams) {
        stream.manual = true;
        stream.status = "candidate";
      }
      state.data = data;
      save(state);
    } catch (error) {
      if (active === state) report(error);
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
  if (!anime || (document.querySelector('script[type="application/ld+json"]') && !document.querySelector("h1"))) return;
  // Next.js may commit URL and content separately; wait for canonical metadata.
  const canonical = document.querySelector('link[rel="canonical"]')?.href;
  const metadataUrl = structuredAnime(document)?.url;
  for (const url of [canonical, metadataUrl].filter(Boolean)) {
    if (new URL(url, location.href).pathname.replace(/\/$/, "") !== location.pathname.replace(/\/$/, "")) return;
  }
  const key = `${slug}|${anime.titles[0]}`;
  if (active?.host.isConnected && lastIdentity === key) return;
  active?.host.remove();
  const host = element("div", "", { id: "anihk-streaming-enhancer" });
  if (document.documentElement.classList.contains("dark")) host.setAttribute("data-dark", "");
  const state = { anime, host, panel: null, data: null, loading: false };
  state.panel = createPanel(host, {
    settings,
    refresh: () => refresh(state, true),
    search: () => search(state),
    manual: () => manual(state),

    remove: (stream) => {
      state.data.streams = state.data.streams.filter((s) => s !== stream);
      save(state);
    },
  });
  active = state;
  lastIdentity = key;
  anchor.before(host);
  void refresh(state);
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
// Also detect history navigation with no immediate DOM mutation, without patching site APIs.
setInterval(() => {
  if (active && location.pathname.match(/^\/anime\/([^/]+)\/?$/)?.[1] !== active.anime.slug) schedule();
}, 750);
const withActive = (action) => {
  if (active) return action(active);
  alert("請先開啟 ANIHK 動畫詳細頁。");
};
registerMenus(settings, {
  refresh: () => withActive((state) => refresh(state, true)),
  search: () =>
    withActive((state) => {
      state.host.shadowRoot.querySelector("#se-details").hidden &&
        state.host.shadowRoot.querySelector('[aria-controls="se-details"]').click();
      search(state);
    }),
  manual: () => withActive(manual),
  export: () => withActive((state) => (state.data ? download(state.data) : alert("目前還沒有可匯出的作品資料。"))),
  import: () => withActive((state) => (state.loading ? alert("請等候查詢完成再匯入。") : importData(state))),
  setting: (key, value) => {
    settings[key] = value;
    try {
      GM_setValue("anihk-se:settings", settings);
    } catch {
      alert("設定無法永久儲存。");
    }
    active?.panel.rerender();
  },
  clear: () => {
    if (active?.loading) return alert("請等候查詢完成再清除快取。");
    if (!confirm("清除全部作品快取（包含手動資料）？本頁不會立即自動重抓。")) return;
    try {
      cache.clear();
      if (active) {
        active.data = null;
        active.panel.show({ streams: [], providers: [], fetchedAt: new Date().toISOString() });
        active.panel.message("快取已清除；按重抓可重新查詢本作品。");
      }
    } catch (error) {
      alert(error.message);
    }
  },
});
schedule();
