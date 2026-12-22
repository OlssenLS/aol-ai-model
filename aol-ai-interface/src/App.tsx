import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AboutPage } from "@/components/AboutPage";
import { AccuracyPage } from "@/components/AccuracyPage";
import { AlertsPage } from "@/components/AlertsPage";
import { AnalogPage } from "@/components/AnalogPage";
import { Banners } from "@/components/Banners";
import { CellDrawer } from "@/components/CellDrawer";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { EmergencyPage } from "@/components/EmergencyPage";
import { Header } from "@/components/Header";
import { MapCanvas } from "@/components/MapCanvas";
import { MapOverlays } from "@/components/MapOverlays";
import { ModelPage } from "@/components/ModelPage";
import type { PatrolParams } from "@/components/PatrolTab";
import { SidePanel } from "@/components/SidePanel";
import {
  addDays,
  ApiError,
  apiGet,
  apiPost,
  buildHash,
  lsGet,
  lsSet,
  LS,
  parseHash,
} from "@/lib/api";
import { CLASSES } from "@/lib/colors";
import { sketchCrosses } from "@/lib/geo";
import { translate, type Lang } from "@/lib/i18n";
import { ThemeProvider } from "@/lib/theme";
import type {
  AlertsResponse,
  AnalogResponse,
  AreaResponse,
  BasemapKind,
  CellDetailResponse,
  GeoPolygon,
  HotspotsResponse,
  LayerKind,
  MetaResponse,
  ModelInfoResponse,
  PatrolBase,
  PatrolResponse,
  RegionsSummaryResponse,
  RiskCell,
  RiskLevel,
  RiskResponse,
  RouteId,
  SavedArea,
  SentLogEntry,
  SideMode,
  SimParams,
  SimResponse,
  TgLogEntry,
  TgStatus,
  TgSub,
  TimelineFrame,
  TimelineResponse,
  VerificationResponse,
} from "@/types/peatfire";

const DISPLAY_RISK: Record<string, RiskLevel> = {
  Low: "Rendah",
  Medium: "Sedang",
  High: "Tinggi",
  Critical: "Tinggi",
};

const TL_FRAME_MS = 700;

