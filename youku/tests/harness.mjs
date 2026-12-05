// 測試輔助：以假的 unsafeWindow、GM API、document 與可控計時器，在 node:vm 中執行正式腳本本身。
import { readFileSync } from "node:fs";
import { createContext, Script } from "node:vm";

export const USERSCRIPT_PATH = new URL("../youku-buffer.user.js", import.meta.url);
export const TEST_MARKER = "/* TEST_EXPORTS */";
export const TEST_GLOBAL = "YOUKU_TEST_EXPORTS";
const EXPORTS = ["parseBufferInput", "parseShortcutInput", "isUsableStoredBuffer", "formatBufferLength", "state"];

export function readSource() {
  return readFileSync(USERSCRIPT_PATH, "utf8");
}

// 只改測試的記憶體副本：替換唯一的 /* TEST_EXPORTS */ 標記。
export function testSource(source = readSource()) {
  if (source.split(TEST_MARKER).length !== 2) throw new Error("正式腳本必須包含唯一的 /* TEST_EXPORTS */ 標記");
  return source.replace(TEST_MARKER, `globalThis.${TEST_GLOBAL} = { ${EXPORTS.join(", ")} };`);
}

// ── 可控計時器 ──
export function createClock() {
  let now = 0;
  let nextId = 1;
  const intervals = new Map();
  const timeouts = new Map();
  const stats = { intervalsCreated: 0, timeoutsCreated: 0, maxPendingTimeouts: 0 };
  const clock = {
    stats,
    intervals,
    timeouts,
    get now() {
      return now;
    },
    setInterval(fn, ms) {
      const id = nextId++;
      stats.intervalsCreated++;
      intervals.set(id, { fn, ms, next: now + ms });
      return id;
    },
    clearInterval(id) {
      intervals.delete(id);
    },
    setTimeout(fn, ms) {
      const id = nextId++;
      stats.timeoutsCreated++;
      timeouts.set(id, { fn, at: now + (ms || 0) });
      stats.maxPendingTimeouts = Math.max(stats.maxPendingTimeouts, timeouts.size);
      return id;
    },
    clearTimeout(id) {
      timeouts.delete(id);
    },
    // 依時間順序推進並執行到期的計時器。
    tick(ms) {
      const end = now + ms;
      for (;;) {
        let due = null;
        for (const [id, t] of timeouts) if (t.at <= end && (!due || t.at < due.at)) due = { kind: "t", id, at: t.at };
        for (const [id, t] of intervals) if (t.next <= end && (!due || t.next < due.at)) due = { kind: "i", id, at: t.next };
        if (!due) break;
        now = due.at;
        if (due.kind === "t") {
          const t = timeouts.get(due.id);
          timeouts.delete(due.id);
          t.fn();
        } else {
          const t = intervals.get(due.id);
          t.next += t.ms;
          t.fn();
        }
      }
      now = end;
    },
  };
  return clock;
}

// ── 假 DOM ──
// 只記錄 setProperty 的值與 priority。
function createStyle() {
  const props = new Map();
  return {
    props,
    setProperty(name, value, priority = "") {
      props.set(name, { value: String(value), priority });
    },
    getPropertyValue(name) {
      return props.get(name)?.value ?? "";
    },
    getPropertyPriority(name) {
      return props.get(name)?.priority ?? "";
    },
  };
}

class FakeNode {
  constructor(document, tagName) {
    this.ownerDocument = document;
    this.nodeType = 1;
    this.tagName = String(tagName).toUpperCase();
    this.attributes = new Map();
    this.childNodes = [];
    this.parentNode = null;
    this.style = createStyle();
    this.textContent = "";
    this.className = "";
    this.shadow = null;
  }
  setAttribute(name, value) {
    this.attributes.set(String(name).toLowerCase(), String(value));
  }
  getAttribute(name) {
    const key = String(name).toLowerCase();
    return this.attributes.has(key) ? this.attributes.get(key) : null;
  }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    this.childNodes.push(child);
    child.parentNode = this;
    return child;
  }
  removeChild(child) {
    const index = this.childNodes.indexOf(child);
    if (index < 0) throw new Error("NotFoundError");
    this.childNodes.splice(index, 1);
    child.parentNode = null;
    return child;
  }
  attachShadow(init) {
    if (this.shadow) throw new Error("already has shadow");
    const root = new FakeNode(this.ownerDocument, "#shadow-root");
    root.nodeType = 11;
    root.host = this;
    root.mode = init?.mode;
    this.shadow = root;
    return root;
  }
}

export function createDocument() {
  const listeners = [];
  const document = {
    listeners,
    fullscreenElement: null,
    createElement(tag) {
      return new FakeNode(document, tag);
    },
    addEventListener(type, fn, options) {
      listeners.push({ type, fn, options });
    },
    removeEventListener(type, fn) {
      const i = listeners.findIndex((l) => l.type === type && l.fn === fn);
      if (i >= 0) listeners.splice(i, 1);
    },
    dispatch(type, event) {
      for (const l of [...listeners]) if (l.type === type) l.fn(event);
    },
  };
  document.documentElement = new FakeNode(document, "html");
  document.body = new FakeNode(document, "body");
  document.documentElement.appendChild(document.body);
  return document;
}

