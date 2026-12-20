import { useEffect, useRef } from "react";
import L from "leaflet";
import { fmtNum, pct, placeName } from "@/lib/api";
import { CLASS_COLOR, LEVEL_COLOR, dcClass, deltaColor, pColor, teamColor } from "@/lib/colors";
import { areaBounds } from "@/lib/geo";
import { translate, type Lang } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import type {
  AreaResponse,
  BasemapKind,
  HotspotsResponse,
  LayerKind,
  PatrolResponse,
  RiskCell,
  RiskResponse,
  SavedArea,
  SideMode,
  SimCellResult,
  SimResponse,
} from "@/types/peatfire";

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
const CARTO = "https://{s}.basemaps.cartocdn.com";

function getBasemapSpec(kind: BasemapKind, isDark: boolean) {
  if (kind === "satellite") {
    return {
      url: `${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`,
      labels: `${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`,
      max: 18,
      attr: "Tiles &copy; Esri, Maxar, Earthstar Geographics, GIS User Community",
    };
  }
  if (kind === "light") {
    if (isDark) {
      return {
        url: `${CARTO}/dark_all/{z}/{x}/{y}{r}.png`,
        labels: undefined,
        max: 18,
        attr: "&copy; OpenStreetMap contributors &copy; CARTO",
      };
    }
    return {
      url: `${ESRI}/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`,
      labels: `${ESRI}/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}`,
      max: 16,
      attr: "Tiles &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors",
    };
  }
  return {
    url: `${ESRI}/World_Street_Map/MapServer/tile/{z}/{y}/{x}`,
    labels: undefined,
    max: 18,
    attr: "Tiles &copy; Esri, HERE, Garmin, USGS, &copy; OpenStreetMap contributors",
  };
}

interface MapCanvasProps {
  lang: Lang;
  visible: boolean;
  basemap: BasemapKind;
  layer: LayerKind;
  horizon: number;
  showGrid: boolean;
  showPeat: boolean;
  showHotspots: boolean;
  sideMode: SideMode;
  risk: RiskResponse | null;
  hotspots: HotspotsResponse | null;
  selectedCellId: string | null;
  simResult: SimResponse | null;
  patrolResult: PatrolResponse | null;
  activeArea: SavedArea | null;
  areaResult: AreaResponse | null;
  drawingPts: Array<[number, number]> | null;
  tlCells: RiskCell[] | null;
  tlHotPoints: Array<[number, number]> | null;
  tlOpen: boolean;
  panTargetId: string | null;
  fitAreaNonce: number;
  fitIslandNonce: number;
  onSelectCell: (cellId: string) => void;
  onAddDrawPoint: (lat: number, lon: number) => void;
  onFinishDraw: () => void;
}

function cellBounds(c: { lat: number; lon: number }): L.LatLngBoundsExpression {
  return [[c.lat - 0.25, c.lon - 0.25], [c.lat + 0.25, c.lon + 0.25]];
}

