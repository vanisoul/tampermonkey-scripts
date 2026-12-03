import { REGIONS, PLATFORMS, SOURCE_HOSTS, safeUrl } from "./config.js";

export function element(tag, text, attrs = {}) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  return node;
}
function link(text, url, hosts) {
  const safe = safeUrl(url, hosts);
  return safe
    ? element("a", text, { href: safe, target: "_blank", rel: "noopener noreferrer", referrerpolicy: "no-referrer" })
    : element("span", "來源網址無效");
}
export function createPanel(host, actions) {
  const root = host.attachShadow({ mode: "open" });
  root.append(
    element(
      "style",
      `
    :host{display:block;min-width:0;margin:0 0 28px;color:var(--text-1,#242637);font:14px/1.65 system-ui,"Microsoft JhengHei",sans-serif;color-scheme:light dark}
    *{box-sizing:border-box}section{background:var(--se-bg,#fff);border:1px solid var(--se-line,#e3e5eb);border-radius:18px;padding:20px;box-shadow:0 3px 16px #00000005}
    :host([data-dark]){--se-bg:#18181d;--se-line:#34343f;color:#eee}h2{font-size:20px;margin:0;font-weight:750}h3{font-size:15px;margin:18px 0 8px}p{margin:8px 0}.muted,small{color:inherit;opacity:.72}.bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:space-between}.buttons{display:flex;gap:8px;flex-wrap:wrap}
    button,a{font:inherit;min-height:40px;border-radius:9px;padding:7px 12px}button{cursor:pointer;border:1px solid var(--se-line,#d8dce6);color:inherit;background:transparent}button:hover,a:hover{background:#9575cd20}button:disabled{opacity:.5;cursor:wait}a{color:#8860cd;display:inline-block;text-decoration:none;overflow-wrap:anywhere}button:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid #a78bfa;outline-offset:2px}
    .card{border:1px solid var(--se-line,#e3e5eb);padding:12px;border-radius:12px;margin:8px 0}.badge{font-size:12px;padding:2px 7px;background:#8860cd19;border-radius:6px;display:inline-block}.error{color:#be6b29}.ad{margin-top:20px;padding:14px;border:1px dashed var(--se-line,#ccc);border-radius:10px;text-align:center;font-size:12px;opacity:.65}.status{padding:10px 0}details{margin-top:12px}summary{cursor:pointer;padding:7px 0}label{display:flex;gap:8px;align-items:center;margin:8px 0}input{min-height:24px}hr{border:0;border-top:1px solid var(--se-line,#ddd);margin:16px 0}
    @media(max-width:480px){section{padding:14px}.bar{align-items:flex-start}h2{font-size:18px}button,a{min-height:44px}}
  `,
    ),
  );
  const section = element("section", "", { "aria-label": "正版觀看平台" });
  const header = element("div", "", { class: "bar" });
  const refresh = element("button", "↻ 重新查詢", { type: "button" });
  refresh.onclick = () => actions.refresh();
  header.append(element("h2", "正版觀看平台"), refresh);
  const status = element("div", "", { role: "status", "aria-live": "polite", class: "status" });
  const filters = element("div", "", { class: "buttons", "aria-label": "地區篩選" });
  const content = element("div");
  const footer = element("div", "", { class: "buttons" });
  for (const [label, action] of [
    ["搜尋更多平台", "search"],
    ["手動新增", "manual"],
    ["匯出 JSON", "export"],
    ["匯入 JSON", "import"],
  ]) {
    const button = element("button", label, { type: "button" });
    button.onclick = () => actions[action]();
    footer.append(button);
  }
  const settings = element("details");
  settings.append(element("summary", "設定與快取管理"));
  for (const [key, title] of [
    ["acgsecrets", "啟用 ACG Secrets"],
    ["library", "啟用 Anime Library"],
    ["hideCandidates", "隱藏待確認候選"],
    ["showAdSlot", "顯示廣告預留版位"],
  ]) {
    const label = element("label");
    const input = element("input", "", { type: "checkbox" });
    input.checked = actions.settings[key];
    input.onchange = () => actions.setting(key, input.checked);
    label.append(input, document.createTextNode(title));
    settings.append(label);
  }
  settings.append(element("p", "設定只影響下次手動查詢；已查過的作品不會自動重抓。", { class: "muted" }));
  const clear = element("button", "清除全部作品快取", { type: "button" });
  clear.onclick = actions.clear;
  settings.append(clear);
  const ad = element("aside", "廣告／贊助預留版位 · 尚未啟用廣告服務", { class: "ad", "aria-label": "廣告預留版位" });
  section.append(header, status, filters, content, element("hr"), footer, settings, ad);
  root.append(section);
  let current = null;
  let region = "ALL";
  const render = () => {
    content.replaceChildren();
    filters.replaceChildren();
    ad.hidden = !actions.settings.showAdSlot;
    if (!current) return;
    for (const [id, name] of [
      ["ALL", "全部"],
      ["TW", "台灣"],
      ["HK", "香港"],
      ["JP", "日本"],
      ["OTHER", "其他"],
    ]) {
      const button = element("button", name, { type: "button", "aria-pressed": String(region === id) });
      button.onclick = () => {
        region = id;
        render();
      };
      filters.append(button);
    }
    const streams = current.streams.filter((s) => !actions.settings.hideCandidates || s.status !== "candidate");
    const codes = [...new Set(streams.flatMap((s) => s.regions))].sort((a, b) => {
      const order = (x) => ({ TW: 0, HK: 1, JP: 2 })[x] ?? 3;
      return order(a) - order(b);
    });
    let count = 0;
    for (const code of codes) {
      if (region !== "ALL" && region !== code && !(region === "OTHER" && !["TW", "HK", "JP"].includes(code))) continue;
      content.append(element("h3", REGIONS[code] || code));
      for (const stream of streams.filter((s) => s.regions.includes(code))) {
        count++;
        const card = element("article", "", { class: "card" });
        const row = element("div", "", { class: "bar" });
        row.append(
          element("strong", stream.platformName),
          element(
            "span",
            stream.manual
              ? "手動設定・未驗證"
              : stream.status === "source_reported"
                ? "第三方資料庫收錄"
                : "候選・待確認",
            { class: "badge" },
          ),
        );
        card.append(row);
        const holders = [...new Set(stream.sources.map((s) => s.licenseHolder).filter(Boolean))];
        if (holders.length)
          card.append(element("p", `版權持有人：${holders.join(" ／ ")}${holders.length > 1 ? "（來源有差異）" : ""}`));
        if (stream.stale) card.append(element("p", "重抓失敗，保留先前資料", { class: "error" }));
        const controls = element("div", "", { class: "buttons" });
        const isPlayable =
          ["series", "episode", "playlist"].includes(stream.urlType) &&
          stream.status === "source_reported" &&
          !stream.manual;
        controls.append(
          link(
            isPlayable ? "前往觀看（來源提供）" : "查看候選連結",
            stream.url,
            PLATFORMS.flatMap((p) => p.domains),
          ),
        );
        for (const source of stream.sources) {
          const a = link(`來源：${source.provider}`, source.url, SOURCE_HOSTS);
          a.title = `${source.fetchedAt || ""}${source.licenseHolder ? `・${source.licenseHolder}` : ""}`;
          controls.append(a);
        }
        if (stream.manual) {
          const remove = element("button", "刪除手動連結", { type: "button" });
          remove.onclick = () => actions.remove(stream);
          controls.append(remove);
        }
        card.append(controls);
        content.append(card);
      }
    }
    if (!count)
      content.append(element("p", current.streams.length ? "此篩選條件下沒有觀看資訊" : "尚未找到正版觀看資訊"));
    const sources = element("details");
    sources.append(element("summary", "資料來源與查詢結果"));
    for (const provider of current.providers) {
      sources.append(
        element("p", `${provider.id === "acgsecrets" ? "ACG Secrets" : "Anime Library"}：${provider.note}`, {
          class: provider.status === "error" ? "error" : "muted",
        }),
      );
      for (const candidate of provider.candidates || [])
        if (candidate.url)
          sources.append(
            link(`待確認：${candidate.names.join(" ／ ")}（${candidate.score}）`, candidate.url, SOURCE_HOSTS),
          );
    }
    content.append(
      sources,
      element("small", `最後查詢：${new Date(current.fetchedAt).toLocaleString("zh-TW")} · 僅手動更新；授權可能變動`),
    );
  };
  return {
    busy(value) {
      refresh.disabled = value;
      section.setAttribute("aria-busy", String(value));
    },
    message(text) {
      status.textContent = text;
    },
    show(data) {
      current = data;
      render();
    },
    rerender: render,
  };
}