export function el(document, tag, attrs = {}, parent = document.body) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "isContentEditable") node.isContentEditable = v;
    else node.setAttribute(k, v);
  }
  if (parent) parent.appendChild(node);
  return node;
}

export function keyEvent(document, init = {}) {
  const target = init.target ?? document.body;
  const event = {
    key: "v",
    keyCode: 86,
    isComposing: false,
    repeat: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    shiftKey: false,
    target,
    defaultPrevented: false,
    propagationStopped: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.propagationStopped = true;
    },
    stopImmediatePropagation() {
      this.propagationStopped = true;
    },
    ...init,
  };
  if (!event.composedPath) {
    event.composedPath = () => {
      const path = [];
      for (let n = target; n; n = n.parentNode) path.push(n);
      return path;
    };
  }
  return event;
}

// ── 假播放器 ──
// config 屬性用 getter／setter 計數寫入次數。
export function makeConfig(initial = { maxBufferLength: 90, maxDecodeBufferLength: 30 }) {
  const values = { ...initial };
  const writes = {};
  const config = {};
  for (const prop of Object.keys(values)) {
    writes[prop] = 0;
    Object.defineProperty(config, prop, {
      enumerable: true,
      configurable: true,
      get: () => values[prop],
      set: (v) => {
        writes[prop]++;
        values[prop] = v;
      },
    });
  }
  return { config, values, writes };
}

export function makeCore({ configs = [makeConfig()], bufferLength } = {}) {
  const core = {
    mainController: { timelineList: configs.map((c) => ({ config: c.config })) },
    mediaEngine: bufferLength === undefined ? {} : { lastBufferInfo: { video: { bufferLength } } },
  };
  return core;
}

export function makeVideoPlayer({ core, proxyPlayer, onPlaying } = {}) {
  return {
    _player: { onPlaying: onPlaying ?? function onPlaying() {} },
    context: {
      core: {
        state: "paused",
        ...(core ? { _core: core } : {}),
        ...(proxyPlayer ? { _proxy: { player: proxyPlayer } } : { _proxy: {} }),
      },
    },
  };
}

// ── GM API ──
export function createGm(initial = {}) {
  const store = new Map(Object.entries(initial));
  const log = { get: [], set: [], register: [], unregister: [] };
  let nextId = 1;
  const menus = new Map();
  const gm = {
    store,
    log,
    menus,
    GM_getValue(key, def) {
      log.get.push(key);
      return store.has(key) ? store.get(key) : def;
    },
    GM_setValue(key, value) {
      log.set.push([key, value]);
      store.set(key, value);
    },
    failRegister: false,
    GM_registerMenuCommand(text, fn) {
      if (gm.failRegister) throw new Error("register failed");
      const id = `menu-${nextId++}`;
      log.register.push({ id, text });
      menus.set(id, { text, fn });
      return id;
    },
    GM_unregisterMenuCommand(id) {
      log.unregister.push(id);
      menus.delete(id);
    },
    menuTexts() {
      return [...menus.values()].map((m) => m.text);
    },
    clickMenu(index) {
      [...menus.values()][index].fn();
    },
  };
  return gm;
}

// ── 啟動正式腳本 ──
export function boot({ gmValues = {}, unsafeWindow = {}, prompts = [], document = createDocument(), clock = createClock(), gm = createGm(gmValues), source } = {}) {
  const promptQueue = [...prompts];
  const promptCalls = [];
  const alerts = [];
  const context = createContext({
    console,
    unsafeWindow,
    document,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    GM_getValue: gm.GM_getValue,
    GM_setValue: gm.GM_setValue,
    GM_registerMenuCommand: gm.GM_registerMenuCommand,
    GM_unregisterMenuCommand: gm.GM_unregisterMenuCommand,
    prompt(message, def) {
      promptCalls.push({ message, def });
      return promptQueue.length ? promptQueue.shift() : null;
    },
    alert(message) {
      alerts.push(message);
    },
  });
  const run = (src) => new Script(src, { filename: USERSCRIPT_PATH.pathname }).runInContext(context, { timeout: 5000 });
  run(source ?? testSource());
  const exportsObj = context[TEST_GLOBAL];
  const env = {
    context,
    exports: exportsObj,
    unsafeWindow,
    document,
    clock,
    gm,
    promptQueue,
    promptCalls,
    alerts,
    reinject() {
      context[TEST_GLOBAL] = undefined;
      run(source ?? testSource());
      return context[TEST_GLOBAL];
    },
    press(init) {
      const event = keyEvent(document, init);
      document.dispatch("keydown", event);
      return event;
    },
    toastHost() {
      return findToastHost(document);
    },
    toastText() {
      const host = findToastHost(document);
      return host ? host.shadow.childNodes.find((n) => n.className === "toast").textContent : null;
    },
  };
  return env;
}

export function findToastHost(document) {
  const stack = [document.documentElement];
  while (stack.length) {
    const node = stack.pop();
    if (node.shadow) return node;
    stack.push(...node.childNodes);
  }
  return null;
}
