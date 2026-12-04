// Tampermonkey GM API 替身。以 Playwright addInitScript 在頁面腳本之前注入，初始值由參數 preset 指定。
((preset) => {
  const store = new Map(Object.entries(preset || {}));
  const listeners = new Map();
  const menus = new Map();
  let menuSeq = 0;
  const log = { registerCalls: 0, unregisterCalls: 0, setValueCalls: 0, setValues: [] };
  const clone = (value) => (value === undefined ? value : JSON.parse(JSON.stringify(value)));
  const notify = (name, oldValue, newValue, remote) => {
    for (const callback of listeners.get(name) || []) callback(name, clone(oldValue), clone(newValue), remote);
  };

  window.GM_getValue = (name, fallback) => (store.has(name) ? clone(store.get(name)) : fallback);
  window.GM_setValue = (name, value) => {
    log.setValueCalls++;
    log.setValues.push({ name, value: clone(value) });
    const old = store.get(name);
    store.set(name, clone(value));
    notify(name, old, value, false);
  };
  window.GM_registerMenuCommand = (title, callback) => {
    log.registerCalls++;
    const id = ++menuSeq;
    menus.set(id, { title, callback });
    return id;
  };
  window.GM_unregisterMenuCommand = (id) => {
    log.unregisterCalls++;
    menus.delete(id);
  };
  window.GM_addValueChangeListener = (name, callback) => {
    if (!listeners.has(name)) listeners.set(name, []);
    listeners.get(name).push(callback);
    return listeners.get(name).length;
  };

  window.__gm = {
    log,
    get: (name) => clone(store.get(name)),
    menuTitles: () => [...menus.values()].map((menu) => menu.title),
    clickMenu: (title) => {
      const menu = [...menus.values()].find((item) => item.title === title);
      if (!menu) throw new Error(`找不到選單：${title}`);
      menu.callback();
    },
    // 模擬其他分頁修改設定（remote = true）
    remoteSet: (name, value) => {
      const old = store.get(name);
      store.set(name, clone(value));
      notify(name, old, value, true);
    },
  };
})(globalThis.__gmPreset);
