// 驗證用 GM API 模擬與計時器監測。以 Playwright addInitScript 在頁面腳本之前注入。
// 初始設定可由 window.__gmPreset（以 addInitScript 的參數傳入）指定。
((preset) => {
  const store = new Map(Object.entries(preset || {}));
  const listeners = new Map();
  const menus = new Map();
  let menuSeq = 0;
  const log = { registerCalls: 0, unregisterCalls: 0, setValueCalls: 0, intervals: [], timeouts: 0, alerts: 0 };

  const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  const notify = (name, oldValue, newValue, remote) => {
    for (const cb of listeners.get(name) || []) cb(name, clone(oldValue), clone(newValue), remote);
  };

  window.GM_getValue = (name, def) => (store.has(name) ? clone(store.get(name)) : def);
  window.GM_setValue = (name, value) => {
    log.setValueCalls++;
    const old = store.get(name);
    store.set(name, clone(value));
    notify(name, old, value, false);
  };
  window.GM_registerMenuCommand = (title, fn) => {
    log.registerCalls++;
    const id = ++menuSeq;
    menus.set(id, { title, fn });
    return id;
  };
  window.GM_unregisterMenuCommand = (id) => {
    log.unregisterCalls++;
    menus.delete(id);
  };
  window.GM_addValueChangeListener = (name, cb) => {
    if (!listeners.has(name)) listeners.set(name, []);
    listeners.get(name).push(cb);
    return listeners.get(name).length;
  };

  // 監測 setInterval：記錄呼叫來源的 stack，用於判斷腳本是否輪詢
  const realSetInterval = window.setInterval;
  window.setInterval = function (...args) {
    log.intervals.push(String(new Error().stack));
    return realSetInterval.apply(this, args);
  };
  const realAlert = window.alert;
  window.alert = function (...args) {
    log.alerts++;
    return realAlert.apply(this, args);
  };

  window.__gm = {
    log,
    store,
    menuTitles: () => [...menus.values()].map((m) => m.title),
    clickMenu: (prefix) => {
      const m = [...menus.values()].find((x) => x.title.startsWith(prefix));
      if (!m) throw new Error(`menu not found: ${prefix}`);
      m.fn();
    },
    // 模擬其他分頁修改設定
    remoteSet: (name, value) => {
      const old = store.get(name);
      store.set(name, clone(value));
      notify(name, old, value, true);
    },
  };
})(window.__gmPreset);
