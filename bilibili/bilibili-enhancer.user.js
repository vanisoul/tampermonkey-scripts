// ==UserScript==
// @name         Bilibili 播放增強
// @namespace    https://github.com/vanisoul/tampermonkey-typescript
// @version      4.0.0
// @description  原生 JavaScript Bilibili 快轉、緩衝、畫質與保守 CDN 增強；預設全部停用。
// @author       Vanisoul
// @match        https://www.bilibili.com/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        GM_unregisterMenuCommand
// @noframes
// @license      MIT
// ==/UserScript==

(function () {
"use strict";

// ── Settings, shortcut and resource-selection policies ──
// Pure policy module: no DOM mutation, storage, timers, or network requests.
const SETTINGS_KEY = "bilibili-native-enhancer:v1:settings";
const HALF_LIFE_MS = 3_600_000;
const DEFAULT_SETTINGS = Object.freeze({
  version: 1,
  skipEnabled: false,
  skipKey: "j",
  skipSeconds: 90,
  bufferEnabled: false,
  bufferKey: "v",
  bufferSeconds: 250,
  qualityEnabled: false,
  qualityOrder: Object.freeze([1080, 720, 480, 360]),
  highBitratePriority: true,
  cdnEnabled: false,
  cdnMode: "smart",
  cdnPool: Object.freeze([]),
  selectedCdns: Object.freeze([]),
});
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const finite = (value, min, max) => typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
const keyValid = (value) => typeof value === "string" && /^[a-z0-9]$/i.test(value);
const qualityValid = (value) => Number.isInteger(value) && value >= 144 && value <= 4320;

function isTrustedCdnHost(host) {
  if (typeof host !== "string" || host.length > 253) return false;
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+bilivideo\.com$/.test(host)
    || host === "upos-hz-mirrorakam.akamaized.net";
}

function normalizeSettings(raw) {
  const source = object(raw) ? raw : {};
  const result = { ...DEFAULT_SETTINGS, qualityOrder: [...DEFAULT_SETTINGS.qualityOrder], cdnPool: [], selectedCdns: [] };
  for (const key of ["skipEnabled", "bufferEnabled", "qualityEnabled", "highBitratePriority", "cdnEnabled"]) {
    if (typeof source[key] === "boolean") result[key] = source[key];
  }
  for (const key of ["skipKey", "bufferKey"]) if (keyValid(source[key])) result[key] = source[key].toLowerCase();
  for (const key of ["skipSeconds", "bufferSeconds"]) {
    if (finite(source[key], 1, 3600)) result[key] = source[key];
  }
  if (Array.isArray(source.qualityOrder) && source.qualityOrder.length > 0 && source.qualityOrder.length <= 32
    && source.qualityOrder.every(qualityValid)) result.qualityOrder = [...new Set(source.qualityOrder)];
  if (source.cdnMode === "round-robin" || source.cdnMode === "smart") result.cdnMode = source.cdnMode;
  if (Array.isArray(source.cdnPool)) result.cdnPool = [...new Set(source.cdnPool.filter(isTrustedCdnHost))].slice(0, 64);
  if (Array.isArray(source.selectedCdns)) result.selectedCdns = result.cdnPool.filter((host) => source.selectedCdns.includes(host));
  // A single key must never trigger two enabled actions.
  if (result.skipKey === result.bufferKey) result.bufferKey = result.skipKey === "v" ? "b" : "v";
  return result;
}

function shouldHandleShortcut(event, key, enabled) {
  if (enabled !== true || !event || !keyValid(key) || typeof event.key !== "string"
    || event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229
    || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  let path = [event.target];
  try { if (typeof event.composedPath === "function") path = [...path, ...event.composedPath()]; } catch { return false; }
  for (const target of path) {
    if (!target) continue;
    if (/^(INPUT|TEXTAREA|SELECT)$/i.test(target.tagName || "") || target.isContentEditable
      || (typeof target.closest === "function" && target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])'))) return false;
  }
  return event.key.toLowerCase() === key.toLowerCase();
}

function rankQualities(list, order = DEFAULT_SETTINGS.qualityOrder, highBitratePriority = true) {
  if (!Array.isArray(list) || !Array.isArray(order)) return [];
  return list.map((item, index) => ({ ...item, index, priority: order.indexOf(item?.height) }))
    .filter((item) => item.priority >= 0 && finite(item.bitrate, 0, Number.MAX_SAFE_INTEGER))
    .sort((a, b) => a.priority - b.priority || (highBitratePriority ? b.bitrate - a.bitrate : a.bitrate - b.bitrate) || a.index - b.index);
}

function parseMediaUrl(input) {
  if (typeof input !== "string") return null;
  try {
    const url = new URL(input);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash
      || !isTrustedCdnHost(url.hostname) || !/^\/upgcxcode\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.m4s$/.test(url.pathname)) return null;
    return url;
  } catch { return null; }
}

// Deliberately conservative: signed query and original host remain in the key.
// Never generalize a successful probe across videos, codecs, or media tracks.
function resourceKey(url, mediaType, codec) {
  const parsed = parseMediaUrl(url);
  if (!parsed || !["audio", "video"].includes(mediaType) || typeof codec !== "string" || !codec.trim() || codec.length > 256) return null;
  return JSON.stringify([parsed.href, mediaType, codec]);
}

function buildCandidateUrl(original, host, manifestUrls = []) {
  const source = parseMediaUrl(original);
  if (!source || !isTrustedCdnHost(host)) return null;
  if (source.hostname === host) return source.href;
  // Never synthesize an Akamai URL: only an intact manifest URL is eligible.
  // An original Akamai URL may target a trusted bilivideo host for a resource probe;
  // the returned URL is NOT evidence of compatibility until that probe succeeds.
  if (host.endsWith(".akamaized.net")) {
    if (!Array.isArray(manifestUrls)) return null;
    for (const value of manifestUrls) {
      const candidate = parseMediaUrl(value);
      if (candidate?.hostname === host && candidate.pathname === source.pathname) return candidate.href;
    }
    return null;
  }
  source.hostname = host;
  return source.href;
}

function validateRangeResponse({ status, contentRange, contentType, body, rangeStart = 0, rangeEnd = 1023, maxBytes = 65536 } = {}) {
  if (status !== 206 || !Number.isSafeInteger(rangeStart) || rangeStart < 0 || !Number.isSafeInteger(rangeEnd)
    || rangeEnd < rangeStart || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 1_048_576) return false;
  const match = typeof contentRange === "string" && /^bytes (\d+)-(\d+)\/(\d+)$/.exec(contentRange);
  if (!match) return false;
  const [start, end, total] = match.slice(1).map(Number);
  if (![start, end, total].every(Number.isSafeInteger) || start !== rangeStart || total <= end || end < start
    || end !== Math.min(rangeEnd, total - 1) || end - start + 1 > maxBytes) return false;
  const bytes = body instanceof Uint8Array ? body : body instanceof ArrayBuffer ? new Uint8Array(body) : null;
  if (!bytes || bytes.byteLength !== end - start + 1 || bytes.byteLength > maxBytes) return false;
  if (typeof contentType !== "string" || !/^(?:video\/[^;\s]+|audio\/[^;\s]+|application\/octet-stream)(?:\s*;|$)/i.test(contentType)) return false;
  const prefix = new TextDecoder().decode(bytes.subarray(0, 512)).trimStart().toLowerCase();
  if (/^(?:<!doctype|<html|<head|<body|<script|<\?xml|\{|\[)/.test(prefix)) return false;
  // A beginning-of-file probe must contain an ISO BMFF box, not merely a media MIME label.
  if (start === 0) {
    if (bytes.length < 8) return false;
    const box = String.fromCharCode(...bytes.subarray(4, 8));
    if (!["ftyp", "styp", "moof", "sidx"].includes(box)) return false;
  }
  return true;
}

const cleanTime = (now) => finite(now, 0, Number.MAX_SAFE_INTEGER) ? now : 0;
const cleanCount = (count) => finite(count, 0, 1e9) ? count : 0;

// Engineering adaptation of discounted TS (https://arxiv.org/html/1707.09727v1#S3):
// replace per-round gamma with 2^(-elapsedMs / 1h), discount evidence of ALL arms,
// retain an undiscounted Beta(1,1) prior, and add one Bernoulli observation.
// A backwards clock freezes time; it never increases evidence or double-counts decay.
function decayEvidence(state, now = Date.now()) {
  const time = cleanTime(now);
  const previous = object(state) && finite(state.updatedAt, 0, Number.MAX_SAFE_INTEGER) ? state.updatedAt : time;
  const updatedAt = Math.max(previous, time);
  const discount = 2 ** (-(updatedAt - previous) / HALF_LIFE_MS);
  const arms = Object.create(null);
  if (object(state?.arms)) {
    for (const [id, counts] of Object.entries(state.arms).slice(0, 512)) {
      if (id.length <= 4096 && object(counts)) arms[id] = { success: cleanCount(counts.success) * discount, failure: cleanCount(counts.failure) * discount };
    }
  }
  return { updatedAt, arms };
}

function recordOutcome(state, id, success, now = Date.now()) {
  const next = decayEvidence(state, now);
  if (typeof id !== "string" || !id || id.length > 4096 || typeof success !== "boolean") return next;
  const prior = next.arms[id] || { success: 0, failure: 0 };
  next.arms[id] = { success: Math.min(1e9, prior.success + (success ? 1 : 0)), failure: Math.min(1e9, prior.failure + (success ? 0 : 1)) };
  return next;
}

function uniform(rng) {
  const value = rng();
  if (!finite(value, 0, 1) || value === 1) throw new RangeError("rng 必須回傳 [0,1) 的有限數值");
  return Math.max(Number.EPSILON, value);
}

// Marsaglia–Tsang gamma sampler; ratio of independent Gamma variates is Beta.
// Bounded retries fail explicitly for a pathological injected RNG, never use the mean.
function gamma(shape, rng) {
  if (shape < 1) return gamma(shape + 1, rng) * uniform(rng) ** (1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (let attempt = 0; attempt < 10000; attempt++) {
    const x = Math.sqrt(-2 * Math.log(uniform(rng))) * Math.cos(2 * Math.PI * uniform(rng));
    const base = 1 + c * x;
    if (base <= 0) continue;
    const v = base ** 3;
    const u = uniform(rng);
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
  throw new RangeError("rng 無法產生可接受的 Gamma 樣本");
}

function sampleBeta(alpha, beta, rng = Math.random) {
  if (!finite(alpha, 1e-6, 1e9 + 1) || !finite(beta, 1e-6, 1e9 + 1)) throw new RangeError("Beta 參數不合法");
  const a = gamma(alpha, rng);
  const b = gamma(beta, rng);
  return a / (a + b);
}

function selectCandidate({ mode = "smart", candidates = [], selectedIds = [], resourceKey: key, evidence, cursor = 0, now = Date.now(), rng = Math.random } = {}) {
  const nextEvidence = decayEvidence(evidence, now);
  const eligible = Array.isArray(candidates) && Array.isArray(selectedIds) && typeof key === "string" && key
    ? candidates.filter((item) => object(item) && typeof item.id === "string" && selectedIds.includes(item.id)
      && item.verified === true && item.resourceKey === key && parseMediaUrl(item.url)) : [];
  const unique = eligible ? eligible.filter((item, index) => eligible.findIndex((other) => other.id === item.id) === index) : [];
  const position = Number.isSafeInteger(cursor) && cursor >= 0 ? cursor : 0;
  if (!unique.length || !["smart", "round-robin"].includes(mode)) return { candidate: null, cursor: position, evidence: nextEvidence };
  if (mode === "round-robin") return { candidate: unique[position % unique.length], cursor: (position % unique.length + 1) % unique.length, evidence: nextEvidence };
  let candidate = null;
  let best = -1;
  for (const item of unique) {
    // Evidence IDs must be resource-scoped, not merely host-scoped.
    const counts = nextEvidence.arms[JSON.stringify([key, item.id])] || { success: 0, failure: 0 };
    const draw = sampleBeta(1 + counts.success, 1 + counts.failure, rng);
    if (draw > best) { candidate = item; best = draw; }
  }
  return { candidate, cursor: position, evidence: nextEvidence };
}

function evidenceKey(key, candidateId) {
  return JSON.stringify([key, candidateId]);
}

// ── Native settings dialog and non-focusing toast ──
const createUI = (() => {
const trustedHost = isTrustedCdnHost;
const CSS = `
:host{all:initial;font:15px/1.5 system-ui,sans-serif;color:#e8edf5;color-scheme:dark}
*{box-sizing:border-box}dialog{color:inherit;background:#16202d;border:1px solid #52657d;
 border-radius:18px;width:min(680px,94vw);max-height:88dvh;padding:22px;overflow:auto}
dialog::backdrop{background:#0009}h2{margin:0 0 14px;font-size:21px}h3{margin:0;font-size:16px}
section{border-top:1px solid #46556a;padding:16px 0}.row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.heading{justify-content:space-between}label{display:flex;gap:8px;align-items:center;margin:10px 0}
input{font:inherit;padding:7px;border:1px solid #8190a4;border-radius:7px;background:#0d1520;color:inherit;max-width:100%}
input[type=number]{width:110px}input.key{width:60px}input.wide{width:100%}
button{font:inherit;cursor:pointer;padding:7px 13px;color:inherit;background:#26364c;border:1px solid #8190a4;border-radius:8px}
button:focus-visible,input:focus-visible{outline:3px solid #70d8ff;outline-offset:3px}
button[role=switch],button[aria-pressed]{border-radius:999px}button[aria-checked=true],button[aria-pressed=true]{background:#075a73;border-color:#70d8ff}
button:disabled{opacity:.55;cursor:default}.hint,.result{font-size:13px;color:#c1cfdf}.candidate{padding:10px 0;border-bottom:1px solid #35455b}
.candidate label{overflow-wrap:anywhere;flex:1;margin:0}.result{display:block;margin-top:5px}
.error{color:#ffbdbd;min-height:1.5em}.actions{display:flex;justify-content:flex-end;gap:10px;margin-top:12px}
.toast{position:fixed;top:24px;right:24px;max-width:min(440px,85vw);padding:12px 18px;
 background:#182b3a;color:#fff;border:1px solid #70d8ff;border-radius:12px;z-index:2147483647;
 pointer-events:none;overflow-wrap:anywhere}.toast:empty{display:none}
@media(prefers-reduced-motion:no-preference){button{transition:background .15s}}
`;

/** UI owns no GM APIs and performs no network requests.
 * onTestCandidates(hosts, {signal}) returns [{host,status,method,checkedAt,latencyMs,reason}].
 * Only validated Range results (method: "range") may use status: "available".
 */
function createUI({
  document,
  getSettings = () => ({}),
  getResourceKey = () => undefined,
  onSave = () => {},
  onTestCandidates = async () => [],
  isTrustedCdnHost = trustedHost,
  toastDuration = 2600,
} = {}) {
  if (!document?.createElement) throw new TypeError("需要 document");
  const view = document.defaultView;
  const host = document.createElement("div");
  host.dataset.bilibiliNativeUi = "";
  const root = host.attachShadow({ mode: "open" });
  const el = (tag, text, attrs = {}) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    return node;
  };
  root.append(el("style", CSS));
  const status = el("div", "", { class: "toast", role: "status", "aria-live": "polite", "aria-atomic": "true" });
  root.append(status);
  (document.body || document.documentElement).append(host);
  let destroyed = false;
  let timer;
  let dialog;
  let listeners;
  let probe;
  let generation = 0;
  let priorFocus;
  let draft;
  const results = new Map();
  let candidates;
  let probeButton;
  let cancelButton;
  let probeStatus;
  let error;

  function toast(message) {
    if (destroyed) return;
    view.clearTimeout(timer);
    status.textContent = String(message);
    timer = view.setTimeout(() => {
      status.textContent = "";
    }, toastDuration);
  }
  function stopProbe() {
    probe?.abort();
    probe = undefined;
    generation++;
    if (probeButton) probeButton.disabled = false;
    if (cancelButton) cancelButton.hidden = true;
    if (probeStatus) probeStatus.textContent = "";
  }
  function close() {
    if (!dialog) return;
    stopProbe();
    listeners?.abort();
    const old = dialog;
    dialog = undefined;
    if (old.open) old.close();
    old.remove();
    candidates = probeButton = cancelButton = probeStatus = error = undefined;
    if (priorFocus?.isConnected) priorFocus.focus({ preventScroll: true });
    priorFocus = undefined;
  }
  function resultText(hostname) {
    const result = results.get(hostname);
    if (!result || (getResourceKey() !== undefined && result.resourceKey !== getResourceKey())) return "未知｜尚未測試目前資源";
    const available = result.status === "available" && result.method === "range";
    const label = available ? "可用（僅限本次資源）" : result.status === "failed" ? "失敗" : "未知";
    const date = new Date(result.checkedAt);
    const time = Number.isFinite(date.getTime()) ? date.toLocaleString("zh-TW") : "尚無測試時間";
    const latency =
      result.method === "range" && Number.isFinite(result.latencyMs) && result.latencyMs >= 0
        ? `受限 Range 延遲 ${Math.round(result.latencyMs)} ms（非持續下載速度）`
        : "無有效受限 Range 延遲";
    return `${label}｜${time}｜${latency}${result.reason ? `｜${String(result.reason)}` : ""}`;
  }
  function clearProbeResults() {
    if (destroyed) return;
    stopProbe();
    results.clear();
    renderCandidates();
  }
  function updateProbeResults(items) {
    if (destroyed || !Array.isArray(items)) return;
    for (const item of items) {
      if (item && isTrustedCdnHost(item.host)
        && (getResourceKey() === undefined || item.resourceKey === getResourceKey())) results.set(item.host, { ...item });
    }
    renderCandidates();
  }
  function listen(node, type, callback) {
    node.addEventListener(type, callback, { signal: listeners.signal });
    return node;
  }
  function button(text, callback, attrs) {
    return listen(el("button", text, { type: "button", ...attrs }), "click", callback);
  }
  function renderCandidates() {
    if (!candidates || destroyed) return;
    // Row listeners live on the dialog's delegated handler, not detached nodes.
    candidates.replaceChildren();
    for (const hostname of draft.cdnPool) {
      const row = el("div", undefined, { class: "candidate" });
      const line = el("div", undefined, { class: "row" });
      const label = el("label");
      const check = el("input", undefined, {
        type: "checkbox",
        "data-host": hostname,
        "aria-label": `選取 ${hostname}`,
      });
      check.checked = draft.selectedCdns.includes(hostname);
      label.append(check, document.createTextNode(hostname));
      const remove = el("button", "移除", {
        type: "button",
        "data-remove": hostname,
        "aria-label": `移除 ${hostname}`,
      });
      line.append(label, remove);
      row.append(line, el("span", resultText(hostname), { class: "result" }));
      candidates.append(row);
    }
    if (!draft.cdnPool.length) candidates.append(el("p", "尚無候選，請新增可信任的 CDN host。", { class: "hint" }));
  }
  async function testCandidates() {
    if (probe || !draft.cdnPool.length) return;
    probe = new view.AbortController();
    const controller = probe;
    const current = ++generation;
    probeButton.disabled = true;
    cancelButton.hidden = false;
    probeStatus.textContent = "測試中：只量測目前資源的受限 Range，不代表所有影片皆可用。";
    try {
      const items = await onTestCandidates([...draft.cdnPool], { signal: controller.signal });
      if (destroyed || !dialog || current !== generation) return;
      updateProbeResults(items);
      probeStatus.textContent = "測試完成；未知表示尚無有效媒體驗證。";
    } catch (reason) {
      if (destroyed || !dialog || current !== generation) return;
      probeStatus.textContent = reason?.name === "AbortError" ? "已取消測試" : "測試未完成，請等待影片載入後重試。";
    } finally {
      if (!destroyed && dialog && current === generation) {
        probe = undefined;
        probeButton.disabled = false;
        cancelButton.hidden = true;
      }
    }
  }
  function open() {
    if (destroyed || dialog) return;
    draft = normalizeSettings(getSettings());
    priorFocus = document.activeElement;
    while (priorFocus?.shadowRoot?.activeElement) priorFocus = priorFocus.shadowRoot.activeElement;
    listeners = new view.AbortController();
    dialog = el("dialog", undefined, { "aria-labelledby": "bne-title" });
    const form = el("form", undefined, { novalidate: "" });
    form.append(el("h2", "Bilibili 原生增強設定", { id: "bne-title" }));
    const fields = {};
    function field(parent, labelText, key, type, value) {
      const label = el("label", labelText);
      const input = el("input", undefined, { type, name: key, "aria-label": labelText });
      input.value = value;
      fields[key] = input;
      label.append(input);
      parent.append(label);
      return input;
    }
    function section(title, enabledKey) {
      const node = el("section");
      const heading = el("div", undefined, { class: "row heading" });
      const toggle = button(
        draft[enabledKey] ? "已啟用" : "已停用",
        () => {
          draft[enabledKey] = !draft[enabledKey];
          toggle.setAttribute("aria-checked", String(draft[enabledKey]));
          toggle.textContent = draft[enabledKey] ? "已啟用" : "已停用";
        },
        { role: "switch", "aria-label": title, "aria-checked": draft[enabledKey] },
      );
      heading.append(el("h3", title), toggle);
      node.append(heading);
      form.append(node);
      return node;
    }
    const skip = section("快轉", "skipEnabled");
    field(skip, "快轉快捷鍵", "skipKey", "text", draft.skipKey).className = "key";
    field(skip, "快轉秒數", "skipSeconds", "number", draft.skipSeconds);
    const buffer = section("緩衝", "bufferEnabled");
    field(buffer, "緩衝資訊快捷鍵", "bufferKey", "text", draft.bufferKey).className = "key";
    field(buffer, "向前緩衝秒數", "bufferSeconds", "number", draft.bufferSeconds);
    buffer.append(el("p", "快捷鍵只接受單一英文字母或數字，且兩項不可相同。秒數範圍 1–3600。", { class: "hint" }));
    const quality = section("畫質", "qualityEnabled");
    field(quality, "畫質優先序（逗號分隔）", "qualityOrder", "text", draft.qualityOrder.join(", ")).className = "wide";
    const bitrate = field(quality, "同畫質優先高 bitrate", "highBitratePriority", "checkbox", "");
    bitrate.checked = draft.highBitratePriority;
    const cdn = section("CDN", "cdnEnabled");
    cdn.append(el("p", "勾選候選不會啟用 CDN；僅改用目前資源已驗證可用的已選節點。", { class: "hint" }));
    const modes = el("div", undefined, { class: "row", role: "group", "aria-label": "CDN 分配模式" });
    for (const [mode, label] of [
      ["smart", "智慧分配"],
      ["round-robin", "無權重輪詢"],
    ]) {
      const option = button(
        label,
        () => {
          draft.cdnMode = mode;
          for (const child of modes.children) child.setAttribute("aria-pressed", String(child === option));
        },
        { "aria-pressed": draft.cdnMode === mode },
      );
      modes.append(option);
    }
    cdn.append(
      modes,
      el("p", "智慧模式依實際經過時間衰減歷史；輪詢不採效能權重。DNS 或 HTTP 200 不代表可用。", { class: "hint" }),
    );
    candidates = el("div", undefined, { "data-candidates": "" });
    listen(candidates, "change", (event) => {
      const hostname = event.target.dataset.host;
      if (!hostname || !draft.cdnPool.includes(hostname)) return;
      draft.selectedCdns = draft.cdnPool.filter((host) =>
        host === hostname ? event.target.checked : draft.selectedCdns.includes(host),
      );
    });
    listen(candidates, "click", (event) => {
      const hostname = event.target.dataset.remove;
      if (!hostname) return;
      stopProbe();
      draft.cdnPool = draft.cdnPool.filter((host) => host !== hostname);
      draft.selectedCdns = draft.selectedCdns.filter((host) => host !== hostname);
      renderCandidates();
    });
    cdn.append(candidates);
    const input = field(cdn, "新增 CDN host", "newHost", "text", "");
    input.className = "wide";
    cdn.append(
      button("新增候選", () => {
        const hostname = input.value.trim().toLowerCase();
        if (!isTrustedCdnHost(hostname)) {
          error.textContent = "請輸入可信任的 CDN host，不含網址協定、路徑或連接埠。";
          return;
        }
        if (draft.cdnPool.includes(hostname)) {
          error.textContent = "候選已存在。";
          return;
        }
        if (draft.cdnPool.length >= 64) {
          error.textContent = "候選上限為 64 個。";
          return;
        }
        stopProbe();
        draft.cdnPool.push(hostname);
        input.value = "";
        error.textContent = "";
        renderCandidates();
      }),
    );
    probeButton = button("測試候選", testCandidates);
    cancelButton = button("取消測試", () => {
      stopProbe();
      probeStatus.textContent = "已取消測試";
    });
    cancelButton.hidden = true;
    probeStatus = el("p", "", { role: "status", class: "hint" });
    cdn.append(probeButton, cancelButton, probeStatus);
    error = el("p", "", { role: "status", class: "error" });
    const actions = el("div", undefined, { class: "actions" });
    const save = el("button", "儲存設定", { type: "submit" });
    actions.append(button("關閉", close), save);
    form.append(error, actions);
    listen(form, "submit", async (event) => {
      event.preventDefault();
      if (save.disabled) return;
      const value = { ...draft, highBitratePriority: bitrate.checked };
      for (const key of ["skipKey", "bufferKey"]) {
        value[key] = fields[key].value.trim().toLowerCase();
        if (!/^[a-z0-9]$/.test(value[key])) {
          error.textContent = "快捷鍵必須是單一英文字母或數字。";
          fields[key].focus();
          return;
        }
      }
      if (value.skipKey === value.bufferKey) {
        error.textContent = "兩項快捷鍵不可相同。";
        return;
      }
      for (const key of ["skipSeconds", "bufferSeconds"]) {
        value[key] = Number(fields[key].value);
        if (!Number.isFinite(value[key]) || value[key] < 1 || value[key] > 3600) {
          error.textContent = "秒數必須介於 1–3600。";
          fields[key].focus();
          return;
        }
      }
      const parts = fields.qualityOrder.value.split(/[,，]/).map((part) => part.trim());
      value.qualityOrder = parts.map(Number);
      if (
        parts.length > 32 ||
        parts.some((part) => !/^\d+$/.test(part)) ||
        value.qualityOrder.some((n) => n < 144 || n > 4320)
      ) {
        error.textContent = "畫質請輸入 144–4320 的整數，以逗號分隔，最多 32 項。";
        fields.qualityOrder.focus();
        return;
      }
      const activeDialog = dialog;
      save.disabled = true;
      try {
        await onSave(normalizeSettings(value));
        if (destroyed || dialog !== activeDialog) return;
        close();
        toast("設定已儲存");
      } catch {
        if (!destroyed && dialog === activeDialog) {
          error.textContent = "儲存失敗，請重試。";
          save.disabled = false;
        }
      }
    });
    listen(dialog, "cancel", (event) => {
      event.preventDefault();
      close();
    });
    // The site calls preventDefault() on Escape, which suppresses the native dialog
    // cancel; handle it in the capture phase while the dialog is open.
    view.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || event.isComposing || event.keyCode === 229 || !dialog?.open) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }, { capture: true, signal: listeners.signal });
    listen(dialog, "close", () => close());
    dialog.append(form);
    root.append(dialog);
    renderCandidates();
    dialog.showModal();
  }
  function destroy() {
    if (destroyed) return;
    close();
    destroyed = true;
    view.clearTimeout(timer);
    results.clear();
    host.remove();
  }
  return { open, close, toast, destroy, updateProbeResults, clearProbeResults };
}

return createUI;
})();

// ── Player lifecycle and reversible settings ──
const createPlayerController = (() => {
// One interception per realm, shared by controller consumers.
const realms = new WeakMap();
const safely = (fn) => { try { return fn(); } catch { return undefined; } };

function intercept(window) {
  const subscribers = new Set();
  const undo = [];
  const prototypes = new WeakSet();
  let active = true;
  const notify = (instance, source) => {
    if (!active || !instance?.player || typeof instance.player.getBufferLength !== "function") return;
    for (const listener of subscribers) safely(() => listener(instance, source));
  };
  const hook = (Constructor) => {
    const proto = Constructor?.prototype;
    if (!proto || prototypes.has(proto)) return;
    prototypes.add(proto);
    for (const name of ["initialize", "on"]) {
      const descriptor = Object.getOwnPropertyDescriptor(proto, name);
      const original = proto[name];
      if (typeof original !== "function" || (descriptor && (!descriptor.configurable || !descriptor.writable))) continue;
      function wrapper(...args) {
        const result = Reflect.apply(original, this, args);
        // Site exceptions pass through unchanged; our callbacks never escape.
        safely(() => notify(this, name === "initialize" ? args[0] : undefined));
        if (name === "initialize") Promise.resolve().then(() => safely(() => notify(this, args[0])));
        return result;
      }
      safely(() => {
        Object.defineProperty(proto, name, { ...(descriptor || { configurable: true, enumerable: false, writable: true }), value: wrapper });
        undo.push(() => {
          if (proto[name] !== wrapper) return;
          if (descriptor) Object.defineProperty(proto, name, descriptor);
          else delete proto[name];
        });
      });
    }
  };
  const descriptor = Object.getOwnPropertyDescriptor(window, "DashPlayer");
  if (!descriptor || (descriptor.configurable && "value" in descriptor && descriptor.writable)) {
    let value = descriptor?.value;
    const get = () => value;
    const set = (next) => { value = next; safely(() => hook(next)); };
    safely(() => {
      Object.defineProperty(window, "DashPlayer", { configurable: true, enumerable: descriptor?.enumerable ?? true, get, set });
      undo.push(() => {
        const current = Object.getOwnPropertyDescriptor(window, "DashPlayer");
        if (current?.get !== get || current?.set !== set) return;
        // Preserve assignments made by the site while restoring its data descriptor.
        Object.defineProperty(window, "DashPlayer", descriptor ? { ...descriptor, value } : { configurable: true, enumerable: true, writable: true, value });
      });
    });
  }
  safely(() => hook(window.DashPlayer));
  return {
    subscribers,
    destroy() { active = false; for (const restore of undo.reverse()) safely(restore); realms.delete(window); },
  };
}

/** current is the site's outer DashPlayer; keyboard listeners belong to main. */
function createPlayerController({ window = globalThis.window, getSettings = () => ({}), onPlayerChange, onManifest, onDiagnostic } = {}) {
  let shared = realms.get(window);
  if (!shared) { shared = intercept(window); realms.set(window, shared); }
  let current = null;
  let inner = null;
  let destroyed = false;
  let signature = "";
  const snapshots = new Map();
  const bufferHooks = new Map();
  let bufferWriteDepth = 0;
  // Ordering of site requests: a site setter may cascade into the other buffer setters.
  let bufferSeq = 0;
  let bufferCascadeSeq = 0;
  const listeners = [];
  const diagnostics = { skipped: [], applied: [], bufferRestoration: [] };
  const report = () => safely(() => onDiagnostic?.({ ...diagnostics, skipped: [...diagnostics.skipped], applied: [...diagnostics.applied] }));
  const restore = (group) => {
    for (const [id, snapshot] of snapshots) {
      if (group && snapshot.group !== group) continue;
      // Do not undo a setting changed subsequently by the site/user.
      safely(() => { if (Object.is(snapshot.read(), snapshot.applied)) snapshot.write(snapshot.original); });
      snapshots.delete(id);
    }
  };
  const setting = (group, name, value, args = []) => {
    const get = `get${name}`;
    const set = `set${name}`;
    if (typeof inner?.[get] !== "function" || typeof inner?.[set] !== "function") {
      diagnostics.skipped.push(`${name}: 缺少可還原的 getter，沿用原站`);
      return;
    }
    safely(() => {
      const target = inner;
      const read = () => target[get](...args);
      const write = (next) => target[set](...args, next);
      const original = read();
      if (original === undefined || (typeof value === "number" && !Number.isFinite(original))) return;
      write(value);
      snapshots.set(`${group}:${name}`, { group, original, applied: value, read, write });
      diagnostics.applied.push(name);
    });
  };
  function restoreBuffer() {
    // Disable every wrapper before restoring: setters may call one another.
    for (const hook of bufferHooks.values()) hook.active = false;
    const stable = bufferHooks.get("StableBufferTime")?.last;
    if (bufferHooks.size) diagnostics.bufferRestoration = [];
    for (const hook of bufferHooks.values()) {
      safely(() => {
        if (hook.target[hook.method] === hook.wrapper) {
          if (hook.descriptor) Object.defineProperty(hook.target, hook.method, hook.descriptor);
          else delete hook.target[hook.method];
        }
      });
    }
    // Replay the site's requests oldest first. A value last written by another setter's
    // cascade is not restored on its own; replaying the parent reproduces it.
    const order = [...bufferHooks].sort(([, a], [, b]) => (a.seq || 0) - (b.seq || 0));
    for (const [name, hook] of order) {
      if ((hook.cascadeSeq || 0) > (hook.seq || 0)) continue;
      if (!hook.seq) {
        // Only an enable-time snapshot: if the site changed this value through a path we
        // did not intercept, keep the site's value instead of writing the snapshot back.
        const current = safely(() => hook.target[`get${name}`]?.());
        if (Number.isFinite(current) && current !== hook.written) {
          diagnostics.bufferRestoration.push(`${name}: 原站已另行變更，保留目前值`);
          continue;
        }
      }
      let value = hook.last;
      if (name === "BufferAheadToKeep" && !Number.isFinite(value)) {
        const currentStable = Number.isFinite(stable) ? stable : safely(() => hook.target.getStableBufferTime());
        if (Number.isFinite(currentStable)) {
          value = currentStable + 10;
          diagnostics.bufferRestoration.push("BufferAheadToKeep: 未觀察原站要求值，依 stable + 10 推估還原");
        } else diagnostics.bufferRestoration.push("BufferAheadToKeep: 無法推估原站值，維持目前值");
      }
      if (Number.isFinite(value)) safely(() => Reflect.apply(hook.original, hook.target, [value]));
    }
    bufferHooks.clear();
  }
  function applyBuffer(seconds) {
    for (const name of ["StableBufferTime", "BufferTimeAtTopQuality", "BufferTimeAtTopQualityLongForm", "BufferAheadToKeep"]) {
      let hook = bufferHooks.get(name);
      if (!hook) {
        const target = inner;
        const method = `set${name}`;
        const original = target[method];
        const descriptor = Object.getOwnPropertyDescriptor(target, method);
        if (typeof original !== "function" || (descriptor && (!descriptor.configurable && !descriptor.writable))) {
          diagnostics.skipped.push(`${name}: 缺少可攔截的 setter，沿用原站`);
          continue;
        }
        const value = safely(() => target[`get${name}`]?.());
        hook = { target, method, original, descriptor, last: Number.isFinite(value) ? value : undefined, active: true, floor: 0 };
        hook.wrapper = function (...args) {
          if (!hook.active || this !== target || !Number.isFinite(args[0])) return Reflect.apply(original, this, args);
          const requested = args[0];
          const applied = [...args];
          applied[0] = Math.max(requested, hook.floor);
          const direct = !bufferWriteDepth;
          const seq = direct ? ++bufferSeq : 0;
          if (!direct && bufferCascadeSeq) hook.cascadeSeq = bufferCascadeSeq;
          const outerCascade = bufferCascadeSeq;
          bufferWriteDepth++;
          if (direct) bufferCascadeSeq = seq;
          try {
            const returned = Reflect.apply(original, this, applied);
            hook.written = applied[0];
            if (direct) { hook.last = requested; hook.seq = seq; }
            return returned;
          } finally { bufferWriteDepth--; bufferCascadeSeq = outerCascade; }
        };
        const installed = safely(() => {
          Object.defineProperty(target, method, descriptor ? { ...descriptor, value: hook.wrapper } : {
            configurable: true, enumerable: false, writable: true, value: hook.wrapper,
          });
          return true;
        });
        if (!installed) { diagnostics.skipped.push(`${name}: setter 無法攔截，沿用原站`); continue; }
        bufferHooks.set(name, hook);
      }
      hook.floor = seconds + (name === "BufferAheadToKeep" ? 10 : 0);
      diagnostics.applied.push(name);
    }
    // Snapshot/install all methods first: one setter can cascade into another.
    bufferWriteDepth++;
    try {
      for (const hook of bufferHooks.values()) {
        const initial = Number.isFinite(hook.last) ? Math.max(hook.last, hook.floor) : hook.floor;
        safely(() => { Reflect.apply(hook.original, hook.target, [initial]); hook.written = initial; });
      }
    } finally { bufferWriteDepth--; }
  }
  function updateSettings() {
    if (destroyed || !inner) return;
    const settings = normalizeSettings(getSettings());
    const nextSignature = JSON.stringify([settings.bufferEnabled, settings.bufferSeconds, settings.qualityEnabled, settings.qualityOrder, settings.highBitratePriority]);
    if (signature === nextSignature) return;
    signature = nextSignature;
    restore();
    diagnostics.skipped = [];
    diagnostics.applied = [];
    if (settings.bufferEnabled) applyBuffer(settings.bufferSeconds);
    else restoreBuffer();
    if (settings.qualityEnabled) {
      const list = safely(() => inner.getBitrateInfoListFor("video"));
      const best = rankQualities(list, settings.qualityOrder, settings.highBitratePriority)[0];
      if (best) {
        setting("quality", "QualityFor", best.qualityIndex ?? best.index, ["video"]);
        setting("quality", "DefaultQualityFor", best.qualityIndex ?? best.index, ["video"]);
      } else diagnostics.skipped.push("QualityFor: 目前沒有相容的品質清單");
    }
    report();
  }
  function detach() {
    for (const remove of listeners.splice(0)) safely(remove);
    restoreBuffer();
    restore();
    signature = "";
  }
  let lastManifest;
  function capture(instance, source) {
    if (destroyed) return;
    const manifest = source && typeof source === "object" ? source : safely(() => instance.player.getSource?.());
    if (manifest && manifest !== lastManifest) { lastManifest = manifest; safely(() => onManifest?.(manifest)); }
    if (current === instance && inner === instance.player) return;
    detach();
    current = instance;
    inner = instance.player;
    // Readiness events only retry unavailable quality lists, never lock quality.
    if (typeof inner.on === "function" && typeof inner.off === "function") {
      const target = inner;
      const ready = () => {
        if (inner !== target || destroyed) return;
        if (diagnostics.skipped.some((message) => message.startsWith("QualityFor:"))) { signature = ""; updateSettings(); }
      };
      for (const event of ["streamInitialized", "manifestLoaded"]) {
        safely(() => { target.on(event, ready); listeners.push(() => target.off(event, ready)); });
      }
    }
    updateSettings();
    safely(() => onPlayerChange?.(current));
  }
  shared.subscribers.add(capture);
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    detach();
    current = inner = null;
    shared.subscribers.delete(capture);
    if (!shared.subscribers.size) shared.destroy();
    window.removeEventListener?.("pagehide", pagehide);
    safely(() => onPlayerChange?.(null));
  }
  const pagehide = (event) => { if (!event.persisted) destroy(); };
  window.addEventListener?.("pagehide", pagehide);
  return { get current() { return current; }, get diagnostics() { return { ...diagnostics }; }, updateSettings, destroy };
}

return createPlayerController;
})();

// ── Resource-scoped CDN verification and request policy ──
const createNetworkController = (() => {
const safely = (fn) => { try { return fn(); } catch { return undefined; } };
const TTL = 120_000;
const COOLDOWN = 30_000;
const LIMIT = 128;

/** Bounded anonymous Range probes. CORS failure is unknown, never a success. */
function createNetworkController({
  window = globalThis.window, getSettings = () => ({}), fetch: fetchOption,
  now = Date.now, onDiagnostic, onProbeResults, onResourceChange, probeTimeout = 6000,
} = {}) {
  const fetchMedia = fetchOption || window.fetch?.bind(window);
  let settings = normalizeSettings(getSettings());
  let destroyed = false;
  let generation = 0;
  let current = null;
  let lastManifest = null;
  let resourceSequence = 0;
  const resourceIds = new Map();
  let evidence;
  let cursor = 0;
  let active = 0;
  const queue = [];
  const controllers = new Set();
  const cache = new Map();
  const metadata = new Map();
  const activeKeys = new Map();
  const inflight = new Map();
  const history = [];
  const cleanups = new Set();
  const requests = new WeakMap();
  const diagnostics = { observedHost: null, probes: 0, rewrites: 0, outcomes: 0, lastReason: "尚未觀察到相容媒體資源" };
  const report = (reason) => { diagnostics.lastReason = reason; safely(() => onDiagnostic?.({ ...diagnostics })); };
  const result = (host, status = "unknown", reason = "尚未驗證", latencyMs = null) => ({ host, status, checkedAt: now(), latencyMs, method: "range", transport: "anonymous-fetch", reason });
  const boundedSet = (map, key, value) => {
    map.delete(key); map.set(key, value);
    while (map.size > LIMIT) map.delete(map.keys().next().value);
  };
  function cancel() {
    generation++;
    const hosts = [...new Set([...cache.values()].map((item) => item.host).filter(Boolean))];
    if (hosts.length) safely(() => onProbeResults?.(hosts.map((host) => result(host, "unknown", "資源或設定已變更，須重新驗證"))));
    inflight.clear();
    for (const controller of controllers) controller.abort();
    for (const job of queue.splice(0)) job.resolve(result(job.host, "unknown", "已取消"));
    for (const cleanup of [...cleanups]) cleanup();
    current = null;
    safely(() => onResourceChange?.(null));
  }
  function pump() {
    while (!destroyed && active < 2 && queue.length) {
      const job = queue.shift();
      if (job.generation !== generation || job.signal?.aborted) { job.resolve(result(job.host, "unknown", "已取消")); continue; }
      active++;
      runProbe(job).then(job.resolve, () => job.resolve(result(job.host, "unknown", "探測無法完成"))).finally(() => { active--; pump(); });
    }
  }
  async function runProbe(job) {
    const { host, url, key, signal, publicKey } = job;
    if (!fetchMedia) return result(host, "unknown", "瀏覽器不支援受限串流探測");
    const controller = new AbortController();
    controllers.add(controller);
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, Math.min(8000, Math.max(1, probeTimeout)));
    let reader;
    const start = now();
    let outcome;
    try {
      diagnostics.probes++;
      const response = await fetchMedia(url, {
        method: "GET", headers: { Range: "bytes=0-1023" }, credentials: "omit",
        redirect: "error", mode: "cors", cache: "no-store", referrerPolicy: "strict-origin-when-cross-origin", signal: controller.signal,
      });
      // Reject at headers; never consume an unrestricted 200 body.
      const range = response.headers.get("content-range");
      const rangeMatch = /^bytes 0-(\d+)\/(\d+)$/.exec(range || "");
      const length = Number(response.headers.get("content-length"));
      if (response.status !== 206 || response.redirected || !rangeMatch || Number(rangeMatch[1]) > 1023
        || Number(rangeMatch[1]) !== Math.min(1023, Number(rangeMatch[2]) - 1)
        || (length > 1024) || !response.body?.getReader) {
        controller.abort();
        safely(() => response.body?.cancel()?.catch?.(() => {}));
        outcome = result(host, "failed", "伺服器未遵守有限 Range 或無可讀串流");
      } else {
        reader = response.body.getReader();
        const chunks = [];
        let total = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > 1024) { controller.abort(); throw new Error("Range 超過上限"); }
          chunks.push(value);
        }
        const body = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
        const valid = validateRangeResponse({ status: response.status, contentRange: range, contentType: response.headers.get("content-type"), body, maxBytes: 1024 });
        outcome = result(host, valid ? "available" : "failed", valid ? "有限 Range 與媒體內容驗證通過" : "媒體內容驗證失敗", valid ? Math.max(0, now() - start) : null);
      }
    } catch {
      outcome = result(host, "unknown", timedOut ? "探測逾時" : controller.signal.aborted ? "已取消" : "CORS、網路或權限不允許驗證");
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      controllers.delete(controller);
      if (reader) safely(() => reader.cancel().catch(() => {}));
    }
    if (destroyed || job.generation !== generation || signal?.aborted) return result(host, "unknown", "已取消");
    outcome.resourceKey = publicKey;
    boundedSet(cache, `${key}:${host}`, { ...outcome, url, internalKey: key, expires: now() + (outcome.status === "available" ? TTL : COOLDOWN) });
    safely(() => onProbeResults?.([outcome]));
    return outcome;
  }
  function probe(host, context, signal) {
    if (destroyed || signal?.aborted || !context || !isTrustedCdnHost(host)) return Promise.resolve(result(host, "unknown", "缺少相容資源或主機不可信"));
    const url = buildCandidateUrl(context.url, host, context.manifestUrls);
    if (!url || !parseMediaUrl(url)) return Promise.resolve(result(host, "unknown", "沒有完整且相容的候選 URL"));
    const id = `${context.key}:${host}`;
    const cached = cache.get(id);
    if (cached && cached.expires > now()) {
      const { host, status, checkedAt, latencyMs, method, transport, reason, resourceKey } = cached;
      return Promise.resolve({ host, status, checkedAt, latencyMs, method, transport, reason, resourceKey });
    }
    if (inflight.has(id)) return inflight.get(id);
    while (history.length && history[0] <= now() - 60_000) history.shift();
    if (history.length >= 12 || queue.length >= 16) return Promise.resolve(result(host, "unknown", "探測已達總量限制，稍後再試"));
    history.push(now());
    const promise = new Promise((resolve) => { queue.push({ host, url, key: context.key, publicKey: context.publicKey, signal, generation, resolve }); });
    inflight.set(id, promise);
    promise.finally(() => { if (inflight.get(id) === promise) inflight.delete(id); });
    pump();
    return promise;
  }
  function observeMedia(url, { mediaType, codec, manifestUrls = [] } = {}) {
    const parsed = parseMediaUrl(url);
    const key = resourceKey(url, mediaType, codec);
    if (!parsed || !key || destroyed) return false;
    if (!resourceIds.has(key)) boundedSet(resourceIds, key, `resource-${++resourceSequence}`);
    const publicKey = resourceIds.get(key);
    if (current?.key !== key) safely(() => onResourceChange?.(publicKey));
    const context = { url: parsed.href, key, publicKey, mediaType, codec, manifestUrls: (Array.isArray(manifestUrls) ? manifestUrls : []).filter((value) => parseMediaUrl(value)).slice(0, 32) };
    boundedSet(metadata, parsed.href, context);
    activeKeys.set(mediaType, key);
    current = context;
    diagnostics.observedHost = parsed.hostname;
    if (settings.cdnEnabled) for (const host of settings.selectedCdns) void probe(host, context);
    return true;
  }
  async function testCandidates(hosts, { signal } = {}) {
    const context = current;
    return Promise.all([...new Set(Array.isArray(hosts) ? hosts : [])].slice(0, 64).map((host) => probe(host, context, signal)));
  }
  function updateSettings() {
    const previous = settings;
    settings = normalizeSettings(getSettings());
    if (JSON.stringify(previous) !== JSON.stringify(settings)) {
      const context = current;
      cancel();
      current = context;
      safely(() => onResourceChange?.(context?.publicKey ?? null));
      if (settings.cdnEnabled && context) for (const host of settings.selectedCdns) void probe(host, context);
    }
  }
  function observeManifest(source) {
    if (destroyed || (source && source === lastManifest)) return;
    lastManifest = source;
    cancel();
    metadata.clear();
    activeKeys.clear();
    cache.clear();
    if (!source) { report("已清除上一個播放器的資源"); return; }
    for (const mediaType of ["video", "audio"]) {
      if (!Array.isArray(source[mediaType])) continue;
      for (const track of source[mediaType].slice(0, 128)) {
        if (typeof track.codecs !== "string") continue;
        const backups = track.backupUrl || track.backup_url || [];
        const urls = [...new Set([track.baseUrl, track.base_url, ...(Array.isArray(backups) ? backups : [])])].filter((value) => parseMediaUrl(value)).slice(0, 32);
        for (const url of urls) {
          const key = resourceKey(url, mediaType, track.codecs);
          if (key) boundedSet(metadata, url, { url, key, mediaType, codec: track.codecs, manifestUrls: urls });
        }
      }
    }
    report(metadata.size ? "已讀取 manifest，等待實際媒體 GET" : "manifest 沒有可核對的媒體 URL 與 codec");
  }
  function observeRequest(url) {
    const known = metadata.get(url);
    if (known) { observeMedia(url, known); return; }
    diagnostics.observedHost = parseMediaUrl(url)?.hostname || null;
    report("已觀察合法媒體；缺少可核對的音視訊 codec，保守沿用原站");
  }
  const proto = window.XMLHttpRequest?.prototype;
  const originals = new Map();
  function wrap(name, build) {
    if (!proto) return;
    const descriptor = Object.getOwnPropertyDescriptor(proto, name);
    if (!descriptor?.configurable || !descriptor.writable || typeof descriptor.value !== "function") return;
    const wrapper = build(descriptor.value);
    safely(() => {
      Object.defineProperty(proto, name, { ...descriptor, value: wrapper });
      originals.set(name, { descriptor, wrapper });
    });
  }
  wrap("open", (original) => function (...args) {
    const returned = Reflect.apply(original, this, args);
    // Track only after successful native open; preserve arity and URL coercion.
    const valid = typeof args[0] === "string" && args[0].toUpperCase() === "GET" && typeof args[1] === "string"
      && parseMediaUrl(args[1]) && args[2] !== false && args[3] == null && args[4] == null;
    if (valid) safely(() => observeRequest(args[1]));
    requests.set(this, { args, eligible: !!valid, headers: [], generation });
    return returned;
  });
  wrap("setRequestHeader", (original) => function (...args) {
    const returned = Reflect.apply(original, this, args);
    const request = requests.get(this);
    if (request) {
      request.headers.push(args);
      if (typeof args[0] !== "string" || /^(authorization|cookie|proxy-authorization)$/i.test(args[0])) request.eligible = false;
    }
    return returned;
  });
  wrap("send", (original) => function (...args) {
    const request = requests.get(this);
    const context = request && metadata.get(request.args[1]);
    if (!destroyed && settings.cdnEnabled && request?.eligible && request.generation === generation
      && !this.withCredentials && context && originals.has("open") && originals.has("setRequestHeader")
      && (!args.length || args[0] == null)) {
      const candidates = settings.selectedCdns.flatMap((host) => {
        const item = cache.get(`${context.key}:${host}`);
        return item?.status === "available" && item.expires > now()
          ? [{ id: host, url: item.url, resourceKey: context.key, verified: true }] : [];
      });
      const choice = safely(() => selectCandidate({ mode: settings.cdnMode, candidates, selectedIds: settings.selectedCdns, resourceKey: context.key, evidence, cursor, now: now() }));
      if (choice?.candidate) {
        cursor = choice.cursor;
        evidence = choice.evidence;
        const candidate = choice.candidate;
        if (candidate.url !== request.args[1]) {
          const openArgs = [...request.args];
          openArgs[1] = candidate.url;
          // Only replay this known, unsent, asynchronous, credential-free GET.
          const responseType = this.responseType;
          const timeout = this.timeout;
          Reflect.apply(originals.get("open").descriptor.value, this, openArgs);
          this.responseType = responseType;
          this.timeout = timeout;
          for (const header of request.headers) Reflect.apply(originals.get("setRequestHeader").descriptor.value, this, header);
          diagnostics.rewrites++;
        }
        // Same-URL choices still advance allocation and observe actual transfer outcomes.
        const xhr = this;
        const stamp = generation;
        let canceled = false;
        const remove = () => { for (const [type, listener] of events) xhr.removeEventListener(type, listener); cleanups.delete(remove); };
        const feedback = (success) => {
          if (canceled || destroyed || stamp !== generation || requests.get(xhr) !== request) return;
          evidence = recordOutcome(evidence, evidenceKey(context.key, candidate.id), success, now());
          diagnostics.outcomes++;
          if (!success) boundedSet(cache, `${context.key}:${candidate.id}`, { status: "failed", expires: now() + COOLDOWN });
        };
        const rangeHeader = request.headers.find((header) => String(header[0]).toLowerCase() === "range")?.[1];
        const requested = typeof rangeHeader === "string" && /^bytes=(\d+)-(\d*)$/.exec(rangeHeader);
        const headers = () => {
          if (xhr.readyState !== 2 || !requested || xhr.status !== 200) return;
          feedback(false);
          remove();
          xhr.abort();
        };
        const load = () => {
          const type = safely(() => xhr.getResponseHeader("content-type")) || "";
          const contentRange = safely(() => xhr.getResponseHeader("content-range"));
          const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(contentRange || "");
          const body = safely(() => xhr.response);
          if (xhr.status === 206 && match && body instanceof ArrayBuffer && body.byteLength > 0
            && (!requested || (Number(match[1]) === Number(requested[1]) && (!requested[2] || Number(match[2]) <= Number(requested[2]))))
            && validateRangeResponse({ status: 206, contentRange, contentType: type, body,
              rangeStart: Number(match[1]), rangeEnd: Number(match[2]), maxBytes: Math.min(1_048_576, body.byteLength) })) feedback(true);
          else if (xhr.status >= 400 || (requested && xhr.status === 200)) feedback(false);
          remove();
        };
        const error = () => { feedback(false); remove(); };
        const abort = () => { canceled = true; remove(); };
        const events = [["readystatechange", headers], ["load", load], ["error", error], ["timeout", error], ["abort", abort], ["loadend", remove]];
        for (const [type, listener] of events) xhr.addEventListener(type, listener);
        cleanups.add(remove);
      }
    }
    return Reflect.apply(original, this, args);
  });
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancel();
    metadata.clear(); cache.clear();
    for (const [name, { descriptor, wrapper }] of originals) if (proto[name] === wrapper) Object.defineProperty(proto, name, descriptor);
    window.removeEventListener?.("pagehide", pagehide);
  }
  const pagehide = (event) => { if (!event.persisted) destroy(); };
  window.addEventListener?.("pagehide", pagehide);
  report("僅已驗證且無憑證的可信媒體 GET 可改寫；探測與播放回饋分開");
  return { observeMedia, observeManifest, testCandidates, updateSettings, destroy,
    get diagnostics() { return { ...diagnostics, evidenceArms: Object.keys(evidence?.arms || {}).length, cacheSize: cache.size, activeProbes: active }; } };
}

