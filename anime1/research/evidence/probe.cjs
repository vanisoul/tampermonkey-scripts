// Anime1 唯讀探查腳本（T286）。未登入、不提交表單、只開少量頁面。
// 用法：PW_CORE=<playwright-core 路徑> CHROMIUM_PATH=<chrome 路徑> node probe.cjs [stage]
// stage: home（首頁 + 擷取連結）、pages（分類頁與單集頁結構）
const fs = require("fs");
const path = require("path");
const { chromium } = require(process.env.PW_CORE || "playwright-core");
const OUT = __dirname;
const stage = process.argv[2] || "home";

const collect = () => {
  const vis = (el) => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
  const txt = (el) => (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 60);
  const links = [...document.querySelectorAll("a")];
  return {
    url: location.href,
    title: document.title,
    readyState: document.readyState,
    bodyClass: document.body && document.body.className,
    iframes: [...document.querySelectorAll("iframe")].map((f) => ({ src: f.src, cls: f.className, w: f.width, h: f.height })),
    videos: [...document.querySelectorAll("video")].map((v) => ({
      id: v.id, cls: v.className, src: (v.currentSrc || v.src || "").slice(0, 120),
      sources: [...v.querySelectorAll("source")].map((s) => ({ src: s.src.slice(0, 120), type: s.type })),
      dataApireq: v.getAttribute("data-apireq") ? "(present, len " + v.getAttribute("data-apireq").length + ")" : null,
      dataVid: v.getAttribute("data-vid"), dataTserver: v.getAttribute("data-tserver"),
      preload: v.preload, autoplay: v.autoplay, paused: v.paused, readyState: v.readyState,
      duration: v.duration, parentCls: v.parentElement && v.parentElement.className,
      article: (v.closest("article") || {}).id || null,
      visible: vis(v),
    })),
    bigPlayButtons: [...document.querySelectorAll(".vjs-big-play-button")].map((b) => ({ visible: vis(b), offsetParentNull: b.offsetParent === null })),
    vjsPlayers: [...document.querySelectorAll(".video-js")].map((p) => ({ id: p.id, cls: p.className.slice(0, 200) })),
    articles: [...document.querySelectorAll("article")].length,
    articleIds: [...document.querySelectorAll("article")].slice(0, 15).map((a) => a.id),
    nextPrevLinks: links.filter((a) => /下一集|上一集|全集連結|下一頁|上一頁|舊文章|新文章/.test(a.textContent)).map((a) => ({
      text: txt(a), href: a.getAttribute("href"), cls: a.className, parentCls: a.parentElement && a.parentElement.className,
      article: (a.closest("article") || {}).id || null, visible: vis(a),
    })),
    containsNextText: links.filter((a) => (a.textContent || "").includes("下一集")).length,
    hasVideojsGlobal: typeof window.videojs,
    scripts: [...document.scripts].map((s) => s.src).filter(Boolean).map((s) => s.slice(0, 120)),
    cfChallenge: !!document.querySelector("#challenge-form, #cf-challenge-running, .cf-turnstile, iframe[src*='challenges.cloudflare']"),
  };
};

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true });
  const ctx = await browser.newContext({ locale: "zh-TW", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const requests = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (!/anime1\.me$/.test(u.hostname) || /api|player|v\./.test(u.pathname)) requests.push(r.method() + " " + u.origin + u.pathname.slice(0, 60) + " [" + r.resourceType() + "]");
  });
  const result = { stage, at: new Date().toISOString(), pages: [] };
  const visit = async (url, name, extra) => {
    requests.length = 0;
    const resp = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForTimeout(6000);
    const info = await page.evaluate(collect);
    info.httpStatus = resp && resp.status();
    if (extra) info.extra = await extra(page);
    info.thirdPartyRequests = [...new Set(requests)].slice(0, 40);
    await page.screenshot({ path: path.join(OUT, name + ".png"), type: "png" });
    result.pages.push(info);
    return info;
  };

  if (stage === "home") {
    await visit("https://anime1.me/", "01-home", async (p) => p.evaluate(() => ({
      categoryLinkSamples: [...document.querySelectorAll("a[href*='/category/']")].slice(0, 5).map((a) => a.href),
      tableRows: document.querySelectorAll("table tr").length,
    })));
  } else {
    const cat = process.env.CAT_URL;
    const info = await visit(cat, "02-category", async (p) => {
      // 不互動，只看自動播放政策：未互動直接 play() 的結果
      return p.evaluate(async () => {
        const v = document.querySelector("video");
        if (!v) return { playTest: "no video" };
        try { await Promise.race([v.play(), new Promise((_, j) => setTimeout(() => j(new Error("timeout 8s")), 8000))]); return { playTest: "resolved", paused: v.paused, muted: v.muted }; }
        catch (e) { return { playTest: "rejected", name: e.name, msg: String(e.message).slice(0, 120), paused: v.paused }; }
      });
    });
    const epUrl = process.env.EP_URL;
    if (epUrl) {
      await visit(epUrl, "03-episode", async (p) => p.evaluate(async () => {
        const v = document.querySelector("video");
        const out = { navParent: null };
        const nx = [...document.querySelectorAll("a")].find((a) => a.textContent.includes("下一集"));
        if (nx) out.navParent = nx.parentElement.outerHTML.slice(0, 400);
        const big = document.querySelector(".vjs-big-play-button");
        if (big && v) {
          big.click();
          await new Promise((r) => setTimeout(r, 6000));
          out.afterBigPlayClick = { paused: v.paused, currentTime: v.currentTime, duration: v.duration, src: (v.currentSrc || "").replace(/\?.*/, "?…").slice(0, 100), playerCls: (v.closest(".video-js") || {}).className };
          v.pause();
          await new Promise((r) => setTimeout(r, 1500));
          out.afterPause = { paused: v.paused, bigBtnVisible: !!(big.offsetParent), playerCls: (v.closest(".video-js") || {}).className };
        }
        return out;
      }));
    }
  }
  fs.writeFileSync(path.join(OUT, "probe-" + stage + ".json"), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2).slice(0, 12000));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
