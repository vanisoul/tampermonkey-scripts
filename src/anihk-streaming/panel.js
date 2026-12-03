import { REGIONS, PLATFORMS, SOURCE_HOSTS, PROVIDER_NAMES, safeUrl } from "./config.js";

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
    :host{display:block;min-width:0;margin:0 0 24px;color:var(--text-1,#242637);font:14px/1.7 system-ui,"Microsoft JhengHei",sans-serif;color-scheme:light dark}
    *{box-sizing:border-box}[hidden]{display:none!important}section{padding:12px 0;border-block:1px solid var(--se-line,#e3e5eb)}
    :host([data-dark]){--se-line:#34343f;color:#eee}h2{font-size:16px;margin:0;font-weight:700}p{margin:6px 0}.bar,.links,.actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.bar{justify-content:space-between}.region{display:flex;gap:12px;margin-top:6px;align-items:baseline}.region strong{flex:0 0 4em;font-weight:500;opacity:.7}.links{gap:4px 12px;min-width:0}
    button,a{font:inherit}button{cursor:pointer;border:0;color:inherit;background:transparent;padding:6px;opacity:.65}button:hover{opacity:1}button:disabled{opacity:.4;cursor:wait}a{color:#8860cd;text-decoration:none;overflow-wrap:anywhere}a:hover{text-decoration:underline}button:focus-visible,a:focus-visible{outline:2px solid #a78bfa;outline-offset:2px}
    .details{border-top:1px solid var(--se-line,#ddd);margin-top:12px;padding-top:10px}.card{margin:10px 0;padding:8px 0;border-bottom:1px solid var(--se-line,#ddd)}.muted,small{opacity:.7}.badge{font-size:12px;margin-left:8px;opacity:.65}.ad{font-size:11px;opacity:.5;margin-top:10px}.status:empty{display:none}
    @media(max-width:480px){button,.links a{min-height:44px;display:inline-flex;align-items:center}.region{gap:4px}.region strong{flex-basis:3em}}
  `,
    ),
  );
  const section = element("section", "", { "aria-label": "正版觀看平台" });
  const header = element("div", "", { class: "bar" });
  const controls = element("div", "", { class: "actions" });
  const refresh = element("button", "↻ 重抓", { type: "button", title: "重新查詢目前作品" });
  refresh.onclick = actions.refresh;
  const toggle = element("button", "詳細", { type: "button", "aria-expanded": "false", "aria-controls": "se-details" });
  const content = element("div", "", { "data-streams": "" });
  const details = element("div", "", { id: "se-details", class: "details", hidden: "" });
  const status = element("p", "", { role: "status", "aria-live": "polite", class: "status muted" });
  const detailContent = element("div");
  const tools = element("div", "", { class: "actions" });
  for (const [title, action] of [
    ["搜尋更多平台", "search"],
    ["手動新增", "manual"],
  ]) {
    const button = element("button", title, { type: "button" });
    button.onclick = actions[action];
    tools.append(button);
  }
  details.append(status, detailContent, tools);
  toggle.onclick = () => {
    details.hidden = !details.hidden;
    toggle.setAttribute("aria-expanded", String(!details.hidden));
    toggle.textContent = details.hidden ? "詳細" : "收起";
  };
  const ad = element("aside", "廣告／贊助預留版位", { class: "ad", "aria-label": "廣告預留版位", hidden: "" });
  controls.append(refresh, toggle);
  header.append(element("h2", "正版觀看"), controls);
  section.append(header, content, details, ad);
  root.append(section);
  let current = null;
  let loading = false;
  const render = () => {
    content.replaceChildren();
    detailContent.replaceChildren();
    ad.hidden = !actions.settings.showAdSlot;
    const streams = current?.streams || [];
    const playable = streams.filter(
      (s) => ["series", "episode", "playlist"].includes(s.urlType) && (s.status === "source_reported" || s.manual),
    );
    const codes = [...new Set(playable.flatMap((s) => s.regions))].sort(
      (a, b) => (({ TW: 0, HK: 1, JP: 2 })[a] ?? 3) - ({ TW: 0, HK: 1, JP: 2 }[b] ?? 3),
    );
    for (const code of codes) {
      const row = element("div", "", { class: "region" });
      const links = element("div", "", { class: "links" });
      for (const stream of playable.filter((s) => s.regions.includes(code)))
        links.append(
          link(
            stream.platformName,
            stream.url,
            PLATFORMS.flatMap((p) => p.domains),
          ),
        );
      row.append(element("strong", REGIONS[code] || code), links);
      content.append(row);
    }
    if (!playable.length)
      content.append(element("p", loading ? "查詢中…" : "尚未找到正版觀看資訊", { class: "muted" }));
    if (!current) return;
    for (const stream of streams.filter((s) => !actions.settings.hideCandidates || s.status !== "candidate")) {
      const card = element("article", "", { class: "card" });
      card.append(
        element("strong", `${stream.platformName} · ${stream.regions.map((code) => REGIONS[code] || code).join("、")}`),
        element(
          "span",
          stream.manual
            ? "手動設定・未驗證"
            : stream.status === "source_reported"
              ? stream.sources.some((s) => ["YouTube", "巴哈姆特動畫瘋", "Crunchyroll"].includes(s.provider))
                ? "平台頁面收錄・地區未確認"
                : "第三方資料庫收錄"
              : "候選・待確認",
          { class: "badge" },
        ),
      );
      const holders = [...new Set(stream.sources.map((s) => s.licenseHolder).filter(Boolean))];
      if (holders.length)
        card.append(element("p", `版權持有人：${holders.join(" ／ ")}${holders.length > 1 ? "（來源有差異）" : ""}`));
      if (stream.stale) card.append(element("p", "重抓失敗，保留先前資料"));
      const links = element("div", "", { class: "links" });
      links.append(
        link(
          "查看連結",
          stream.url,
          PLATFORMS.flatMap((p) => p.domains),
        ),
      );
      for (const source of stream.sources) {
        const a = link(`來源：${source.provider}`, source.url, SOURCE_HOSTS);
        a.title = source.fetchedAt || "";
        links.append(a);
      }
      if (stream.manual) {
        const remove = element("button", "刪除手動連結", { type: "button" });
        remove.onclick = () => actions.remove(stream);
        links.append(remove);
      }
      card.append(links);
      detailContent.append(card);
    }
    for (const provider of current.providers) {
      detailContent.append(
        element("p", `${PROVIDER_NAMES[provider.id] || provider.id}：${provider.note}`, { class: "muted" }),
      );
      if (provider.url && ["bahamut", "youtube", "crunchyroll"].includes(provider.id))
        detailContent.append(link(`手動搜尋：${PROVIDER_NAMES[provider.id]}`, provider.url, SOURCE_HOSTS));
      for (const candidate of provider.candidates || [])
        if (candidate.url)
          detailContent.append(
            link(`待確認：${candidate.names.join(" ／ ")}（${candidate.score}）`, candidate.url, SOURCE_HOSTS),
          );
    }
    detailContent.append(
      element(
        "small",
        `最後查詢：${new Date(current.fetchedAt).toLocaleString("zh-TW")} · 僅手動更新；第三方收錄不等於官方授權驗證`,
      ),
    );
  };
  render();
  return {
    busy(value) {
      loading = value;
      refresh.disabled = value;
      section.setAttribute("aria-busy", String(value));
      render();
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
