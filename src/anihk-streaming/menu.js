export function registerMenus(settings, actions, register = GM_registerMenuCommand) {
  for (const [title, action] of [
    ["重新查詢目前作品", "refresh"],
    ["搜尋更多平台", "search"],
    ["手動新增連結", "manual"],
    ["匯出目前作品", "export"],
    ["匯入目前作品", "import"],
    ["清除全部作品快取", "clear"],
  ])
    register(`ANIHK：${title}`, () => actions[action]());
  for (const [key, title] of [
    ["acgsecrets", "啟用 ACG Secrets"],
    ["library", "啟用 Anime Library"],
    ["hideCandidates", "隱藏詳細模式的候選"],
    ["showAdSlot", "顯示廣告預留版位"],
  ]) {
    let id;
    const update = () => {
      id = register(
        `ANIHK：${settings[key] ? "✓" : "○"} ${title}`,
        () => {
          actions.setting(key, !settings[key]);
          update();
        },
        { ...(id !== undefined ? { id } : {}), autoClose: false, title: "設定只影響下次手動查詢，不會自動重抓" },
      );
    };
    update();
  }
}
