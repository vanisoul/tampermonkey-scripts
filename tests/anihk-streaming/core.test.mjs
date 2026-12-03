import test from "node:test";
import assert from "node:assert/strict";
import { identity, matchScore, mergeStreams, createCache, validCache } from "../../src/anihk-streaming/core.js";
import { safeUrl, urlType, SOURCE_HOSTS, DEFAULT_SETTINGS } from "../../src/anihk-streaming/config.js";
import { createService } from "../../src/anihk-streaming/service.js";
import { createRequester } from "../../src/anihk-streaming/request.js";
import { hasPlatform, youtubeTitle, parseYoutube } from "../../src/anihk-streaming/providers/official.js";
import { registerMenus } from "../../src/anihk-streaming/menu.js";

const anime = { slug: "example", titles: ["作品 第二季"], year: 2026 };
function storage() {
  const data = new Map();
  return {
    get length() {
      return data.size;
    },
    key(i) {
      return [...data.keys()][i];
    },
    getItem(k) {
      return data.get(k) ?? null;
    },
    setItem(k, v) {
      data.set(k, v);
    },
    removeItem(k) {
      data.delete(k);
    },
  };
}
function entry() {
  return { schemaVersion: 1, anime, fetchedAt: "2020-01-01T00:00:00Z", streams: [], providers: [] };
}
for (const title of ["作品 第二季", "作品 第2季", "作品 第2期", "作品 Season 2", "作品 2nd Season", "作品 S2"]) {
  test(`季數格式：${title}`, () => assert.equal(matchScore(anime, { titles: [title] }), 100));
}
for (const [a, b] of [
  ["作品 第二季", "作品"],
  ["作品 Part 1", "作品 Part 2"],
  ["作品 上半部", "作品 下半部"],
  ["作品 劇場版", "作品"],
  ["作品 OVA", "作品"],
  ["作品 重製版", "作品"],
]) {
  test(`拒絕版本衝突：${a} / ${b}`, () => assert.equal(matchScore({ titles: [a] }, { titles: [b] }), 0));
}
test("NFKC 與標點正規化", () => assert.equal(identity("ＡＢＣ！　第二季").base, "abc"));
test("年份衝突不採用", () => assert.equal(matchScore(anime, { ...anime, year: 2025 }), 0));
test("HTTPS 與網域邊界驗證", () => {
  for (const url of [
    "javascript:alert(1)",
    "http://acgsecrets.hk/",
    "https://acgsecrets.hk.evil.test/",
    "https://user:pass@acgsecrets.hk/",
    "https://acgsecrets.hk:8443/",
  ])
    assert.equal(safeUrl(url, SOURCE_HOSTS), null);
  assert.equal(safeUrl("https://acgsecrets.hk/anime/1/", SOURCE_HOSTS), "https://acgsecrets.hk/anime/1/");
});
test("首頁、搜尋、YouTube 不誤標播放頁", () => {
  assert.equal(urlType("https://www.netflix.com/"), "homepage");
  assert.equal(urlType("https://www.youtube.com/results?search_query=anime"), "search");
  assert.equal(urlType("https://www.youtube.com/watch?v=trailer"), "unknown");
  assert.equal(urlType("https://ani.gamer.com.tw/animeRef.php?sn=123"), "series");
});
test("合併來源並保留版權差異", () => {
  const base = {
    platformId: "bahamut",
    regions: ["TW"],
    url: "https://ani.gamer.com.tw/animeRef.php?sn=123",
    matchScore: 100,
  };
  const rows = mergeStreams([
    { ...base, sources: [{ provider: "a", licenseHolder: "甲" }] },
    { ...base, sources: [{ provider: "b", licenseHolder: "乙" }] },
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].sources.length, 2);
  assert.equal(rows[0].conflict, true);
});
test("永久快取與負面結果不會到期重抓", async () => {
  const store = storage();
  const cache = createCache(store);
  cache.set(anime.slug, entry());
  let count = 0;
  const query = createService(createCache(store), null, {
    acgsecrets: async () => {
      count++;
      return { streams: [] };
    },
  });
  assert.equal((await query(anime, DEFAULT_SETTINGS)).cached, true);
  assert.equal(count, 0);
  await query(anime, DEFAULT_SETTINGS, true);
  assert.equal(count, 1);
  await query(anime, DEFAULT_SETTINGS);
  assert.equal(count, 1);
});
test("平行重複請求合併且單一來源失效仍可運作", async () => {
  const cache = createCache(storage());
  let count = 0;
  const query = createService(cache, null, {
    acgsecrets: async () => {
      count++;
      throw new Error("離線");
    },
    library: async () => ({ streams: [], note: "完成" }),
  });
  const [a, b] = await Promise.all([query(anime, DEFAULT_SETTINGS), query(anime, DEFAULT_SETTINGS)]);
  assert.equal(count, 1);
  assert.deepEqual(a, b);
  assert.equal(a.data.providers[0].status, "error");
  assert.equal(a.data.providers[1].status, "ok");
  await query(anime, DEFAULT_SETTINGS);
  assert.equal(count, 1);
});
test("損毀快取與儲存失敗不得觸發自動爬取", async () => {
  const store = storage();
  store.setItem("anihk:stream:v1:example", "invalid");
  const query = createService(createCache(store), null, {});
  await assert.rejects(query(anime, DEFAULT_SETTINGS), /損毀/);
  assert.equal((await query(anime, DEFAULT_SETTINGS, true)).data.pending, false);
  const broken = {
    getItem: () => null,
    setItem: () => {
      throw new Error("quota");
    },
  };
  await assert.rejects(createService(createCache(broken), null, {})(anime, DEFAULT_SETTINGS), /無法寫入/);
});
test("匯入拒絕錯誤版本", () => {
  assert.equal(validCache({ ...entry(), schemaVersion: 99 }, anime.slug), false);
});
test("清快取不影響網站其他 localStorage", () => {
  const store = storage();
  const cache = createCache(store);
  store.setItem("site-setting", "keep");
  cache.set(anime.slug, entry());
  cache.clear();
  assert.equal(store.getItem("site-setting"), "keep");
  assert.equal(cache.get(anime.slug), null);
});
test("401/403 不重試；503 最多重試兩次且匿名", async () => {
  let count = 0;
  const gm = (options) => {
    count++;
    assert.equal(options.anonymous, true);
    queueMicrotask(() => options.onload({ status: 403, responseText: "" }));
    return { abort() {} };
  };
  await assert.rejects(createRequester(gm)("https://acgsecrets.hk/"), /403/);
  assert.equal(count, 1);
  count = 0;
  const failing = (options) => {
    count++;
    queueMicrotask(() => options.onload({ status: 503 }));
    return { abort() {} };
  };
  await assert.rejects(createRequester(failing, { wait: async () => {} })("https://acgsecrets.hk/"), /503/);
  assert.equal(count, 3);
});
test("獨立計時器保護 anonymous fetch 逾時", async () => {
  let aborted = 0;
  await assert.rejects(
    createRequester(
      () => ({
        abort() {
          aborted++;
        },
      }),
      { timeout: 5, wait: async () => {} },
    )("https://acgsecrets.hk/"),
    /逾時/,
  );
  assert.equal(aborted, 3);
});
test("兩資料庫完成後先回報連結，只補缺少的平台且快取補找結果", async () => {
  const stream = {
    platformId: "bahamut",
    platformName: "巴哈姆特動畫瘋",
    url: "https://ani.gamer.com.tw/animeRef.php?sn=123",
    urlType: "series",
    status: "source_reported",
    regions: ["TW"],
    manual: false,
    matchScore: 100,
    sources: [],
  };
  const events = [];
  const query = createService(
    createCache(storage()),
    null,
    {
      acgsecrets: async () => {
        events.push("primary");
        return { streams: [stream], note: "完成" };
      },
    },
    {
      bahamut: async () => {
        throw new Error("不應重找巴哈");
      },
      youtube: async () => {
        events.push("youtube");
        return { streams: [], note: "無正片" };
      },
      crunchyroll: async () => {
        events.push("crunchyroll");
        throw new Error("403");
      },
    },
  );
  const first = await query(anime, DEFAULT_SETTINGS, false, (data) => {
    assert.equal(data.streams.length, 1);
    events.push("progress");
  });
  assert.deepEqual(events, ["primary", "progress", "youtube", "crunchyroll"]);
  assert.equal(first.data.providers.find((p) => p.id === "crunchyroll").status, "error");
  await query(anime, DEFAULT_SETTINGS);
  assert.equal(events.length, 4);
  assert.equal(hasPlatform([{ ...stream, status: "candidate" }], "bahamut"), false);
});
test("YouTube 只接受正片格式，排除 PV、精華與解說", () => {
  assert.equal(youtubeTitle("作品 第二季 第01話【標題】｜Muse木棉花 動畫 線上看"), "作品 第二季");
  for (const title of ["作品 PV02", "作品 第01話精華", "作品 第01話 解說", "作品 預告", "作品"])
    assert.equal(youtubeTitle(title), null);
});
test("YouTube 官方頻道 ID 不因顯示名稱相同而放行", () => {
  const row = {
    videoId: "abcdefghijk",
    title: { simpleText: "作品 第二季 第01話｜Muse木棉花 動畫 線上看" },
    ownerText: {
      runs: [{ text: "Muse木棉花-TW", navigationEndpoint: { browseEndpoint: { browseId: "fake-channel" } } }],
    },
  };
  assert.equal(parseYoutube({ videoRenderer: row }, anime).length, 0);
  row.ownerText.runs[0].navigationEndpoint.browseEndpoint.browseId = "UCgdwtyqBunlRb-i-7PnCssQ";
  const results = parseYoutube({ videoRenderer: row }, anime);
  assert.equal(results.length, 1);
  assert.deepEqual(results[0].regions, ["UNKNOWN"]);
  assert.equal(parseYoutube({ videoRenderer: row }, { titles: ["作品"] }).length, 0);
});
test("Tampermonkey 設定選單使用相同 ID 更新，不累積項目", () => {
  const settings = { ...DEFAULT_SETTINGS };
  const menus = new Map();
  registerMenus(
    settings,
    {
      setting: (key, value) => {
        settings[key] = value;
      },
    },
    (name, callback, options = {}) => {
      const id = options.id ?? menus.size;
      menus.set(id, { name, callback });
      return id;
    },
  );
  const count = menus.size;
  [...menus.values()].find((m) => m.name.includes("啟用 ACG Secrets")).callback();
  assert.equal(settings.acgsecrets, false);
  assert.equal(menus.size, count);
  assert.ok([...menus.values()].some((m) => m.name === "ANIHK：○ 啟用 ACG Secrets"));
});
