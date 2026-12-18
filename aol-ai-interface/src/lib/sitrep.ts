import { addDays, apiGet, fmtDate, fmtDateTime, fmtNum, fmtShort, pct, placeName } from "./api";
import { LEVEL_COLOR } from "./colors";
import { translate, type Lang } from "./i18n";
import type { AlertEpisode, PatrolResponse, RiskClass, RiskLevel } from "@/types/peatfire";

interface SitrepData {
  date: string;
  province: string | null;
  sample: "train" | "validation" | "test" | "live";
  alert_threshold: number;
  data_until: string;
  hotspots_until: string;
  today: { cells: number; Tinggi: number; Sedang: number; Rendah: number; p_mean: number; dc_mean: number };
  yesterday: { alert: number; p_mean: number } | null;
  week_ago: { dc_mean: number } | null;
  dc_forecast: number[] | null;
  alerts: {
    active: number;
    new: number;
    by_level: Record<"Critical" | "High" | "Medium", number>;
    list: AlertEpisode[];
    more: number;
  };
  hotspots: { last7: number | null; prev7: number | null };
  analog: { years: Array<{ year: number; similarity: number }>; outlook?: { category: string; median: number } | null } | null;
  verification: { n: number; recall: number; precision: number; start: string; evaluated_until: string };
  map: Array<{ lat: number; lon: number; risk_level: RiskLevel; alert: boolean; p: number }>;
  provinces: Array<{ province: string; cells: number; tinggi: number; alerts: number; p_mean: number }>;
  top_areas: Array<{ town: string; province: string; cells: number; alerts: number; p_max: number }>;
}

const SVG_NS = "http://www.w3.org/2000/svg";

function el(doc: Document, tag: string, attrs?: Record<string, string> | null, ...kids: Array<Node | string | null | undefined>): HTMLElement {
  const node = doc.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  }
  for (const kid of kids) {
    if (kid === null || kid === undefined) continue;
    node.appendChild(typeof kid === "string" ? doc.createTextNode(kid) : kid);
  }
  return node;
}

function svgEl(doc: Document, tag: string, attrs: Record<string, string | number>, text?: string): SVGElement {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text !== undefined) node.textContent = text;
  return node;
}

