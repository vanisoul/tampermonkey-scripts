import test from "node:test";
import assert from "node:assert/strict";
import { load, ASS, source, transform } from "./load-userscript.mjs";
const api = load();
const plain = (v) => JSON.parse(JSON.stringify(v));

test("正式單檔 metadata、測試標記、最小權限與贊助", () => {
  assert.match(source(), /@author\s+Vanisoul/);
  assert.match(source(), /@version\s+1\.0\.0/);
  assert.doesNotMatch(source(), /@require|GM_xmlhttpRequest|@connect|@grant\s+none/);
  assert.match(source(), /@grant\s+GM_openInTab/);
  assert.match(source(), /https:\/\/p\.ecpay\.com\.tw\/599195F/);
  assert.equal(transform().includes("globalThis.CR_TEST"), true);
});

test("設定只接受正確型別，換集秒數限制 0～1", () => {
  assert.deepEqual(plain(api.normalizeSettings(null)), {
    skipIntro: true,
    skipCredits: true,
    autoNext: true,
    endOffset: 0.5,
  });
  assert.deepEqual(
    plain(api.normalizeSettings({ skipIntro: false, skipCredits: "false", autoNext: 0, endOffset: 8 })),
    { skipIntro: false, skipCredits: true, autoNext: true, endOffset: 1 },
  );
  for (const v of [Number.NaN, Number.POSITIVE_INFINITY, "0"])
    assert.equal(api.normalizeSettings({ endOffset: v }).endOffset, 0.5);
  assert.equal(api.normalizeSettings({ endOffset: -2 }).endOffset, 0);
});

test("偏移限制 ±30 秒、以 100 毫秒正規化", () => {
  for (const value of [null, "100", {}, Number.NaN, Number.POSITIVE_INFINITY])
    assert.equal(api.normalizeOffset(value), 0);
  assert.equal(api.normalizeOffset(123), 100);
  assert.equal(api.normalizeOffset(-456), -500);
  assert.equal(api.normalizeOffset(999999), 30000);
  assert.equal(api.normalizeOffset(-999999), -30000);
});

test("辨識多語系觀看網址，儲存 key 區分影片、音訊角色、字幕語系", () => {
  for (const p of ["/watch/ABC1/name", "/zh-tw/watch/ABC1/name", "/en/watch/ABC1"])
    assert.equal(api.parseWatchId(p), "ABC1");
  assert.equal(api.parseWatchId("/zh-tw/browse"), null);
  const track = { language: "zh-HK", role: 2 };
  const key = api.offsetKey("A", { language: "ja-JP", role: "main" }, track);
  assert.notEqual(key, api.offsetKey("B", { language: "ja-JP", role: "main" }, track));
  assert.notEqual(key, api.offsetKey("A", { language: "en-US", role: "dub" }, track));
  assert.notEqual(key, api.offsetKey("A", { language: "ja-JP", role: "description" }, track));
  assert.notEqual(key, api.offsetKey("A", { language: "ja-JP", role: "main" }, { language: "en-US", role: 2 }));
});

test("快捷鍵不干擾輸入、組字、修飾鍵、連發與既有處理", () => {
  assert.equal(api.shortcutAction({ key: "[" }), -100);
  assert.equal(api.shortcutAction({ key: "]" }), 100);
  assert.equal(api.shortcutAction({ key: "\\" }), "reset");
  for (const key of ["a", "constructor", "toString"]) assert.equal(api.shortcutAction({ key }), null);
  for (const key of ["defaultPrevented", "isComposing", "repeat", "ctrlKey", "altKey", "metaKey", "shiftKey"]) {
    assert.equal(api.shortcutAction({ key: "[", [key]: true }), null);
  }
  assert.equal(api.shortcutAction({ key: "[", keyCode: 229 }), null);
  assert.equal(api.shortcutAction({ key: "[", target: { isContentEditable: true } }), null);
  assert.equal(api.shortcutAction({ key: "[", composedPath: () => [{ closest: () => ({}) }] }), null);
});

test("ASS 格式、多行逗號、位置、樣式與向量圖形", () => {
  const parsed = api.parseSubtitles(ASS);
  assert.equal(parsed.cues.length, 3);
  assert.equal(parsed.cues[0].text, "第一句\n第二行,包含逗號");
  assert.equal(parsed.cues[0].bold, true);
  assert.equal(parsed.cues[1].alignment, 7);
  assert.equal(parsed.cues[1].italic, true);
  assert.deepEqual(plain(parsed.cues[1].position), { x: 50, y: 40 });
  assert.equal(parsed.cues[2].text, "可見文字");
  assert.equal(parsed.resX, 640);
  assert.equal(parsed.resY, 360);
});

test("正值延後／負值提前且尾端不重複顯示", () => {
  const cues = api.parseSubtitles(ASS).cues;
  assert.equal(api.activeCues(cues, 10, 100).length, 0);
  assert.equal(api.activeCues(cues, 10.1, 100).length, 1);
  assert.equal(api.activeCues(cues, 9.9, -100).length, 1);
  assert.equal(api.activeCues(cues, 11, 0).length, 0);
});

test("WebVTT 時間與不支援字幕拒絕處理", () => {
  const p = api.parseSubtitles("WEBVTT\n\n1\n00:01.100 --> 00:02.200\n<b>對白</b>\n");
  assert.equal(p.cues[0].start, 1.1);
  assert.equal(p.cues[0].text, "對白");
  assert.equal(api.parseTime("1:02:03.45"), 3723.45);
  assert.ok(Number.isNaN(api.parseTime("00:99.00")));
  for (const s of ["", "<tt>TTML</tt>", "A".repeat(2000001)]) assert.throws(() => api.parseSubtitles(s));
});

const video = (patch = {}) => ({
  duration: 100,
  currentTime: 99.5,
  paused: false,
  seeking: false,
  ended: false,
  ...patch,
});
const settings = { autoNext: true, endOffset: 0.5 };
test("結尾 0.5 秒正常換集，不在片尾區間提前換集", () => {
  assert.equal(api.shouldAdvance(video(), settings, 0, 100), true);
  assert.equal(api.shouldAdvance(video({ currentTime: 90 }), settings, 0, 100), false);
  assert.equal(api.shouldAdvance(video({ paused: true }), settings, 0, 100), false);
  assert.equal(api.shouldAdvance(video({ seeking: true }), settings, 0, 100), false);
  assert.equal(api.shouldAdvance(video(), { ...settings, autoNext: false }, 1000, 100), false);
});
test("跳過片尾後卡在結尾且暫停仍換集；彩蛋未到結尾不換", () => {
  assert.equal(api.shouldAdvance(video({ paused: true, currentTime: 100 }), settings, 1000, 100), true);
  assert.equal(api.shouldAdvance(video({ paused: true, currentTime: 98 }), settings, 1000, 100), false);
  assert.equal(api.shouldAdvance(video({ paused: true, currentTime: 100 }), settings, 99, 100), false);
});
test("結尾 0 秒依 ended，排除無效片長／時間", () => {
  assert.equal(api.shouldAdvance(video(), { ...settings, endOffset: 0 }, 0, 100), false);
  assert.equal(api.shouldAdvance(video({ ended: true, paused: true }), { ...settings, endOffset: 0 }, 0, 100), true);
  for (const patch of [
    { duration: Number.NaN },
    { duration: Number.POSITIVE_INFINITY },
    { duration: 0 },
    { currentTime: Number.NaN },
    { currentTime: 102 },
  ]) {
    assert.equal(api.shouldAdvance(video(patch), settings, 0, 100), false);
  }
});