return createNetworkController;
})();

// ── Userscript lifecycle and privileged API boundary ──


// Keep privileged APIs in the userscript realm; only player/network touch the page realm.
const GUARD = Symbol.for("bilibili-native-enhancer:v1:instance");
const SEEDS = ["upos-sz-mirrorcosov.bilivideo.com", "upos-hz-mirrorakam.akamaized.net"];
const safely = (callback) => { try { return callback(); } catch { return undefined; } };

function bootstrap({
  window: sandbox = globalThis.window,
  pageWindow = typeof unsafeWindow === "undefined" ? sandbox : unsafeWindow,
  gm = {
    getValue: (key) => GM_getValue(key),
    setValue: (key, value) => GM_setValue(key, value),
    registerMenu: (label, callback) => GM_registerMenuCommand(label, callback),
    unregisterMenu: (id) => GM_unregisterMenuCommand(id),
  },
} = {}) {
  if (sandbox[GUARD]) return sandbox[GUARD];
  const document = sandbox.document;
  const stored = safely(() => gm.getValue(SETTINGS_KEY));
  let settings = normalizeSettings(stored === undefined ? { cdnPool: SEEDS } : stored);
  let destroyed = false;
  let ui;
  let observer;
  let pendingOpen = false;
  let menuId;
  let donationMenuId;
  let player;
  let network;
  let currentResourceKey = null;
  const getSettings = () => settings;

  function ensureUI() {
    if (destroyed || ui || !document.documentElement) return ui;
    ui = createUI({
      document,
      getSettings,
      getResourceKey: () => currentResourceKey,
      async onSave(value) {
        const normalized = normalizeSettings(value);
        await gm.setValue(SETTINGS_KEY, normalized);
        if (destroyed) return;
        settings = normalized;
        player.updateSettings();
        network.updateSettings();
      },
      onTestCandidates: (hosts, options) => network.testCandidates(hosts, options),
    });
    observer?.disconnect();
    observer = undefined;
    if (pendingOpen) { pendingOpen = false; ui.open(); }
    return ui;
  }
  function openSettings() {
    if (destroyed) return;
    if (ensureUI()) ui.open();
    else pendingOpen = true;
  }
  function observeSource(current) {
    if (!current) { ui?.clearProbeResults(); network.observeManifest(null); }
  }
  function keydown(event) {
    if (destroyed) return;
    const current = player.current;
    if (!current) return;
    // Settings controls must not accidentally operate the background video.
    if (event.composedPath?.().some((node) => node.tagName === "DIALOG")) return;
    if (shouldHandleShortcut(event, settings.skipKey, settings.skipEnabled)) {
      const time = safely(() => current.getCurrentTime());
      if (!Number.isFinite(time) || typeof current.seek !== "function") return;
      const ok = safely(() => { current.seek(time + settings.skipSeconds); return true; });
      if (ok) event.preventDefault();
    } else if (shouldHandleShortcut(event, settings.bufferKey, settings.bufferEnabled)) {
      const length = safely(() => current.getBufferLength("video"));
      const fallback = Number.isFinite(length) ? length : safely(() => current.player.getBufferLength("video"));
      if (!Number.isFinite(fallback)) return;
      ensureUI()?.toast(`目前影像緩衝：${Math.max(0, fallback).toFixed(1)} 秒`);
      event.preventDefault();
    }
  }
  function pagehide(event) {
    // Preserve captured players across bfcache; the browser suspends the realm.
    if (!event.persisted) destroy();
  }
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    observer?.disconnect();
    observer = undefined;
    document.removeEventListener("keydown", keydown);
    sandbox.removeEventListener("pagehide", pagehide);
    if (menuId !== undefined) safely(() => gm.unregisterMenu(menuId));
    if (donationMenuId !== undefined) safely(() => gm.unregisterMenu(donationMenuId));
    player?.destroy();
    network?.destroy();
    ui?.destroy();
    if (sandbox[GUARD] === instance) delete sandbox[GUARD];
  }
  // No signed URLs, mutable controllers, settings mutators, or privileged APIs here.
  const instance = Object.freeze({
    destroy,
    get diagnostics() {
      return Object.freeze({
        destroyed,
        hasPlayer: Boolean(player?.current),
        settings: JSON.parse(JSON.stringify(settings)),
        player: JSON.parse(JSON.stringify(player?.diagnostics || {})),
        network: JSON.parse(JSON.stringify(network?.diagnostics || {})),
      });
    },
  });
  Object.defineProperty(sandbox, GUARD, { configurable: true, value: instance });
  try {
    network = createNetworkController({
      window: pageWindow,
      getSettings,
      onProbeResults: (results) => ui?.updateProbeResults(results),
      onResourceChange: (key) => { currentResourceKey = key; ui?.clearProbeResults(); },
    });
    player = createPlayerController({
      window: pageWindow,
      getSettings,
      onPlayerChange: observeSource,
      onManifest: (source) => { ui?.clearProbeResults(); network.observeManifest(source); },
    });
    document.addEventListener("keydown", keydown);
    sandbox.addEventListener("pagehide", pagehide);
    menuId = gm.registerMenu("開啟 Bilibili 原生增強設定", openSettings);
    donationMenuId = gm.registerMenu("贊助", () => GM_openInTab("https://p.ecpay.com.tw/599195F", { active: true }));
    if (!ensureUI()) {
      observer = new sandbox.MutationObserver(ensureUI);
      observer.observe(document, { childList: true, subtree: true });
    }
    return instance;
  } catch {
    destroy();
    // Never log media URLs or leak storage values on initialization failure.
    console.warn("Bilibili 原生增強未能初始化；已清理並沿用原站。");
    return null;
  }
}


/* TEST_EXPORTS */
bootstrap();
})();