export function MapCanvas({
  lang,
  visible,
  basemap,
  layer,
  horizon,
  showGrid,
  showPeat,
  showHotspots,
  sideMode,
  risk,
  hotspots,
  selectedCellId,
  simResult,
  patrolResult,
  activeArea,
  areaResult,
  drawingPts,
  tlCells,
  tlHotPoints,
  tlOpen,
  panTargetId,
  fitAreaNonce,
  fitIslandNonce,
  onSelectCell,
  onAddDrawPoint,
  onFinishDraw,
}: MapCanvasProps) {
  const { resolvedTheme } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const fittedRef = useRef(false);
  const layersRef = useRef<{
    base: L.TileLayer[];
    grid: L.LayerGroup;
    peat: L.LayerGroup;
    hl: L.LayerGroup;
    hover: L.LayerGroup;
    marker: L.LayerGroup;
    hot: L.LayerGroup;
    tlHot: L.LayerGroup;
    route: L.LayerGroup;
    area: L.LayerGroup;
    draw: L.LayerGroup;
    pf: Record<string, L.Renderer>;
  } | null>(null);
  const rectsRef = useRef<Map<string, { cell: RiskCell; marker: L.CircleMarker; pulse: L.CircleMarker | null; rect: L.Rectangle }>>(new Map());

  const callbacksRef = useRef({ onSelectCell, onAddDrawPoint, onFinishDraw, isDrawing: false });
  callbacksRef.current = {
    onSelectCell,
    onAddDrawPoint,
    onFinishDraw,
    isDrawing: drawingPts !== null,
  };

  const t = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);

  // Initialize Leaflet once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, { zoomControl: false, minZoom: 5, maxZoom: 13 });
    L.control.zoom({ position: "topright" }).addTo(map);
    L.control.scale({ position: "bottomright", imperial: false }).addTo(map);

    const pane = (name: string, z: number, mouse: boolean) => {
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

    const pf = {
      grid: L.canvas({ pane: "grid", padding: 0.3 }),
      peat: L.canvas({ pane: "peat", padding: 0.3 }),
      hl: L.svg({ pane: "hl" }),
      routes: L.svg({ pane: "routes", padding: 0.3 }),
      area: L.svg({ pane: "area", padding: 0.3 }),
      markers: L.svg({ pane: "markers", padding: 0.3 }),
      hot: L.canvas({ pane: "hot", padding: 0.3 }),
    };

    const grid = L.layerGroup().addTo(map);
    const peat = L.layerGroup();
    const hl = L.layerGroup().addTo(map);
    const hover = L.layerGroup().addTo(map);
    const marker = L.layerGroup().addTo(map);
    const hot = L.layerGroup().addTo(map);
    const tlHot = L.layerGroup().addTo(map);
    const route = L.layerGroup().addTo(map);
    const area = L.layerGroup().addTo(map);
    const draw = L.layerGroup().addTo(map);

    layersRef.current = { base: [], grid, peat, hl, hover, marker, hot, tlHot, route, area, draw, pf };
    mapRef.current = map;

    map.on("click", (e) => {
      if (callbacksRef.current.isDrawing) {
        callbacksRef.current.onAddDrawPoint(e.latlng.lat, e.latlng.lng);
      }
    });
    map.on("dblclick", () => {
      if (callbacksRef.current.isDrawing) {
        callbacksRef.current.onFinishDraw();
      }
    });
    map.on("zoomend", () => {
      const z = map.getZoom();
      for (const e of rectsRef.current.values()) {
        const base = z <= 5 ? 3.5 : z <= 6 ? 5 : z <= 7 ? 7 : 9;
        const alertHit = Boolean(e.pulse);
        let boost = 0;
        if (alertHit) boost = 3;
        else if (e.cell.risk_level === "Tinggi" || e.cell.p_hotspot >= 0.2) boost = 2;
        else if (e.cell.risk_level === "Sedang" || e.cell.p_hotspot >= 0.1) boost = 1;
        const r = base + boost;
        e.marker.setRadius(r);
        if (e.pulse) e.pulse.setRadius(r + 4);
      }
    });
    map.setView([0.25, 114], 6);

    return () => {
      map.remove();
      mapRef.current = null;
      layersRef.current = null;
      fittedRef.current = false;
    };
  }, []);

  // Invalidate size when view becomes visible
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !visible) return;
    const id = setTimeout(() => {
      map.invalidateSize();
      if (!fittedRef.current && map.getSize().x > 0) {
        map.fitBounds([[-4.0, 108.5], [4.5, 119.5]]);
        fittedRef.current = true;
      }
    }, 50);
    return () => clearTimeout(id);
  }, [visible]);

  // Basemap + theme tiles
  useEffect(() => {
    const map = mapRef.current;
    const L_ = layersRef.current;
    if (!map || !L_) return;
    L_.base.forEach((l) => map.removeLayer(l));
    const b = getBasemapSpec(basemap, resolvedTheme === "dark");
    const next = [L.tileLayer(b.url, { maxZoom: b.max, attribution: b.attr })];
    if (b.labels) next.push(L.tileLayer(b.labels, { maxZoom: b.max, pane: "labels" }));
    next.forEach((l) => l.addTo(map));
    L_.base = next;
  }, [basemap, resolvedTheme]);

  // Drawing mode cursor + double-click zoom lock
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const el = map.getContainer();
    if (drawingPts !== null) {
      map.doubleClickZoom.disable();
      el.classList.add("drawing");
    } else {
      map.doubleClickZoom.enable();
      el.classList.remove("drawing");
    }
  }, [drawingPts !== null]);

  // Time-lapse mode map class & hotspot layer visibility
  useEffect(() => {
    const map = mapRef.current;
    const L_ = layersRef.current;
    if (!map || !L_) return;
    const el = map.getContainer();
    if (tlOpen) {
      el.classList.add("tl-on");
      if (map.hasLayer(L_.hot)) map.removeLayer(L_.hot);
    } else {
      el.classList.remove("tl-on");
      L_.tlHot.clearLayers();
      if (!map.hasLayer(L_.hot)) L_.hot.addTo(map);
    }
  }, [tlOpen]);

  // Draw cells (markers, grid squares, peat overlay, pulse)
  useEffect(() => {
    const map = mapRef.current;
    const L_ = layersRef.current;
    if (!map || !L_) return;

    L_.grid.clearLayers();
    L_.marker.clearLayers();
    L_.peat.clearLayers();
    rectsRef.current.clear();

    const simActive = sideMode === "sim" && simResult !== null && !tlOpen;
    const simByCell = new Map<string, SimCellResult>();
    if (simActive && simResult) {
      for (const sc of simResult.cells) simByCell.set(sc.cell_id, sc);
    }

    const sourceCells = tlOpen && tlCells ? tlCells : risk ? risk.cells : [];
    if (!sourceCells.length) return;

    const z = map.getZoom();
    const baseR = z <= 5 ? 3.5 : z <= 6 ? 5 : z <= 7 ? 7 : 9;

    const fillFor = (c: RiskCell, sc?: SimCellResult) => {
      if (simActive && sc) {
        if (layer === "delta") return deltaColor(sc.dp);
        if (layer === "prob") return pColor(sc.scen.p_hotspot);
        if (layer === "dc") return CLASS_COLOR[dcClass(sc.scen.dc)];
        return LEVEL_COLOR[sc.scen.risk_level];
      }
      if (layer === "prob") return pColor(c.p_hotspot);
      if (layer === "dc") {
        const v = tlOpen ? c.dc : horizon > 0 && c.dc_forecast ? c.dc_forecast[horizon - 1] : c.dc;
        return v === null || v === undefined ? "#9aa3a0" : CLASS_COLOR[dcClass(v)];
      }
      return LEVEL_COLOR[c.risk_level];
    };

    const tooltipHtml = (c: RiskCell, sc?: SimCellResult) => {
      if (simActive && sc) {
        return `<div class="cell-tip"><b>${placeName(c)}</b><div>${t("sim.tipHead", { date: simResult?.end_date || "" })}</div><div>${t("drawer.riskTitle")}: ${t(`level.${sc.base.risk_level}`)} → <b>${t(`level.${sc.scen.risk_level}`)}</b></div><div>${t("layer.prob")}: ${pct(sc.base.p_hotspot)} → <b>${pct(sc.scen.p_hotspot)}</b> (${sc.dp >= 0 ? "+" : ""}${Math.round(sc.dp * 100)} ${t("sim.points")})</div></div>`;
      }
      const dcV = tlOpen ? c.dc : horizon > 0 && c.dc_forecast ? c.dc_forecast[horizon - 1] : c.dc;
      return `<div class="cell-tip"><b>${placeName(c)}</b><div>${t("drawer.riskTitle")}: <b>${t(`level.${c.risk_level}`)}</b> · ${pct(c.p_hotspot)}</div><div>DC: <b>${dcV !== null && dcV !== undefined ? fmtNum(dcV, 0) : "–"}</b> · ${t("drawer.peat", { pct: fmtNum(c.peat_frac, 0) })}</div>${c.alert ? `<div style="color:#a50026;font-weight:700">${t("drawer.alertOn")}</div>` : ""}</div>`;
    };

    const sorted = [...sourceCells].sort((a, b) => Number(a.alert) - Number(b.alert) || a.p_hotspot - b.p_hotspot);
    for (const c of sorted) {
      const sc = simByCell.get(c.cell_id);
      const isAlert = simActive && sc ? sc.scen.alert : c.alert;
      const effRisk = simActive && sc ? sc.scen.risk_level : c.risk_level;
      const effP = simActive && sc ? sc.scen.p_hotspot : c.p_hotspot;
      const sel = c.cell_id === selectedCellId;
      const boost = isAlert ? 3 : effRisk === "Tinggi" || effP >= 0.2 ? 2 : effRisk === "Sedang" || effP >= 0.1 ? 1 : 0;
      const r = baseR + boost;
      const fill = fillFor(c, sc);

      const gridRect = L.rectangle(cellBounds(c), {
        renderer: L_.pf.grid,
        color: "#ffffff",
        weight: 0.5,
        opacity: 0.7,
        fillColor: fill,
        fillOpacity: 0.3,
      }).addTo(L_.grid);

      let pulse: L.CircleMarker | null = null;
      if (isAlert && !(layer === "dc" && horizon > 0)) {
        pulse = L.circleMarker([c.lat, c.lon], {
          renderer: L_.pf.markers,
          interactive: false,
          radius: r + 4,
          color: "#d7191c",
          weight: 2.5,
          fill: false,
          className: "pf-pulse",
        }).addTo(L_.marker);
      }

      const marker = L.circleMarker([c.lat, c.lon], {
        renderer: L_.pf.markers,
        radius: r,
        color: sel ? "#00a6d6" : "#ffffff",
        weight: sel ? 2.5 : 1.5,
        fillColor: fill,
        fillOpacity: 0.92,
      }).addTo(L_.marker);

      const tip = tooltipHtml(c, sc);
      [marker, gridRect].forEach((lyr) => {
        lyr.bindTooltip(tip, { sticky: true });
        lyr.on("click", () => callbacksRef.current.onSelectCell(c.cell_id));
        lyr.on("mouseover", () => {
          L_.hover.clearLayers();
          L.rectangle(cellBounds(c), {
            renderer: L_.pf.hl,
            interactive: false,
            color: resolvedTheme === "dark" ? "#eef2ef" : "#18201c",
            weight: 1.2,
            dashArray: "4 3",
            fill: false,
          }).addTo(L_.hover);
        });
        lyr.on("mouseout", () => L_.hover.clearLayers());
      });

      if (c.peat_frac >= 10) {
        L.rectangle(cellBounds(c), {
          renderer: L_.pf.peat,
          interactive: false,
          color: "#2f6b3a",
          weight: 1.4,
          dashArray: "4 4",
          fillColor: "#2f6b3a",
          fillOpacity: Math.min(0.35, c.peat_frac / 250),
        }).addTo(L_.peat);
      }

      rectsRef.current.set(c.cell_id, { cell: c, marker, pulse, rect: gridRect });
    }
  }, [risk, tlCells, tlOpen, sideMode, simResult, layer, horizon, selectedCellId, lang, resolvedTheme]);

  // Toggle grid & peat layers
  useEffect(() => {
    const map = mapRef.current;
    const L_ = layersRef.current;
    if (!map || !L_) return;
    if (showGrid) {
      if (!map.hasLayer(L_.grid)) L_.grid.addTo(map);
    } else if (map.hasLayer(L_.grid)) {
      map.removeLayer(L_.grid);
    }
    if (showPeat) {
      if (!map.hasLayer(L_.peat)) L_.peat.addTo(map);
    } else if (map.hasLayer(L_.peat)) {
      map.removeLayer(L_.peat);
    }
  }, [showGrid, showPeat]);

  // Selected cell highlight box
  useEffect(() => {
    const L_ = layersRef.current;
    if (!L_) return;
    L_.hl.clearLayers();
    if (!selectedCellId) return;
    const entry = rectsRef.current.get(selectedCellId);
    if (!entry) return;
    L.rectangle(cellBounds(entry.cell), {
      renderer: L_.pf.hl,
      interactive: false,
      color: "#00a6d6",
      weight: 2.5,
      fillColor: "#00a6d6",
      fillOpacity: 0.08,
    }).addTo(L_.hl);
  }, [selectedCellId, risk, tlCells]);

  // Hotspots overlay
  useEffect(() => {
    const L_ = layersRef.current;
    if (!L_) return;
    L_.hot.clearLayers();
    if (!showHotspots || !hotspots) return;
    for (const pt of hotspots.points) {
      L.circleMarker([pt[0], pt[1]], {
        renderer: L_.pf.hot,
        interactive: false,
        radius: 2.6,
        color: "#5c1a00",
        weight: 0.8,
        fillColor: "#ff6d00",
        fillOpacity: 0.95,
      }).addTo(L_.hot);
    }
  }, [showHotspots, hotspots]);

  // Time-lapse daily hotspots
  useEffect(() => {
    const L_ = layersRef.current;
    if (!L_) return;
    L_.tlHot.clearLayers();
    if (!tlOpen || !tlHotPoints) return;
    for (const [la, lo] of tlHotPoints) {
      L.circleMarker([la, lo], {
        renderer: L_.pf.hot,
        interactive: false,
        radius: 2.6,
        color: "#5c1a00",
        weight: 0.8,
        fillColor: "#ff6d00",
        fillOpacity: 0.95,
      }).addTo(L_.tlHot);
    }
  }, [tlOpen, tlHotPoints]);

  // Patrol routes
  useEffect(() => {
    const L_ = layersRef.current;
    if (!L_) return;
    L_.route.clearLayers();
    if (sideMode !== "patrol" || !patrolResult) return;
    for (const tm of patrolResult.teams) {
      const col = teamColor(tm.team);
      const line: Array<[number, number]> = [[tm.base.lat, tm.base.lon], ...tm.stops.map((s) => [s.lat, s.lon] as [number, number])];
      if (line.length > 1) {
        L.polyline(line, { renderer: L_.pf.routes, interactive: false, color: "#ffffff", weight: 6, opacity: 0.9 }).addTo(L_.route);
        L.polyline(line, { renderer: L_.pf.routes, interactive: false, color: col, weight: 3, opacity: 0.95, dashArray: "8 5" }).addTo(L_.route);
      }
      L.marker([tm.base.lat, tm.base.lon], {
        icon: L.divIcon({ className: "pf-base", html: "", iconSize: [18, 18] }),
        title: `${t("patrol.team", { n: tm.team })} · ${t("patrol.post")} ${tm.base.town}`,
        keyboard: false,
      })
        .on("add", (e) => {
          const el = (e.target as L.Marker).getElement();
          if (el) {
            el.style.background = col;
            el.textContent = String(tm.team);
          }
        })
        .addTo(L_.route);

      for (const s of tm.stops) {
        L.marker([s.lat, s.lon], {
          icon: L.divIcon({ className: "pf-stop", html: "", iconSize: [20, 20] }),
          title: `${t("patrol.team", { n: tm.team })} #${s.order} · ${s.town}`,
          keyboard: false,
        })
          .on("add", (e) => {
            const el = (e.target as L.Marker).getElement();
            if (el) {
              el.style.borderColor = col;
              el.textContent = String(s.order);
            }
          })
          .on("click", () => callbacksRef.current.onSelectCell(s.cell_id))
          .addTo(L_.route);
      }
    }
  }, [sideMode, patrolResult, lang]);

  // Saved area polygon + touched cells + hotspots inside area
  useEffect(() => {
    const L_ = layersRef.current;
    if (!L_) return;
    L_.area.clearLayers();
    if (sideMode !== "area" || !activeArea) return;
    const geom = (areaResult?.geometry || activeArea.geometry) as GeoJSON.GeoJsonObject;
    if (areaResult) {
      for (const c of areaResult.cells) {
        L.rectangle(cellBounds(c), {
          renderer: L_.pf.area,
          interactive: false,
          color: "#525e58",
          weight: 1,
          dashArray: "3 4",
          fill: false,
          opacity: 0.8,
        }).addTo(L_.area);
      }
    }
    L.geoJSON(geom, {
      style: { color: "#ffffff", weight: 6, opacity: 0.85, fill: false },
      interactive: false,
    }).addTo(L_.area);
    L.geoJSON(geom, {
      style: { color: "#184a37", weight: 3, opacity: 1, fillColor: "#184a37", fillOpacity: 0.12 },
      interactive: false,
    }).addTo(L_.area);
    if (areaResult?.hotspots?.recent) {
      for (const [la, lo] of areaResult.hotspots.recent) {
        L.circleMarker([la, lo], {
          renderer: L_.pf.hot,
          interactive: false,
          radius: 3,
          color: "#5c1a00",
          weight: 0.8,
          fillColor: "#ff6d00",
          fillOpacity: 0.95,
        }).addTo(L_.area);
      }
    }
  }, [sideMode, activeArea, areaResult]);

  // Polygon drawing sketch
  useEffect(() => {
    const L_ = layersRef.current;
    if (!L_) return;
    L_.draw.clearLayers();
    if (!drawingPts || !drawingPts.length) return;
    if (drawingPts.length >= 3) {
      L.polygon(drawingPts, { renderer: L_.pf.area, interactive: false, color: "#184a37", weight: 2, dashArray: "6 4", fillOpacity: 0.12 }).addTo(L_.draw);
    } else {
      L.polyline(drawingPts, { renderer: L_.pf.area, interactive: false, color: "#184a37", weight: 2, dashArray: "6 4" }).addTo(L_.draw);
    }
    drawingPts.forEach((p, i) => {
      const first = i === 0 && drawingPts.length >= 3;
      L.circleMarker(p, {
        renderer: L_.pf.area,
        interactive: first,
        className: first ? "pf-draw-first" : "pf-draw-v",
        radius: first ? 7 : 4,
        color: "#184a37",
        weight: 2,
        fillColor: "#ffffff",
        fillOpacity: 1,
      })
        .on("click", (e) => {
          L.DomEvent.stop(e);
          if (first) callbacksRef.current.onFinishDraw();
        })
        .addTo(L_.draw);
    });
  }, [drawingPts]);

  // Pan to cell on request
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !panTargetId) return;
    const entry = rectsRef.current.get(panTargetId);
    if (!entry) return;
    const ll = L.latLng(entry.cell.lat, entry.cell.lon);
    if (!map.getBounds().pad(-0.15).contains(ll)) map.panTo(ll);
  }, [panTargetId]);

  // Fit area bounds on request
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !activeArea || fitAreaNonce === 0) return;
    const b = areaBounds(activeArea.geometry);
    if (b) map.fitBounds(b, { padding: [40, 40], maxZoom: 11 });
  }, [fitAreaNonce, activeArea]);

  // Fit Kalimantan bounds when timeline opens
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fitIslandNonce === 0) return;
    map.fitBounds([[-4.0, 108.5], [4.5, 119.5]], { paddingBottomRight: [0, 180] });
  }, [fitIslandNonce]);

  return <div ref={containerRef} id="map" role="application" aria-label="map" className="relative z-0 isolate h-full w-full" />;
}
