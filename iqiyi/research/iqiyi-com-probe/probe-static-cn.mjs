// 不開瀏覽器的靜態探查（www.iqiyi.com 大陸站）：
// 1) 播放頁 v_*.html 的 HTTP 回應（是否 302 導向 tw.iqiyi.com）與 tw.iqiyi.com 的 TCP 可達性
// 2) 首頁載入的 JS → 找出 createPlayer 用的 player_v3/pcweb.wonder.*.js → 擷取播放器容器、video、快捷鍵相關原始碼片段
// 用法：node probe-static-cn.mjs <outdir> [v_ID ...]（Node 18+，內建 fetch；不需 playwright）
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import dns from "node:dns/promises";

const out = process.argv[2] ?? ".";
const vids = process.argv.slice(3).length ? process.argv.slice(3) : ["v_158oj8dlyzk", "v_1dhuy1x2w78", "v_xk2c3uibdc", "v_1wvr4zp2n3s"];
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0 Safari/537.36";
const get = (u, opt = {}) => fetch(u, { headers: { "user-agent": UA, "accept-language": "zh-TW,zh;q=0.9" }, signal: AbortSignal.timeout(30000), ...opt });
const result = { at: new Date().toISOString(), egress: null, playPages: [], twHost: {}, home: {}, player: {} };

try { result.egress = await (await get("https://ipinfo.io/json")).json(); delete result.egress.readme; } catch (e) { result.egress = String(e); }

// 1) 播放頁導向
for (const v of vids) {
  const u = `https://www.iqiyi.com/${v}.html`;
  try { const r = await get(u, { redirect: "manual" }); result.playPages.push({ url: u, status: r.status, location: r.headers.get("location"), server: r.headers.get("server") }); }
  catch (e) { result.playPages.push({ url: u, error: String(e) }); }
}
const tcp = (host, port, family) => new Promise((res) => {
  const s = net.connect({ host, port, family, timeout: 10000 });
  const t0 = Date.now();
  s.on("connect", () => { s.destroy(); res({ ok: true, ms: Date.now() - t0 }); });
  s.on("timeout", () => { s.destroy(); res({ ok: false, error: "timeout 10s" }); });
  s.on("error", (e) => res({ ok: false, error: e.code }));
});
try {
  const a = await dns.resolve4("tw.iqiyi.com").catch((e) => [String(e.code)]);
  const aaaa = await dns.resolve6("tw.iqiyi.com").catch((e) => [String(e.code)]);
  const cname = await dns.resolveCname("tw.iqiyi.com").catch(() => []);
  result.twHost = { cname, a, aaaa, tcp443: {} };
  for (const ip of a.filter((x) => /^\d/.test(x))) result.twHost.tcp443[ip] = await tcp(ip, 443, 4);
  for (const ip of ["www.iqiyi.com", "static.iqiyi.com", "pcw-api.iqiyi.com"]) result.twHost.tcp443["control:" + ip] = await tcp(ip, 443, 4);
} catch (e) { result.twHost.error = String(e); }

// 2) 首頁 → 播放器 JS
const homeRes = await get("https://www.iqiyi.com/");
const html = await homeRes.text();
result.home = { status: homeRes.status, finalUrl: homeRes.url, scripts: [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]) };
const playerUrls = new Set();
for (const s of result.home.scripts.filter((x) => x.startsWith("/static/js/"))) {
  const body = await (await get("https://www.iqiyi.com" + s)).text();
  for (const m of body.matchAll(/static\.iqiyi\.com\/js\/player_v3\/(pcweb\.wonder\.[\w.]+\.js)/g)) playerUrls.add("https://static.iqiyi.com/js/player_v3/" + m[1]);
  if (/createPlayer/.test(body)) (result.home.createPlayerIn ??= []).push(s);
}
result.player.urls = [...playerUrls];
const wurl = result.player.urls[0];
if (wurl) {
  const js = await (await get(wurl)).text();
  result.player.url = wurl;
  result.player.size = js.length;
  const count = (re) => (js.match(re) ?? []).length;
  result.player.counts = {
    "iqp-player": count(/iqp-player/g), "iqp-player-g": count(/iqp-player-g\b/g), "iqp-player-pc": count(/iqp-player-pc/g),
    "inner-video": count(/inner-video/g), keyCode: count(/keyCode/g), _keydown: count(/_keydown/g), attachShadow: count(/attachShadow/g),
    '"KeyJ"': count(/"KeyJ"/g), '"KeyK"': count(/"KeyK"/g), '"KeyL"': count(/"KeyL"/g), '"Space"': count(/"Space"/g), '"ArrowRight"': count(/"ArrowRight"/g), '"ArrowLeft"': count(/"ArrowLeft"/g),
    'ti()("video"': count(/ti\(\)\("video"/g),
  };
  const snip = (re, before = 300, after = 1500) => { const m = re.exec(js); return m ? js.slice(Math.max(0, m.index - before), m.index + after) : null; };
  result.player.snippets = {
    containerView: snip(/"iqp-player roll-container":"iqp-player"/, 200, 1600),
    shortcutPanel: snip(/"播放快捷键"/, 600, 1700),
    docPipHotkey: snip(/_handleDocPipHotkey=function/, 0, 1200),
    shiftLLogger: snip(/"KeyL"===e\.code/, 200, 300),
    editableCheck: snip(/key:"_isEditableHotkeyTarget"/, 0, 330),
    pauseAdVideos: [snip(/className:"pause-video"/, 100, 200), snip(/className:"main-video ad-clickable"/, 100, 200)],
  };
}
fs.writeFileSync(path.join(out, "static-cn.json"), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ playPages: result.playPages, twTcp: result.twHost.tcp443, player: result.player.url, counts: result.player.counts }, null, 1));
