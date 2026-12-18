// SiagaGambut dashboard (PRD section 11: map, area drawer, alerts, model page, about).
// Data comes from the model API through the interface server (/api/v1/*).
// DOM is built with h() and text nodes only; server data never goes through innerHTML.
(() => {
  "use strict";

  const API = "/api/v1";
  const LS = { lang: "pf_lang", log: "pf_log", base: "pf_base", areas: "pf_areas" };
  const ROUTES = ["peta", "peringatan", "akurasi", "analog", "model", "tentang"];
  const SIDE_MODES = ["sum", "sim", "patrol", "area"];
  const TEAM_COLORS = ["#1b9e77", "#7570b3", "#e7298a", "#66a61e", "#e6ab02", "#1f78b4", "#d95f02", "#a6761d", "#666666", "#b15928"];
  const DELTA_COLORS = ["#2166ac", "#92c5de", "#e8e8e8", "#f4a582", "#b2182b"];
  const DELTA_BREAKS = [-0.2, -0.05, 0.05, 0.2];
  // Quick scenarios for the what-if panel. "normal" keeps the baseline weather unchanged.
  const SIM_PRESETS = {
    extreme: { rain: 0, temp: 1.5, rh: -10, wind: 1.3, oniOn: true, oni: 2.0 },
    dry: { rain: 0.3, temp: 0.5, rh: -5, wind: 1, oniOn: false },
    normal: { rain: 1, temp: 0, rh: 0, wind: 1, oniOn: false },
    wet: { rain: 2, temp: -0.5, rh: 5, wind: 1, oniOn: false },
  };
  const EXAMPLES = ["2015-09-20", "2019-09-15", "2023-10-01", "2026-09-15"];
  const CLASSES = ["Low", "Medium", "High", "Critical"];
  const LEVEL_COLOR = { Rendah: "#4575b4", Sedang: "#f2a541", Tinggi: "#a50026" };
  const CLASS_COLOR = { Low: "#4575b4", Medium: "#fee090", High: "#f46d43", Critical: "#a50026" };
  const P_COLORS = ["#ffffcc", "#fed976", "#fd8d3c", "#e31a1c", "#800026"];
  const DC_BINS = [141, 261, 351];
  const TEAM = ["Olssen Lorand Sujati", "Chelsea Nathasya", "Belinda Hendriyanto", "Clarissa Linoh", "Dhafin Ahmad Athalla"];
  const MEMBER_NAMES = { mlp: "MLP", catboost: "CatBoost", xgboost: "XGBoost", lgbm: "LightGBM", lightgbm: "LightGBM" };

  const S = {
    lang: "id",
    meta: null,
    date: null,
    route: "peta",
    layer: "risk",
    horizon: 0,
    base: "street",
    showGrid: false,
    showPeat: false,
    showHot: false,
    hotInfo: null,
    risk: null,
    regions: null,
    cellId: null,
    cell: null,
    cellError: null,
    modelInfo: null,
    alerts: null,
    alertsError: null,
    alertsFilter: { days: 7, province: "", min: "" },
    charts: [],
    sideMode: "sum",
    sim: {
      params: { days: 7, rain: 1, temp: 0, rh: 0, wind: 1, oniOn: false, oni: 1.5 },
      preset: "normal",
      result: null,
      cells: null,
      error: null,
      loading: false,
    },
    simCharts: [],
    acc: { days: 30, province: "", data: null, error: null, key: null, charts: [] },
    analog: { province: "", horizon: 60, data: null, error: null, key: null, charts: [] },
    patrol: {
      params: { teams: 3, stops: 5, peat: true, bases: [], province: "", maxKm: 300 },
      result: null, error: null, loading: false, key: null, bases: null,
    },
    area: {
      list: [], activeId: null, days: 30, result: null, error: null, loading: false, key: null,
      drawing: null, drawName: "", importError: null, chart: null,
    },
    tg: {
      loaded: false, status: null, subs: [], log: [], error: null, busy: false, preview: null, chats: null,
      form: { name: "", chat: "", scope: "", level: "High", lang: "id" },
    },
    tl: {
      open: false, len: 60, data: null, frames: null, cells: null, info: null, loading: false, error: null,
      idx: 0, playing: false, speed: 1, showHot: true, chart: null, timer: null,
    },
    ctlExpanded: false,
    tokens: { date: 0, cell: 0, hot: 0, alerts: 0, sim: 0, tl: 0, patrol: 0, acc: 0, area: 0, tg: 0, analog: 0 },
    error: null,
  };

  // ---------- helpers ----------
  const $ = (id) => document.getElementById(id);

  function t(key, vars) {
    const dict = window.I18N[S.lang] || window.I18N.id;
    let s = dict[key] ?? window.I18N.id[key] ?? key;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m));
    return s;
  }

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === "class") el.className = v;
        else if (k === "style") el.style.cssText = v;
        else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? "" : String(v));
      }
    }
    append(el, kids);
    return el;
  }

  function append(el, kids) {
    for (const k of kids.flat(Infinity)) {
      if (k === null || k === undefined || k === false) continue;
      el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
    }
    return el;
  }

  function clear(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
    return el;
  }

  function lsGet(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  }

  function lsSet(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage full or blocked: the demo keeps working without persistence */
    }
  }

  const locale = () => (S.lang === "id" ? "id-ID" : "en-GB");

  function pct(p) {
    if (p === null || p === undefined) return "–";
    if (p >= 0.995) return ">99%";
    if (p < 0.005) return "<1%";
    return `${Math.round(p * 100)}%`;
  }

  function fmtNum(v, nd = 1) {
    if (v === null || v === undefined || Number.isNaN(v)) return "–";
    return Number(v).toLocaleString(locale(), { maximumFractionDigits: nd });
  }

  function fmtDate(iso, opts) {
    if (!iso) return "–";
    const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
    return d.toLocaleDateString(locale(), opts || { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  }

  function fmtShort(iso) {
    return fmtDate(iso, { day: "numeric", month: "short", timeZone: "UTC" });
  }

  function fmtDateTime(iso) {
    if (!iso) return "–";
    const d = new Date(iso);
    return d.toLocaleString(locale(), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  function addDays(iso, n) {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

  function dcClass(v) {
    if (v === null || v === undefined) return null;
    let i = 0;
    while (i < DC_BINS.length && v >= DC_BINS[i]) i += 1;
    return CLASSES[i];
  }

  function pColor(p) {
    const thr = S.meta ? S.meta.alert_threshold : 0.3324;
    const breaks = [0.05, 0.15, thr, 0.6];
    let i = 0;
    while (i < breaks.length && p >= breaks[i]) i += 1;
    return P_COLORS[i];
  }

  function inkOn(hex) {
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#1d2320" : "#ffffff";
  }

  async function api(path) {
    const resp = await fetch(API + path);
    let body = null;
    try {
      body = await resp.json();
    } catch {
      body = null;
    }
    if (!resp.ok) {
      const raw = body && (body.detail || body.error);
      const err = new Error(typeof raw === "string" ? raw : raw ? JSON.stringify(raw) : `HTTP ${resp.status}`);
      err.status = resp.status;
      throw err;
    }
    return body;
  }

  function toast(msg) {
    const el = h("div", { class: "toast", role: "status" }, msg);
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2200);
  }

  const levelLabel = (lvl) => t(`level.${lvl}`);
  const classLabel = (cls) => t(`class.${cls}`);
  const placeName = (o) => `${o.town}, ${o.province}`;
  // Plain Google Maps link with a pin at the cell centre (Maps URLs, no API key needed).
  const gmapsUrl = (lat, lon) => `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(4)},${lon.toFixed(4)}`;

  // ---------- routing ----------
  function parseHash() {
    const raw = location.hash.replace(/^#\/?/, "");
    const [path, query] = raw.split("?");
    const params = new URLSearchParams(query || "");
    const panel = params.get("panel");
    return {
      route: ROUTES.includes(path) ? path : "peta", d: params.get("d"), c: params.get("c"),
      panel: SIDE_MODES.includes(panel) ? panel : "sum", a: params.get("a"),
    };
  }

  function hashFor() {
    const params = new URLSearchParams();
    if (S.date && S.meta && S.date !== S.meta.date_max) params.set("d", S.date);
    if (S.cellId && S.route === "peta") params.set("c", S.cellId);
    if (S.route === "peta" && S.sideMode !== "sum") params.set("panel", S.sideMode);
    if (S.route === "peta" && S.sideMode === "area" && S.area.activeId) params.set("a", S.area.activeId);
    const qs = params.toString();
    return `#/${S.route}${qs ? `?${qs}` : ""}`;
  }

  function writeHash(push) {
    const target = hashFor();
    if (location.hash === target) return;
    if (push) history.pushState(null, "", target);
    else history.replaceState(null, "", target);
  }

  function validDate(iso) {
    return Boolean(iso) && /^\d{4}-\d{2}-\d{2}$/.test(iso) && iso >= S.meta.date_min && iso <= S.meta.date_max;
  }

  function go(route) {
    if (S.route === route) return;
    S.route = route;
    writeHash(true);
    showView();
  }

  function showView() {
    for (const r of ROUTES) {
      $(`view-${r}`).classList.toggle("active", r === S.route);
    }
    document.querySelectorAll(".tab").forEach((a) => a.classList.toggle("active", a.dataset.route === S.route));
    if (S.route !== "peta") closeDrawer(true);
    if (S.route === "peta") setTimeout(refreshMapSize, 0);
    if (S.route === "peringatan") loadAlerts();
    if (S.route === "akurasi") loadAccuracy();
    if (S.route === "analog") loadAnalog();
    if (S.route === "model") loadModelInfo();
    if (S.route === "tentang") renderAbout();
    window.scrollTo(0, 0);
  }

  async function onHashChange() {
    if (!S.meta) return;
    const p = parseHash();
    S.route = p.route;
    const d = validDate(p.d) ? p.d : S.meta.date_max;
    const dateChanged = d !== S.date;
    S.date = d;
    showView();
    if (p.a && p.a !== S.area.activeId && S.area.list.some((x) => x.id === p.a)) {
      S.area.activeId = p.a;
      S.area.key = null;
      if (S.sideMode === "area" && p.panel === "area") {
        renderSide();
        if (!dateChanged) runArea();
      }
    }
    if (p.panel !== S.sideMode) setSideMode(p.panel, { noHash: true, skipRun: dateChanged });
    if (dateChanged) await loadDate();
    if (p.c && p.c !== S.cellId && S.route === "peta") openCell(p.c, { pan: true, noHash: true });
    if (!p.c && S.cellId) closeDrawer(true);
  }

  // ---------- static text and header ----------
  function applyStatic() {
    document.documentElement.lang = S.lang;
    document.title = `${t("app.short")}: ${t("app.title")}`;
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    $("langBtn").textContent = S.lang === "id" ? "EN" : "ID";
    $("prevDay").title = t("hdr.prev");
    $("nextDay").title = t("hdr.next");
  }

  function renderHeader() {
    if (!S.meta) return;
    const dp = $("datePick");
    dp.min = S.meta.date_min;
    dp.max = S.meta.date_max;
    dp.value = S.date || "";
    $("prevDay").disabled = !S.date || S.date <= S.meta.date_min;
    $("nextDay").disabled = !S.date || S.date >= S.meta.date_max;
    $("latestBtn").disabled = S.date === S.meta.date_max;

    const sel = clear($("exampleSel"));
    sel.appendChild(h("option", { value: "" }, t("hdr.examples")));
    for (const d of EXAMPLES) {
      if (d >= S.meta.date_min && d <= S.meta.date_max) sel.appendChild(h("option", { value: d }, fmtDate(d)));
    }

    const badge = $("updatedBadge");
    badge.classList.toggle("stale", Boolean(S.meta.stale));
    $("updatedText").textContent = `${t("hdr.dataUntil", { date: fmtDate(S.meta.date_max) })} · ${S.meta.live ? t("hdr.live") : t("hdr.archive")}`;
    badge.title = S.meta.last_run ? t("hdr.updated", { date: fmtDateTime(S.meta.last_run) }) : "";

    const count = S.risk ? S.risk.counts.alert : 0;
    const el = $("alertCount");
    el.textContent = String(count);
    el.classList.toggle("hidden", !count);
  }

  function renderBanners() {
    const box = clear($("banners"));
    if (S.mapError) box.appendChild(h("div", { class: "banner err" }, t("banner.noMap")));
    if (S.error === "down") box.appendChild(h("div", { class: "banner err" }, t("banner.down")));
    if (S.error === "notReady") box.appendChild(h("div", { class: "banner err" }, t("banner.notReady")));
    if (S.error && !["down", "notReady"].includes(S.error)) {
      box.appendChild(h("div", { class: "banner err" }, t("error.generic", { msg: S.error })));
    }
    if (S.meta && S.meta.stale) {
      box.appendChild(h("div", { class: "banner warn" }, t("banner.stale", { date: fmtDate(S.meta.date_max), days: S.meta.data_age_days })));
    }
    if (S.route === "peta" && S.meta) box.appendChild(h("div", { class: "banner info" }, t("banner.resolution")));
  }

  // ---------- map ----------
  // Cells are drawn as round markers at the cell centre (like map pins), so the basemap stays readable.
  // The 0.5 degree square only appears on hover, for the selected cell, or with the optional grid toggle.
  let map = null;
  let gridLayer = null;
  let markerLayer = null;
  let peatLayer = null;
  let hotLayer = null;
  let tlHotLayer = null;
  let routeLayer = null;
  let hlLayer = null;
  let hoverLayer = null;
  let baseTiles = [];
  const rects = new Map(); // cell_id -> { cell, marker, pulse, rect }

  const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
  const BASEMAPS = {
    street: {
      url: `${ESRI}/World_Street_Map/MapServer/tile/{z}/{y}/{x}`,
      max: 18,
      attr: "Tiles &copy; Esri &mdash; Esri, HERE, Garmin, USGS, &copy; OpenStreetMap contributors",
    },
    satellite: {
      url: `${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`,
      labels: `${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`,
      max: 18,
      attr: "Tiles &copy; Esri &mdash; Esri, Maxar, Earthstar Geographics, GIS User Community",
    },
    light: {
      url: `${ESRI}/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`,
      labels: `${ESRI}/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}`,
      max: 16,
      attr: "Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors",
    },
  };

  function setBasemap(name) {
    S.base = BASEMAPS[name] ? name : "street";
    lsSet(LS.base, S.base);
    if (!map) return;
    for (const l of baseTiles) map.removeLayer(l);
    const b = BASEMAPS[S.base];
    baseTiles = [L.tileLayer(b.url, { maxZoom: b.max, attribution: b.attr })];
    if (b.labels) baseTiles.push(L.tileLayer(b.labels, { maxZoom: b.max, pane: "labels" }));
    for (const l of baseTiles) l.addTo(map);
  }

  function initMap() {
    if (!window.L) return false;
    map = L.map("map", { zoomControl: false, minZoom: 5, maxZoom: 13 });
    L.control.zoom({ position: "bottomright" }).addTo(map);
    L.control.scale({ position: "bottomright", imperial: false }).addTo(map);
    // Panes from bottom to top. Panes that should not catch the mouse get pointer-events none;
    // interactive SVG paths switch it back on for themselves.
    const pane = (name, z, mouse) => {
      const p = map.createPane(name);
      p.style.zIndex = String(z);
      if (!mouse) p.style.pointerEvents = "none";
    };
    pane("grid", 405, true);
    pane("peat", 410, false);
    pane("labels", 415, false);
    pane("hl", 420, false);
    pane("area", 425, false);
    pane("routes", 430, false);
    pane("markers", 440, false);
    pane("hot", 450, false);
    map._pf = {
      grid: L.canvas({ pane: "grid", padding: 0.3 }),
      peat: L.canvas({ pane: "peat", padding: 0.3 }),
      hl: L.svg({ pane: "hl" }),
      routes: L.svg({ pane: "routes", padding: 0.3 }),
      area: L.svg({ pane: "area", padding: 0.3 }),
      markers: L.svg({ pane: "markers", padding: 0.3 }),
      hot: L.canvas({ pane: "hot", padding: 0.3 }),
    };
    gridLayer = L.layerGroup().addTo(map);
    peatLayer = L.layerGroup();
    hlLayer = L.layerGroup().addTo(map);
    hoverLayer = L.layerGroup().addTo(map);
    markerLayer = L.layerGroup().addTo(map);
    hotLayer = L.layerGroup().addTo(map);
    tlHotLayer = L.layerGroup().addTo(map);
    routeLayer = L.layerGroup().addTo(map);
    areaLayer = L.layerGroup().addTo(map);
    drawLayer = L.layerGroup().addTo(map);
    setBasemap(S.base);
    map.on("zoomend", restyleCells);
    map.on("click", (e) => { if (S.area.drawing) addPoint(e.latlng); });
    map.on("dblclick", () => { if (S.area.drawing) finishDraw(); });
    map.setView([0.25, 114], 6);
    return true;
  }

  // Leaflet measures its container; call after the map view becomes visible.
  let fitted = false;
  function refreshMapSize() {
    if (!map) return;
    map.invalidateSize();
    if (!fitted && map.getSize().x > 0) {
      map.fitBounds([[-4.0, 108.5], [4.5, 119.5]]);
      fitted = true;
    }
  }

  function cellBounds(c) {
    return [[c.lat - 0.25, c.lon - 0.25], [c.lat + 0.25, c.lon + 0.25]];
  }

  // The map shows the time-lapse frame while the player is open, the scenario result (last scenario
  // day) while the what-if panel has one, and the selected day otherwise.
  const simOn = () => S.sideMode === "sim" && Boolean(S.sim.cells);
  const tlOn = () => S.tl.open && Boolean(S.tl.cells);
  const mapCells = () => (tlOn() ? S.tl.cells : simOn() ? S.sim.cells : S.risk ? S.risk.cells : []);
  const layerOf = (c) => (c.fc ? "dc" : S.layer);

  function dcValue(c) {
    if (S.horizon === 0 || c.sim || c.tl) return c.dc;
    return c.dc_forecast ? c.dc_forecast[S.horizon - 1] : null;
  }

  function deltaColor(dp) {
    let i = 0;
    while (i < DELTA_BREAKS.length && dp >= DELTA_BREAKS[i]) i += 1;
    return DELTA_COLORS[i];
  }

  function fillFor(c) {
    const layer = layerOf(c);
    if (layer === "delta" && c.sim) return deltaColor(c.sim.dp);
    if (layer === "risk") return LEVEL_COLOR[c.risk_level];
    if (layer === "prob") return pColor(c.p_hotspot);
    const v = dcValue(c);
    return v === null || v === undefined ? "#9aa3a0" : CLASS_COLOR[dcClass(v)];
  }

  // Background cells (low values) are drawn as small faint dots so the notable ones stand out.
  function notable(c) {
    const layer = layerOf(c);
    if (layer === "delta" && c.sim) return Math.abs(c.sim.dp) >= 0.05;
    if (layer === "risk") return c.risk_level !== "Rendah";
    if (layer === "prob") return c.p_hotspot >= 0.15;
    const v = dcValue(c);
    return v !== null && v !== undefined && v >= DC_BINS[0];
  }

  function markerRadius(c) {
    const z = map ? map.getZoom() : 6;
    const base = z <= 5 ? 4.5 : z === 6 ? 7 : z === 7 ? 10 : 12;
    const r = notable(c) ? base : base * 0.5;
    return c.cell_id === S.cellId ? Math.max(r, base) * 1.3 : r;
  }

  function markerStyle(c) {
    const sel = c.cell_id === S.cellId;
    const big = notable(c);
    return {
      radius: markerRadius(c),
      color: sel ? "#00a6d6" : "#ffffff",
      weight: sel ? 3 : big ? 1.6 : 1,
      opacity: 1,
      fillColor: fillFor(c),
      fillOpacity: big ? 0.95 : 0.7,
    };
  }

  function gridStyle(c) {
    return { color: "#ffffff", weight: 0.5, opacity: 0.7, fillColor: fillFor(c), fillOpacity: 0.3 };
  }

  function tipFor(c) {
    if (c.sim) {
      const b = c.sim.base;
      const s = c.sim.scen;
      const arrow = (x, y) => `${x} → ${y}`;
      return h("div", null,
        h("b", null, placeName(c)),
        h("div", { class: "muted" }, t("sim.tipHead", { date: fmtShort(S.sim.result.end_date) })),
        h("div", null, `${t("drawer.riskTitle")}: ${arrow(levelLabel(b.risk_level), levelLabel(s.risk_level))}`),
        h("div", null, `${t("layer.prob")}: ${arrow(pct(b.p_hotspot), pct(s.p_hotspot))}`),
        h("div", null, `DC: ${arrow(fmtNum(b.dc, 0), fmtNum(s.dc, 0))}`),
        s.alert ? h("div", { style: "color:#a50026;font-weight:700" }, b.alert ? t("drawer.alertOn") : t("sim.tipNewAlert")) : null,
        !s.alert && b.alert ? h("div", { style: "color:#2166ac;font-weight:700" }, t("sim.tipGoneAlert")) : null);
    }
    const v = dcValue(c);
    if (c.fc) {
      return h("div", null,
        h("b", null, placeName(c)),
        h("div", { class: "muted" }, tlFrameLabel()),
        h("div", null, `DC: ${fmtNum(v, 0)} (${classLabel(dcClass(v) || "Low")})`));
    }
    return h("div", null,
      h("b", null, placeName(c)),
      c.tl ? h("div", { class: "muted" }, tlFrameLabel()) : null,
      h("div", null, `${t("drawer.riskTitle")}: ${levelLabel(c.risk_level)}`),
      h("div", null, `${t("layer.prob")}: ${pct(c.p_hotspot)}`),
      h("div", null, `DC${S.horizon ? ` +${S.horizon}` : ""}: ${fmtNum(v, 0)}`),
      c.alert ? h("div", { style: "color:#a50026;font-weight:700" }, t("drawer.alertOn")) : null,
      c.peat_frac >= 10 ? h("div", { class: "muted" }, t("drawer.peat", { pct: fmtNum(c.peat_frac, 0) })) : null);
  }

  function showHover(c) {
    hoverLayer.clearLayers();
    L.rectangle(cellBounds(c), {
      renderer: map._pf.hl, interactive: false, color: "#1d2320", weight: 1.2, dashArray: "4 3",
      fillColor: fillFor(c), fillOpacity: 0.2,
    }).addTo(hoverLayer);
  }

  function bindCell(layer, c) {
    layer.bindTooltip(() => tipFor(c), { sticky: true, className: "cell-tip", direction: "top" });
    layer.on("click", () => {
      if (c.tl) openFrameCell(c.cell_id);
      else openCell(c.cell_id, { pan: false });
    });
    layer.on("mouseover", () => showHover(c));
    layer.on("mouseout", () => hoverLayer.clearLayers());
  }

  function drawCells() {
    if (!map || !S.risk) return;
    if (S.layer === "delta" && !simOn()) S.layer = "prob";
    markerLayer.clearLayers();
    gridLayer.clearLayers();
    hoverLayer.clearLayers();
    rects.clear();
    // Draw faint cells first and the most important last, so they sit on top.
    const key = (c) => (S.layer === "delta" && c.sim ? Math.abs(c.sim.dp) : c.p_hotspot);
    const order = [...mapCells()].sort((a, b) =>
      (notable(a) - notable(b)) || (a.alert - b.alert) || (key(a) - key(b)));
    for (const c of order) {
      const e = { cell: c, marker: null, pulse: null, rect: null };
      if (S.showGrid) {
        e.rect = L.rectangle(cellBounds(c), { ...gridStyle(c), renderer: map._pf.grid });
        bindCell(e.rect, c);
        e.rect.addTo(gridLayer);
      }
      if (c.alert) {
        e.pulse = L.circleMarker([c.lat, c.lon], {
          renderer: map._pf.markers, interactive: false, className: "pf-pulse",
          radius: markerRadius(c) + 4, color: "#d7191c", weight: 2.5, fill: false,
        }).addTo(markerLayer);
      }
      e.marker = L.circleMarker([c.lat, c.lon], { ...markerStyle(c), renderer: map._pf.markers });
      bindCell(e.marker, c);
      e.marker.addTo(markerLayer);
      rects.set(c.cell_id, e);
    }
    if (peatLayer.getLayers().length === 0) {
      for (const c of S.risk.cells) {
        if (c.peat_frac < 10) continue;
        L.rectangle(cellBounds(c), {
          renderer: map._pf.peat, interactive: false, color: "#2f6b3a", weight: 1.4, dashArray: "4 4",
          fillColor: "#2f6b3a", fillOpacity: Math.min(0.35, c.peat_frac / 250),
        }).addTo(peatLayer);
      }
    }
    togglePeat();
    drawHighlight();
  }

  function restyleCells() {
    for (const e of rects.values()) {
      e.marker.setStyle(markerStyle(e.cell));
      if (e.pulse) e.pulse.setRadius(markerRadius(e.cell) + 4);
      if (e.rect) e.rect.setStyle(gridStyle(e.cell));
    }
  }

  function togglePeat() {
    if (!map) return;
    if (S.showPeat && !map.hasLayer(peatLayer)) peatLayer.addTo(map);
    if (!S.showPeat && map.hasLayer(peatLayer)) map.removeLayer(peatLayer);
  }

  // The selected cell: its 0.5 degree square, plus a larger marker with a blue ring.
  function drawHighlight() {
    if (!map) return;
    hlLayer.clearLayers();
    restyleCells();
    const entry = S.cellId && rects.get(S.cellId);
    if (!entry) return;
    L.rectangle(cellBounds(entry.cell), {
      renderer: map._pf.hl, interactive: false, color: "#00a6d6", weight: 2.5,
      fillColor: "#00a6d6", fillOpacity: 0.08,
    }).addTo(hlLayer);
    entry.marker.bringToFront();
  }

  async function loadHotspots() {
    if (!map) return;
    const token = ++S.tokens.hot;
    hotLayer.clearLayers();
    S.hotInfo = null;
    if (!S.showHot || !S.date) {
      renderMapCtl();
      return;
    }
    const start = addDays(S.date, 1);
    let end = addDays(S.date, 5);
    const hmax = S.meta.hotspots_max;
    if (!hmax || start > hmax) {
      S.hotInfo = { none: true };
      renderMapCtl();
      return;
    }
    if (end > hmax) end = hmax;
    renderMapCtl();
    try {
      const r = await api(`/hotspots?start=${start}&end=${end}`);
      if (token !== S.tokens.hot) return;
      for (const [la, lo] of r.points) {
        L.circleMarker([la, lo], {
          renderer: map._pf.hot, interactive: false, radius: 2.6, color: "#5c1a00", weight: 0.8,
          fillColor: "#ff6d00", fillOpacity: 0.95,
        }).addTo(hotLayer);
      }
      S.hotInfo = { count: r.count, truncated: r.truncated, partial: end < addDays(S.date, 5) };
    } catch (err) {
      if (token !== S.tokens.hot) return;
      S.hotInfo = { error: err.message };
    }
    renderMapCtl();
  }

  function renderMapCtl() {
    const box = clear($("mapCtl"));
    box.classList.toggle("expanded", S.ctlExpanded);
    const head = h("div", { style: "display:flex;align-items:center;gap:8px" },
      h("h4", { style: "margin:0" }, t("layer.title")),
      h("button", {
        class: "btn ctl-toggle", type: "button",
        "aria-expanded": String(S.ctlExpanded),
        onclick: () => { S.ctlExpanded = !S.ctlExpanded; renderMapCtl(); },
      }, S.ctlExpanded ? "–" : "+"));
    const body = h("div", { class: "ctl-body" });

    body.appendChild(h("div", { class: "small muted", style: "margin:4px 0 4px" }, t("base.title")));
    body.appendChild(h("div", { class: "seg" }, ["street", "satellite", "light"].map((b) => h("button", {
      type: "button", class: S.base === b ? "on" : "",
      onclick: () => { setBasemap(b); renderMapCtl(); },
    }, t(`base.${b}`)))));
    body.appendChild(h("hr"));

    const layers = [["risk", "layer.risk"], ["prob", "layer.prob"], ["dc", "layer.dc"]];
    if (simOn()) {
      layers.push(["delta", "layer.delta"]);
      body.appendChild(h("div", { class: "sim-flag" }, simFlagText()));
    }
    for (const [key, label] of layers) {
      body.appendChild(h("label", { class: "opt" },
        h("input", {
          type: "radio", name: "layer", value: key, checked: S.layer === key,
          onchange: () => {
            S.layer = key;
            if (key !== "dc") S.horizon = 0;
            drawCells();
            renderMapCtl();
            renderLegend();
            if (S.tl.open) updatePlayerFrame();
          },
        }),
        t(label)));
    }
    const hzLabel = S.horizon === 0 ? t("layer.horizonToday") : t("layer.horizonDay", { n: S.horizon, date: fmtShort(addDays(S.date, S.horizon)) });
    if (!simOn()) body.appendChild(h("div", { class: "horizon" },
      h("div", { class: "small" }, `${t("layer.horizon")}: `, h("span", { class: "val" }, hzLabel)),
      h("input", {
        type: "range", min: "0", max: "5", step: "1", value: String(S.horizon), "aria-label": t("layer.horizon"),
        oninput: (e) => {
          S.horizon = Number(e.target.value);
          if (S.horizon > 0) S.layer = "dc";
          drawCells();
          renderMapCtl();
          renderLegend();
        },
      }),
      h("div", { class: "small muted" }, t("layer.horizonNote"))));
    body.appendChild(h("hr"));
    body.appendChild(h("label", { class: "opt" },
      h("input", { type: "checkbox", checked: S.showGrid, onchange: (e) => { S.showGrid = e.target.checked; drawCells(); renderLegend(); } }),
      t("layer.grid")));
    body.appendChild(h("label", { class: "opt" },
      h("input", { type: "checkbox", checked: S.showPeat, onchange: (e) => { S.showPeat = e.target.checked; togglePeat(); renderLegend(); } }),
      t("layer.peat")));
    body.appendChild(h("label", { class: "opt" },
      h("input", { type: "checkbox", checked: S.showHot, onchange: (e) => { S.showHot = e.target.checked; loadHotspots(); renderLegend(); } }),
      t("layer.hotspots")));
    if (S.showHot) {
      let note = t("loading");
      const hi = S.hotInfo;
      if (hi && hi.none) note = t("layer.hotspotsNone", { date: fmtDate(S.meta.hotspots_max) });
      else if (hi && hi.error) note = t("error.generic", { msg: hi.error });
      else if (hi) {
        note = t("layer.hotspotsCount", { n: fmtNum(hi.count, 0) });
        if (hi.truncated) note += ` ${t("layer.hotspotsTrunc")}`;
        if (hi.partial) note += ` · ${t("layer.hotspotsNone", { date: fmtDate(S.meta.hotspots_max) })}`;
      }
      body.appendChild(h("div", { class: "small muted" }, note));
    }
    append(box, [head, body]);
  }

  function renderLegend() {
    const box = clear($("legend"));
    box.appendChild(h("h4", null, t("legend.title")));
    const row = (color, label, cls) => h("div", { class: "row" },
      h("span", { class: `swatch ${cls || ""}`, style: color ? `background:${color}` : null }), label);
    if (simOn()) box.appendChild(h("div", { class: "small sim-legend-flag" }, t("sim.legendFlag")));
    if (S.layer === "delta") {
      const labels = ["≤ −20", "−20 … −5", "± 5", "+5 … +20", "≥ +20"].map((x) => `${x} ${t("sim.points")}`);
      labels.forEach((l, i) => box.appendChild(row(DELTA_COLORS[i], l, "circle")));
    } else if (S.layer === "risk") {
      for (const lvl of ["Rendah", "Sedang", "Tinggi"]) box.appendChild(row(LEVEL_COLOR[lvl], levelLabel(lvl), "circle"));
    } else if (S.layer === "prob") {
      const thr = S.meta ? Math.round(S.meta.alert_threshold * 100) : 33;
      const labels = ["< 5%", "5–15%", `15–${thr}%`, `${thr}–60%`, "≥ 60%"];
      labels.forEach((l, i) => box.appendChild(row(P_COLORS[i], l, "circle")));
    } else {
      const labels = [`${classLabel("Low")} (< 141)`, `${classLabel("Medium")} (141–260)`, `${classLabel("High")} (261–350)`, `${classLabel("Critical")} (≥ 351)`];
      CLASSES.forEach((c, i) => box.appendChild(row(CLASS_COLOR[c], labels[i], "circle")));
      box.appendChild(row("#9aa3a0", t("legend.noData"), "circle"));
    }
    box.appendChild(row(null, t("legend.alert"), "ring"));
    box.appendChild(h("div", { class: "small muted", style: "margin-top:4px" }, t("legend.small")));
    if (S.showPeat) box.appendChild(row(null, t("layer.peat"), "dashed"));
    if (S.showHot) box.appendChild(row(null, t("layer.hotspots"), "dot"));
    if (S.sideMode === "area" && S.area.result) {
      box.appendChild(row(null, t("area.legendArea"), "area"));
      box.appendChild(row(null, t("area.legendHot", { n: S.area.result.hotspots.recent_days }), "dot"));
    }
  }

  function renderSampleNote() {
    const el = $("sampleNote");
    if (!S.risk) {
      el.classList.add("hidden");
      return;
    }
    el.className = `sample-note ${S.risk.sample}`;
    el.textContent = t(`sample.${S.risk.sample}`);
  }

  // ---------- side panel ----------
  function renderSide() {
    const box = clear($("side"));
    destroySimCharts();
    box.appendChild(h("div", { class: "seg side-tabs", role: "tablist" }, SIDE_MODES.map((m) => h("button", {
      type: "button", role: "tab", class: S.sideMode === m ? "on" : "", "aria-selected": String(S.sideMode === m),
      "data-mode": m, onclick: () => setSideMode(m),
    }, t(`side.${m}`)))));
    if (S.sideMode === "sim") {
      renderSim(box);
      return;
    }
    if (S.sideMode === "patrol") {
      renderPatrol(box);
      return;
    }
    if (S.sideMode === "area") {
      renderArea(box);
      return;
    }
    if (!S.risk) {
      box.appendChild(h("div", { class: "muted" }, S.error ? "" : t("loading")));
      return;
    }
    const c = S.risk.counts;
    box.appendChild(h("div", { class: "card" },
      h("h3", null, t("sum.title", { date: fmtDate(S.risk.date) })),
      h("div", { class: "tiles" },
        h("div", { class: "tile low" }, h("span", { class: "n" }, c.Rendah), h("span", { class: "l" }, levelLabel("Rendah"))),
        h("div", { class: "tile mid" }, h("span", { class: "n" }, c.Sedang), h("span", { class: "l" }, levelLabel("Sedang"))),
        h("div", { class: "tile high" }, h("span", { class: "n" }, c.Tinggi), h("span", { class: "l" }, levelLabel("Tinggi"))),
        h("div", { class: "tile alert" }, h("span", { class: "n" }, c.alert), h("span", { class: "l" }, t("sum.alerts")))),
      h("div", { class: "small muted", style: "margin-top:6px" }, t("sum.cells", { n: S.risk.cells.length }))));

    const rank = h("ol", { class: "rank" });
    const areas = S.regions ? S.regions.top_areas : [];
    areas.forEach((a, i) => {
      rank.appendChild(h("li", null,
        h("button", { class: "row-btn", type: "button", onclick: () => openTown(a.town), title: placeName(a) },
          h("span", { class: "idx" }, i + 1),
          h("div", null,
            h("div", { class: "name" }, a.town),
            h("div", { class: "meta" }, `${a.province} · ${t("rank.cells", { n: a.cells })}${a.alerts ? ` · ${t("rank.alerts", { n: a.alerts })}` : ""}`)),
          h("span", { class: "p", style: `color:${a.p_max >= S.meta.alert_threshold ? "#a50026" : "inherit"}` }, pct(a.p_max)))));
    });
    box.appendChild(h("div", { class: "card" },
      h("h3", null, t("rank.title")),
      h("div", { class: "card-sub" }, t("rank.hint")),
      S.regions ? rank : h("div", { class: "muted" }, t("loading"))));

    if (S.regions) {
      const tbody = h("tbody");
      for (const p of S.regions.provinces) {
        tbody.appendChild(h("tr", null,
          h("td", null, p.province),
          h("td", null, p.cells),
          h("td", null, p.tinggi),
          h("td", { style: p.alerts ? "color:#a50026;font-weight:700" : null }, p.alerts),
          h("td", null, pct(p.p_mean))));
      }
      box.appendChild(h("div", { class: "card" },
        h("h3", null, t("prov.title")),
        h("table", { class: "tbl" },
          h("thead", null, h("tr", null,
            h("th", null, t("prov.name")), h("th", null, t("prov.cells")), h("th", null, t("prov.high")),
            h("th", null, t("prov.alerts")), h("th", null, t("prov.pmean")))),
          tbody)));
    }

    const srProv = h("select", { id: "srProv", "aria-label": t("alerts.province") }, provinceOptions(S.srProvince || "", t("alerts.all")));
    srProv.addEventListener("change", (e) => { S.srProvince = e.target.value; });
    box.appendChild(h("div", { class: "card", id: "srCard" },
      h("h3", null, t("sr.cardTitle")),
      h("div", { class: "card-sub" }, t("sr.cardSub", { date: fmtDate(S.date) })),
      h("div", { class: "btn-row" }, srProv,
        h("button", { class: "btn primary", type: "button", id: "srOpen", onclick: () => openSitrep(S.srProvince || "") }, t("sr.open")))));

    box.appendChild(h("div", { class: "card" },
      h("h3", null, t("export.title")),
      h("div", { class: "btn-row" },
        h("a", { class: "btn", href: `${API}/export?date=${S.date}&format=csv`, download: `risk_${S.date}.csv` }, t("export.csv")),
        h("a", { class: "btn", href: `${API}/export?date=${S.date}&format=geojson`, download: `risk_${S.date}.geojson` }, t("export.geojson")))));
  }

  // ---------- what-if simulation (feature 1) ----------
  const SIM_SLIDERS = [
    { key: "days", min: 1, max: 14, step: 1, fmt: (v) => t("sim.daysVal", { n: v }) },
    { key: "rain", min: 0, max: 3, step: 0.1, fmt: (v) => (v === 0 ? t("sim.noRain") : t("sim.rainVal", { pct: Math.round(v * 100) })) },
    { key: "temp", min: -3, max: 5, step: 0.5, fmt: (v) => `${v > 0 ? "+" : ""}${fmtNum(v, 1)} °C` },
    { key: "rh", min: -30, max: 20, step: 1, fmt: (v) => `${v > 0 ? "+" : ""}${fmtNum(v, 0)} ${t("sim.pp")}` },
    { key: "wind", min: 0.5, max: 3, step: 0.1, fmt: (v) => `${Math.round(v * 100)}%` },
  ];
  let simTimer = null;

  function setSideMode(mode, { noHash = false, skipRun = false } = {}) {
    S.sideMode = SIDE_MODES.includes(mode) ? mode : "sum";
    if (S.sideMode === "sim" && S.tl.open) closePlayer();
    if (!noHash) writeHash(false);
    if (S.sideMode === "sim" && !skipRun) runSim();
    if (S.sideMode === "patrol" && !skipRun) runPatrol();
    if (S.sideMode !== "area" && S.area.drawing) stopDraw();
    if (S.sideMode === "area" && !skipRun) runArea();
    drawPatrol();
    drawArea();
    renderSide();
    drawCells();
    renderMapCtl();
    renderLegend();
    if (S.cellId) renderDrawer();
  }

  function destroySimCharts() {
    for (const c of S.simCharts) c.destroy();
    S.simCharts = [];
  }

  function simQuery() {
    const p = S.sim.params;
    const q = new URLSearchParams({
      date: S.date, days: String(p.days), rain: String(p.rain), temp: String(p.temp), rh: String(p.rh), wind: String(p.wind),
    });
    if (p.oniOn) q.set("oni", String(p.oni));
    return q.toString();
  }

  function scheduleSim(delay = 350) {
    clearTimeout(simTimer);
    simTimer = setTimeout(runSim, delay);
  }

  async function runSim() {
    if (!S.date || !S.meta) return;
    const q = simQuery();
    if (S.sim.key === q && (S.sim.result || S.sim.loading)) return;
    const token = ++S.tokens.sim;
    S.sim.key = q;
    S.sim.loading = true;
    S.sim.error = null;
    renderSimStatus();
    try {
      const r = await api(`/scenario?${q}`);
      if (token !== S.tokens.sim) return;
      S.sim.result = r;
      S.sim.cells = r.cells.map((c) => ({
        cell_id: c.cell_id, lat: c.lat, lon: c.lon, town: c.town, province: c.province, country: c.country,
        peat_frac: c.peat_frac, risk_level: c.scen.risk_level, risk_class: c.scen.risk_class,
        p_hotspot: c.scen.p_hotspot, alert: c.scen.alert, dc: c.scen.dc, dc_forecast: null, sim: c,
      }));
    } catch (err) {
      if (token !== S.tokens.sim) return;
      S.sim.error = err.message;
      S.sim.result = null;
      S.sim.cells = null;
      S.sim.key = null;
    }
    S.sim.loading = false;
    renderSimStatus();
    if (S.sideMode !== "sim") return;
    renderSimResults();
    drawCells();
    renderMapCtl();
    renderLegend();
    if (S.cellId) renderDrawer();
  }

  function resetSimResult() {
    ++S.tokens.sim;
    S.sim.result = null;
    S.sim.cells = null;
    S.sim.key = null;
    S.sim.loading = false;
  }

  function renderSimStatus() {
    const el = $("simStatus");
    if (el) el.textContent = S.sim.loading ? t("sim.running") : "";
    renderSimMini();
  }

  // One-line result above the sliders, fixed height so the sliders do not move while dragging.
  function renderSimMini() {
    const el = $("simMini");
    if (!el) return;
    clear(el);
    const r = S.sim.result;
    if (S.sim.error) el.appendChild(h("span", { class: "err-text" }, t("sim.error", { msg: S.sim.error })));
    else if (!r) el.appendChild(h("span", null, t("sim.running")));
    else {
      const last = r.days - 1;
      append(el, [
        h("b", null, t("sim.miniAlerts", { a: r.counts.base.alert, b: r.counts.scen.alert, d: signed(r.counts.scen.alert - r.counts.base.alert, 0) })),
        h("span", null, `${t("sim.miniP", { a: pct(r.series.base.p_mean[last]), b: pct(r.series.scen.p_mean[last]) })} · ${fmtDate(r.end_date)}${S.sim.loading ? ` · ${t("sim.running")}` : ""}`),
      ]);
    }
  }

  function simFlagText() {
    const r = S.sim.result;
    return `${t("sim.mapFlag", { date: fmtDate(r.end_date) })} · ${t("sim.miniAlerts", { a: r.counts.base.alert, b: r.counts.scen.alert, d: signed(r.counts.scen.alert - r.counts.base.alert, 0) })}`;
  }

  function applyPreset(name) {
    Object.assign(S.sim.params, SIM_PRESETS[name]);
    S.sim.preset = name;
    renderSide();
    runSim();
  }

  function renderSim(box) {
    const p = S.sim.params;
    const presetBtns = Object.keys(SIM_PRESETS).map((name) => h("button", {
      type: "button", class: S.sim.preset === name ? "on" : "", "data-preset": name, onclick: () => applyPreset(name),
    }, t(`sim.preset.${name}`)));
    const markCustom = () => {
      S.sim.preset = "custom";
      for (const b of presetBtns) b.classList.remove("on");
    };

    const controls = h("div", { class: "sim-ctl" });
    for (const def of SIM_SLIDERS) {
      const val = h("span", { class: "val" }, def.fmt(p[def.key]));
      controls.appendChild(h("label", { class: "sim-row" },
        h("div", { class: "sim-lbl" }, h("span", null, t(`sim.${def.key}`)), val),
        h("input", {
          type: "range", min: String(def.min), max: String(def.max), step: String(def.step), value: String(p[def.key]),
          "data-key": def.key, "aria-label": t(`sim.${def.key}`),
          oninput: (e) => {
            p[def.key] = Number(e.target.value);
            val.textContent = def.fmt(p[def.key]);
            markCustom();
            scheduleSim();
          },
        })));
    }
    const oniObs = S.sim.result ? fmtNum(S.sim.result.oni_base, 1) : "–";
    const oniVal = h("span", { class: "val" }, p.oniOn ? fmtNum(p.oni, 1) : t("sim.oniObserved", { v: oniObs }));
    const oniRange = h("input", {
      type: "range", min: "-2", max: "3", step: "0.1", value: String(p.oni), disabled: !p.oniOn, "aria-label": t("sim.oni"),
      oninput: (e) => {
        p.oni = Number(e.target.value);
        oniVal.textContent = fmtNum(p.oni, 1);
        markCustom();
        scheduleSim();
      },
    });
    controls.appendChild(h("div", { class: "sim-row" },
      h("div", { class: "sim-lbl" },
        h("label", { class: "opt", style: "padding:0" },
          h("input", {
            type: "checkbox", checked: p.oniOn, "data-key": "oniOn",
            onchange: (e) => {
              p.oniOn = e.target.checked;
              oniRange.disabled = !p.oniOn;
              oniVal.textContent = p.oniOn ? fmtNum(p.oni, 1) : t("sim.oniObserved", { v: oniObs });
              markCustom();
              scheduleSim(0);
            },
          }),
          t("sim.oni")),
        oniVal),
      oniRange,
      h("div", { class: "small muted" }, t("sim.oniHint"))));

    box.appendChild(h("div", { class: "card" },
      h("h3", null, t("sim.title")),
      h("div", { class: "card-sub" }, t("sim.intro", { date: fmtDate(S.date) })),
      h("div", { class: "small muted", style: "margin-bottom:4px" }, t("sim.presets")),
      h("div", { class: "seg wrap" }, presetBtns),
      h("div", { id: "simMini", class: "sim-mini", "aria-live": "polite" }),
      controls,
      h("div", { class: "btn-row", style: "align-items:center" },
        h("button", { class: "btn", type: "button", onclick: () => applyPreset("normal") }, t("sim.reset")),
        h("span", { id: "simStatus", class: "small muted" }, S.sim.loading ? t("sim.running") : ""))));
    box.appendChild(h("div", { id: "simResults", style: "display:flex;flex-direction:column;gap:16px" }));
    renderSimResults();
  }

  function signed(v, nd) {
    const s = fmtNum(Math.abs(v), nd);
    if (Math.abs(v) < 10 ** -nd / 2) return "0";
    return `${v > 0 ? "+" : "−"}${s}`;
  }

  function renderSimResults() {
    const box = $("simResults");
    if (!box) return;
    clear(box);
    destroySimCharts();
    renderSimMini();
    const s = S.sim;
    if (s.error) {
      box.appendChild(h("div", { class: "card err-text" }, t("sim.error", { msg: s.error })));
      return;
    }
    const r = s.result;
    if (!r) {
      box.appendChild(h("div", { class: "card muted" }, t("sim.running")));
      return;
    }
    const last = r.days - 1;
    const b = r.series.base;
    const sc = r.series.scen;
    const rows = [
      [t("sim.rowAlerts"), r.counts.base.alert, r.counts.scen.alert, 0],
      [t("sim.rowHigh"), r.counts.base.Tinggi, r.counts.scen.Tinggi, 0],
      [t("sim.rowP"), b.p_mean[last] * 100, sc.p_mean[last] * 100, 1],
      [t("sim.rowDc"), b.dc_mean[last], sc.dc_mean[last], 0],
    ];
    const tbody = h("tbody");
    for (const [label, x, y, nd] of rows) {
      const unit = nd === 1 ? "%" : "";
      const d = y - x;
      tbody.appendChild(h("tr", null,
        h("td", null, label),
        h("td", null, `${fmtNum(x, nd)}${unit}`),
        h("td", { style: "font-weight:700" }, `${fmtNum(y, nd)}${unit}`),
        h("td", { class: d > 0 ? "up" : d < 0 ? "down" : "" }, `${signed(d, nd)}${unit}`)));
    }
    const baseNote = r.baseline === "observed"
      ? t("sim.baseObserved", { start: fmtShort(r.dates[0]), end: fmtShort(r.end_date) })
      : t("sim.baseRecent", { date: fmtDate(r.date), n: r.days });

    const cv1 = h("canvas");
    const cv2 = h("canvas");
    box.appendChild(h("div", { class: "card" },
      h("h3", null, t("sim.resultTitle", { date: fmtDate(r.end_date), n: r.days })),
      h("div", { class: "card-sub" }, baseNote),
      h("div", { class: "sim-headline" }, t("sim.headline", { up: r.new_alerts, down: r.gone_alerts })),
      h("table", { class: "tbl sim-tbl" },
        h("thead", null, h("tr", null, h("th", null, ""), h("th", null, t("sim.colBase")), h("th", null, t("sim.colScen")), h("th", null, t("sim.colDiff")))),
        tbody),
      h("div", { class: "chart-box small-chart" }, cv1),
      h("div", { class: "chart-box small-chart" }, cv2),
      h("div", { class: "small muted" }, t("sim.mapNote"))));

    const top = r.cells.filter((c) => c.dp >= 0.05).sort((x, y) => y.dp - x.dp).slice(0, 8);
    const list = h("ol", { class: "rank" });
    top.forEach((c, i) => list.appendChild(h("li", null,
      h("button", { class: "row-btn", type: "button", onclick: () => openCell(c.cell_id, { pan: true }), title: placeName(c) },
        h("span", { class: "idx" }, i + 1),
        h("div", null, h("div", { class: "name" }, c.town), h("div", { class: "meta" },
          `${c.province} · ${pct(c.base.p_hotspot)} → ${pct(c.scen.p_hotspot)}${c.scen.alert && !c.base.alert ? ` · ${t("sim.tipNewAlert")}` : ""}`)),
        h("span", { class: "p", style: "color:#b2182b" }, `+${Math.round(c.dp * 100)}`)))));
    box.appendChild(h("div", { class: "card" },
      h("h3", null, t("sim.top")),
      top.length ? list : h("div", { class: "muted" }, t("sim.topNone"))));
    box.appendChild(h("div", { class: "card small muted" }, t("sim.caveat")));

    if (!window.Chart) return;
    const labels = r.dates.map((d) => fmtShort(d));
    const opts = (yTitle) => ({
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } } },
      scales: {
        x: { ticks: { maxTicksLimit: 5, font: { size: 10 } }, grid: { display: false } },
        y: { beginAtZero: true, title: { display: true, text: yTitle, font: { size: 10 } } },
      },
    });
    S.simCharts.push(new Chart(cv1, {
      type: "line",
      data: {
        labels,
        datasets: [
          { label: t("sim.colBase"), data: b.alerts, borderColor: "#8a948f", borderDash: [5, 4], pointRadius: 0, borderWidth: 1.6 },
          { label: t("sim.colScen"), data: sc.alerts, borderColor: "#d7191c", pointRadius: 0, borderWidth: 2.2 },
        ],
      },
      options: opts(t("sim.chartAlerts")),
    }));
    S.simCharts.push(new Chart(cv2, {
      type: "line",
      data: {
        labels,
        datasets: [
          { label: t("sim.colBase"), data: b.dc_mean, borderColor: "#8a948f", borderDash: [5, 4], pointRadius: 0, borderWidth: 1.6 },
          { label: t("sim.colScen"), data: sc.dc_mean, borderColor: "#f46d43", pointRadius: 0, borderWidth: 2.2 },
        ],
      },
      options: opts(t("sim.chartDc")),
    }));
  }

  function simDrawerSection(cellId) {
    const r = S.sim.result;
    const c = r && r.cells.find((x) => x.cell_id === cellId);
    if (!simOn() || !c) return null;
    const cv = h("canvas");
    const sec = h("section", { class: "sim-sec" },
      h("h3", null, t("drawer.simTitle", { date: fmtDate(r.end_date) })),
      h("div", { class: "small" },
        `${t("drawer.riskTitle")}: ${levelLabel(c.base.risk_level)} → ${levelLabel(c.scen.risk_level)} · `,
        `${t("layer.prob")}: ${pct(c.base.p_hotspot)} → ${pct(c.scen.p_hotspot)} · DC ${fmtNum(c.base.dc, 0)} → ${fmtNum(c.scen.dc, 0)}`),
      c.scen.alert !== c.base.alert
        ? h("div", { class: "small", style: `font-weight:700;color:${c.scen.alert ? "#a50026" : "#2166ac"}` }, c.scen.alert ? t("sim.tipNewAlert") : t("sim.tipGoneAlert"))
        : null,
      h("div", { class: "chart-box" }, cv),
      h("div", { class: "small muted" }, t("drawer.simNote")));
    sec._draw = () => {
      if (!window.Chart) return;
      S.charts.push(new Chart(cv, {
        type: "line",
        data: {
          labels: r.dates.map((d) => fmtShort(d)),
          datasets: [
            { label: `${t("chart.p")} (${t("sim.colBase")})`, data: c.series.p_base, borderColor: "#184a37", borderDash: [5, 4], pointRadius: 0, borderWidth: 1.4, yAxisID: "y1" },
            { label: `${t("chart.p")} (${t("sim.colScen")})`, data: c.series.p_scen, borderColor: "#184a37", pointRadius: 0, borderWidth: 2.2, yAxisID: "y1" },
            { label: `DC (${t("sim.colBase")})`, data: c.series.dc_base, borderColor: "#f46d43", borderDash: [5, 4], pointRadius: 0, borderWidth: 1.4, yAxisID: "y" },
            { label: `DC (${t("sim.colScen")})`, data: c.series.dc_scen, borderColor: "#f46d43", pointRadius: 0, borderWidth: 2.2, yAxisID: "y" },
          ],
        },
        options: {
          responsive: true, maintainAspectRatio: false, animation: false,
          interaction: { mode: "index", intersect: false },
          plugins: { legend: { labels: { boxWidth: 10, font: { size: 10 } } } },
          scales: {
            x: { ticks: { maxTicksLimit: 5, font: { size: 10 } }, grid: { display: false } },
            y: { beginAtZero: true, title: { display: true, text: "DC", font: { size: 10 } } },
            y1: { position: "right", min: 0, max: 1, grid: { drawOnChartArea: false }, ticks: { callback: (v) => `${Math.round(v * 100)}%` } },
          },
        },
      }));
    };
    return sec;
  }

  // ---------- patrol plan (feature 3) ----------
  let patrolTimer = null;

  function resetPatrol() {
    ++S.tokens.patrol;
    Object.assign(S.patrol, { result: null, error: null, loading: false, key: null });
    drawPatrol();
  }

  function patrolQuery() {
    const p = S.patrol.params;
    const q = new URLSearchParams({
      date: S.date, teams: String(p.teams), stops: String(p.stops), peat: String(p.peat), max_km: String(p.maxKm),
    });
    const chosen = p.bases.slice(0, p.teams).filter(Boolean);
    if (chosen.length) q.set("bases", chosen.join("|"));
    if (p.province) q.set("province", p.province);
    return q.toString();
  }

  function schedulePatrol(delay = 300) {
    clearTimeout(patrolTimer);
    patrolTimer = setTimeout(runPatrol, delay);
  }

  async function runPatrol() {
    if (!S.date || !S.meta) return;
    if (!S.patrol.bases) {
      try {
        S.patrol.bases = (await api("/patrol/bases")).bases;
        if (S.sideMode === "patrol") renderSide();
      } catch {
        S.patrol.bases = [];
      }
    }
    const q = patrolQuery();
    if (S.patrol.key === q && (S.patrol.result || S.patrol.loading)) return;
    const token = ++S.tokens.patrol;
    Object.assign(S.patrol, { key: q, loading: true, error: null });
    renderPatrolMini();
    try {
      const r = await api(`/patrol?${q}`);
      if (token !== S.tokens.patrol) return;
      S.patrol.result = r;
    } catch (err) {
      if (token !== S.tokens.patrol) return;
      Object.assign(S.patrol, { result: null, error: err.message, key: null });
    }
    S.patrol.loading = false;
    if (S.sideMode !== "patrol") return;
    renderPatrolResults();
    drawPatrol();
  }

  const teamColor = (n) => TEAM_COLORS[(n - 1) % TEAM_COLORS.length];

  // Routes on the map: a white casing under a coloured line, numbered stops and a square post marker.
  function drawPatrol() {
    if (!map || !routeLayer) return;
    routeLayer.clearLayers();
    const r = S.patrol.result;
    if (S.sideMode !== "patrol" || !r) return;
    for (const tm of r.teams) {
      const col = teamColor(tm.team);
      const line = [[tm.base.lat, tm.base.lon], ...tm.stops.map((s) => [s.lat, s.lon])];
      if (line.length > 1) {
        L.polyline(line, { renderer: map._pf.routes, interactive: false, color: "#ffffff", weight: 6, opacity: 0.9 }).addTo(routeLayer);
        L.polyline(line, { renderer: map._pf.routes, interactive: false, color: col, weight: 3, opacity: 0.95, dashArray: "8 5" }).addTo(routeLayer);
      }
      L.marker([tm.base.lat, tm.base.lon], {
        icon: L.divIcon({ className: "pf-base", html: "", iconSize: [18, 18] }),
        title: `${t("patrol.team", { n: tm.team })} · ${t("patrol.post")} ${tm.base.town}`, keyboard: false,
      }).on("add", (e) => { e.target.getElement().style.background = col; e.target.getElement().textContent = String(tm.team); }).addTo(routeLayer);
      for (const s of tm.stops) {
        L.marker([s.lat, s.lon], {
          icon: L.divIcon({ className: "pf-stop", html: "", iconSize: [20, 20] }),
          title: `${t("patrol.team", { n: tm.team })} #${s.order} · ${s.town}`, keyboard: false,
        }).on("add", (e) => {
          const el = e.target.getElement();
          el.style.borderColor = col;
          el.textContent = String(s.order);
        }).on("click", () => openCell(s.cell_id, { pan: false })).addTo(routeLayer);
      }
    }
  }

  function renderPatrolMini() {
    const el = $("patrolMini");
    if (!el) return;
    clear(el);
    const r = S.patrol.result;
    if (S.patrol.error) el.appendChild(h("span", { class: "err-text" }, t("error.generic", { msg: S.patrol.error })));
    else if (!r) el.appendChild(h("span", null, t("sim.running")));
    else {
      append(el, [
        h("b", null, t("patrol.mini", { n: r.covered_cells, a: r.covered_alerts, all: r.area_alerts })),
        h("span", null, `${t("patrol.km", { km: fmtNum(r.total_km, 0) })}${S.patrol.loading ? ` · ${t("sim.running")}` : ""}`),
      ]);
    }
  }

  function renderPatrol(box) {
    const p = S.patrol.params;
    const row = (label, val, input) => h("label", { class: "sim-row" }, h("div", { class: "sim-lbl" }, h("span", null, label), val), input);
    const slider = (key, min, max, step, fmt) => {
      const val = h("span", { class: "val" }, fmt(p[key]));
      return row(t(`patrol.${key}`), val, h("input", {
        type: "range", min: String(min), max: String(max), step: String(step), value: String(p[key]), "data-key": key,
        oninput: (e) => {
          p[key] = Number(e.target.value);
          val.textContent = fmt(p[key]);
          if (key === "teams") renderBaseSelects();
          schedulePatrol();
        },
      }));
    };
    const basesBox = h("div", { class: "base-list" });
    const renderBaseSelects = () => {
      clear(basesBox);
      const list = S.patrol.bases || [];
      const provs = [...new Set(list.map((b) => b.province))];
      for (let i = 0; i < p.teams; i += 1) {
        const sel = h("select", {
          "data-team": i + 1, "aria-label": t("patrol.team", { n: i + 1 }),
          onchange: (e) => { p.bases[i] = e.target.value; schedulePatrol(0); },
        }, h("option", { value: "" }, t("patrol.auto")), provs.map((pv) => h("optgroup", { label: pv },
          list.filter((b) => b.province === pv).map((b) => h("option", { value: b.town, selected: p.bases[i] === b.town }, b.town)))));
        basesBox.appendChild(h("div", { class: "base-row" },
          h("span", { class: "team-dot", style: `background:${teamColor(i + 1)}` }, i + 1), sel));
      }
    };
    renderBaseSelects();
    const provSel = h("select", { onchange: (e) => { p.province = e.target.value; schedulePatrol(0); } },
      provinceOptions(p.province, t("alerts.all")).filter((o) => !o.value || !["Sarawak", "Sabah", "Brunei"].includes(o.value)));

    box.appendChild(h("div", { class: "card" },
      h("h3", null, t("patrol.title")),
      h("div", { class: "card-sub" }, t("patrol.intro", { date: fmtDate(S.date) })),
      h("div", { id: "patrolMini", class: "sim-mini patrol-mini", "aria-live": "polite" }),
      h("div", { class: "sim-ctl" },
        slider("teams", 1, 10, 1, (v) => t("patrol.teamsVal", { n: v })),
        slider("stops", 1, 15, 1, (v) => t("patrol.stopsVal", { n: v })),
        slider("maxKm", 50, 500, 25, (v) => `${v} km`),
        h("label", { class: "opt" }, h("input", {
          type: "checkbox", checked: p.peat, "data-key": "peat",
          onchange: (e) => { p.peat = e.target.checked; schedulePatrol(0); },
        }), t("patrol.peat")),
        h("label", { class: "field" }, t("alerts.province"), provSel),
        h("div", { class: "small muted" }, t("patrol.posts")),
        basesBox)));
    box.appendChild(h("div", { id: "patrolResults", style: "display:flex;flex-direction:column;gap:16px" }));
    renderPatrolResults();
  }

  const REASONS = { capacity: "patrol.rCapacity", range: "patrol.rRange", island: "patrol.rIsland" };

  function gmapsRoute(tm) {
    if (!tm.stops.length) return null;
    const ll = (o) => `${o.lat.toFixed(4)},${o.lon.toFixed(4)}`;
    const stops = tm.stops.slice(0, 10);
    const q = new URLSearchParams({ api: "1", origin: ll(tm.base), destination: ll(stops[stops.length - 1]) });
    if (stops.length > 1) q.set("waypoints", stops.slice(0, -1).map(ll).join("|"));
    return `https://www.google.com/maps/dir/?${q.toString()}`;
  }

  function renderPatrolResults() {
    const box = $("patrolResults");
    if (!box) return;
    clear(box);
    renderPatrolMini();
    const r = S.patrol.result;
    if (S.patrol.error) {
      box.appendChild(h("div", { class: "card err-text" }, t("error.generic", { msg: S.patrol.error })));
      return;
    }
    if (!r) {
      box.appendChild(h("div", { class: "card muted" }, t("sim.running")));
      return;
    }
    const share = r.expected_hot_cells_all ? r.expected_hot_cells / r.expected_hot_cells_all : 0;
    box.appendChild(h("div", { class: "card" },
      h("h3", null, t("patrol.sumTitle")),
      h("div", { class: "kv" }, h("span", null, t("patrol.cells")), h("b", null, `${r.covered_cells} / ${r.candidates}`)),
      h("div", { class: "kv" }, h("span", null, t("patrol.alertsCovered")), h("b", null, `${r.covered_alerts} / ${r.area_alerts}`)),
      h("div", { class: "kv" }, h("span", null, t("patrol.expected")),
        h("b", null, `${fmtNum(r.expected_hot_cells, 1)} / ${fmtNum(r.expected_hot_cells_all, 1)} (${pct(share)})`)),
      h("div", { class: "kv" }, h("span", null, t("patrol.totalKm")), h("b", null, `${fmtNum(r.total_km, 0)} km`)),
      h("div", { class: "btn-row", style: "margin-top:10px" },
        h("button", { class: "btn", type: "button", id: "patrolCsv", onclick: () => downloadPatrolCsv(r) }, t("patrol.csv")),
        h("button", { class: "btn", type: "button", id: "patrolPrint", onclick: () => printPatrol(r) }, t("patrol.print")))));

    if (!r.teams.some((tm) => tm.stops.length)) box.appendChild(h("div", { class: "card muted" }, t("patrol.none")));
    for (const tm of r.teams) {
      const col = teamColor(tm.team);
      const list = h("ol", { class: "rank stops" });
      for (const s of tm.stops) {
        list.appendChild(h("li", null,
          h("button", { class: "row-btn", type: "button", onclick: () => openCell(s.cell_id, { pan: true }), title: placeName(s) },
            h("span", { class: "idx stop-no", style: `border-color:${col}` }, s.order),
            h("div", null,
              h("div", { class: "name" }, s.town, s.alert ? h("span", { class: "pill active", style: "margin-left:6px" }, t("patrol.alert")) : null),
              h("div", { class: "meta" }, `${s.province} · ${t("drawer.peat", { pct: fmtNum(s.peat_frac, 0) })} · +${fmtNum(s.leg_km, 0)} km`)),
            h("span", { class: "p", style: `color:${s.p_hotspot >= S.meta.alert_threshold ? "#a50026" : "inherit"}` }, pct(s.p_hotspot)))));
      }
      const url = gmapsRoute(tm);
      box.appendChild(h("div", { class: "card team-card", style: `border-left:5px solid ${col}` },
        h("div", { class: "team-head" },
          h("h3", { style: "margin:0" }, t("patrol.team", { n: tm.team })),
          h("span", { class: "muted small" }, `${t("patrol.post")} ${tm.base.town}${tm.base.auto ? ` (${t("patrol.autoShort")})` : ""} · ${fmtNum(tm.total_km, 0)} km`)),
        tm.stops.length ? list : h("div", { class: "muted small" }, t("patrol.teamEmpty")),
        url ? h("a", { class: "btn sm gmaps", href: url, target: "_blank", rel: "noopener noreferrer", style: "margin-top:6px" },
          t("patrol.gmaps")) : null));
    }

    if (r.unassigned.length) {
      const ul = h("ul", { class: "plain small" });
      for (const u of r.unassigned) {
        ul.appendChild(h("li", null, h("a", { href: "#", onclick: (e) => { e.preventDefault(); openCell(u.cell_id, { pan: true }); } }, placeName(u)),
          ` · ${pct(u.p_hotspot)} · ${t(REASONS[u.reason] || "patrol.rCapacity")}`));
      }
      box.appendChild(h("div", { class: "card" }, h("h3", null, t("patrol.unassigned")), ul));
    }
    box.appendChild(h("div", { class: "card small muted" }, t("patrol.caveat", { p: Math.round(r.min_p * 100) })));
  }

  function csvCell(v) {
    const s = String(v ?? "");
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function downloadPatrolCsv(r) {
    const head = ["date", "team", "post", "order", "cell_id", "town", "province", "lat", "lon", "p_hotspot", "peat_frac", "alert", "leg_km", "google_maps"];
    const lines = [head.join(",")];
    for (const tm of r.teams) {
      for (const s of tm.stops) {
        lines.push([r.date, tm.team, tm.base.town, s.order, s.cell_id, s.town, s.province, s.lat, s.lon, s.p_hotspot, s.peat_frac,
          s.alert ? 1 : 0, s.leg_km, gmapsUrl(s.lat, s.lon)].map(csvCell).join(","));
      }
    }
    const blob = new Blob([`\ufeff${lines.join("\n")}\n`], { type: "text/csv;charset=utf-8" });
    const a = h("a", { href: URL.createObjectURL(blob), download: `rencana_patroli_${r.date}.csv` });
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // Printable page in a new window, built from DOM nodes (no HTML strings with server data).
  function printDoc(title, nodes) {
    const w = window.open("", "_blank");
    if (!w) {
      toast(t("print.blocked"));
      return null;
    }
    const doc = w.document;
    doc.title = title;
    const style = doc.createElement("style");
    style.textContent = `body{font-family:"Segoe UI",Arial,sans-serif;font-size:12px;color:#1d2320;margin:24px}
      h1{font-size:18px;margin:0 0 4px}h2{font-size:14px;margin:16px 0 6px}table{width:100%;border-collapse:collapse}
      th,td{border:1px solid #ccc;padding:4px 6px;text-align:left}th{background:#f1f3f2}.muted{color:#5d6762}
      .sw{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px}@media print{button{display:none}}`;
    doc.head.appendChild(style);
    for (const n of nodes) doc.body.appendChild(doc.importNode(n, true));
    return w;
  }

  function printPatrol(r) {
    const nodes = [
      h("button", { type: "button" }, t("patrol.print")),
      h("h1", null, `${t("app.short")}: ${t("patrol.title")}`),
      h("div", { class: "muted" }, `${fmtDate(r.date)} · ${t("patrol.mini", { n: r.covered_cells, a: r.covered_alerts, all: r.area_alerts })} · ${t("patrol.km", { km: fmtNum(r.total_km, 0) })}`),
    ];
    for (const tm of r.teams) {
      nodes.push(h("h2", null, h("span", { class: "sw", style: `background:${teamColor(tm.team)}` }),
        `${t("patrol.team", { n: tm.team })} · ${t("patrol.post")} ${tm.base.town} · ${fmtNum(tm.total_km, 0)} km`));
      nodes.push(h("table", null,
        h("thead", null, h("tr", null, ["#", t("patrol.colPlace"), t("patrol.colCoord"), t("layer.prob"), t("feat.peat_frac"), t("patrol.colLeg"), t("patrol.colCheck")].map((x) => h("th", null, x)))),
        h("tbody", null, tm.stops.map((s) => h("tr", null,
          h("td", null, s.order), h("td", null, `${placeName(s)}${s.alert ? ` (${t("patrol.alert")})` : ""}`),
          h("td", null, `${s.lat.toFixed(2)}, ${s.lon.toFixed(2)}`), h("td", null, pct(s.p_hotspot)),
          h("td", null, fmtNum(s.peat_frac, 0)), h("td", null, fmtNum(s.leg_km, 0)), h("td", null, "☐"))))));
    }
    nodes.push(h("p", { class: "muted" }, t("patrol.caveat", { p: Math.round(r.min_p * 100) })));
    const w = printDoc(`${t("patrol.title")} ${r.date}`, nodes);
    if (w) w.document.querySelector("button").addEventListener("click", () => w.print());
  }

  // ---------- own area of interest (feature 5) ----------
  // Areas are kept in this browser only (localStorage). The API gets the polygon in a POST body
  // and returns risk, alerts and hotspots for the exact area (cells weighted by shared area).
  const AREA_WINDOWS = [30, 60, 90];
  const AREA_COLOR = "#1f78b4";
  const AREA_MAX_FILE = 5 * 1024 * 1024;
  // Example area: a box over the Pulang Pisau-Kapuas peat zone (not an official boundary).
  const AREA_EXAMPLE = {
    type: "Polygon",
    coordinates: [[[113.6, -3.05], [114.45, -3.05], [114.45, -2.1], [113.6, -2.1], [113.6, -3.05]]],
  };
  let areaLayer = null;
  let drawLayer = null;

  const apiPost = (path, body) => apiSend("POST", path, body);

  async function apiSend(method, path, body) {
    const resp = await fetch(API + path, body === undefined ? { method } : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    let out = null;
    try {
      out = await resp.json();
    } catch {
      out = null;
    }
    if (!resp.ok) {
      const raw = out && (out.detail || out.error);
      const code = raw && typeof raw === "object" && !Array.isArray(raw) ? raw.code : null;
      const msg = code ? t(`area.err.${code}`) : typeof raw === "string" ? raw : raw ? JSON.stringify(raw) : `HTTP ${resp.status}`;
      const err = new Error(msg);
      err.status = resp.status;
      err.code = code;
      throw err;
    }
    return out;
  }

  const activeArea = () => S.area.list.find((a) => a.id === S.area.activeId) || null;

  function saveAreas() {
    try {
      localStorage.setItem(LS.areas, JSON.stringify(S.area.list));
      return true;
    } catch {
      toast(t("area.storageFull"));
      return false;
    }
  }

  function resetArea() {
    ++S.tokens.area;
    Object.assign(S.area, { result: null, error: null, loading: false, key: null });
    drawArea();
  }

  async function runArea() {
    const a = activeArea();
    if (!S.date || !S.meta || !a) {
      renderAreaResults();
      drawArea();
      return;
    }
    const key = `${a.id}|${S.date}|${S.area.days}`;
    if (S.area.key === key && (S.area.result || S.area.loading)) return;
    const token = ++S.tokens.area;
    Object.assign(S.area, { key, loading: true, error: null, result: null });
    renderAreaResults();
    drawArea();
    try {
      const r = await apiPost("/area", { geometry: a.geometry, date: S.date, days: S.area.days });
      if (token !== S.tokens.area) return;
      S.area.result = r;
      if (a.km2 !== r.area_km2) {
        a.km2 = r.area_km2;
        saveAreas();
      }
    } catch (err) {
      if (token !== S.tokens.area) return;
      Object.assign(S.area, { result: null, error: err.message, key: null });
    }
    S.area.loading = false;
    if (S.sideMode !== "area") return;
    renderAreaList();
    renderAreaResults();
    drawArea();
    renderLegend();
  }

  function selectArea(id, { fit = true } = {}) {
    S.area.activeId = id;
    S.area.key = null;
    writeHash(false);
    renderAreaList();
    runArea();
    if (fit) fitArea();
  }

  function areaBounds(geometry) {
    let s = 90, w = 180, n = -90, e = -180;
    const walk = (c) => {
      if (typeof c[0] === "number") {
        w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1]);
      } else c.forEach(walk);
    };
    const g = geometry.type === "Feature" ? geometry.geometry : geometry;
    if (g && g.coordinates) walk(g.coordinates);
    else if (geometry.type === "FeatureCollection") (geometry.features || []).forEach((f) => f.geometry && walk(f.geometry.coordinates));
    return n >= s ? [[s, w], [n, e]] : null;
  }

  function fitArea() {
    const a = activeArea();
    if (!map || !a) return;
    const b = areaBounds(a.geometry);
    if (b) map.fitBounds(b, { padding: [40, 40], maxZoom: 11 });
  }

  // Map: the polygon, the 0.5 degree cells it touches (thin dashed) and hotspots inside it.
  function drawArea() {
    if (!map || !areaLayer) return;
    areaLayer.clearLayers();
    if (S.sideMode !== "area") return;
    const a = activeArea();
    if (!a) return;
    const r = S.area.result;
    if (r) {
      for (const c of r.cells) {
        L.rectangle(cellBounds(c), {
          renderer: map._pf.area, interactive: false, color: "#5d6762", weight: 1, dashArray: "3 4", fill: false, opacity: 0.8,
        }).addTo(areaLayer);
      }
    }
    L.geoJSON(r ? r.geometry : a.geometry, {
      renderer: map._pf.area, interactive: false,
      style: { color: "#ffffff", weight: 6, opacity: 0.85, fill: false },
    }).addTo(areaLayer);
    L.geoJSON(r ? r.geometry : a.geometry, {
      renderer: map._pf.area, interactive: false,
      style: { color: AREA_COLOR, weight: 3, opacity: 1, fillColor: AREA_COLOR, fillOpacity: 0.1 },
    }).addTo(areaLayer);
    if (r) {
      for (const [la, lo] of r.hotspots.recent) {
        L.circleMarker([la, lo], {
          renderer: map._pf.hot, interactive: false, radius: 3, color: "#5c1a00", weight: 0.8, fillColor: "#ff6d00", fillOpacity: 0.95,
          className: "pf-area-hot",
        }).addTo(areaLayer);
      }
    }
  }

  // ----- drawing a polygon on the map -----
  function startDraw() {
    if (!map) return;
    if (S.tl.open) closePlayer();
    if (S.cellId) closeDrawer(false);
    S.area.drawing = { pts: [] };
    S.area.drawName = "";
    map.doubleClickZoom.disable();
    map.getContainer().classList.add("drawing");
    renderSide();
    drawSketch();
  }

  function stopDraw() {
    S.area.drawing = null;
    if (map) {
      map.doubleClickZoom.enable();
      map.getContainer().classList.remove("drawing");
    }
    if (drawLayer) drawLayer.clearLayers();
  }

  function cancelDraw() {
    stopDraw();
    if (S.sideMode === "area") renderSide();
  }

  function undoPoint() {
    const d = S.area.drawing;
    if (!d || !d.pts.length) return;
    d.pts.pop();
    drawSketch();
    renderDrawCtl();
  }

  function addPoint(latlng) {
    const d = S.area.drawing;
    if (!d) return;
    const last = d.pts[d.pts.length - 1];
    if (last && last[0] === latlng.lat && last[1] === latlng.lng) return;
    d.pts.push([latlng.lat, latlng.lng]);
    drawSketch();
    renderDrawCtl();
  }

  // Segments a-b and c-d cross (proper intersection, shared end points do not count).
  function segCross(a, b, c, d) {
    const o = (p, q, r) => Math.sign((q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]));
    return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
  }

  function sketchCrosses(pts) {
    const n = pts.length;
    if (n < 4) return false;
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 2; j < n; j += 1) {
        if (i === 0 && j === n - 1) continue;
        if (segCross(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
      }
    }
    return false;
  }

  function drawSketch() {
    if (!drawLayer) return;
    drawLayer.clearLayers();
    const d = S.area.drawing;
    if (!d || !d.pts.length) return;
    const pts = d.pts;
    if (pts.length >= 3) {
      L.polygon(pts, { renderer: map._pf.area, interactive: false, color: AREA_COLOR, weight: 2, dashArray: "6 4", fillOpacity: 0.12 }).addTo(drawLayer);
    } else {
      L.polyline(pts, { renderer: map._pf.area, interactive: false, color: AREA_COLOR, weight: 2, dashArray: "6 4" }).addTo(drawLayer);
    }
    pts.forEach((p, i) => {
      const first = i === 0 && pts.length >= 3;
      L.circleMarker(p, {
        renderer: map._pf.area, interactive: first, className: first ? "pf-draw-first" : "pf-draw-v",
        radius: first ? 7 : 4, color: AREA_COLOR, weight: 2, fillColor: "#ffffff", fillOpacity: 1,
      }).on("click", (e) => {
        L.DomEvent.stop(e);
        if (first) finishDraw();
      }).addTo(drawLayer);
    });
  }

  function finishDraw() {
    const d = S.area.drawing;
    if (!d || d.pts.length < 3) return;
    if (sketchCrosses(d.pts)) {
      toast(t("area.err.self_intersect"));
      return;
    }
    const ring = d.pts.map(([la, lo]) => [Number(lo.toFixed(6)), Number(la.toFixed(6))]);
    ring.push(ring[0]);
    const name = (S.area.drawName || "").trim() || t("area.defaultName", { n: S.area.list.length + 1 });
    stopDraw();
    addArea(name.slice(0, 80), { type: "Polygon", coordinates: [ring] }, "draw");
  }

  function addArea(name, geometry, source) {
    const id = `a${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
    S.area.list.push({ id, name, geometry, source, created: new Date().toISOString(), km2: null });
    if (!saveAreas()) {
      S.area.list.pop();
      renderSide();
      return;
    }
    renderSide();
    selectArea(id);
  }

  function deleteArea(id) {
    S.area.list = S.area.list.filter((a) => a.id !== id);
    saveAreas();
    if (S.area.activeId === id) {
      S.area.activeId = null;
      resetArea();
      writeHash(false);
    }
    renderSide();
  }

  function renameArea(id, name) {
    const a = S.area.list.find((x) => x.id === id);
    const v = (name || "").trim().slice(0, 80);
    if (!a || !v || v === a.name) return;
    a.name = v;
    saveAreas();
    renderAreaList();
    renderAreaResults();
  }

  async function importAreaFile(file) {
    S.area.importError = null;
    if (!file) return;
    if (file.size > AREA_MAX_FILE) {
      S.area.importError = t("area.err.file_large", { mb: AREA_MAX_FILE / 1048576 });
      renderAreaList();
      return;
    }
    let obj;
    try {
      obj = JSON.parse(await file.text());
    } catch {
      S.area.importError = t("area.err.json");
      renderAreaList();
      return;
    }
    // Validate on the server first, then store the cleaned geometry it returns.
    try {
      const r = await apiPost("/area", { geometry: obj, date: S.date, days: 7 });
      const name = r.name || file.name.replace(/\.(geo)?json$/i, "") || t("area.defaultName", { n: S.area.list.length + 1 });
      addArea(name.slice(0, 80), r.geometry, "file");
    } catch (err) {
      S.area.importError = err.message;
      renderAreaList();
    }
  }

  function downloadAreaGeojson(a) {
    const fc = { type: "FeatureCollection", features: [{ type: "Feature", properties: { name: a.name }, geometry: a.geometry }] };
    const blob = new Blob([JSON.stringify(fc)], { type: "application/geo+json" });
    const safe = a.name.replace(/[^\w-]+/g, "_").slice(0, 40) || "area";
    const link = h("a", { href: URL.createObjectURL(blob), download: `${safe}.geojson` });
    document.body.appendChild(link);
    link.click();
    setTimeout(() => { URL.revokeObjectURL(link.href); link.remove(); }, 1000);
  }

  function renderDrawCtl() {
    const box = $("areaDraw");
    if (!box) return;
    clear(box);
    const d = S.area.drawing;
    const n = d ? d.pts.length : 0;
    const crosses = n >= 4 && sketchCrosses(d.pts);
    append(box, [
      h("div", { class: "small", style: "font-weight:600" }, t("area.drawHelp")),
      h("div", { class: "small muted", id: "areaDrawCount" }, crosses ? t("area.err.self_intersect") : t("area.points", { n })),
      h("label", { class: "field" }, t("area.name"), h("input", {
        type: "text", id: "areaDrawName", maxlength: "80", value: S.area.drawName || "", placeholder: t("area.defaultName", { n: S.area.list.length + 1 }),
        oninput: (e) => { S.area.drawName = e.target.value; },
        onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); finishDraw(); } },
      })),
      h("div", { class: "btn-row" },
        h("button", { class: "btn primary", type: "button", id: "areaFinish", disabled: n < 3 || crosses, onclick: finishDraw }, t("area.finish")),
        h("button", { class: "btn", type: "button", id: "areaUndo", disabled: !n, onclick: undoPoint }, t("area.undo")),
        h("button", { class: "btn", type: "button", id: "areaCancel", onclick: cancelDraw }, t("area.cancel"))),
    ]);
  }

  function renderArea(box) {
    box.appendChild(h("div", { class: "card" },
      h("h3", null, t("area.title")),
      h("div", { class: "card-sub" }, t("area.intro")),
      S.area.drawing ? h("div", { id: "areaDraw", class: "area-draw" }) : h("div", { class: "btn-row" },
        h("button", { class: "btn primary", type: "button", id: "areaDrawBtn", onclick: startDraw }, t("area.draw")),
        h("label", { class: "btn", id: "areaUploadBtn" }, t("area.upload"),
          h("input", {
            type: "file", accept: ".geojson,.json,application/geo+json,application/json", id: "areaFile", style: "display:none",
            onchange: (e) => { importAreaFile(e.target.files[0]); e.target.value = ""; },
          })),
        h("button", { class: "btn", type: "button", id: "areaExample", onclick: () => addArea(t("area.exampleName"), AREA_EXAMPLE, "example") }, t("area.example"))),
      h("div", { id: "areaList" })));
    box.appendChild(h("div", { id: "areaResults", style: "display:flex;flex-direction:column;gap:16px" }));
    renderDrawCtl();
    renderAreaList();
    renderAreaResults();
  }

  function renderAreaList() {
    const box = $("areaList");
    if (!box) return;
    clear(box);
    if (S.area.importError) box.appendChild(h("div", { class: "err-text small", id: "areaImportErr", style: "margin-top:8px" }, S.area.importError));
    if (!S.area.list.length) {
      box.appendChild(h("div", { class: "small muted", style: "margin-top:8px" }, t("area.empty")));
      return;
    }
    const ul = h("ul", { class: "area-list" });
    for (const a of S.area.list) {
      const on = a.id === S.area.activeId;
      let armed = false;
      const del = h("button", {
        class: "btn mini", type: "button", "data-act": "del", title: t("area.delete"),
        onclick: (e) => {
          e.stopPropagation();
          if (armed) {
            deleteArea(a.id);
            return;
          }
          armed = true;
          del.textContent = t("area.confirmDelete");
          del.classList.add("danger");
          setTimeout(() => { armed = false; if (del.isConnected) { del.textContent = t("area.delete"); del.classList.remove("danger"); } }, 3000);
        },
      }, t("area.delete"));
      ul.appendChild(h("li", { class: on ? "on" : "", "data-id": a.id },
        h("button", { class: "area-sel", type: "button", onclick: () => selectArea(a.id) },
          h("div", { class: "nm" }, h("b", null, a.name),
            h("span", { class: "muted small" }, a.km2 ? `${fmtNum(a.km2, a.km2 < 100 ? 1 : 0)} km²` : ""))),
        h("div", { class: "acts" },
          h("button", { class: "btn mini", type: "button", "data-act": "geojson", title: t("area.download"),
            onclick: () => downloadAreaGeojson(a) }, "GeoJSON"),
          del)));
    }
    box.appendChild(ul);
  }

  function destroyAreaChart() {
    if (S.area.chart) S.area.chart.destroy();
    S.area.chart = null;
  }

  function renderAreaResults() {
    const box = $("areaResults");
    if (!box) return;
    destroyAreaChart();
    clear(box);
    const a = activeArea();
    if (!a) return;
    const r = S.area.result;
    if (S.area.error) {
      box.appendChild(h("div", { class: "card err-text", id: "areaError" }, t("error.generic", { msg: S.area.error })));
      return;
    }
    if (!r) {
      box.appendChild(h("div", { class: "card muted" }, t("sim.running")));
      return;
    }
    const now = r.now;
    const nameInput = h("input", {
      type: "text", class: "area-name", id: "areaName", value: a.name, maxlength: "80", "aria-label": t("area.name"),
      onchange: (e) => renameArea(a.id, e.target.value),
      onkeydown: (e) => { if (e.key === "Enter") e.target.blur(); },
    });
    const thr = r.alert_threshold;
    const head = h("div", { class: "card", id: "areaSummary" },
      nameInput,
      h("div", { class: "small muted" }, t("area.sub", { date: fmtDate(r.date), km2: fmtNum(r.area_km2, r.area_km2 < 100 ? 1 : 0), n: r.n_cells })),
      now ? h("div", { class: `action area-status ${now.worst_action}`, style: "margin-top:10px" },
        h("h3", null, t("area.status"), " ", h("span", { class: `lvl ${now.worst_action}` }, classLabel(now.worst_action))),
        h("div", { class: "txt" }, t(`action.${now.worst_action}`))) : null,
      now ? h("div", { class: "area-kpis" },
        h("div", null, h("span", null, t("area.pMean")), h("b", { style: now.p_mean >= thr ? "color:#a50026" : null }, pct(now.p_mean))),
        h("div", null, h("span", null, t("area.pMax")), h("b", { style: now.p_max >= thr ? "color:#a50026" : null }, pct(now.p_max))),
        h("div", null, h("span", null, t("area.alertShare")), h("b", null, !now.alert_cells ? "0%" : now.alert_share >= 0.9995 ? "100%" : pct(now.alert_share))),
        h("div", null, h("span", null, t("area.hot", { n: r.hotspots.window_days })), h("b", null, fmtNum(r.hotspots.window_total, 0)))) : h("div", { class: "muted" }, t("area.noData")),
      r.coverage < 0.995 ? h("div", { class: "small", style: "color:#8a5a00;margin-top:6px" }, t("area.partial", { pct: pct(1 - r.coverage) })) : null,
      r.hotspots.next5 !== null ? h("div", { class: "small", style: "margin-top:6px", id: "areaNext5" },
        t("area.next5", { n: fmtNum(r.hotspots.next5, 0) })) : null,
      h("div", { class: "btn-row", style: "margin-top:10px" },
        h("button", { class: "btn", type: "button", id: "areaFit", onclick: fitArea }, t("area.fit")),
        h("button", { class: "btn", type: "button", id: "areaGeojson", onclick: () => downloadAreaGeojson(a) }, t("area.download"))));
    box.appendChild(head);

    // Trend: area-weighted probability, the highest cell and hotspots inside the polygon per day.
    const cv = h("canvas");
    const winSel = h("select", { id: "areaDays", onchange: (e) => { S.area.days = Number(e.target.value); runArea(); } },
      AREA_WINDOWS.map((n) => h("option", { value: n, selected: n === S.area.days }, t("tl.days", { n }))));
    box.appendChild(h("div", { class: "card" },
      h("div", { class: "team-head" }, h("h3", { style: "margin:0" }, t("area.trend")), winSel),
      h("div", { class: "card-sub" }, t("area.trendSub")),
      h("div", { class: "chart-box" }, cv)));

    if (now && now.dc_forecast) {
      const row = h("div", { class: "area-fc" });
      now.dc_forecast.forEach((v, i) => {
        const cls = dcClass(v);
        row.appendChild(h("div", { style: `background:${CLASS_COLOR[cls]};color:${inkOn(CLASS_COLOR[cls])}` },
          h("span", null, fmtShort(addDays(r.date, i + 1))), h("b", null, fmtNum(v, 0))));
      });
      box.appendChild(h("div", { class: "card" }, h("h3", null, t("area.fcTitle")),
        h("div", { class: "card-sub" }, t("area.fcSub", { now: fmtNum(now.dc_mean, 0) })), row));
    }

    const tbody = h("tbody");
    for (const c of r.cells) {
      tbody.appendChild(h("tr", { class: "clickable" },
        h("td", null, h("button", { class: "tbl-link", type: "button", onclick: () => openCell(c.cell_id, { pan: true }) },
          h("div", null, c.town), h("div", { class: "muted small" }, c.province))),
        h("td", null, pct(c.share)),
        h("td", { style: c.p_hotspot !== null && c.p_hotspot >= thr ? "color:#a50026;font-weight:700" : null }, pct(c.p_hotspot)),
        h("td", null, c.risk_level ? levelLabel(c.risk_level) : "–", c.alert ? h("span", { class: "pill active", style: "margin-left:4px" }, t("patrol.alert")) : null)));
    }
    box.appendChild(h("div", { class: "card" },
      h("h3", null, t("area.cellsTitle")),
      h("div", { class: "card-sub" }, t("area.cellsSub")),
      h("table", { class: "tbl", id: "areaCells" },
        h("thead", null, h("tr", null, [t("area.colPlace"), t("area.colShare"), t("layer.prob"), t("drawer.riskTitle")].map((x) => h("th", null, x)))),
        tbody)));

    const al = h("ul", { class: "plain small", id: "areaAlerts" });
    for (const e of r.alerts) {
      al.appendChild(h("li", null, h("a", { href: "#", onclick: (ev) => { ev.preventDefault(); openCell(e.cell_id, { pan: true }); } }, placeName(e)),
        ` · ${fmtShort(e.first_date)}–${fmtShort(e.last_date)} · ${pct(e.p_peak)} · ${t(`outcome.${e.outcome}`, { n: fmtNum(e.outcome_hotspots, 0) })}`));
    }
    box.appendChild(h("div", { class: "card" }, h("h3", null, t("area.alertsTitle")),
      r.alerts.length ? al : h("div", { class: "muted small" }, t("area.noAlerts"))));
    box.appendChild(h("div", { class: "card small muted" }, t("area.caveat")));

    if (!window.Chart) return;
    const s = r.series;
    S.area.chart = new Chart(cv, {
      data: {
        labels: s.dates.map(fmtShort),
        datasets: [
          { type: "line", label: t("area.pMean"), data: s.p_mean, borderColor: AREA_COLOR, backgroundColor: AREA_COLOR, pointRadius: 0, borderWidth: 2, yAxisID: "y", spanGaps: true },
          { type: "line", label: t("area.pMax"), data: s.p_max, borderColor: "#a50026", borderDash: [4, 3], pointRadius: 0, borderWidth: 1.5, yAxisID: "y", spanGaps: true },
          { type: "bar", label: t("area.hotDay"), data: s.hotspots, backgroundColor: "rgba(255,109,0,0.55)", yAxisID: "y2" },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { labels: { boxWidth: 10, font: { size: 10 } } },
          tooltip: { callbacks: { label: (it) => (it.dataset.yAxisID === "y" ? `${it.dataset.label}: ${pct(it.raw)}` : `${it.dataset.label}: ${it.raw}`) } },
        },
        scales: {
          x: { ticks: { maxTicksLimit: 6, font: { size: 10 } }, grid: { display: false } },
          y: { min: 0, max: 1, ticks: { callback: (v) => `${Math.round(v * 100)}%`, font: { size: 10 } } },
          y2: { position: "right", beginAtZero: true, grid: { display: false }, ticks: { precision: 0, font: { size: 10 } } },
        },
      },
    });
  }

  // ---------- time-lapse player (feature 2) ----------
  const TL_WINDOWS = [30, 60, 90, 120];
  const TL_SPEEDS = [1, 2, 4];
  const TL_FRAME_MS = 700;
  const DISPLAY = { Low: "Rendah", Medium: "Sedang", High: "Tinggi", Critical: "Tinggi" };

  function tlFrame() {
    const tl = S.tl;
    return tl.frames ? tl.frames[tl.idx] : null;
  }

  function tlFrameLabel() {
    const f = tlFrame();
    if (!f) return "";
    return f.fc ? `${fmtDate(f.date)} · ${t("tl.fc", { n: f.fc })}` : `${fmtDate(f.date)} · ${t("tl.obs")}`;
  }

  function openPlayer() {
    if (S.sideMode === "sim") setSideMode("sum");
    S.tl.open = true;
    if (map) map.getContainer().classList.add("tl-on");
    if (map && map.hasLayer(hotLayer)) map.removeLayer(hotLayer);
    $("player").classList.add("open");
    S.tl.fitted = false;
    loadTimeline();
  }

  function closePlayer() {
    stopPlay();
    ++S.tokens.tl;
    Object.assign(S.tl, { open: false, cells: null, loading: false, error: null });
    if (S.tl.chart) {
      S.tl.chart.destroy();
      S.tl.chart = null;
    }
    if (map) {
      map.getContainer().classList.remove("tl-on");
      tlHotLayer.clearLayers();
      if (!map.hasLayer(hotLayer)) hotLayer.addTo(map);
    }
    $("player").classList.remove("open");
    renderPlayer();
    drawCells();
    renderMapCtl();
    renderLegend();
  }

  async function loadTimeline() {
    if (!S.date || !S.risk) {
      renderPlayer();
      return;
    }
    stopPlay();
    const token = ++S.tokens.tl;
    S.tl.loading = true;
    S.tl.error = null;
    renderPlayer();
    try {
      const data = await api(`/timeline?end=${S.date}&days=${S.tl.len}`);
      if (token !== S.tokens.tl) return;
      S.tl.data = data;
      S.tl.info = new Map(S.risk.cells.map((c) => [c.cell_id, c]));
      const frames = data.dates.map((d, k) => ({ date: d, k, fc: 0 }));
      // After the last observed day, continue with the M3 DC forecast of that day.
      if (S.risk.date === data.end) {
        for (let n = 1; n <= 5; n += 1) frames.push({ date: addDays(data.end, n), k: data.dates.length - 1, fc: n });
      }
      S.tl.frames = frames;
    } catch (err) {
      if (token !== S.tokens.tl) return;
      S.tl.error = err.message;
      S.tl.frames = null;
    }
    S.tl.loading = false;
    renderPlayer();
    // Keep the whole island visible above the player bar (once per opening).
    if (S.tl.frames && map && !S.tl.fitted) {
      S.tl.fitted = true;
      map.fitBounds([[-4.0, 108.5], [4.5, 119.5]], { paddingBottomRight: [0, $("player").offsetHeight + 12] });
    }
    if (S.tl.frames) {
      showFrame(0);
      startPlay();
    }
  }

  function frameCells(f) {
    const d = S.tl.data;
    const out = [];
    d.cells.forEach((cid, i) => {
      const info = S.tl.info.get(cid);
      const p = d.p[f.k][i];
      if (!info || p < 0) return;
      const cls = CLASSES[d.risk[f.k][i]];
      const c = {
        cell_id: cid, lat: info.lat, lon: info.lon, town: info.town, province: info.province, country: info.country,
        peat_frac: info.peat_frac, risk_class: cls, risk_level: DISPLAY[cls], p_hotspot: p / 100,
        alert: d.alert[f.k][i] === 1, dc: d.dc[f.k][i] < 0 ? null : d.dc[f.k][i], dc_forecast: null, tl: true,
      };
      if (f.fc) {
        c.fc = f.fc;
        c.dc = info.dc_forecast ? info.dc_forecast[f.fc - 1] : null;
        c.alert = false;
      }
      out.push(c);
    });
    return out;
  }

  function showFrame(i) {
    const tl = S.tl;
    if (!tl.frames) return;
    tl.idx = Math.max(0, Math.min(tl.frames.length - 1, i));
    const f = tl.frames[tl.idx];
    tl.cells = frameCells(f);
    drawCells();
    tlHotLayer.clearLayers();
    if (tl.showHot && !f.fc && map) {
      for (const [la, lo] of tl.data.hot[f.k]) {
        L.circleMarker([la, lo], {
          renderer: map._pf.hot, interactive: false, radius: 2.6, color: "#5c1a00", weight: 0.8, fillColor: "#ff6d00", fillOpacity: 0.95,
        }).addTo(tlHotLayer);
      }
    }
    updatePlayerFrame();
  }

  function startPlay() {
    const tl = S.tl;
    if (!tl.frames) return;
    if (tl.idx >= tl.frames.length - 1) showFrame(0);
    tl.playing = true;
    clearTimeout(tl.timer);
    const tick = () => {
      if (!tl.playing) return;
      if (tl.idx >= tl.frames.length - 1) {
        stopPlay();
        return;
      }
      showFrame(tl.idx + 1);
      tl.timer = setTimeout(tick, TL_FRAME_MS / tl.speed);
    };
    tl.timer = setTimeout(tick, TL_FRAME_MS / tl.speed);
    updatePlayerFrame();
  }

  function stopPlay() {
    S.tl.playing = false;
    clearTimeout(S.tl.timer);
    updatePlayerFrame();
  }

  function openFrameCell(cellId) {
    const f = tlFrame();
    if (!f) return;
    const date = f.fc ? S.tl.data.end : f.date;
    closePlayer();
    if (date !== S.date) {
      S.cellId = cellId;
      setDate(date);
    } else {
      openCell(cellId, { pan: false });
    }
  }

  // Player bar: collapsed it is one button; open it has the controls, a slider and a small chart.
  function renderPlayer() {
    const box = clear($("player"));
    if (S.tl.chart) {
      S.tl.chart.destroy();
      S.tl.chart = null;
    }
    const tl = S.tl;
    if (!tl.open) {
      box.appendChild(h("button", {
        class: "btn player-open", type: "button", disabled: !S.risk,
        onclick: openPlayer,
      }, `▶ ${t("tl.open")}`));
      return;
    }
    const head = h("div", { class: "pl-row" },
      h("button", {
        class: "btn primary pl-play", type: "button", id: "tlPlay", disabled: !tl.frames, "aria-label": t("tl.play"),
        onclick: () => (tl.playing ? stopPlay() : startPlay()),
      }, tl.playing ? "❚❚" : "▶"),
      h("div", { class: "pl-date" }, h("div", { id: "tlDate", class: "d" }, ""), h("div", { id: "tlKind", class: "k" }, "")),
      h("div", { id: "tlCounts", class: "pl-counts" }, ""),
      h("div", { class: "pl-spacer" }),
      h("div", { class: "seg pl-speed", title: t("tl.speed") }, TL_SPEEDS.map((s) => h("button", {
        type: "button", class: tl.speed === s ? "on" : "", "data-speed": s,
        onclick: (e) => {
          tl.speed = s;
          e.currentTarget.parentElement.querySelectorAll("button").forEach((b) => b.classList.toggle("on", Number(b.dataset.speed) === s));
        },
      }, `${s}×`))),
      h("select", {
        class: "pl-sel", "aria-label": t("tl.window"),
        onchange: (e) => { tl.len = Number(e.target.value); loadTimeline(); },
      }, TL_WINDOWS.map((n) => h("option", { value: n, selected: n === tl.len }, t("tl.days", { n })))),
      h("label", { class: "pl-chk" },
        h("input", {
          type: "checkbox", checked: tl.showHot, id: "tlHot",
          onchange: (e) => { tl.showHot = e.target.checked; showFrame(tl.idx); },
        }),
        t("tl.showHot")),
      h("button", { class: "btn pl-goto", type: "button", id: "tlGoto", onclick: () => { const f = tlFrame(); if (f && !f.fc) { closePlayer(); setDate(f.date); } } }, t("tl.goto")),
      h("button", { class: "btn pl-close", type: "button", onclick: closePlayer, "aria-label": t("tl.close"), title: t("tl.close") }, "✕"));
    box.appendChild(head);
    if (tl.loading) {
      box.appendChild(h("div", { class: "small muted" }, t("loading")));
      return;
    }
    if (tl.error || !tl.frames) {
      box.appendChild(h("div", { class: "err-text" }, t("error.generic", { msg: tl.error || "–" })));
      return;
    }
    box.appendChild(h("input", {
      type: "range", class: "pl-range", id: "tlRange", min: "0", max: String(tl.frames.length - 1), step: "1", value: String(tl.idx),
      "aria-label": t("tl.title"),
      oninput: (e) => {
        const v = Number(e.target.value); // read before stopPlay(), which writes the current frame back
        stopPlay();
        showFrame(v);
      },
    }));
    const cv = h("canvas");
    box.appendChild(h("div", { class: "pl-chart" }, cv));
    box.appendChild(h("div", { class: "pl-foot" }, h("div", { id: "tlLegend", class: "pl-legend" }), h("span", { class: "pl-hint" }, t("tl.hint"))));
    S.tl.legendKind = null;
    drawPlayerChart(cv);
    updatePlayerFrame();
  }

  function drawPlayerChart(cv) {
    if (!window.Chart) return;
    const tl = S.tl;
    const d = tl.data;
    const hmax = d.hotspots_until;
    const labels = tl.frames.map((f) => f.date);
    const alerts = tl.frames.map((f) => (f.fc ? null : d.counts.alerts[f.k]));
    const hots = tl.frames.map((f) => (f.fc || !hmax || f.date > hmax ? null : d.counts.hotspots[f.k]));
    const playhead = {
      id: "playhead",
      afterDatasetsDraw(chart) {
        const x = chart.scales.x.getPixelForValue(S.tl.idx);
        const { top, bottom } = chart.chartArea;
        const ctx = chart.ctx;
        ctx.save();
        ctx.strokeStyle = "#1d2320";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.lineTo(x, bottom);
        ctx.stroke();
        const first = tl.frames.findIndex((f) => f.fc);
        if (first > 0) {
          const x0 = chart.scales.x.getPixelForValue(first - 0.5);
          ctx.fillStyle = "rgba(123, 44, 191, 0.10)";
          ctx.fillRect(x0, top, chart.chartArea.right - x0, bottom - top);
        }
        ctx.restore();
      },
    };
    tl.chart = new Chart(cv, {
      data: {
        labels,
        datasets: [
          { type: "bar", label: t("tl.chartHot"), data: hots, backgroundColor: "rgba(255, 109, 0, 0.55)", yAxisID: "y1", barPercentage: 1, categoryPercentage: 1 },
          { type: "line", label: t("tl.chartAlerts"), data: alerts, borderColor: "#d7191c", pointRadius: 0, borderWidth: 1.8, yAxisID: "y" },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { position: "right", labels: { boxWidth: 10, font: { size: 10 } } },
          tooltip: { callbacks: { title: (items) => fmtDate(labels[items[0].dataIndex]) } },
        },
        scales: {
          x: { ticks: { maxTicksLimit: 8, font: { size: 10 }, callback: (v) => fmtShort(labels[v]) }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { font: { size: 9 }, maxTicksLimit: 3 } },
          y1: { position: "right", beginAtZero: true, grid: { drawOnChartArea: false }, ticks: { font: { size: 9 }, maxTicksLimit: 3 } },
        },
        onClick: (evt, _els, chart) => {
          const i = Math.round(chart.scales.x.getValueForPixel(evt.x));
          stopPlay();
          showFrame(i);
        },
      },
      plugins: [playhead],
    });
  }

  // Cheap per-frame update of the player bar (no re-render, so the slider keeps working while dragged).
  function updatePlayerFrame() {
    const tl = S.tl;
    const f = tlFrame();
    const btn = $("tlPlay");
    if (btn) btn.textContent = tl.playing ? "❚❚" : "▶";
    if (!f || !$("tlDate")) return;
    $("tlDate").textContent = fmtDate(f.date);
    const kind = $("tlKind");
    kind.textContent = f.fc ? t("tl.fc", { n: f.fc }) : t("tl.obs");
    kind.classList.toggle("fc", Boolean(f.fc));
    const d = tl.data;
    const hmax = d.hotspots_until;
    const hot = f.fc ? null : !hmax || f.date > hmax ? "–" : fmtNum(d.counts.hotspots[f.k], 0);
    $("tlCounts").textContent = f.fc ? t("tl.fcNote")
      : `${t("tl.chartAlerts")}: ${d.counts.alerts[f.k]} · ${t("tl.chartHot")}: ${hot}`;
    const range = $("tlRange");
    if (range) range.value = String(tl.idx);
    const go = $("tlGoto");
    if (go) go.disabled = Boolean(f.fc);
    const kindKey = f.fc ? "dc" : S.layer;
    if ($("tlLegend") && tl.legendKind !== kindKey) {
      tl.legendKind = kindKey;
      renderPlayerLegend(kindKey);
    }
    if (tl.chart) tl.chart.draw();
  }

  // Compact legend inside the player (the big legend is hidden while the player is open).
  function renderPlayerLegend(kind) {
    const box = clear($("tlLegend"));
    const item = (color, label, cls) => h("span", { class: "it" }, h("span", { class: `swatch ${cls}`, style: color ? `background:${color}` : null }), label);
    if (kind === "risk") ["Rendah", "Sedang", "Tinggi"].forEach((l) => box.appendChild(item(LEVEL_COLOR[l], levelLabel(l), "circle")));
    else if (kind === "prob") {
      const thr = S.meta ? Math.round(S.meta.alert_threshold * 100) : 33;
      ["<5%", "5–15%", `15–${thr}%`, `${thr}–60%`, "≥60%"].forEach((l, i) => box.appendChild(item(P_COLORS[i], l, "circle")));
    } else CLASSES.forEach((c) => box.appendChild(item(CLASS_COLOR[c], `DC ${classLabel(c)}`, "circle")));
    box.appendChild(item(null, t("tl.legAlert"), "ring"));
    box.appendChild(item(null, t("tl.chartHot"), "dot"));
  }

  function openTown(town) {
    if (!S.risk) return;
    const cand = S.risk.cells.filter((c) => c.town === town).sort((a, b) => b.p_hotspot - a.p_hotspot);
    if (cand.length) openCell(cand[0].cell_id, { pan: true });
  }

  // ---------- data loading ----------
  async function loadDate() {
    const token = ++S.tokens.date;
    S.risk = null;
    S.regions = null;
    resetSimResult();
    resetPatrol();
    resetArea();
    renderHeader();
    renderSide();
    try {
      const [risk, regions] = await Promise.all([api(`/risk?date=${S.date}`), api(`/regions/summary?date=${S.date}&top=10`)]);
      if (token !== S.tokens.date) return;
      S.risk = risk;
      S.regions = regions;
      S.error = null;
    } catch (err) {
      if (token !== S.tokens.date) return;
      S.error = err.status === 503 ? "notReady" : err.status ? err.message : "down";
    }
    renderHeader();
    renderBanners();
    renderSampleNote();
    renderSide();
    renderMapCtl();
    drawCells();
    loadHotspots();
    if (S.tl.open) loadTimeline();
    else renderPlayer();
    if (S.sideMode === "sim" && S.risk) runSim();
    if (S.sideMode === "patrol" && S.risk) runPatrol();
    if (S.sideMode === "area" && S.risk) runArea();
    if (S.cellId) openCell(S.cellId, { pan: false, noHash: true });
    if (S.route === "peringatan") loadAlerts();
    if (S.route === "akurasi") loadAccuracy();
    if (S.route === "analog") loadAnalog();
  }

  async function setDate(iso) {
    if (!validDate(iso) || iso === S.date) {
      renderHeader();
      return;
    }
    S.date = iso;
    writeHash(false);
    await loadDate();
  }

  // ---------- drawer ----------
  function destroyCharts() {
    for (const c of S.charts) c.destroy();
    S.charts = [];
  }

  let drawerReturnFocus = null;
  let modalReleaseFocus = null;
  let modalReturnFocus = null;

  function trapFocus(container, onClose) {
    const sel = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const list = () => Array.from(container.querySelectorAll(sel));
    function onKeydown(e) {
      if (e.key === "Escape") { onClose(); return; }
      if (e.key !== "Tab") return;
      const items = list();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    container.addEventListener("keydown", onKeydown);
    const items = list();
    if (items.length) items[0].focus();
    return () => container.removeEventListener("keydown", onKeydown);
  }

  async function openCell(cellId, { pan = false, noHash = false } = {}) {
    if (S.route !== "peta") {
      S.route = "peta";
      showView();
    }
    const drawer = $("drawer");
    if (!drawer.contains(document.activeElement)) drawerReturnFocus = document.activeElement;
    S.cellId = cellId;
    if (!noHash) writeHash(false);
    drawHighlight();
    drawer.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");
    const entry = rects.get(cellId);
    if (pan && map && entry) {
      const ll = L.latLng(entry.cell.lat, entry.cell.lon);
      if (!map.getBounds().pad(-0.15).contains(ll)) map.panTo(ll);
    }
    const token = ++S.tokens.cell;
    S.cell = null;
    S.cellError = null;
    renderDrawer();
    const closeBtn = drawer.querySelector(".close");
    if (closeBtn) closeBtn.focus();
    try {
      const data = await api(`/cells/${encodeURIComponent(cellId)}?date=${S.date}`);
      if (token !== S.tokens.cell) return;
      S.cell = data;
    } catch (err) {
      if (token !== S.tokens.cell) return;
      S.cellError = err.message;
    }
    const hadFocus = drawer.contains(document.activeElement);
    renderDrawer();
    if (hadFocus) {
      const nextClose = drawer.querySelector(".close");
      if (nextClose) nextClose.focus();
    }
  }

  function closeDrawer(silent) {
    const drawer = $("drawer");
    drawer.classList.remove("open");
    drawer.setAttribute("aria-hidden", "true");
    destroyCharts();
    S.cellId = null;
    S.cell = null;
    ++S.tokens.cell;
    drawHighlight();
    if (!silent) writeHash(false);
    if (drawerReturnFocus && typeof drawerReturnFocus.focus === "function" && drawerReturnFocus.isConnected) {
      drawerReturnFocus.focus();
    }
    drawerReturnFocus = null;
  }

  function renderDrawer() {
    const head = clear($("drawerHead"));
    const body = clear($("drawerBody"));
    destroyCharts();
    if (!S.cellId) return;
    const closeBtn = h("button", { class: "btn close", type: "button", onclick: () => closeDrawer(false), "aria-label": t("drawer.close") }, "✕");
    const c = S.cell;
    if (!c) {
      const entry = rects.get(S.cellId);
      append(head, [h("div", null, h("h2", null, entry ? placeName(entry.cell) : S.cellId)), closeBtn]);
      body.appendChild(S.cellError ? h("div", { class: "err-text" }, t("error.generic", { msg: S.cellError })) : h("div", { class: "muted" }, t("loading")));
      return;
    }

    append(head, [
      h("div", null,
        h("h2", null, placeName(c)),
        h("div", { class: "small muted" }, t("drawer.near", { town: c.town, km: c.town_km })),
        h("div", { class: "small muted" },
          `${t(`country.${c.country}`)} · ${c.lat.toFixed(2)}, ${c.lon.toFixed(2)} · ${fmtDate(c.date)}`),
        h("div", { class: "small muted" }, t("drawer.peat", { pct: fmtNum(c.peat_frac, 0) }))),
      h("div", { style: "display:flex;flex-direction:column;gap:6px;margin-left:auto" },
        closeBtn,
        h("button", {
          class: "btn sm", type: "button",
          onclick: () => {
            const done = () => toast(t("drawer.copied"));
            if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(done, () => {});
          },
        }, t("drawer.copy")),
        h("a", {
          class: "btn sm gmaps", href: gmapsUrl(c.lat, c.lon), target: "_blank", rel: "noopener noreferrer",
        }, t("drawer.gmaps"))),
    ]);

    // What-if result for this cell, when the simulation panel is open.
    const simSec = simDrawerSection(c.cell_id);
    if (simSec) {
      body.appendChild(simSec);
      simSec._draw();
    }

    // Risk, probability, alert flag.
    const thrText = pct(c.alert_threshold);
    body.appendChild(h("section", { class: "hero" },
      h("div", { class: "box" },
        h("div", { class: "sub" }, t("drawer.riskTitle")),
        h("div", { class: "big" }, h("span", { class: `lvl ${c.risk_level}`, style: "font-size:18px;padding:3px 12px" }, levelLabel(c.risk_level))),
        h("div", { class: "sub" }, `${t("drawer.riskSub")}: ${classLabel(c.risk_class)}`)),
      h("div", { class: "box" },
        h("div", { class: "sub" }, t("drawer.probTitle")),
        h("div", { class: "big", style: `color:${c.alert ? "#a50026" : "inherit"}` }, pct(c.p_hotspot)),
        h("div", { class: "sub" }, t("drawer.probSub", { thr: thrText }))),
      h("div", { class: `alert-flag ${c.alert ? "on" : "off"}` }, c.alert ? t("drawer.alertOn") : t("drawer.alertOff"))));

    // Recommended action.
    body.appendChild(h("section", { class: `action ${c.action_level}` },
      h("h3", null, t("drawer.actionTitle"), " ", h("span", { class: `lvl ${c.action_level}` }, classLabel(c.action_level))),
      h("div", { class: "txt" }, t(`action.${c.action_level}`)),
      h("div", { class: "small muted", style: "margin-top:4px" }, t("action.note"))));

    // 5-day outlook.
    const ol = h("section", null, h("h3", null, t("drawer.outlookTitle")));
    const dcNow = c.indicators ? c.indicators.dc : null;
    ol.appendChild(h("div", { class: "small muted", style: "margin-bottom:6px" },
      t("drawer.dcNow", { dc: fmtNum(dcNow, 0), cls: classLabel(c.dc_now_class) })));
    if (c.outlook && c.outlook.length) {
      const strip = h("div", { class: "outlook" });
      for (const o of c.outlook) {
        const col = CLASS_COLOR[o.dc_class];
        strip.appendChild(h("div", { class: "d", style: `background:${col};color:${inkOn(col)}` },
          h("div", { class: "day" }, `+${o.day} · ${fmtShort(o.date)}`),
          h("div", { class: "v" }, fmtNum(o.dc, 0)),
          h("div", { class: "c" }, classLabel(o.dc_class))));
      }
      ol.appendChild(strip);
    } else {
      ol.appendChild(h("div", { class: "muted" }, t("drawer.outlookNone")));
    }
    body.appendChild(ol);

    // Class probabilities.
    const bars = h("div", { class: "bars" });
    for (const cls of CLASSES) {
      const p = c.risk_probs[cls] || 0;
      bars.appendChild(h("div", { class: "bar-row" },
        h("span", null, classLabel(cls)),
        h("div", { class: "track" }, h("div", { class: "fill", style: `width:${Math.max(1, p * 100).toFixed(1)}%;background:${CLASS_COLOR[cls]}` })),
        h("span", { class: "pct" }, pct(p))));
    }
    body.appendChild(h("section", null, h("h3", null, t("drawer.probsTitle")), bars));

    // Drivers.
    const dl = h("ul", { class: "drivers" });
    for (const d of c.drivers) {
      const up = d.effect === "raises";
      const val = d.feature === "season" ? t(`month.${Math.round(d.value)}`) : fmtNum(d.value, Math.abs(d.value) < 10 ? 2 : 0);
      dl.appendChild(h("li", null,
        h("span", { class: `arrow ${up ? "up" : "down"}` }, up ? "▲" : "▼"),
        h("div", null, h("div", null, t(`feat.${d.feature}`)), h("div", { class: "eff" }, up ? t("drawer.raises") : t("drawer.lowers"))),
        h("span", { style: "font-weight:600" }, val)));
    }
    body.appendChild(h("section", null,
      h("h3", null, t("drawer.driversTitle")),
      h("div", { class: "small muted", style: "margin-bottom:4px" }, t("drawer.driversHint")),
      dl));

    // Trend charts.
    const trend = h("section", null, h("h3", null, t("drawer.trendTitle")));
    const cv1 = h("canvas");
    const cv2 = h("canvas");
    append(trend, [h("div", { class: "chart-box" }, cv1), h("div", { class: "chart-box" }, cv2)]);
    body.appendChild(trend);

    // Indicators.
    const grid = h("div", { class: "ind-grid" });
    for (const [k, v] of Object.entries(c.indicators)) {
      grid.appendChild(h("div", null, h("span", { class: "k" }, t(`feat.${k}`)), h("span", { class: "v" }, fmtNum(v, Math.abs(v) < 10 ? 2 : 0))));
    }
    body.appendChild(h("section", null, h("h3", null, t("drawer.indTitle")), grid));

    // Verification and sample note.
    body.appendChild(h("section", null,
      h("h3", null, t("drawer.verifyTitle")),
      h("div", null, c.verify ? t("drawer.verify", { n: c.verify.hotspots_next5 }) : t("drawer.verifyNone")),
      h("div", { class: "small muted", style: "margin-top:6px" }, t(`sample.${c.sample}`))));

    drawCharts(cv1, cv2, c);
  }

  function drawCharts(cv1, cv2, c) {
    if (!window.Chart || !c.trend || !c.trend.dates.length) return;
    const labels = c.trend.dates.map((d) => fmtShort(d));
    const common = {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } } },
      scales: { x: { ticks: { maxTicksLimit: 6, font: { size: 10 } }, grid: { display: false } } },
    };
    S.charts.push(new Chart(cv1, {
      data: {
        labels,
        datasets: [
          { type: "bar", label: t("chart.rain"), data: c.trend.prcp, backgroundColor: "#6baed6", yAxisID: "y" },
          { type: "line", label: t("chart.rh"), data: c.trend.rh, borderColor: "#2a9d8f", pointRadius: 0, borderWidth: 1.6, yAxisID: "y1" },
        ],
      },
      options: {
        ...common,
        scales: {
          ...common.scales,
          y: { beginAtZero: true, title: { display: true, text: "mm", font: { size: 10 } } },
          y1: { position: "right", min: 0, max: 100, grid: { drawOnChartArea: false }, title: { display: true, text: "%", font: { size: 10 } } },
        },
      },
    }));
    const thr = c.trend.dates.map(() => c.alert_threshold);
    S.charts.push(new Chart(cv2, {
      type: "line",
      data: {
        labels,
        datasets: [
          { label: t("chart.dc"), data: c.trend.dc, borderColor: "#f46d43", pointRadius: 0, borderWidth: 1.8, yAxisID: "y" },
          { label: t("chart.p"), data: c.trend.p_hotspot, borderColor: "#7b2cbf", pointRadius: 0, borderWidth: 1.6, yAxisID: "y1" },
          { label: t("chart.thr"), data: thr, borderColor: "#7b2cbf", borderDash: [5, 4], pointRadius: 0, borderWidth: 1, yAxisID: "y1" },
        ],
      },
      options: {
        ...common,
        scales: {
          ...common.scales,
          y: { beginAtZero: true, title: { display: true, text: "DC", font: { size: 10 } } },
          y1: { position: "right", min: 0, max: 1, grid: { drawOnChartArea: false }, ticks: { callback: (v) => `${Math.round(v * 100)}%` } },
        },
      },
    }));
  }

  // ---------- alerts ----------
  function sentLog() {
    const v = lsGet(LS.log, []);
    return Array.isArray(v) ? v : [];
  }

  const alertKey = (a) => `${a.cell_id}|${a.first_date}`;

  // Cooldown (PRD F-33): one notification per episode, and none for a cell notified for an alert
  // that ended within the cooldown window before this episode started.
  function notifyState(a, log, gap) {
    const same = log.find((e) => e.key === alertKey(a));
    if (same) return { sent: same };
    const recent = log.find((e) => e.cell_id === a.cell_id && e.alert_date && e.alert_date < a.first_date &&
      addDays(e.alert_date, gap) >= a.first_date);
    return recent ? { cooldown: recent } : {};
  }

  async function loadAlerts() {
    if (!S.meta || !S.date) return;
    const token = ++S.tokens.alerts;
    S.alerts = null;
    S.alertsError = null;
    renderAlertsPage();
    const f = S.alertsFilter;
    const q = new URLSearchParams({ date: S.date, days: String(f.days) });
    if (f.province) q.set("province", f.province);
    if (f.min) q.set("min_level", f.min);
    try {
      const data = await api(`/alerts?${q.toString()}`);
      if (token !== S.tokens.alerts) return;
      S.alerts = data;
    } catch (err) {
      if (token !== S.tokens.alerts) return;
      S.alertsError = err.message;
    }
    renderAlertsPage();
  }

  function provinceOptions(selected, allLabel) {
    const opts = [h("option", { value: "", selected: !selected }, allLabel)];
    for (const p of (S.meta ? S.meta.provinces : [])) opts.push(h("option", { value: p, selected: p === selected }, p));
    return opts;
  }

  function levelOptions(selected, anyLabel) {
    const opts = [h("option", { value: "", selected: !selected }, anyLabel)];
    for (const lvl of ["Medium", "High", "Critical"]) opts.push(h("option", { value: lvl, selected: lvl === selected }, `≥ ${classLabel(lvl)}`));
    return opts;
  }

  function renderAlertsPage() {
    const page = clear($("alertsPage"));
    if (!S.meta) return;
    const f = S.alertsFilter;
    const gap = S.alerts ? S.alerts.cooldown_days : 3;
    page.appendChild(h("div", null,
      h("h2", null, t("alerts.title")),
      h("div", { class: "muted", style: "margin-top:4px" }, t("alerts.intro", { gap }))));

    const winSel = h("select", { onchange: (e) => { f.days = Number(e.target.value); loadAlerts(); } },
      [1, 3, 7, 14, 30].map((n) => h("option", { value: n, selected: n === f.days }, t("alerts.windowDays", { n }))));
    const provSel = h("select", { onchange: (e) => { f.province = e.target.value; loadAlerts(); } }, provinceOptions(f.province, t("alerts.all")));
    const minSel = h("select", { onchange: (e) => { f.min = e.target.value; loadAlerts(); } }, levelOptions(f.min, t("alerts.anyLevel")));
    page.appendChild(h("div", { class: "card filters" },
      h("label", { class: "field" }, t("hdr.date"), h("input", { type: "text", value: fmtDate(S.date), readonly: true })),
      h("label", { class: "field" }, t("alerts.window"), winSel),
      h("label", { class: "field" }, t("alerts.province"), provSel),
      h("label", { class: "field" }, t("alerts.minLevel"), minSel)));

    if (S.alertsError) page.appendChild(h("div", { class: "err-text" }, t("error.generic", { msg: S.alertsError })));
    else if (!S.alerts) page.appendChild(h("div", { class: "muted" }, t("loading")));
    else {
      page.appendChild(h("div", { style: "font-weight:600" }, t("alerts.count", { n: S.alerts.count, date: fmtDate(S.alerts.date) })));
      if (S.alerts.count) {
        const oc = { verified: 0, unverified: 0, pending: 0 };
        for (const a of S.alerts.alerts) if (a.outcome in oc) oc[a.outcome] += 1;
        page.appendChild(h("div", { class: "small muted", id: "outcomeSummary" },
          t("outcome.summary", { v: oc.verified, u: oc.unverified, p: oc.pending }), " ",
          h("a", { href: "#/akurasi", onclick: (e) => { e.preventDefault(); go("akurasi"); } }, t("outcome.more"))));
      }
      if (!S.alerts.count) page.appendChild(h("div", { class: "card muted" }, t("alerts.none")));
      const grid = h("div", { class: "alert-grid" });
      const log = sentLog();
      for (const a of S.alerts.alerts.slice(0, 200)) grid.appendChild(alertCard(a, log, gap));
      page.appendChild(grid);
    }

    page.appendChild(h("div", { class: "two-col" }, telegramCard(), logCard()));
  }

  function alertCard(a, log, gap) {
    const st = notifyState(a, log, gap);
    const tgs = tgSent(a);
    let status = null;
    if (tgs.length) status = h("div", { class: "sent" }, t("tg.cardSent", { n: new Set(tgs.map((e) => e.sub_id)).size, when: fmtDateTime(tgs[0].sent_at) }));
    else if (st.sent) status = h("div", { class: "sent" }, t("alerts.sent", { when: fmtDateTime(st.sent.sent_at) }));
    else if (st.cooldown) status = h("div", { class: "small muted" }, t("alerts.cooldown", { gap }));
    return h("div", { class: `alert-card ${a.level}` },
      h("div", { class: "top" },
        h("span", { class: `lvl ${a.level}` }, classLabel(a.level)),
        h("span", { class: `pill ${a.status === "active" ? "active" : ""}` }, a.status === "active" ? t("alerts.active") : t("alerts.ended"))),
      h("div", { class: "place" }, placeName(a)),
      h("div", { class: "small muted" },
        `${a.lat.toFixed(2)}, ${a.lon.toFixed(2)} · `,
        t("alerts.period", { start: fmtShort(a.first_date), end: fmtShort(a.last_date), n: a.days })),
      h("div", { class: "small" }, `${t("alerts.peak", { p: pct(a.p_peak) })} · ${t("drawer.peat", { pct: fmtNum(a.peat_frac, 0) })}`),
      h("div", { class: "act" }, t(`action.${a.level}`)),
      a.outcome ? h("div", { class: `outcome ${a.outcome}` }, t(`outcome.${a.outcome}`, { n: fmtNum(a.outcome_hotspots, 0) })) : null,
      status,
      h("div", { class: "btn-row", style: "margin-top:4px" },
        h("button", {
          class: "btn", type: "button",
          onclick: async () => {
            if (a.last_date !== S.date) await setDate(a.last_date);
            openCell(a.cell_id, { pan: true });
          },
        }, t("alerts.view")),
        h("button", { class: "btn warn", type: "button", disabled: Boolean(st.sent || st.cooldown || tgs.length), onclick: () => showNotify(a) }, t("alerts.notify"))));
  }

  function notifText(a) {
    const lvl = classLabel(a.level);
    return {
      subject: t("notif.subject", { level: lvl.toUpperCase(), town: a.town, province: a.province }),
      body: [
        t("notif.body1", { level: lvl, town: a.town, province: a.province, date: fmtDate(a.last_date) }),
        t("notif.body2", { p: pct(a.p_peak), peat: fmtNum(a.peat_frac, 0) }),
        t("notif.body3", { action: t(`action.${a.level}`) }),
        "",
        t("notif.body4"),
        "",
        `${t("app.short")}: ${location.origin}/#/peta?d=${a.last_date}&c=${encodeURIComponent(a.cell_id)}`,
        `${t("notif.gmaps")}: ${gmapsUrl(a.lat, a.lon)}`,
      ].join("\n"),
    };
  }

  function closeModal() {
    if (modalReleaseFocus) {
      modalReleaseFocus();
      modalReleaseFocus = null;
    }
    clear($("modalRoot"));
    if (modalReturnFocus && typeof modalReturnFocus.focus === "function" && modalReturnFocus.isConnected) {
      modalReturnFocus.focus();
    }
    modalReturnFocus = null;
  }

  function logSim(a, recipients) {
    const log = sentLog();
    log.unshift({
      key: alertKey(a), cell_id: a.cell_id, town: a.town, province: a.province, level: a.level, lat: a.lat, lon: a.lon,
      alert_date: a.last_date, sent_at: new Date().toISOString(), recipients,
    });
    lsSet(LS.log, log.slice(0, 200));
  }

  async function showNotify(a) {
    const live = tgLive();
    const body = h("div", { class: "email" }, h("div", { class: "muted" }, t("loading")));
    const actions = h("div", { class: "btn-row", style: "justify-content:flex-end" },
      h("button", { class: "btn", type: "button", onclick: closeModal }, t("notif.cancel")));
    const bg = h("div", { class: "modal-bg", onclick: (e) => { if (e.target === bg) closeModal(); } },
      h("div", { class: "modal", role: "dialog", "aria-modal": "true" },
        h("h3", null, t("notif.title")),
        h("div", { class: `demo-tag ${live ? "live" : ""}` }, live ? t("tg.modalLive") : t("tg.modalDry")),
        body, actions));
    modalReturnFocus = document.activeElement;
    clear($("modalRoot")).appendChild(bg);
    modalReleaseFocus = trapFocus(bg.querySelector(".modal"), closeModal);
    let res = [];
    try {
      const r = await apiPost("/notify/run", { date: a.last_date, send: false, cell_id: a.cell_id });
      res = r.results.filter((x) => x.status === "dry_run");
    } catch (err) {
      clear(body).appendChild(h("div", { class: "err-text" }, t("error.generic", { msg: err.message })));
      return;
    }
    if (!bg.isConnected) return;
    const fallback = notifText(a);
    clear(body);
    append(body, [
      h("div", { class: "hdr" },
        h("div", { id: "notifTo" }, h("b", null, `${t("notif.to")}: `), res.length ? res.map((x) => `${x.sub.name} (${x.sub.chat})`).join(", ") : t("tg.toNone"))),
      h("div", { class: "bd" }, res.length ? res[0].text : `${fallback.subject}\n\n${fallback.body}`),
    ]);
    if (live && res.length) {
      actions.appendChild(h("button", {
        class: "btn primary", type: "button", id: "notifSend",
        onclick: async (e) => {
          e.target.disabled = true;
          try {
            const r = await apiPost("/notify/run", { date: a.last_date, send: true, cell_id: a.cell_id });
            toast(tgRunSummary(r));
          } catch (err) {
            toast(t("error.generic", { msg: err.message }));
          }
          closeModal();
          await loadTelegram();
        },
      }, t("tg.sendTelegram", { n: res.length })));
    } else {
      actions.appendChild(h("button", {
        class: "btn primary", type: "button", id: "notifSend",
        onclick: () => {
          logSim(a, res.length);
          closeModal();
          toast(t("alerts.sent", { when: fmtDateTime(new Date().toISOString()) }));
          renderAlertsPage();
        },
      }, t("notif.send")));
    }
  }

  // History: real Telegram sends from the server log, then alerts marked as sent in simulation mode.
  function logCard() {
    const log = sentLog();
    const subName = Object.fromEntries(S.tg.subs.map((x) => [x.id, x.name]));
    const tgList = h("ul", { class: "log-list", id: "tgLog" });
    if (!S.tg.log.length) tgList.appendChild(h("li", { class: "muted" }, t("log.empty")));
    for (const e of S.tg.log.slice(0, 30)) {
      tgList.appendChild(h("li", { class: e.ok ? "" : "failed" },
        h("b", null, fmtDateTime(e.sent_at)), " · ", h("span", { class: `lvl ${e.level}` }, classLabel(e.level)),
        ` ${e.town}, ${e.province} · ${fmtDate(e.alert_date)} · ${subName[e.sub_id] || "–"} · `,
        h("span", { class: e.ok ? "ok" : "err-text" }, e.ok ? t("tg.ok") : t("tg.failed"))));
    }
    const list = h("ul", { class: "log-list" });
    if (!log.length) list.appendChild(h("li", { class: "muted" }, t("log.empty")));
    for (const e of log) {
      list.appendChild(h("li", null,
        h("b", null, fmtDateTime(e.sent_at)), ` · `,
        h("span", { class: `lvl ${e.level}` }, classLabel(e.level)),
        ` ${e.town}, ${e.province}${typeof e.lat === "number" ? ` (${e.lat.toFixed(2)}, ${e.lon.toFixed(2)})` : ""}`,
        ` · ${fmtDate(e.alert_date)} · ${t("notif.to")}: ${e.recipients}`));
    }
    return h("div", { class: "card" },
      h("h3", null, t("log.title")),
      h("div", { class: "small", style: "font-weight:600;margin-top:6px" }, t("tg.logTitle")),
      tgList,
      h("div", { style: "display:flex;align-items:center;gap:8px;margin-top:12px" },
        h("div", { class: "small", style: "font-weight:600" }, t("log.simTitle")),
        log.length ? h("button", {
          class: "btn mini", type: "button", style: "margin-left:auto",
          onclick: () => { lsSet(LS.log, []); renderAlertsPage(); },
        }, t("log.clear")) : null),
      list);
  }

  // ---------- Telegram notifications (feature 6) ----------
  // Subscriptions and the send log live on the server; the bot token only in the server's
  // environment (TELEGRAM_BOT_TOKEN). Without it everything is a dry-run preview.
  async function loadTelegram({ check = false } = {}) {
    const tg = S.tg;
    const token = ++S.tokens.tg;
    try {
      const [st, subs, log] = await Promise.all([
        api(`/notify/status${check ? "?check=true" : ""}`), api("/notify/subscriptions"), api("/notify/log"),
      ]);
      if (token !== S.tokens.tg) return;
      Object.assign(tg, { status: st, subs: subs.subscriptions, log: log.log, error: null, loaded: true });
    } catch (err) {
      if (token !== S.tokens.tg) return;
      Object.assign(tg, { error: err.message, loaded: true });
    }
    if (S.route === "peringatan") renderAlertsPage();
  }

  const tgLive = () => Boolean(S.tg.status && S.tg.status.configured);

  function tgScopeLabel(s) {
    if (s.area_name) return `${t("tg.areaPrefix")} ${s.area_name}`;
    return s.province || t("alerts.all");
  }

  async function tgAction(fn, okMsg) {
    S.tg.busy = true;
    S.tg.error = null;
    renderAlertsPage();
    try {
      const r = await fn();
      if (okMsg) toast(typeof okMsg === "function" ? okMsg(r) : okMsg);
      return r;
    } catch (err) {
      S.tg.error = err.message;
      return null;
    } finally {
      S.tg.busy = false;
      await loadTelegram();
    }
  }

  function tgRunSummary(r) {
    const n = (st) => r.results.filter((x) => x.status === st).length;
    return t("tg.runDone", { sent: n("sent"), err: n("error"), none: n("nothing_new") });
  }

  function telegramCard() {
    const tg = S.tg;
    if (!tg.loaded) {
      loadTelegram();
      return h("div", { class: "card", id: "tgCard" }, h("h3", null, t("tg.title")), h("div", { class: "muted" }, t("loading")));
    }
    const st = tg.status;
    const live = tgLive();
    const err = h("div", { class: "err-text", id: "tgErr" }, tg.error ? t("error.generic", { msg: tg.error }) : "");
    const name = h("input", { type: "text", id: "tgName", maxlength: "80", autocomplete: "organization", value: tg.form.name,
      oninput: (e) => { tg.form.name = e.target.value; } });
    const chat = h("input", { type: "text", id: "tgChat", maxlength: "40", placeholder: t("tg.chatPh"), value: tg.form.chat,
      oninput: (e) => { tg.form.chat = e.target.value; } });
    const scope = h("select", { id: "tgScope", onchange: (e) => { tg.form.scope = e.target.value; } },
      h("option", { value: "", selected: !tg.form.scope }, t("alerts.all")),
      h("optgroup", { label: t("tg.provinces") }, (S.meta ? S.meta.provinces : []).map((p) => h("option", { value: `p:${p}`, selected: tg.form.scope === `p:${p}` }, p))),
      S.area.list.length ? h("optgroup", { label: t("tg.myAreas") }, S.area.list.map((a) => h("option", { value: `a:${a.id}`, selected: tg.form.scope === `a:${a.id}` }, a.name))) : null);
    const lvl = h("select", { id: "tgLevel", onchange: (e) => { tg.form.level = e.target.value; } },
      ["Medium", "High", "Critical"].map((l) => h("option", { value: l, selected: tg.form.level === l }, `≥ ${classLabel(l)}`)));
    const lang = h("select", { id: "tgLang", onchange: (e) => { tg.form.lang = e.target.value; } },
      [["id", "Bahasa Indonesia"], ["en", "English"]].map(([v, l]) => h("option", { value: v, selected: tg.form.lang === v }, l)));

    const add = async () => {
      const f = tg.form;
      const body = { name: f.name.trim(), chat_id: f.chat.trim(), min_level: f.level, lang: f.lang, province: "" };
      if (f.scope.startsWith("p:")) body.province = f.scope.slice(2);
      if (f.scope.startsWith("a:")) {
        const a = S.area.list.find((x) => x.id === f.scope.slice(2));
        if (a) body.area = { name: a.name, geometry: a.geometry };
      }
      if (!body.name || !/^(-?\d{5,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/.test(body.chat_id)) {
        tg.error = t("tg.invalid");
        renderAlertsPage();
        return;
      }
      const r = await tgAction(() => apiPost("/notify/subscriptions", body), t("tg.added"));
      if (r) Object.assign(tg.form, { name: "", chat: "" });
    };

    const list = h("ul", { class: "sub-list", id: "tgSubs" });
    if (!tg.subs.length) list.appendChild(h("li", { class: "muted" }, t("tg.empty")));
    for (const s of tg.subs) {
      list.appendChild(h("li", { "data-id": s.id },
        h("span", null, h("b", null, s.name), ` · ${s.chat} · ${tgScopeLabel(s)} · ≥ ${classLabel(s.min_level)} · ${s.lang.toUpperCase()}`),
        h("span", { class: "acts" },
          live ? h("button", { class: "btn mini", type: "button", "data-act": "test", disabled: tg.busy,
            onclick: () => tgAction(() => apiPost(`/notify/test/${s.id}`, {}), t("tg.testSent")) }, t("tg.test")) : null,
          h("button", { class: "btn mini", type: "button", "data-act": "del", disabled: tg.busy,
            onclick: () => tgAction(() => apiSend("DELETE", `/notify/subscriptions/${s.id}`)) }, t("sub.remove")))));
    }

    const chats = tg.chats ? h("ul", { class: "plain small", id: "tgChats" },
      tg.chats.length ? tg.chats.map((c) => h("li", null, h("a", { href: "#", onclick: (e) => { e.preventDefault(); tg.form.chat = c.chat_id; tg.chats = null; renderAlertsPage(); } },
        `${c.title || c.type} (${c.chat_id})`))) : h("li", { class: "muted" }, t("tg.noChats"))) : null;

    const preview = tg.preview ? h("div", { id: "tgPreview", class: "tg-preview" },
      h("div", { class: "small", style: "font-weight:600" }, t(tg.preview.mode === "live" ? "tg.resultTitle" : "tg.previewTitle", { date: fmtDate(tg.preview.date), n: tg.preview.active_alerts })),
      tg.preview.results.length ? tg.preview.results.map((r) => h("div", { class: `tg-msg ${r.status}` },
        h("div", { class: "small" }, h("b", null, r.sub.name), ` · ${r.sub.chat} · `, h("span", { class: "st" }, t(`tg.st.${r.status}`, { n: r.n_alerts })),
          r.error ? h("span", { class: "err-text" }, ` ${r.error}`) : null),
        r.text ? h("pre", null, r.text) : null)) : h("div", { class: "muted small" }, t("tg.empty"))) : null;

    let armed = false;
    const sendBtn = live ? h("button", {
      class: "btn warn", type: "button", id: "tgSend", disabled: tg.busy || !tg.subs.length,
      onclick: async () => {
        if (!armed) {
          armed = true;
          sendBtn.textContent = t("tg.sendConfirm", { n: tg.subs.length });
          setTimeout(() => { armed = false; if (sendBtn.isConnected) sendBtn.textContent = t("tg.sendNow"); }, 4000);
          return;
        }
        const r = await tgAction(() => apiPost("/notify/run", { date: S.date, send: true }), tgRunSummary);
        if (r) { tg.preview = r; renderAlertsPage(); }
      },
    }, t("tg.sendNow")) : null;

    return h("div", { class: "card", id: "tgCard" },
      h("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap" },
        h("h3", { style: "margin:0" }, t("tg.title")),
        h("span", { class: `tg-mode ${live ? "live" : "dry"}`, id: "tgMode" }, live ? t("tg.live") : t("tg.dry"))),
      h("div", { class: "card-sub", style: "margin-top:4px" }, live
        ? (st.bot ? t("tg.liveBot", { bot: st.bot }) : st.bot_error ? t("error.generic", { msg: st.bot_error }) : t("tg.liveIntro"))
        : t("tg.dryIntro")),
      live ? h("div", { class: "btn-row", style: "margin-bottom:8px" },
        h("button", { class: "btn mini", type: "button", id: "tgCheck", disabled: tg.busy, onclick: () => loadTelegram({ check: true }) }, t("tg.check")),
        h("button", { class: "btn mini", type: "button", id: "tgFindChat", disabled: tg.busy,
          onclick: async () => { const r = await tgAction(() => api("/notify/chats")); if (r) { tg.chats = r.chats; renderAlertsPage(); } } }, t("tg.findChat"))) : null,
      h("div", { class: "form-row" },
        h("label", { class: "field" }, t("sub.name"), name),
        h("label", { class: "field" }, t("tg.chat"), chat),
        h("label", { class: "field" }, t("tg.scope"), scope),
        h("label", { class: "field" }, t("sub.level"), lvl),
        h("label", { class: "field" }, t("tg.lang"), lang),
        h("button", { class: "btn primary", type: "button", id: "tgAdd", disabled: tg.busy, onclick: add }, t("sub.add"))),
      h("div", { class: "small muted" }, t("tg.chatHelp")),
      chats,
      err,
      list,
      h("div", { class: "btn-row", style: "margin-top:10px" },
        h("button", { class: "btn", type: "button", id: "tgPreviewBtn", disabled: tg.busy || !tg.subs.length,
          onclick: async () => { const r = await tgAction(() => apiPost("/notify/run", { date: S.date, send: false })); if (r) { tg.preview = r; renderAlertsPage(); } } },
          t("tg.preview", { date: fmtShort(S.date) })),
        sendBtn),
      preview);
  }

  // Telegram sends recorded on the server for this alert episode.
  function tgSent(a) {
    return S.tg.log.filter((e) => e.ok && e.cell_id === a.cell_id && (e.first_date === a.first_date || e.alert_date >= a.first_date));
  }

  // ---------- live accuracy (feature 4) ----------
  const ACC_WINDOWS = [30, 60, 90, 180, 365];

  async function loadAccuracy() {
    if (!S.meta || !S.date) return;
    const a = S.acc;
    const q = new URLSearchParams({ end: S.date, days: String(a.days) });
    if (a.province) q.set("province", a.province);
    const key = q.toString();
    if (a.key === key && a.data) {
      renderAccuracyPage();
      return;
    }
    const token = ++S.tokens.acc;
    Object.assign(a, { key, data: null, error: null });
    renderAccuracyPage();
    try {
      const r = await api(`/verification?${key}`);
      if (token !== S.tokens.acc) return;
      a.data = r;
    } catch (err) {
      if (token !== S.tokens.acc) return;
      Object.assign(a, { error: err.message, key: null });
    }
    renderAccuracyPage();
  }

  function destroyAccCharts() {
    for (const c of S.acc.charts) c.destroy();
    S.acc.charts = [];
  }

  function renderAccuracyPage() {
    const page = clear($("accPage"));
    destroyAccCharts();
    if (!S.meta) return;
    const a = S.acc;
    page.appendChild(h("div", null,
      h("h2", null, t("acc.title")),
      h("div", { class: "muted", style: "margin-top:4px" }, t("acc.intro"))));
    const winSel = h("select", { id: "accDays", onchange: (e) => { a.days = Number(e.target.value); loadAccuracy(); } },
      ACC_WINDOWS.map((n) => h("option", { value: n, selected: n === a.days }, t("alerts.windowDays", { n }))));
    const provSel = h("select", { id: "accProv", onchange: (e) => { a.province = e.target.value; loadAccuracy(); } },
      provinceOptions(a.province, t("alerts.all")));
    page.appendChild(h("div", { class: "card filters" },
      h("label", { class: "field" }, t("acc.until"), h("input", { type: "text", value: fmtDate(S.date), readonly: true })),
      h("label", { class: "field" }, t("acc.window"), winSel),
      h("label", { class: "field" }, t("alerts.province"), provSel)));

    if (a.error) {
      page.appendChild(h("div", { class: "err-text" }, t("error.generic", { msg: a.error })));
      return;
    }
    const r = a.data;
    if (!r) {
      page.appendChild(h("div", { class: "muted" }, t("loading")));
      return;
    }
    const tot = r.totals;
    const ref = r.reference_test;
    page.appendChild(h("div", { class: "small muted", id: "accScope" },
      t("acc.scope", { start: fmtDate(r.start), end: fmtDate(r.evaluated_until || r.end), n: fmtNum(tot.n, 0) }),
      r.pending_days ? ` ${t("acc.pending", { n: r.pending_days, date: fmtDate(r.hotspots_until) })}` : ""));
    if (!tot.n) {
      page.appendChild(h("div", { class: "card muted" }, t("acc.none")));
      return;
    }
    const kpi = (cls, label, value, sub, refText) => h("div", { class: `kpi ${cls}` },
      h("div", { class: "l" }, label), h("div", { class: "v" }, value), h("div", { class: "s" }, sub),
      refText ? h("div", { class: "r" }, refText) : null);
    page.appendChild(h("div", { class: "kpis", id: "accKpis" },
      kpi("rec", t("acc.recall"), pct(tot.recall), t("acc.recallSub"), t("acc.ref", { v: pct(ref.recall) })),
      kpi("prec", t("acc.precision"), pct(tot.precision), t("acc.precisionSub"), t("acc.ref", { v: pct(ref.precision) })),
      kpi("lift", t("acc.lift"), tot.lift === null ? "–" : `${fmtNum(tot.lift, 1)}×`, t("acc.liftSub", { base: pct(tot.base_rate) }), null),
      kpi("rate", t("acc.rate"), pct(tot.alert_rate), t("acc.rateSub"), t("acc.ref", { v: pct(ref.alert_rate) }))));

    const cm = h("div", { class: "cm" },
      h("div", { class: "cm-cell tp" }, h("b", null, fmtNum(tot.tp, 0)), h("span", null, t("acc.tp"))),
      h("div", { class: "cm-cell fp" }, h("b", null, fmtNum(tot.fp, 0)), h("span", null, t("acc.fp"))),
      h("div", { class: "cm-cell fn" }, h("b", null, fmtNum(tot.fn, 0)), h("span", null, t("acc.fn"))),
      h("div", { class: "cm-cell tn" }, h("b", null, fmtNum(tot.tn, 0)), h("span", null, t("acc.tn"))));
    const cvDaily = h("canvas");
    page.appendChild(h("div", { class: "two-col" },
      h("div", { class: "card" }, h("h3", null, t("acc.cmTitle")), h("div", { class: "card-sub" }, t("acc.cmSub")), cm),
      h("div", { class: "card" }, h("h3", null, t("acc.dailyTitle")), h("div", { class: "card-sub" }, t("acc.dailySub")),
        h("div", { class: "chart-box" }, cvDaily))));

    const tbody = h("tbody");
    for (const p of r.provinces) {
      tbody.appendChild(h("tr", null,
        h("td", null, p.province), h("td", null, fmtNum(p.tp + p.fn, 0)), h("td", null, pct(p.recall)),
        h("td", null, pct(p.precision)), h("td", null, p.lift === null ? "–" : `${fmtNum(p.lift, 1)}×`)));
    }
    const cvRel = h("canvas");
    page.appendChild(h("div", { class: "two-col" },
      h("div", { class: "card" }, h("h3", null, t("acc.provTitle")),
        h("table", { class: "tbl", id: "accProvTbl" },
          h("thead", null, h("tr", null, [t("prov.name"), t("acc.colPos"), t("acc.recall"), t("acc.precision"), t("acc.lift")].map((x) => h("th", null, x)))),
          tbody)),
      h("div", { class: "card" }, h("h3", null, t("acc.relTitle")), h("div", { class: "card-sub" }, t("acc.relSub")),
        h("div", { class: "chart-box" }, cvRel))));
    if (r.start <= "2018-12-31") page.appendChild(h("div", { class: "banner warn", style: "border-radius:8px;border:1px solid var(--warn-line)" }, t("acc.trainWarn")));
    page.appendChild(h("div", { class: "card small muted" }, t("acc.method", { thr: pct(r.alert_threshold), h: r.horizon_days })));

    if (!window.Chart) return;
    const labels = r.daily.dates.map((d) => fmtShort(d));
    a.charts.push(new Chart(cvDaily, {
      type: "bar",
      data: {
        labels,
        datasets: [
          { label: t("acc.tp"), data: r.daily.tp, backgroundColor: "#2a9d8f", stack: "s" },
          { label: t("acc.fp"), data: r.daily.fp, backgroundColor: "#e9c46a", stack: "s" },
          { label: t("acc.fn"), data: r.daily.fn, backgroundColor: "#d7191c", stack: "s" },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        interaction: { mode: "index", intersect: false },
        plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } } },
        scales: {
          x: { stacked: true, ticks: { maxTicksLimit: 8, font: { size: 10 } }, grid: { display: false } },
          y: { stacked: true, beginAtZero: true, title: { display: true, text: t("acc.cells"), font: { size: 10 } } },
        },
      },
    }));
    const rel = r.reliability.filter((b) => b.n > 0);
    const binLabel = (b) => `${Math.round(b.lo * 100)}–${Math.round(b.hi * 100)}%`;
    a.charts.push(new Chart(cvRel, {
      type: "bar",
      data: {
        labels: rel.map(binLabel),
        datasets: [
          { label: t("acc.relModel"), data: rel.map((b) => b.p_mean), backgroundColor: "#7b2cbf" },
          { label: t("acc.relObs"), data: rel.map((b) => b.obs_rate), backgroundColor: "#ff8c42" },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        plugins: {
          legend: { labels: { boxWidth: 10, font: { size: 11 } } },
          tooltip: { callbacks: { afterBody: (items) => t("acc.relN", { n: fmtNum(rel[items[0].dataIndex].n, 0) }) } },
        },
        scales: {
          x: { title: { display: true, text: t("acc.relX"), font: { size: 10 } }, grid: { display: false } },
          y: { min: 0, max: 1, ticks: { callback: (v) => `${Math.round(v * 100)}%` } },
        },
      },
    }));
  }

  // ---------- analog-year finder (feature 7) ----------
  const ANALOG_COLORS = ["#184a37", "#2b6cb0", "#c07a00", "#b83b0e", "#525e58"];
  const OUTLOOK_COLOR = { much_above: "#a50026", above: "#f46d43", normal: "#5d6762", below: "#2166ac" };

  async function loadAnalog() {
    if (!S.meta || !S.date) return;
    const a = S.analog;
    const q = new URLSearchParams({ date: S.date, horizon: String(a.horizon), top: "3" });
    if (a.province) q.set("province", a.province);
    const key = q.toString();
    if (a.key === key && a.data) {
      renderAnalogPage();
      return;
    }
    const token = ++S.tokens.analog;
    Object.assign(a, { key, data: null, error: null });
    renderAnalogPage();
    try {
      const r = await api(`/analog?${key}`);
      if (token !== S.tokens.analog) return;
      a.data = r;
    } catch (err) {
      if (token !== S.tokens.analog) return;
      Object.assign(a, { error: err.message, key: null });
    }
    renderAnalogPage();
  }

  function destroyAnalogCharts() {
    for (const c of S.analog.charts) c.destroy();
    S.analog.charts = [];
  }

  function renderAnalogPage() {
    const page = clear($("analogPage"));
    destroyAnalogCharts();
    if (!S.meta) return;
    const a = S.analog;
    page.appendChild(h("div", null,
      h("h2", null, t("an.title")),
      h("div", { class: "muted", style: "margin-top:4px" }, t("an.intro"))));
    const provSel = h("select", { id: "anProv", onchange: (e) => { a.province = e.target.value; loadAnalog(); } },
      provinceOptions(a.province, t("alerts.all")));
    const hzSel = h("select", { id: "anHorizon", onchange: (e) => { a.horizon = Number(e.target.value); loadAnalog(); } },
      [30, 60, 90].map((n) => h("option", { value: n, selected: n === a.horizon }, t("tl.days", { n }))));
    page.appendChild(h("div", { class: "card filters" },
      h("label", { class: "field" }, t("hdr.date"), h("input", { type: "text", value: fmtDate(S.date), readonly: true })),
      h("label", { class: "field" }, t("alerts.province"), provSel),
      h("label", { class: "field" }, t("an.horizon"), hzSel)));
    if (a.error) {
      page.appendChild(h("div", { class: "err-text" }, t("error.generic", { msg: a.error })));
      return;
    }
    const r = a.data;
    if (!r) {
      page.appendChild(h("div", { class: "muted" }, t("loading")));
      return;
    }
    const hz = r.horizon;
    const key = `hot_${hz}`;
    const yearChip = (y, i) => h("span", { class: "an-chip", style: `border-color:${ANALOG_COLORS[i]}` },
      h("b", null, y.year), ` ${pct(y.similarity)}`);

    // Outlook.
    const o = r.outlook;
    const outlookBox = h("div", { class: "card an-outlook", id: "anOutlook", style: o ? `border-left:6px solid ${OUTLOOK_COLOR[o.category]}` : null },
      h("h3", null, t("an.outlookTitle", { date: fmtDate(r.date), scope: r.province || t("an.allKalimantan") })),
      h("div", { class: "an-chips" }, t("an.mostSimilar"), " ", r.analogs.map(yearChip)),
      o ? h("div", { class: "an-cat", style: `color:${OUTLOOK_COLOR[o.category]}` }, t(`an.cat.${o.category}`)) : null,
      o ? h("div", null, t("an.outlookText", {
        n: hz, med: fmtNum(o.median, 0), min: fmtNum(o.min, 0), max: fmtNum(o.max, 0),
        clim: fmtNum(o.clim_median, 0), pct: Math.round(o.percentile * 100),
      })) : h("div", { class: "muted" }, t("an.noOutlook")),
      r.actual_after[key] !== null ? h("div", { class: "an-actual", id: "anActual" },
        t("an.actual", { n: hz, v: fmtNum(r.actual_after[key], 0) })) : null);
    page.appendChild(outlookBox);

    // Today's signature.
    const st = r.state;
    const sig = (label, v) => h("div", { class: "kpi" }, h("div", { class: "l" }, label), h("div", { class: "v", style: "font-size:22px" }, v));
    page.appendChild(h("div", { class: "kpis an-sig", id: "anSig" },
      sig(t("an.sigDc"), fmtNum(st.dc, 0)),
      sig(t("an.sigHigh"), pct(st.dc_high)),
      sig(t("an.sigRain"), `${fmtNum(st.rain_30d, 0)} mm`),
      sig(t("an.sigOni"), `${st.oni > 0 ? "+" : ""}${fmtNum(st.oni, 2)}`),
      sig(t("an.sigHot"), fmtNum(st.hot_30d, 0))));

    const cvDc = h("canvas");
    const cvHot = h("canvas");
    page.appendChild(h("div", { class: "two-col" },
      h("div", { class: "card" }, h("h3", null, t("an.dcTitle")), h("div", { class: "card-sub" }, t("an.dcSub")), h("div", { class: "chart-box" }, cvDc)),
      h("div", { class: "card" }, h("h3", null, t("an.hotTitle", { n: hz })), h("div", { class: "card-sub" }, t("an.hotSub")), h("div", { class: "chart-box" }, cvHot))));

    // All candidate years.
    const tbody = h("tbody");
    r.years.forEach((y, i) => {
      const top = i < r.analogs.length;
      tbody.appendChild(h("tr", { class: top ? "an-top" : "" },
        h("td", null, top ? h("span", { class: "team-dot", style: `background:${ANALOG_COLORS[i]}` }, i + 1) : null, " ", h("b", null, y.year)),
        h("td", null, fmtDate(y.date), h("div", { class: "muted small" }, y.offset_days ? t("an.offset", { n: `${y.offset_days > 0 ? "+" : ""}${y.offset_days}` }) : t("an.sameDay"))),
        h("td", null, h("div", { class: "an-bar" }, h("span", { style: `width:${Math.round(y.similarity * 100)}%` })), pct(y.similarity)),
        h("td", null, fmtNum(y.state.dc, 0)),
        h("td", null, fmtNum(y.state.rain_30d, 0)),
        h("td", null, fmtNum(y.state.oni, 2)),
        h("td", null, fmtNum(y.state.hot_30d, 0)),
        h("td", { style: "font-weight:700" }, y.after[key] === null ? t("an.notYet") : fmtNum(y.after[key], 0)),
        h("td", null, h("button", { class: "btn mini", type: "button", "data-date": y.date,
          onclick: async () => { await setDate(y.date); go("peta"); } }, t("an.open")))));
    });
    page.appendChild(h("div", { class: "card" },
      h("h3", null, t("an.tableTitle")),
      h("div", { class: "table-wrap" }, h("table", { class: "tbl", id: "anTable" },
        h("thead", null, h("tr", null, [t("an.colYear"), t("an.colDate"), t("an.colSim"), "DC", t("an.colRain"), "ONI", t("an.colHotBefore"),
          t("an.colHotAfter", { n: hz }), ""].map((x) => h("th", null, x)))),
        tbody))));
    page.appendChild(h("div", { class: "card small muted" }, t("an.method", { w: r.method.search_days })));

    if (!window.Chart) return;
    const labels = r.charts.days;
    const dayZero = {
      id: "dayZero",
      afterDraw(chart) {
        const x = chart.scales.x.getPixelForValue(labels.indexOf(0));
        const { top, bottom } = chart.chartArea;
        const ctx = chart.ctx;
        ctx.save();
        ctx.strokeStyle = "rgba(0,0,0,0.45)";
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.lineTo(x, bottom);
        ctx.stroke();
        ctx.restore();
      },
    };
    const xAxis = { ticks: { maxTicksLimit: 9, font: { size: 10 }, callback: (v) => { const d = labels[v]; return d === 0 ? t("an.day0") : `${d > 0 ? "+" : ""}${d}`; } }, grid: { display: false } };
    const curLabel = fmtDate(r.date);
    a.charts.push(new Chart(cvDc, {
      type: "line",
      data: {
        labels,
        datasets: [
          ...r.charts.analogs.map((s, i) => ({ label: String(s.year), data: s.dc, borderColor: ANALOG_COLORS[i], borderWidth: 1.8, pointRadius: 0, spanGaps: true })),
          { label: curLabel, data: r.charts.current.dc, borderColor: "#1d2320", borderWidth: 3, pointRadius: 0, spanGaps: false },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
        plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } } },
        scales: { x: xAxis, y: { beginAtZero: true, title: { display: true, text: "DC", font: { size: 10 } } } },
      },
      plugins: [dayZero],
    }));
    // Cumulative hotspots from day 1 (the outlook horizon).
    const cum = (arr) => {
      let s = 0;
      return arr.map((v, i) => {
        if (labels[i] <= 0) return labels[i] === 0 ? 0 : null;
        if (v === null) return null;
        s += v;
        return s;
      });
    };
    a.charts.push(new Chart(cvHot, {
      type: "line",
      data: {
        labels,
        datasets: [
          ...r.charts.analogs.map((s, i) => ({ label: String(s.year), data: cum(s.hot), borderColor: ANALOG_COLORS[i], borderWidth: 1.8, pointRadius: 0 })),
          { label: t("an.actualLine", { date: curLabel }), data: cum(r.charts.current.hot), borderColor: "#1d2320", borderWidth: 3, borderDash: [6, 4], pointRadius: 0 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
        plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } } },
        // Category axis: a numeric min is looked up as a label value, so 0 means day 0.
        scales: { x: { ...xAxis, min: 0 }, y: { beginAtZero: true, title: { display: true, text: t("an.cumHot"), font: { size: 10 } } } },
      },
      plugins: [dayZero],
    }));
  }

  // ---------- daily situation report (feature 8) ----------
  const SVG_NS = "http://www.w3.org/2000/svg";

  function svgEl(tag, attrs, ...kids) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) el.setAttribute(k, String(v));
    for (const k of kids.flat()) if (k) el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
    return el;
  }

  // Static map for print: every cell as a dot (risk colour), red ring = alert, lon/lat grid lines.
  function sitrepMap(cells) {
    const W = 640, H = 470, pad = 28;
    const lats = cells.map((c) => c.lat), lons = cells.map((c) => c.lon);
    const x0 = Math.min(...lons) - 0.5, x1 = Math.max(...lons) + 0.5, y0 = Math.min(...lats) - 0.5, y1 = Math.max(...lats) + 0.5;
    const k = Math.min((W - 2 * pad) / (x1 - x0), (H - 2 * pad) / (y1 - y0));
    const X = (lon) => pad + (lon - x0) * k, Y = (lat) => H - pad - (lat - y0) * k;
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", class: "sr-map", role: "img", "aria-label": t("sr.mapTitle") });
    svg.appendChild(svgEl("rect", { x: 0, y: 0, width: W, height: H, fill: "#f4f7fb" }));
    for (let lo = Math.ceil(x0); lo <= x1; lo += 2) {
      svg.appendChild(svgEl("line", { x1: X(lo), x2: X(lo), y1: pad / 2, y2: H - pad, stroke: "#d5dde3", "stroke-width": 0.7 }));
      svg.appendChild(svgEl("text", { x: X(lo), y: H - 8, "font-size": 10, "text-anchor": "middle", fill: "#5d6762" }, `${lo}°E`));
    }
    for (let la = Math.ceil(y0); la <= y1; la += 2) {
      svg.appendChild(svgEl("line", { x1: pad, x2: W - pad / 2, y1: Y(la), y2: Y(la), stroke: "#d5dde3", "stroke-width": 0.7 }));
      svg.appendChild(svgEl("text", { x: 4, y: Y(la) + 3, "font-size": 10, fill: "#5d6762" }, `${la}°`));
    }
    const r = Math.max(3, k * 0.22);
    const order = [...cells].sort((a, b) => (a.alert - b.alert) || (a.p - b.p));
    for (const c of order) {
      svg.appendChild(svgEl("circle", { cx: X(c.lon), cy: Y(c.lat), r, fill: LEVEL_COLOR[c.risk_level], stroke: "#fff", "stroke-width": 0.8, class: "sr-cell" }));
      if (c.alert) svg.appendChild(svgEl("circle", { cx: X(c.lon), cy: Y(c.lat), r: r + 2.5, fill: "none", stroke: "#d7191c", "stroke-width": 1.6, class: "sr-alert" }));
    }
    return svg;
  }

  function trendText(now, before) {
    if (now === null || now === undefined || before === null || before === undefined) return "";
    const d = now - before;
    if (d === 0) return ` (${t("sr.same")})`;
    return ` (${d > 0 ? "+" : ""}${fmtNum(d, 0)} ${t("sr.vs")})`;
  }

  async function openSitrep(province) {
    const w = window.open("", "_blank");
    if (!w) {
      toast(t("print.blocked"));
      return;
    }
    w.document.title = t("sr.title");
    w.document.body.textContent = t("loading");
    let r;
    try {
      const q = new URLSearchParams({ date: S.date });
      if (province) q.set("province", province);
      r = await api(`/sitrep?${q.toString()}`);
    } catch (err) {
      w.document.body.textContent = t("error.generic", { msg: err.message });
      return;
    }
    w.document.body.textContent = "";
    fillSitrep(w, r);
  }

  function fillSitrep(w, r) {
    const doc = w.document;
    const scope = r.province || t("an.allKalimantan");
    const T = r.today, Y = r.yesterday;
    const kv = (label, value, note) => h("tr", null, h("th", null, label), h("td", null, value, note ? h("span", { class: "muted" }, note) : null));
    const nodes = [];
    nodes.push(h("div", { class: "sr-head" },
      h("div", null,
        h("h1", null, `${t("app.short")}: ${t("sr.title")}`),
        h("div", { class: "muted" }, `${scope} · ${t("sr.dataDate")} ${fmtDate(r.date)} · ${t("sr.printed")} ${fmtDateTime(new Date().toISOString())}`)),
      h("button", { type: "button", onclick: () => w.print() }, t("sr.print"))));
    if (r.sample !== "live") nodes.push(h("div", { class: "sr-note" }, t(`sample.${r.sample}`)));

    // Key facts.
    const lvlTxt = `${t("level.Tinggi")} ${T.Tinggi} · ${t("level.Sedang")} ${T.Sedang} · ${t("level.Rendah")} ${T.Rendah}`;
    const ab = r.alerts.by_level;
    nodes.push(h("h2", null, t("sr.keyTitle")));
    nodes.push(h("table", { class: "kv", id: "srKey" }, h("tbody", null,
      kv(t("sr.cells"), `${T.cells} · ${lvlTxt}`),
      kv(t("sr.alertsActive"), `${r.alerts.active} (${classLabel("Critical")} ${ab.Critical}, ${classLabel("High")} ${ab.High}, ${classLabel("Medium")} ${ab.Medium})`,
        trendText(r.alerts.active, Y ? Y.alert : null)),
      kv(t("sr.alertsNew"), String(r.alerts.new)),
      kv(t("sr.pMean"), pct(T.p_mean), Y ? ` (${t("sr.yesterday")} ${pct(Y.p_mean)})` : null),
      kv(t("sr.dcMean"), fmtNum(T.dc_mean, 0), r.week_ago ? ` (${t("sr.weekAgo")} ${fmtNum(r.week_ago.dc_mean, 0)})` : null),
      kv(t("sr.dcFc"), r.dc_forecast ? r.dc_forecast.map((v, i) => `${fmtShort(addDays(r.date, i + 1))}: ${fmtNum(v, 0)}`).join(" · ") : "–"),
      kv(t("sr.hot7"), r.hotspots.last7 === null ? t("sr.hotNA", { date: fmtDate(r.hotspots_until) }) : fmtNum(r.hotspots.last7, 0),
        r.hotspots.last7 !== null && r.hotspots.prev7 !== null ? trendText(r.hotspots.last7, r.hotspots.prev7).replace(t("sr.vs"), t("sr.vsWeek")) : null),
      r.analog ? kv(t("sr.analog"), r.analog.years.map((y) => `${y.year} (${pct(y.similarity)})`).join(", "),
        r.analog.outlook ? ` · ${t(`an.cat.${r.analog.outlook.category}`)} (${t("sr.analogMed", { n: fmtNum(r.analog.outlook.median, 0) })})` : null) : null,
      kv(t("sr.accuracy"), r.verification.n ? `${t("acc.recall")} ${pct(r.verification.recall)} · ${t("acc.precision")} ${pct(r.verification.precision)}` : "–",
        r.verification.n ? ` (${fmtDate(r.verification.start)} – ${fmtDate(r.verification.evaluated_until)})` : null))));

    // Map.
    nodes.push(h("h2", null, t("sr.mapTitle")));
    nodes.push(h("div", { class: "sr-mapbox" }, sitrepMap(r.map),
      h("div", { class: "sr-legend" },
        ["Rendah", "Sedang", "Tinggi"].map((l) => h("span", null, h("i", { style: `background:${LEVEL_COLOR[l]}` }), levelLabel(l))),
        h("span", null, h("i", { class: "ring" }), t("legend.alert")))));

    // Active alerts.
    nodes.push(h("h2", null, t("sr.alertsTitle", { n: r.alerts.active })));
    if (r.alerts.list.length) {
      nodes.push(h("table", { id: "srAlerts" },
        h("thead", null, h("tr", null, ["#", t("patrol.colPlace"), t("sr.colLevel"), t("layer.prob"), t("sr.colSince"), t("feat.peat_frac"), t("sr.colAction")].map((x) => h("th", null, x)))),
        h("tbody", null, r.alerts.list.map((a, i) => h("tr", null,
          h("td", null, i + 1),
          h("td", null, placeName(a), h("div", { class: "muted" }, `${a.lat.toFixed(2)}, ${a.lon.toFixed(2)}`)),
          h("td", null, classLabel(a.level)),
          h("td", null, pct(a.p_peak)),
          h("td", null, fmtDate(a.first_date), a.first_date === r.date ? h("b", null, ` ${t("sr.newTag")}`) : null),
          h("td", null, `${fmtNum(a.peat_frac, 0)}%`),
          h("td", null, t(`action.${a.level}`)))))));
      if (r.alerts.more) nodes.push(h("div", { class: "muted" }, t("sr.more", { n: r.alerts.more })));
    } else nodes.push(h("div", { class: "muted" }, t("alerts.none")));

    // Provinces and areas.
    nodes.push(h("h2", null, t("prov.title")));
    nodes.push(h("table", { id: "srProvTable" },
      h("thead", null, h("tr", null, [t("prov.name"), t("prov.cells"), t("prov.high"), t("prov.alerts"), t("prov.pmean")].map((x) => h("th", null, x)))),
      h("tbody", null, r.provinces.map((p) => h("tr", null, h("td", null, p.province), h("td", null, p.cells), h("td", null, p.tinggi), h("td", null, p.alerts), h("td", null, pct(p.p_mean)))))));
    if (r.top_areas.length) {
      nodes.push(h("h2", null, t("rank.title")));
      nodes.push(h("ol", { id: "srAreas" }, r.top_areas.map((a) => h("li", null,
        `${placeName(a)} · ${t("rank.cells", { n: a.cells })}${a.alerts ? ` · ${t("rank.alerts", { n: a.alerts })}` : ""} · ${pct(a.p_max)}`))));
    }
    nodes.push(h("h2", null, t("sr.notesTitle")));
    nodes.push(h("ul", { class: "muted" },
      h("li", null, t("sr.note1", { thr: pct(r.alert_threshold) })),
      h("li", null, t("banner.resolution")),
      h("li", null, t("sr.note3", { data: fmtDate(r.data_until), hot: fmtDate(r.hotspots_until) })),
      h("li", null, t("action.note"))));

    const style = doc.createElement("style");
    style.textContent = `body{font-family:"Segoe UI",Arial,sans-serif;font-size:12px;color:#1d2320;margin:24px;max-width:900px}
      h1{font-size:19px;margin:0 0 4px}h2{font-size:14px;margin:18px 0 6px;border-bottom:2px solid #1f5c45;padding-bottom:3px}
      table{width:100%;border-collapse:collapse}th,td{border:1px solid #ccc;padding:4px 6px;text-align:left;vertical-align:top}
      th{background:#f1f3f2}table.kv th{width:30%}.muted{color:#5d6762}ol{margin:0;padding-left:20px}
      .sr-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
      .sr-head button{font:inherit;padding:6px 14px;border:1px solid #1f5c45;background:#1f5c45;color:#fff;border-radius:6px;cursor:pointer}
      .sr-note{margin-top:8px;padding:6px 10px;background:#fff4d6;border:1px solid #e9c46a;border-radius:6px}
      .sr-mapbox{border:1px solid #ccc;border-radius:6px;padding:6px}.sr-map{display:block;max-height:430px}
      .sr-legend{display:flex;gap:14px;flex-wrap:wrap;margin-top:4px}.sr-legend i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:5px;vertical-align:-1px}
      .sr-legend i.ring{background:none;border:2px solid #d7191c;width:8px;height:8px}
      @page{size:A4;margin:14mm}@media print{body{margin:0}.sr-head button{display:none}h2{break-after:avoid}tr{break-inside:avoid}.sr-mapbox{break-inside:avoid}}`;
    doc.head.appendChild(style);
    for (const n of nodes) doc.body.appendChild(doc.importNode(n, true));
    // importNode does not copy listeners: wire the print button again.
    const btn = doc.querySelector(".sr-head button");
    if (btn) btn.addEventListener("click", () => w.print());
    w.__sitrep = r;
  }

  // ---------- model page ----------
  async function loadModelInfo() {
    if (!S.modelInfo) {
      renderModelPage();
      try {
        S.modelInfo = await api("/model/info");
      } catch (err) {
        S.modelInfo = { error: err.message };
      }
    }
    renderModelPage();
  }

  function renderModelPage() {
    const page = clear($("modelPage"));
    page.appendChild(h("div", null, h("h2", null, t("model.title")), h("div", { class: "muted", style: "margin-top:4px" }, t("model.intro"))));
    const m = S.modelInfo;
    if (!m) {
      page.appendChild(h("div", { class: "muted" }, t("loading")));
      return;
    }
    if (m.error) {
      page.appendChild(h("div", { class: "err-text" }, t("error.generic", { msg: m.error })));
      return;
    }
    const f3 = (v) => (v === null || v === undefined ? "–" : Number(v).toFixed(3));
    const table = (head, rows) => h("table", { class: "tbl" },
      h("thead", null, h("tr", null, head.map((x) => h("th", null, x)))),
      h("tbody", null, rows.map((r) => h("tr", null, r.map((x) => h("td", null, x))))));

    const members = (m.M1.members || []).map((x) => MEMBER_NAMES[x] || x).join(" + ");
    const m1 = h("div", { class: "card" },
      h("h3", null, t("model.m1")),
      h("div", { class: "card-sub" }, t("model.m1d", { members })),
      table([t("model.macroF1"), t("model.val"), t("model.test")], [
        [t("model.model"), f3(m.M1.val_macro_f1), f3(m.M1.test_macro_f1)],
        [t("model.persistence"), f3(m.M1.baseline_persistence_val), f3(m.M1.baseline_persistence_test)],
      ]));

    const mo = m.M2.test_model_only;
    const cl = m.M2.baseline_climatology_test;
    const ta = m.M2.test_alert;
    const m2 = h("div", { class: "card" },
      h("h3", null, t("model.m2")),
      h("div", { class: "card-sub" }, t("model.m2d")),
      table([t("model.metric"), t("model.model"), t("model.climatology")], [
        [t("model.prAuc"), f3(mo.pr_auc), f3(cl.pr_auc)],
        [t("model.rocAuc"), f3(mo.roc_auc), f3(cl.roc_auc)],
        [t("model.brier"), f3(mo.brier), f3(cl.brier)],
      ]),
      h("h3", { style: "margin-top:12px" }, t("model.alertTitle")),
      h("div", { class: "kv" }, h("span", null, t("model.alertRule")), h("b", null, `p ≥ ${m.M2.alert_threshold.toFixed(4)}`)),
      h("div", { class: "kv" }, h("span", null, t("model.recall")), h("b", null, pct(ta.recall))),
      h("div", { class: "kv" }, h("span", null, t("model.precision")), h("b", null, pct(ta.precision))),
      h("div", { class: "kv" }, h("span", null, t("model.alertRate")), h("b", null, pct(ta.alert_rate))));

    const mae = m.M3.test_mae_per_horizon;
    const m3 = h("div", { class: "card" },
      h("h3", null, t("model.m3")),
      h("div", { class: "card-sub" }, t("model.m3d")),
      table([t("model.horizon"), `${t("model.maeDc")} ${t("model.gru")}`, `${t("model.maeDc")} ${t("model.persist")}`],
        mae.gru.map((g, i) => [`+${i + 1}`, fmtNum(g[0], 2), fmtNum(mae.persistence[i][0], 2)])));

    page.appendChild(h("div", { class: "model-grid" }, m1, m2, m3));
    page.appendChild(h("div", { class: "two-col" },
      h("div", { class: "card" }, h("h3", null, t("model.pipeline")),
        h("ol", { class: "plain" }, ["pipe1", "pipe2", "pipe3", "pipe4"].map((k) => h("li", null, t(`model.${k}`))))),
      h("div", { class: "card" }, h("h3", null, t("model.limits")),
        h("ul", { class: "plain" }, ["lim7", "lim1", "lim2", "lim3", "lim4", "lim5", "lim6"].map((k) => h("li", null, t(`model.${k}`)))))));
    page.appendChild(h("div", { class: "card" }, h("h3", null, t("model.sdg")), h("p", { style: "margin:0" }, t("model.sdgText"))));
  }

  // ---------- about page ----------
  function renderAbout() {
    const page = clear($("aboutPage"));
    page.appendChild(h("div", null, h("h2", null, t("about.title")), h("p", { class: "muted" }, t("about.text"))));
    page.appendChild(h("div", { class: "card" }, h("h3", null, t("about.team")),
      h("div", { class: "team" }, TEAM.map((n) => h("div", { class: "member" }, n)))));
    page.appendChild(h("div", { class: "card" }, h("h3", null, t("about.data")),
      h("ul", { class: "plain" }, ["power", "firms", "oni", "peat", "bmkg", "bound", "osm"].map((k) => h("li", null, t(`credit.${k}`))))));
    page.appendChild(h("div", { class: "card" }, h("h3", null, t("about.disclaimer")), h("p", { style: "margin:0" }, t("about.disclaimerText"))));
    page.appendChild(h("div", null, h("a", { href: "/dev.html" }, t("about.dev"))));
  }

  // ---------- language ----------
  function renderAll() {
    applyStatic();
    renderHeader();
    renderBanners();
    renderMapCtl();
    renderLegend();
    renderSampleNote();
    renderSide();
    if (S.cellId) renderDrawer();
    renderPlayer();
    if (S.route === "peringatan") renderAlertsPage();
    if (S.route === "akurasi") renderAccuracyPage();
    if (S.route === "analog") renderAnalogPage();
    if (S.route === "model") renderModelPage();
    if (S.route === "tentang") renderAbout();
  }

  // ---------- init ----------
  function bindHeader() {
    $("langBtn").addEventListener("click", () => {
      S.lang = S.lang === "id" ? "en" : "id";
      lsSet(LS.lang, S.lang);
      renderAll();
    });
    $("datePick").addEventListener("change", (e) => setDate(e.target.value));
    $("prevDay").addEventListener("click", () => S.date && setDate(addDays(S.date, -1)));
    $("nextDay").addEventListener("click", () => S.date && setDate(addDays(S.date, 1)));
    $("latestBtn").addEventListener("click", () => S.meta && setDate(S.meta.date_max));
    $("exampleSel").addEventListener("change", (e) => {
      const v = e.target.value;
      e.target.value = "";
      if (v) setDate(v);
    });
    document.querySelectorAll(".tab").forEach((a) => a.addEventListener("click", (e) => {
      e.preventDefault();
      go(a.dataset.route);
    }));
    window.addEventListener("hashchange", onHashChange);
    // Keep the drawer just below the header, whatever height the header wraps to.
    const setHdr = () => document.documentElement.style.setProperty("--hdr", `${document.querySelector(".app-header").offsetHeight}px`);
    setHdr();
    window.addEventListener("resize", setHdr);
    document.addEventListener("keydown", (e) => {
      if (S.area.drawing && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement && document.activeElement.tagName)) {
        if (e.key === "Backspace") { e.preventDefault(); undoPoint(); return; }
        if (e.key === "Enter") { e.preventDefault(); finishDraw(); return; }
      }
      if (e.key !== "Escape") return;
      if (S.area.drawing) cancelDraw();
      else if ($("modalRoot").firstChild) closeModal();
      else if (S.cellId) closeDrawer(false);
      else if (S.tl.open) closePlayer();
    });
  }

  async function init() {
    const saved = lsGet(LS.lang, "id");
    S.lang = saved === "en" ? "en" : "id";
    S.base = lsGet(LS.base, "street");
    applyStatic();
    bindHeader();
    if (!initMap()) S.mapError = true;
    renderMapCtl();
    renderLegend();
    try {
      S.meta = await api("/meta");
    } catch (err) {
      S.error = err.status === 503 ? "notReady" : "down";
      renderBanners();
      renderSide();
      return;
    }
    const p = parseHash();
    S.route = p.route;
    S.date = validDate(p.d) ? p.d : S.meta.date_max;
    S.cellId = p.c || null;
    S.sideMode = p.panel;
    const savedAreas = lsGet(LS.areas, []);
    S.area.list = Array.isArray(savedAreas) ? savedAreas.filter((a) => a && a.id && a.geometry && a.name) : [];
    if (p.a && S.area.list.some((x) => x.id === p.a)) S.area.activeId = p.a;
    else if (S.area.list.length) S.area.activeId = S.area.list[S.area.list.length - 1].id;
    writeHash(false);
    showView();
    renderBanners();
    await loadDate();
  }

  init();
})();
