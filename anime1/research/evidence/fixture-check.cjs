// 以第三方公開 fixture（iamkuo/nuvio-anime1-provider test/fixtures）離線重現舊碼的 DOM 選擇行為。
// 不連網：所有請求一律 abort，video.js 不會載入，因此只檢查靜態 HTML 結構與舊碼的 getVideo / findNextEpisodeLink。
// 取得 fixture：
//   R=iamkuo/nuvio-anime1-provider; SHA=467e41028926d9715c21081d45cb672feb4ca65e
//   for f in cat874.html post28052.html; do gh api "repos/$R/contents/test/fixtures/$f?ref=$SHA" -H 'Accept: application/vnd.github.raw' > /tmp/a1fx/$f; done
// 用法：PW_CORE=... CHROMIUM_PATH=... FIXTURE_DIR=/tmp/a1fx node fixture-check.cjs
const fs = require("fs");
const path = require("path");
const { chromium } = require(process.env.PW_CORE || "playwright-core");
const dir = process.env.FIXTURE_DIR || "/tmp/a1fx";

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true });
  const page = await browser.newPage();
  await page.route("**/*", (r) => r.abort());
  const out = {};
  for (const f of ["cat874.html", "post28052.html"]) {
    await page.setContent(fs.readFileSync(path.join(dir, f), "utf8"), { waitUntil: "domcontentloaded" });
    out[f] = await page.evaluate(() => {
      // 舊碼 dist/src/anime-video.js:30-32 與 71-74 的原樣邏輯
      const getVideo = () => document.querySelector("video");
      const findNextEpisodeLink = () => Array.from(document.querySelectorAll("a")).find((a) => a.textContent && a.textContent.includes("下一集"));
      const v = getVideo();
      const nx = findNextEpisodeLink();
      const art = (el) => el && el.closest("article");
      const title = (a) => a && a.querySelector(".entry-title") && a.querySelector(".entry-title").textContent.trim();
      return {
        title: document.title,
        videoCount: document.querySelectorAll("video").length,
        articleCount: document.querySelectorAll("article").length,
        iframeCount: document.querySelectorAll("iframe").length,
        videoAttrs: v && { id: v.id, cls: v.className, preload: v.getAttribute("preload"), controls: v.hasAttribute("controls"), hasApireq: v.hasAttribute("data-apireq"), dataTserver: v.dataset.tserver, parentCls: v.parentElement.className },
        legacyGetVideo: v && { id: v.id, articleTitle: title(art(v)) },
        legacyFindNext: nx && { href: nx.getAttribute("href"), articleTitle: title(art(nx)), parentTag: nx.parentElement.tagName, sameArticleAsFirstVideo: art(nx) === art(v) },
        perArticle: [...document.querySelectorAll("article")].slice(0, 4).map((a) => ({
          id: a.id, title: title(a), video: (a.querySelector("video") || {}).id || null,
          links: [...a.querySelectorAll(".entry-content a")].map((x) => x.textContent.trim() + " -> " + x.getAttribute("href")),
        })),
        prevEpisodeTextCount: [...document.querySelectorAll("a")].filter((a) => a.textContent.includes("上一集")).length,
        pagination: [...document.querySelectorAll(".nav-links a, .pagination a")].map((a) => a.textContent.trim() + " -> " + a.getAttribute("href")),
        externalScripts: [...document.scripts].map((s) => s.getAttribute("src")).filter(Boolean),
      };
    });
  }
  fs.writeFileSync(path.join(__dirname, "fixture-check.json"), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
