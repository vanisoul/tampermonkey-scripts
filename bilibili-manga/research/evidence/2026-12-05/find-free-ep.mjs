// 以未登入瀏覽器開作品頁，被動攔截網站自身的 ComicDetail 回應，列出免費章節（唯讀）
// 用法：PW=... CHROME=... node find-free-ep.mjs 26908 40535 ...
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW);
const ids = process.argv.slice(2).map(Number);
const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true });
const page = await (await browser.newContext({ locale: "zh-TW" })).newPage();
for (const id of ids) {
  const got = page.waitForResponse((r) => /ComicDetail/.test(r.url()), { timeout: 30000 }).catch(() => null);
  await page.goto(`https://manga.bilibili.com/detail/mc${id}`, { waitUntil: "domcontentloaded" });
  const res = await got;
  let out = { id, captured: !!res };
  if (res) {
    const j = await res.json().catch(() => ({}));
    out.code = j.code;
    const eps = j.data?.ep_list || [];
    const free = eps.filter((e) => !e.is_locked).sort((a, b) => a.ord - b.ord);
    Object.assign(out, { title: j.data?.title, eps: eps.length, free: free.length,
      sample: free.slice(0, 3).map((e) => ({ id: e.id, ord: e.ord, title: e.short_title, image_count: e.image_count })) });
  }
  await page.waitForTimeout(2000);
  out.epLinks = [...new Set(await page.$$eval("a[href]", (as) => as.map((a) => a.href).filter((h) => /\/mc\d+\/\d+/.test(h))))].slice(0, 5);
  console.log(JSON.stringify(out));
}
await browser.close();