export async function openSitrepWindow(lang: Lang, date: string, province: string, onBlocked: () => void) {
  const t = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);
  const w = window.open("", "_blank");
  if (!w) {
    onBlocked();
    return;
  }
  w.document.title = t("sr.title");
  w.document.body.textContent = t("loading");
  let r: SitrepData;
  try {
    const q = new URLSearchParams({ date });
    if (province) q.set("province", province);
    r = await apiGet<SitrepData>(`/sitrep?${q.toString()}`);
  } catch (err) {
    w.document.body.textContent = t("error.generic", { msg: (err as Error).message });
    return;
  }
  const doc = w.document;
  doc.body.textContent = "";
  const levelLabel = (l: RiskLevel) => t(`level.${l}`);
  const classLabel = (c: RiskClass | string) => t(`class.${c}`);
  const scope = r.province || t("an.allKalimantan");
  const T = r.today;
  const Y = r.yesterday;

  const trendText = (now: number | null | undefined, before: number | null | undefined) => {
    if (now === null || now === undefined || before === null || before === undefined) return "";
    const d = now - before;
    if (d === 0) return ` (${t("sr.same")})`;
    return ` (${d > 0 ? "+" : ""}${fmtNum(d, 0)} ${t("sr.vs")})`;
  };

  const headBtn = el(doc, "button", { type: "button" }, t("sr.print"));
  headBtn.addEventListener("click", () => w.print());
  doc.body.appendChild(
    el(doc, "div", { class: "sr-head" },
      el(doc, "div", null,
        el(doc, "h1", null, `${t("app.short")}: ${t("sr.title")}`),
        el(doc, "div", { class: "muted" }, `${scope} · ${t("sr.dataDate")} ${fmtDate(lang, r.date)} · ${t("sr.printed")} ${fmtDateTime(lang, new Date().toISOString())}`)),
      headBtn)
  );
  if (r.sample !== "live") {
    doc.body.appendChild(el(doc, "div", { class: "sr-note" }, t(`sample.${r.sample}`)));
  }

  // Key facts table
  doc.body.appendChild(el(doc, "h2", null, t("sr.keyTitle")));
  const kvBody = el(doc, "tbody");
  const addKv = (label: string, value: string, note?: string | null) => {
    kvBody.appendChild(el(doc, "tr", null, el(doc, "th", null, label), el(doc, "td", null, value, note ? el(doc, "span", { class: "muted" }, note) : null)));
  };
  const lvlTxt = `${t("level.Tinggi")} ${T.Tinggi} · ${t("level.Sedang")} ${T.Sedang} · ${t("level.Rendah")} ${T.Rendah}`;
  const ab = r.alerts.by_level;
  addKv(t("sr.cells"), `${T.cells} · ${lvlTxt}`);
  addKv(t("sr.alertsActive"), `${r.alerts.active} (${classLabel("Critical")} ${ab.Critical}, ${classLabel("High")} ${ab.High}, ${classLabel("Medium")} ${ab.Medium})`, trendText(r.alerts.active, Y ? Y.alert : null));
  addKv(t("sr.alertsNew"), String(r.alerts.new));
  addKv(t("sr.pMean"), pct(T.p_mean), Y ? ` (${t("sr.yesterday")} ${pct(Y.p_mean)})` : null);
  addKv(t("sr.dcMean"), fmtNum(T.dc_mean, 0), r.week_ago ? ` (${t("sr.weekAgo")} ${fmtNum(r.week_ago.dc_mean, 0)})` : null);
  addKv(t("sr.dcFc"), r.dc_forecast ? r.dc_forecast.map((v, i) => `${fmtShort(lang, addDays(r.date, i + 1))}: ${fmtNum(v, 0)}`).join(" · ") : "–");
  addKv(
    t("sr.hot7"),
    r.hotspots.last7 === null ? t("sr.hotNA", { date: fmtDate(lang, r.hotspots_until) }) : fmtNum(r.hotspots.last7, 0),
    r.hotspots.last7 !== null && r.hotspots.prev7 !== null ? trendText(r.hotspots.last7, r.hotspots.prev7).replace(t("sr.vs"), t("sr.vsWeek")) : null
  );
  if (r.analog) {
    addKv(
      t("sr.analog"),
      r.analog.years.map((y) => `${y.year} (${pct(y.similarity)})`).join(", "),
      r.analog.outlook ? ` · ${t(`an.cat.${r.analog.outlook.category}`)} (${t("sr.analogMed", { n: fmtNum(r.analog.outlook.median, 0) })})` : null
    );
  }
  addKv(
    t("sr.accuracy"),
    r.verification.n ? `${t("acc.recall")} ${pct(r.verification.recall)} · ${t("acc.precision")} ${pct(r.verification.precision)}` : "–",
    r.verification.n ? ` (${fmtDate(lang, r.verification.start)} – ${fmtDate(lang, r.verification.evaluated_until)})` : null
  );
  doc.body.appendChild(el(doc, "table", { class: "kv" }, kvBody));

  // Static SVG map
  doc.body.appendChild(el(doc, "h2", null, t("sr.mapTitle")));
  const W = 640, H = 470, pad = 28;
  const lats = r.map.map((c) => c.lat);
  const lons = r.map.map((c) => c.lon);
  const x0 = Math.min(...lons) - 0.5, x1 = Math.max(...lons) + 0.5;
  const y0 = Math.min(...lats) - 0.5, y1 = Math.max(...lats) + 0.5;
  const k = Math.min((W - 2 * pad) / (x1 - x0), (H - 2 * pad) / (y1 - y0));
  const X = (lon: number) => pad + (lon - x0) * k;
  const mapY = (lat: number) => H - pad - (lat - y0) * k;
  const svg = svgEl(doc, "svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", class: "sr-map", role: "img", "aria-label": t("sr.mapTitle") });
  svg.appendChild(svgEl(doc, "rect", { x: 0, y: 0, width: W, height: H, fill: "#f4f7fb" }));
  for (let lo = Math.ceil(x0); lo <= x1; lo += 2) {
    svg.appendChild(svgEl(doc, "line", { x1: X(lo), x2: X(lo), y1: pad / 2, y2: H - pad, stroke: "#d5dde3", "stroke-width": 0.7 }));
    svg.appendChild(svgEl(doc, "text", { x: X(lo), y: H - 8, "font-size": 10, "text-anchor": "middle", fill: "#525e58" }, `${lo}°E`));
  }
  for (let la = Math.ceil(y0); la <= y1; la += 2) {
    svg.appendChild(svgEl(doc, "line", { x1: pad, x2: W - pad / 2, y1: mapY(la), y2: mapY(la), stroke: "#d5dde3", "stroke-width": 0.7 }));
    svg.appendChild(svgEl(doc, "text", { x: 4, y: mapY(la) + 3, "font-size": 10, fill: "#525e58" }, `${la}°`));
  }
  const rad = Math.max(3, k * 0.22);
  const sorted = [...r.map].sort((a, b) => (Number(a.alert) - Number(b.alert)) || (a.p - b.p));
  for (const c of sorted) {
    svg.appendChild(svgEl(doc, "circle", { cx: X(c.lon), cy: mapY(c.lat), r: rad, fill: LEVEL_COLOR[c.risk_level], stroke: "#fff", "stroke-width": 0.8 }));
    if (c.alert) svg.appendChild(svgEl(doc, "circle", { cx: X(c.lon), cy: mapY(c.lat), r: rad + 2.5, fill: "none", stroke: "#d7191c", "stroke-width": 1.6 }));
  }
  const legend = el(doc, "div", { class: "sr-legend" });
  (["Rendah", "Sedang", "Tinggi"] as RiskLevel[]).forEach((l) => {
    legend.appendChild(el(doc, "span", null, el(doc, "i", { style: `background:${LEVEL_COLOR[l]}` }), levelLabel(l)));
  });
  legend.appendChild(el(doc, "span", null, el(doc, "i", { class: "ring" }), t("legend.alert")));
  doc.body.appendChild(el(doc, "div", { class: "sr-mapbox" }, svg, legend));

  // Alerts
  doc.body.appendChild(el(doc, "h2", null, t("sr.alertsTitle", { n: r.alerts.active })));
  if (r.alerts.list.length) {
    const thead = el(doc, "thead", null, el(doc, "tr", null, ...["#", t("patrol.colPlace"), t("sr.colLevel"), t("layer.prob"), t("sr.colSince"), t("feat.peat_frac"), t("sr.colAction")].map((x) => el(doc, "th", null, x))));
    const tbody = el(doc, "tbody");
    r.alerts.list.forEach((a, i) => {
      tbody.appendChild(el(doc, "tr", null,
        el(doc, "td", null, String(i + 1)),
        el(doc, "td", null, placeName(a), el(doc, "div", { class: "muted" }, `${a.lat.toFixed(2)}, ${a.lon.toFixed(2)}`)),
        el(doc, "td", null, classLabel(a.level)),
        el(doc, "td", null, pct(a.p_peak)),
        el(doc, "td", null, fmtDate(lang, a.first_date), a.first_date === r.date ? el(doc, "b", null, ` ${t("sr.newTag")}`) : null),
        el(doc, "td", null, `${fmtNum(a.peat_frac, 0)}%`),
        el(doc, "td", null, t(`action.${a.level}`))));
    });
    doc.body.appendChild(el(doc, "table", null, thead, tbody));
    if (r.alerts.more) doc.body.appendChild(el(doc, "div", { class: "muted" }, t("sr.more", { n: r.alerts.more })));
  } else {
    doc.body.appendChild(el(doc, "div", { class: "muted" }, t("alerts.none")));
  }

  // Provinces & top areas
  doc.body.appendChild(el(doc, "h2", null, t("prov.title")));
  const pHead = el(doc, "thead", null, el(doc, "tr", null, ...[t("prov.name"), t("prov.cells"), t("prov.high"), t("prov.alerts"), t("prov.pmean")].map((x) => el(doc, "th", null, x))));
  const pBody = el(doc, "tbody");
  r.provinces.forEach((p) => {
    pBody.appendChild(el(doc, "tr", null, el(doc, "td", null, p.province), el(doc, "td", null, String(p.cells)), el(doc, "td", null, String(p.tinggi)), el(doc, "td", null, String(p.alerts)), el(doc, "td", null, pct(p.p_mean))));
  });
  doc.body.appendChild(el(doc, "table", null, pHead, pBody));

  if (r.top_areas.length) {
    doc.body.appendChild(el(doc, "h2", null, t("rank.title")));
    const ol = el(doc, "ol");
    r.top_areas.forEach((a) => {
      ol.appendChild(el(doc, "li", null, `${placeName(a)} · ${t("rank.cells", { n: a.cells })}${a.alerts ? ` · ${t("rank.alerts", { n: a.alerts })}` : ""} · ${pct(a.p_max)}`));
    });
    doc.body.appendChild(ol);
  }

  doc.body.appendChild(el(doc, "h2", null, t("sr.notesTitle")));
  doc.body.appendChild(el(doc, "ul", { class: "muted" },
    el(doc, "li", null, t("sr.note1", { thr: pct(r.alert_threshold) })),
    el(doc, "li", null, t("banner.resolution")),
    el(doc, "li", null, t("sr.note3", { data: fmtDate(lang, r.data_until), hot: fmtDate(lang, r.hotspots_until) })),
    el(doc, "li", null, t("action.note"))));

  const style = doc.createElement("style");
  style.textContent = `body{font-family:Inter,"Segoe UI",Arial,sans-serif;font-size:12px;color:#18201c;margin:24px;max-width:900px}
    h1{font-size:19px;margin:0 0 4px}h2{font-size:14px;margin:18px 0 6px;border-bottom:2px solid #184a37;padding-bottom:3px}
    table{width:100%;border-collapse:collapse}th,td{border:1px solid #ccc;padding:4px 6px;text-align:left;vertical-align:top}
    th{background:#efeee9}table.kv th{width:30%}.muted{color:#525e58}ol{margin:0;padding-left:20px}
    .sr-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
    .sr-head button{font:inherit;padding:6px 14px;border:1px solid #184a37;background:#184a37;color:#fff;border-radius:6px;cursor:pointer}
    .sr-note{margin-top:8px;padding:6px 10px;background:#fff6e5;border:1px solid #e2b96f;border-radius:6px}
    .sr-mapbox{border:1px solid #ccc;border-radius:6px;padding:6px}.sr-map{display:block;max-height:430px}
    .sr-legend{display:flex;gap:14px;flex-wrap:wrap;margin-top:4px}.sr-legend i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:5px;vertical-align:-1px}
    .sr-legend i.ring{background:none;border:2px solid #d7191c;width:8px;height:8px}
    @page{size:A4;margin:14mm}@media print{body{margin:0}.sr-head button{display:none}h2{break-after:avoid}tr{break-inside:avoid}.sr-mapbox{break-inside:avoid}}`;
  doc.head.appendChild(style);
}