function Dashboard() {
  const [lang, setLang] = useState<Lang>(() => (lsGet<string>(LS.lang, "id") === "en" ? "en" : "id"));
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [route, setRoute] = useState<RouteId>(() => parseHash().route);
  const [date, setDate] = useState<string | null>(null);
  const [sideMode, setSideMode] = useState<SideMode>(() => parseHash().panel);

  const [basemap, setBasemap] = useState<BasemapKind>(() => {
    const b = lsGet<string>(LS.base, "street");
    return b === "satellite" || b === "light" ? b : "street";
  });
  const [layer, setLayer] = useState<LayerKind>("risk");
  const [horizon, setHorizon] = useState(0);
  const [showPeat, setShowPeat] = useState(false);
  const [showHotspots, setShowHotspots] = useState(false);
  const [showGrid, setShowGrid] = useState(false);

  const [risk, setRisk] = useState<RiskResponse | null>(null);
  const [regions, setRegions] = useState<RegionsSummaryResponse | null>(null);
  const [hotspots, setHotspots] = useState<HotspotsResponse | null>(null);

  const [cellId, setCellId] = useState<string | null>(() => parseHash().c);
  const [cellDetail, setCellDetail] = useState<CellDetailResponse | null>(null);
  const [cellError, setCellError] = useState<string | null>(null);
  const [panTargetId, setPanTargetId] = useState<string | null>(null);

  // Simulation
  const [simParams, setSimParams] = useState<SimParams>({
    days: 7,
    rain: 1,
    temp: 0,
    rh: 0,
    wind: 1,
    oniOn: false,
    oni: 1.5,
  });
  const [simPreset, setSimPreset] = useState("normal");
  const [simResult, setSimResult] = useState<SimResponse | null>(null);
  const [simLoading, setSimLoading] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);

  // Patrol
  const [patrolParams, setPatrolParams] = useState<PatrolParams>({
    teams: 3,
    stops: 5,
    peat: true,
    bases: [],
    province: "",
    maxKm: 300,
  });
  const [patrolBases, setPatrolBases] = useState<PatrolBase[]>([]);
  const [patrolResult, setPatrolResult] = useState<PatrolResponse | null>(null);
  const [patrolLoading, setPatrolLoading] = useState(false);
  const [patrolError, setPatrolError] = useState<string | null>(null);

  // Custom Areas
  const [areas, setAreas] = useState<SavedArea[]>(() => {
    const raw = lsGet<SavedArea[]>(LS.areas, []);
    return Array.isArray(raw) ? raw.filter((a) => a && a.id && a.geometry && a.name) : [];
  });
  const [activeAreaId, setActiveAreaId] = useState<string | null>(() => parseHash().a);
  const [areaDays, setAreaDays] = useState(30);
  const [areaResult, setAreaResult] = useState<AreaResponse | null>(null);
  const [areaLoading, setAreaLoading] = useState(false);
  const [areaError, setAreaError] = useState<string | null>(null);
  const [drawingPts, setDrawingPts] = useState<Array<[number, number]> | null>(null);
  const [drawName, setDrawName] = useState("");
  const [fitAreaNonce, setFitAreaNonce] = useState(0);

  // Time-lapse player
  const [tlOpen, setTlOpen] = useState(false);
  const [tlLen, setTlLen] = useState(60);
  const [tlData, setTlData] = useState<TimelineResponse | null>(null);
  const [tlFrames, setTlFrames] = useState<TimelineFrame[] | null>(null);
  const [tlLoading, setTlLoading] = useState(false);
  const [tlError, setTlError] = useState<string | null>(null);
  const [tlIdx, setTlIdx] = useState(0);
  const [tlPlaying, setTlPlaying] = useState(false);
  const [tlSpeed, setTlSpeed] = useState(1);
  const [tlShowHot, setTlShowHot] = useState(true);
  const [fitIslandNonce, setFitIslandNonce] = useState(0);

  // Secondary pages
  const [alertsFilter, setAlertsFilter] = useState({ days: 7, province: "", min: "" });
  const [alertsData, setAlertsData] = useState<AlertsResponse | null>(null);
  const [alertsError, setAlertsError] = useState<string | null>(null);
  const [sentLog, setSentLog] = useState<SentLogEntry[]>(() => lsGet<SentLogEntry[]>(LS.log, []));
  const [tgState, setTgState] = useState<{
    loaded: boolean;
    status: TgStatus | null;
    subs: TgSub[];
    log: TgLogEntry[];
    error: string | null;
  }>({ loaded: false, status: null, subs: [], log: [], error: null });

  const [accFilter, setAccFilter] = useState({ days: 30, province: "" });
  const [accData, setAccData] = useState<VerificationResponse | null>(null);
  const [accError, setAccError] = useState<string | null>(null);

  const [analogFilter, setAnalogFilter] = useState({ province: "", horizon: 60 });
  const [analogData, setAnalogData] = useState<AnalogResponse | null>(null);
  const [analogError, setAnalogError] = useState<string | null>(null);

  const [modelInfo, setModelInfo] = useState<(ModelInfoResponse & { error?: string }) | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const t = useCallback((k: string, vars?: Record<string, string | number>) => translate(lang, k, vars), [lang]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(null), 2400);
  }, []);

  // Update <html lang> and document.title
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = `${t("app.short")}: ${t("app.title")}`;
  }, [lang, t]);

  const activeArea = useMemo(
    () => areas.find((a) => a.id === activeAreaId) || null,
    [areas, activeAreaId]
  );

  // Sync URL hash
  useEffect(() => {
    if (!meta || !date) return;
    const h = buildHash({ route, date, cellId, sideMode, activeAreaId });
    if (location.hash !== h) history.replaceState(null, "", h);
  }, [meta, route, date, cellId, sideMode, activeAreaId]);

  // Listen for hashchange
  useEffect(() => {
    const onHash = () => {
      if (!meta) return;
      const p = parseHash();
      setRoute(p.route);
      if (p.d && p.d >= meta.date_min && p.d <= meta.date_max) setDate(p.d);
      setSideMode(p.panel);
      setCellId(p.c);
      if (p.a && areas.some((x) => x.id === p.a)) setActiveAreaId(p.a);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [meta, areas]);

  // Boot metadata
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const m = await apiGet<MetaResponse>("/meta");
        if (!alive) return;
        setMeta(m);
        setError(null);
        const p = parseHash();
        const validD = p.d && p.d >= m.date_min && p.d <= m.date_max ? p.d : m.date_max;
        setDate(validD);
        if (p.a && areas.some((x) => x.id === p.a)) setActiveAreaId(p.a);
        else if (areas.length) setActiveAreaId(areas[areas.length - 1].id);
      } catch (err) {
        if (!alive) return;
        const e = err as ApiError;
        setError(e.status === 503 ? "notReady" : e.status ? e.message : "down");
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Load risk + region summary for date
  useEffect(() => {
    if (!date) return;
    let alive = true;
    setSimResult(null);
    setPatrolResult(null);
    setAreaResult(null);
    (async () => {
      try {
        const [r, reg] = await Promise.all([
          apiGet<RiskResponse>(`/risk?date=${date}`),
          apiGet<RegionsSummaryResponse>(`/regions/summary?date=${date}&top=10`),
        ]);
        if (!alive) return;
        setRisk(r);
        setRegions(reg);
        setError(null);
      } catch (err) {
        if (!alive) return;
        const e = err as ApiError;
        setError(e.status === 503 ? "notReady" : e.status ? e.message : "down");
      }
    })();
    return () => {
      alive = false;
    };
  }, [date]);

  // Load hotspots when toggled on
  useEffect(() => {
    if (!date || !showHotspots) {
      setHotspots(null);
      return;
    }
    let alive = true;
    apiGet<HotspotsResponse>(`/hotspots?start=${addDays(date, 1)}&end=${addDays(date, 5)}`)
      .then((r) => {
        if (alive) setHotspots(r);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [date, showHotspots]);

  // Load cell drawer detail
  useEffect(() => {
    if (!cellId || !date) {
      setCellDetail(null);
      setCellError(null);
      return;
    }
    let alive = true;
    setCellDetail(null);
    setCellError(null);
    apiGet<CellDetailResponse>(`/cells/${encodeURIComponent(cellId)}?date=${date}`)
      .then((d) => {
        if (alive) setCellDetail(d);
      })
      .catch((err) => {
        if (alive) setCellError((err as Error).message);
      });
    return () => {
      alive = false;
    };
  }, [cellId, date]);

  // What-if simulation fetch (debounced)
  useEffect(() => {
    if (sideMode !== "sim" || !date || !risk) return;
    let alive = true;
    const timer = setTimeout(async () => {
      setSimLoading(true);
      setSimError(null);
      try {
        const q = new URLSearchParams({
          date,
          days: String(simParams.days),
          rain: String(simParams.rain),
          temp: String(simParams.temp),
          rh: String(simParams.rh),
          wind: String(simParams.wind),
        });
        if (simParams.oniOn) q.set("oni", String(simParams.oni));
        const r = await apiGet<SimResponse>(`/scenario?${q.toString()}`);
        if (alive) setSimResult(r);
      } catch (err) {
        if (alive) {
          setSimResult(null);
          setSimError((err as Error).message);
        }
      } finally {
        if (alive) setSimLoading(false);
      }
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [sideMode, date, risk, simParams]);

  // Patrol plan fetch (debounced)
  useEffect(() => {
    if (sideMode !== "patrol" || !date || !risk) return;
    let alive = true;
    const timer = setTimeout(async () => {
      setPatrolLoading(true);
      setPatrolError(null);
      try {
        if (!patrolBases.length) {
          const b = await apiGet<{ bases: PatrolBase[] }>("/patrol/bases").catch(() => ({ bases: [] }));
          if (alive && b.bases.length) setPatrolBases(b.bases);
        }
        const q = new URLSearchParams({
          date,
          teams: String(patrolParams.teams),
          stops: String(patrolParams.stops),
          peat: String(patrolParams.peat),
          max_km: String(patrolParams.maxKm),
        });
        const chosen = patrolParams.bases.slice(0, patrolParams.teams).filter(Boolean);
        if (chosen.length) q.set("bases", chosen.join("|"));
        if (patrolParams.province) q.set("province", patrolParams.province);
        const r = await apiGet<PatrolResponse>(`/patrol?${q.toString()}`);
        if (alive) setPatrolResult(r);
      } catch (err) {
        if (alive) {
          setPatrolResult(null);
          setPatrolError((err as Error).message);
        }
      } finally {
        if (alive) setPatrolLoading(false);
      }
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [sideMode, date, risk, patrolParams, patrolBases.length]);

  // Active Area fetch
  useEffect(() => {
    if (sideMode !== "area" || !date || !risk || !activeArea) {
      setAreaResult(null);
      return;
    }
    let alive = true;
    setAreaLoading(true);
    setAreaError(null);
    apiPost<AreaResponse>("/area", { geometry: activeArea.geometry, date, days: areaDays })
      .then((r) => {
        if (!alive) return;
        setAreaResult(r);
        if (activeArea.km2 !== r.area_km2) {
          setAreas((prev) => {
            const next = prev.map((a) => (a.id === activeArea.id ? { ...a, km2: r.area_km2 } : a));
            lsSet(LS.areas, next);
            return next;
          });
        }
      })
      .catch((err) => {
        if (alive) {
          setAreaResult(null);
          setAreaError((err as Error).message);
        }
      })
      .finally(() => {
        if (alive) setAreaLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [sideMode, date, risk, activeArea?.id, areaDays]);

  // Time-lapse loader
  useEffect(() => {
    if (!tlOpen || !date || !risk) return;
    let alive = true;
    setTlPlaying(false);
    setTlLoading(true);
    setTlError(null);
    apiGet<TimelineResponse>(`/timeline?end=${date}&days=${tlLen}`)
      .then((d) => {
        if (!alive) return;
        setTlData(d);
        const frames: TimelineFrame[] = d.dates.map((dt, k) => ({ date: dt, k, fc: 0 }));
        if (risk.date === d.end) {
          for (let n = 1; n <= 5; n += 1) frames.push({ date: addDays(d.end, n), k: d.dates.length - 1, fc: n });
        }
        setTlFrames(frames);
        setTlIdx(0);
        setTlPlaying(true);
        setFitIslandNonce((x) => x + 1);
      })
      .catch((err) => {
        if (alive) {
          setTlError((err as Error).message);
          setTlFrames(null);
        }
      })
      .finally(() => {
        if (alive) setTlLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [tlOpen, date, tlLen]);

  // Time-lapse timer
  useEffect(() => {
    if (!tlPlaying || !tlFrames) return;
    const id = setTimeout(() => {
      setTlIdx((idx) => {
        if (idx >= tlFrames.length - 1) {
          setTlPlaying(false);
          return idx;
        }
        return idx + 1;
      });
    }, TL_FRAME_MS / tlSpeed);
    return () => clearTimeout(id);
  }, [tlPlaying, tlIdx, tlFrames, tlSpeed]);

  const tlCells = useMemo<RiskCell[] | null>(() => {
    if (!tlOpen || !tlData || !tlFrames || !risk) return null;
    const f = tlFrames[tlIdx];
    if (!f) return null;
    const infoMap = new Map(risk.cells.map((c) => [c.cell_id, c]));
    const out: RiskCell[] = [];
    tlData.cells.forEach((cid, i) => {
      const info = infoMap.get(cid);
      const p = tlData.p[f.k]?.[i];
      if (!info || p === undefined || p < 0) return;
      const cls = CLASSES[tlData.risk[f.k][i]];
      const dcRaw = tlData.dc[f.k][i];
      out.push({
        ...info,
        risk_class: cls,
        risk_level: DISPLAY_RISK[cls],
        p_hotspot: p / 100,
        alert: f.fc ? false : tlData.alert[f.k][i] === 1,
        dc: f.fc ? (info.dc_forecast ? info.dc_forecast[f.fc - 1] ?? null : null) : dcRaw < 0 ? null : dcRaw,
      });
    });
    return out;
  }, [tlOpen, tlData, tlFrames, tlIdx, risk]);

  const tlHotPoints = useMemo(() => {
    if (!tlOpen || !tlShowHot || !tlData || !tlFrames) return null;
    const f = tlFrames[tlIdx];
    if (!f || f.fc) return null;
    return tlData.hot[f.k] || [];
  }, [tlOpen, tlShowHot, tlData, tlFrames, tlIdx]);

  // Telegram loader
  const reloadTelegram = useCallback(async (check = false) => {
    try {
      const [st, subs, log] = await Promise.all([
        apiGet<TgStatus>(`/notify/status${check ? "?check=true" : ""}`),
        apiGet<{ subscriptions: TgSub[] }>("/notify/subscriptions"),
        apiGet<{ log: TgLogEntry[] }>("/notify/log"),
      ]);
      setTgState({ loaded: true, status: st, subs: subs.subscriptions, log: log.log, error: null });
    } catch (err) {
      setTgState((prev) => ({ ...prev, loaded: true, error: (err as Error).message }));
    }
  }, []);

  // Load secondary route data
  useEffect(() => {
    if (route === "peringatan" && date && meta) {
      let alive = true;
      const q = new URLSearchParams({ date, days: String(alertsFilter.days) });
      if (alertsFilter.province) q.set("province", alertsFilter.province);
      if (alertsFilter.min) q.set("min_level", alertsFilter.min);
      apiGet<AlertsResponse>(`/alerts?${q.toString()}`)
        .then((r) => {
          if (alive) {
            setAlertsData(r);
            setAlertsError(null);
          }
        })
        .catch((err) => {
          if (alive) setAlertsError((err as Error).message);
        });
      if (!tgState.loaded) reloadTelegram(false);
      return () => {
        alive = false;
      };
    }
  }, [route, date, meta, alertsFilter, tgState.loaded, reloadTelegram]);

  useEffect(() => {
    if (route !== "akurasi" || !date || !meta) return;
    let alive = true;
    const q = new URLSearchParams({ end: date, days: String(accFilter.days) });
    if (accFilter.province) q.set("province", accFilter.province);
    apiGet<VerificationResponse>(`/verification?${q.toString()}`)
      .then((r) => {
        if (alive) {
          setAccData(r);
          setAccError(null);
        }
      })
      .catch((err) => {
        if (alive) setAccError((err as Error).message);
      });
    return () => {
      alive = false;
    };
  }, [route, date, meta, accFilter]);

  useEffect(() => {
    if (route !== "analog" || !date || !meta) return;
    let alive = true;
    const q = new URLSearchParams({ date, horizon: String(analogFilter.horizon), top: "3" });
    if (analogFilter.province) q.set("province", analogFilter.province);
    apiGet<AnalogResponse>(`/analog?${q.toString()}`)
      .then((r) => {
        if (alive) {
          setAnalogData(r);
          setAnalogError(null);
        }
      })
      .catch((err) => {
        if (alive) setAnalogError((err as Error).message);
      });
    return () => {
      alive = false;
    };
  }, [route, date, meta, analogFilter]);

  useEffect(() => {
    if (route !== "model" || modelInfo) return;
    let alive = true;
    apiGet<ModelInfoResponse>("/model/info")
      .then((r) => {
        if (alive) setModelInfo(r);
      })
      .catch((err) => {
        if (alive) setModelInfo({ error: (err as Error).message } as ModelInfoResponse & { error: string });
      });
    return () => {
      alive = false;
    };
  }, [route, modelInfo]);

  // Global keyboard shortcuts while drawing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!drawingPts) return;
      const tag = document.activeElement?.tagName || "";
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(tag)) return;
      if (e.key === "Backspace") {
        e.preventDefault();
        setDrawingPts((pts) => (pts ? pts.slice(0, -1) : null));
      } else if (e.key === "Enter") {
        e.preventDefault();
        finishDraw();
      } else if (e.key === "Escape") {
        setDrawingPts(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  const addArea = (name: string, geometry: GeoPolygon, source: string) => {
    const id = `a${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
    const next = [...areas, { id, name, geometry, source }];
    if (!lsSet(LS.areas, next)) {
      showToast(t("area.storageFull"));
      return;
    }
    setAreas(next);
    setActiveAreaId(id);
    setFitAreaNonce((n) => n + 1);
  };

  const finishDraw = () => {
    if (!drawingPts || drawingPts.length < 3) return;
    if (sketchCrosses(drawingPts)) {
      showToast(t("area.err.self_intersect"));
      return;
    }
    const ring = drawingPts.map(([la, lo]) => [Number(lo.toFixed(6)), Number(la.toFixed(6))]);
    ring.push(ring[0]);
    const name = drawName.trim() || t("area.defaultName", { n: areas.length + 1 });
    setDrawingPts(null);
    setDrawName("");
    addArea(name.slice(0, 80), { type: "Polygon", coordinates: [ring] }, "draw");
  };

  const handleOpenTown = (town: string) => {
    if (!risk) return;
    const match = risk.cells.filter((c) => c.town === town).sort((a, b) => b.p_hotspot - a.p_hotspot)[0];
    if (match) {
      setPanTargetId(match.cell_id);
      setCellId(match.cell_id);
    }
  };

  const handleSideModeChange = (mode: SideMode) => {
    if (mode === "sim" && tlOpen) setTlOpen(false);
    if (mode !== "area" && drawingPts !== null) setDrawingPts(null);
    setSideMode(mode);
  };

  const fallbackCell = useMemo(() => {
    if (!cellId || !risk) return null;
    return risk.cells.find((c) => c.cell_id === cellId) || null;
  }, [cellId, risk]);

  return (
    <div className="flex min-h-dvh flex-col overflow-x-hidden bg-background text-foreground lg:h-dvh">
      <a className="skip-link" href="#main-content">
        {t("nav.skip")}
      </a>

      <Header
        lang={lang}
        onToggleLang={() => {
          const next = lang === "id" ? "en" : "id";
          setLang(next);
          lsSet(LS.lang, next);
        }}
        route={route}
        onNavigate={(r) => setRoute(r)}
        meta={meta}
        risk={risk}
        date={date}
        onSelectDate={(iso) => {
          if (meta && iso >= meta.date_min && iso <= meta.date_max) setDate(iso);
        }}
      />

      <Banners lang={lang} route={route} meta={meta} error={error} />

      <main id="main-content" tabIndex={-1} className="relative flex-1 focus:outline-none lg:min-h-0 lg:overflow-y-auto">
        {/* Map view */}
        <section
          id="view-peta"
          className={
            route === "peta"
              ? "grid h-auto grid-cols-1 lg:h-full lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_372px]"
              : "hidden"
          }
        >
          <div className="relative isolate h-[64dvh] min-h-[360px] min-w-0 lg:h-full">
            <MapCanvas
              lang={lang}
              visible={route === "peta"}
              basemap={basemap}
              layer={layer}
              horizon={horizon}
              showGrid={showGrid}
              showPeat={showPeat}
              showHotspots={showHotspots}
              sideMode={sideMode}
              risk={risk}
              hotspots={hotspots}
              selectedCellId={cellId}
              simResult={simResult}
              patrolResult={patrolResult}
              activeArea={activeArea}
              areaResult={areaResult}
              drawingPts={drawingPts}
              tlCells={tlCells}
              tlHotPoints={tlHotPoints}
              tlOpen={tlOpen}
              panTargetId={panTargetId}
              fitAreaNonce={fitAreaNonce}
              fitIslandNonce={fitIslandNonce}
              onSelectCell={(cid) => {
                if (tlOpen && tlFrames && tlData) {
                  const f = tlFrames[tlIdx];
                  const d = f?.fc ? tlData.end : f?.date;
                  setTlOpen(false);
                  setTlPlaying(false);
                  if (d && d !== date) setDate(d);
                }
                setCellId(cid);
              }}
              onAddDrawPoint={(la, lo) =>
                setDrawingPts((pts) => {
                  if (!pts) return pts;
                  const last = pts[pts.length - 1];
                  if (last && last[0] === la && last[1] === lo) return pts;
                  return [...pts, [la, lo]];
                })
              }
              onFinishDraw={finishDraw}
            />

            <MapOverlays
              lang={lang}
              meta={meta}
              risk={risk}
              date={date}
              basemap={basemap}
              onBasemapChange={(b) => {
                setBasemap(b);
                lsSet(LS.base, b);
              }}
              layer={layer}
              onLayerChange={setLayer}
              horizon={horizon}
              onHorizonChange={setHorizon}
              showPeat={showPeat}
              onTogglePeat={setShowPeat}
              showHotspots={showHotspots}
              onToggleHotspots={setShowHotspots}
              showGrid={showGrid}
              onToggleGrid={setShowGrid}
              hotspots={hotspots}
              sideMode={sideMode}
              simResult={simResult}
              areaResult={areaResult}
              tlOpen={tlOpen}
              tlLoading={tlLoading}
              tlError={tlError}
              tlData={tlData}
              tlFrames={tlFrames}
              tlIdx={tlIdx}
              tlPlaying={tlPlaying}
              tlSpeed={tlSpeed}
              tlLen={tlLen}
              tlShowHot={tlShowHot}
              onOpenPlayer={() => {
                if (sideMode === "sim") setSideMode("sum");
                setTlOpen(true);
              }}
              onClosePlayer={() => {
                setTlOpen(false);
                setTlPlaying(false);
              }}
              onTogglePlay={() => {
                if (!tlFrames) return;
                if (!tlPlaying && tlIdx >= tlFrames.length - 1) setTlIdx(0);
                setTlPlaying((p) => !p);
              }}
              onSeekFrame={(idx) => {
                setTlPlaying(false);
                setTlIdx(idx);
              }}
              onChangeSpeed={setTlSpeed}
              onChangeLen={setTlLen}
              onToggleTlHot={setTlShowHot}
              onGotoFrameDate={(d) => {
                setTlOpen(false);
                setTlPlaying(false);
                setDate(d);
              }}
            />
          </div>

          <SidePanel
            lang={lang}
            sideMode={sideMode}
            onChangeSideMode={handleSideModeChange}
            meta={meta}
            risk={risk}
            regions={regions}
            date={date}
            error={error}
            onOpenTown={handleOpenTown}
            onOpenCell={(cid) => {
              setPanTargetId(cid);
              setCellId(cid);
            }}
            onToast={showToast}
            simParams={simParams}
            simPreset={simPreset}
            simResult={simResult}
            simLoading={simLoading}
            simError={simError}
            onChangeSimParams={(next, preset) => {
              setSimParams(next);
              setSimPreset(preset);
            }}
            patrolParams={patrolParams}
            patrolBases={patrolBases}
            patrolResult={patrolResult}
            patrolLoading={patrolLoading}
            patrolError={patrolError}
            onChangePatrolParams={setPatrolParams}
            areas={areas}
            activeArea={activeArea}
            areaDays={areaDays}
            areaResult={areaResult}
            areaLoading={areaLoading}
            areaError={areaError}
            drawingPts={drawingPts}
            drawName={drawName}
            onChangeDrawName={setDrawName}
            onStartDraw={() => {
              setTlOpen(false);
              setCellId(null);
              setDrawName("");
              setDrawingPts([]);
            }}
            onUndoPoint={() => setDrawingPts((pts) => (pts ? pts.slice(0, -1) : null))}
            onCancelDraw={() => setDrawingPts(null)}
            onFinishDraw={finishDraw}
            onAddArea={addArea}
            onSelectArea={(id) => {
              setActiveAreaId(id);
              setFitAreaNonce((n) => n + 1);
            }}
            onDeleteArea={(id) => {
              const next = areas.filter((a) => a.id !== id);
              setAreas(next);
              lsSet(LS.areas, next);
              if (activeAreaId === id) setActiveAreaId(null);
            }}
            onRenameArea={(id, name) => {
              const v = name.trim().slice(0, 80);
              if (!v) return;
              const next = areas.map((a) => (a.id === id ? { ...a, name: v } : a));
              setAreas(next);
              lsSet(LS.areas, next);
            }}
            onChangeAreaDays={setAreaDays}
            onFitArea={() => setFitAreaNonce((n) => n + 1)}
          />
        </section>

        {route === "peringatan" && (
          <AlertsPage
            lang={lang}
            meta={meta}
            date={date}
            filter={alertsFilter}
            onChangeFilter={setAlertsFilter}
            alerts={alertsData}
            error={alertsError}
            areas={areas}
            sentLog={sentLog}
            onLogSent={(entry) => {
              const next = [entry, ...sentLog].slice(0, 200);
              setSentLog(next);
              lsSet(LS.log, next);
            }}
            onClearSentLog={() => {
              setSentLog([]);
              lsSet(LS.log, []);
            }}
            tgState={tgState}
            onReloadTelegram={reloadTelegram}
            onViewCell={(cid, epDate) => {
              if (epDate !== date) setDate(epDate);
              setRoute("peta");
              setPanTargetId(cid);
              setCellId(cid);
            }}
            onToast={showToast}
          />
        )}

        {route === "akurasi" && (
          <AccuracyPage
            lang={lang}
            meta={meta}
            date={date}
            days={accFilter.days}
            province={accFilter.province}
            data={accData}
            error={accError}
            onChangeFilter={setAccFilter}
          />
        )}

        {route === "analog" && (
          <AnalogPage
            lang={lang}
            meta={meta}
            date={date}
            province={analogFilter.province}
            horizon={analogFilter.horizon}
            data={analogData}
            error={analogError}
            onChangeFilter={setAnalogFilter}
            onOpenDate={(iso) => {
              setDate(iso);
              setRoute("peta");
            }}
          />
        )}

        {route === "model" && <ModelPage lang={lang} info={modelInfo} />}
        {route === "tentang" && <AboutPage lang={lang} />}
	{route === "darurat" && <EmergencyPage lang={lang} />}
      </main>

      <CellDrawer
        lang={lang}
        cellId={cellId}
        cell={cellDetail}
        fallbackCell={fallbackCell}
        error={cellError}
        simResult={simResult}
        simActive={sideMode === "sim"}
        onClose={() => setCellId(null)}
        onToast={showToast}
      />

      {toastMsg && (
        <div role="status" className="fixed bottom-5 left-1/2 z-[1400] -translate-x-1/2 rounded-md bg-foreground px-4 py-2 text-xs font-medium text-background shadow-lg">
          {toastMsg}
        </div>
      )}
    </div>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <TooltipProvider>
          <Dashboard />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
export default App;