export function openPatrolPrintWindow(lang: Lang, r: PatrolResponse, onBlocked: () => void) {
  const t = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);
  const w = window.open("", "_blank");
  if (!w) {
    onBlocked();
    return;
  }
  const doc = w.document;
  doc.title = t("patrol.title");
  const headBtn = el(doc, "button", { type: "button" }, t("sr.print"));
  headBtn.addEventListener("click", () => w.print());
  doc.body.appendChild(
    el(doc, "div", { class: "sr-head" },
      el(doc, "div", null,
        el(doc, "h1", null, `${t("app.short")}: ${t("patrol.title")}`),
        el(doc, "div", { class: "muted" }, `${fmtDate(lang, r.date)} · ${t("patrol.mini", { n: r.covered_cells, a: r.covered_alerts, all: r.area_alerts })} · ${t("patrol.km", { km: fmtNum(r.total_km, 0) })}`)),
      headBtn)
  );
  for (const tm of r.teams) {
    doc.body.appendChild(el(doc, "h2", null, `${t("patrol.team", { n: tm.team })} · ${t("patrol.post")} ${tm.base.town} (${fmtNum(tm.total_km, 0)} km)`));
    if (!tm.stops.length) {
      doc.body.appendChild(el(doc, "div", { class: "muted" }, t("patrol.teamEmpty")));
      continue;
    }
    const thead = el(doc, "thead", null, el(doc, "tr", null, ...["#", t("patrol.colPlace"), t("patrol.colCoord"), t("layer.prob"), t("feat.peat_frac"), t("patrol.colLeg"), t("patrol.colCheck")].map((x) => el(doc, "th", null, x))));
    const tbody = el(doc, "tbody");
    tm.stops.forEach((s) => {
      tbody.appendChild(el(doc, "tr", null,
        el(doc, "td", null, String(s.order)),
        el(doc, "td", null, placeName(s)),
        el(doc, "td", null, `${s.lat.toFixed(2)}, ${s.lon.toFixed(2)}`),
        el(doc, "td", null, `${pct(s.p_hotspot)}${s.alert ? ` (${t("patrol.alert")})` : ""}`),
        el(doc, "td", null, `${fmtNum(s.peat_frac, 0)}%`),
        el(doc, "td", null, fmtNum(s.leg_km, 0)),
        el(doc, "td", null, "☐")));
    });
    doc.body.appendChild(el(doc, "table", null, thead, tbody));
  }
  doc.body.appendChild(el(doc, "p", { class: "muted", style: "margin-top:12px" }, t("patrol.caveat", { p: Math.round(r.min_p * 100) })));
  const style = doc.createElement("style");
  style.textContent = `body{font-family:Inter,"Segoe UI",Arial,sans-serif;font-size:12px;color:#18201c;margin:24px}
    h1{font-size:18px;margin:0 0 4px}h2{font-size:14px;margin:16px 0 6px}table{width:100%;border-collapse:collapse}
    th,td{border:1px solid #ccc;padding:4px 6px;text-align:left}th{background:#efeee9}.muted{color:#525e58}
    .sr-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
    .sr-head button{font:inherit;padding:6px 14px;border:1px solid #184a37;background:#184a37;color:#fff;border-radius:6px;cursor:pointer}
    @media print{.sr-head button{display:none}}`;
  doc.head.appendChild(style);
}
