import type { Lang } from "./i18n";
import type { RouteId, SideMode } from "@/types/peatfire";

const OVERRIDE_KEY = "pf_api_override";

function resolveApiBase(): string {
  try {
    const q = new URLSearchParams(window.location.search).get("api");
    if (q !== null) {
      const clean = q.trim().replace(/\/+$/, "");
      if (!clean || clean === "off") {
        sessionStorage.removeItem(OVERRIDE_KEY);
      } else {
        const normalized = clean.endsWith("/api/v1") ? clean : `${clean}/api/v1`;
        sessionStorage.setItem(OVERRIDE_KEY, normalized);
        return normalized;
      }
    }
    const saved = sessionStorage.getItem(OVERRIDE_KEY);
    if (saved) return saved;
  } catch {}
  const envBase = (import.meta.env.VITE_API_BASE as string | undefined)?.trim().replace(/\/+$/, "");
  if (envBase) return envBase.endsWith("/api/v1") ? envBase : `${envBase}/api/v1`;
  return "/api/v1";
}

export const API_BASE = resolveApiBase();
const STATIC_ROOT = "./static-api";
let staticMode = import.meta.env.VITE_STATIC_MODE === "1";
let staticMeta: { date_max: string; static_dates?: string[] } | null = null;

export function isStaticMode(): boolean {
  return staticMode;
}

export function exportUrl(date: string | null, format: "csv" | "geojson"): string {
  if (staticMode) {
    const d = pickStaticDate(date);
    return `${STATIC_ROOT}/export/${d}.${format}`;
  }
  return `${API_BASE}/export?date=${date || ""}&format=${format}`;
}

export const LS = {
  lang: "pf_lang",
  log: "pf_log",
  base: "pf_base",
  areas: "pf_areas",
} as const;

export const ROUTES: RouteId[] = ["peta", "peringatan", "akurasi", "analog", "model", "tentang"];
export const SIDE_MODES: SideMode[] = ["sum", "sim", "patrol", "area"];

export function lsGet<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function lsSet(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function pickStaticDate(requested?: string | null): string {
  const dates = staticMeta?.static_dates;
  const fallback = staticMeta?.date_max || "";
  if (!requested) return fallback;
  if (!dates?.length || dates.includes(requested)) return requested;
  // Find nearest exported date so prev/next or arbitrary URL hashes still display cleanly
  const reqMs = Date.parse(`${requested}T00:00:00Z`);
  if (Number.isNaN(reqMs)) return fallback;
  let best = fallback || dates[dates.length - 1];
  let bestDiff = Infinity;
  for (const d of dates) {
    const diff = Math.abs(Date.parse(`${d}T00:00:00Z`) - reqMs);
    if (diff < bestDiff) {
      best = d;
      bestDiff = diff;
    }
  }
  return best;
}

async function fetchStaticJson<T>(relPath: string): Promise<T> {
  const res = await fetch(`${STATIC_ROOT}/${relPath}`);
  const ct = res.headers.get("content-type") || "";
  if (!res.ok || !ct.includes("application/json")) {
    throw new ApiError(res.status || 404, "Snapshot data unavailable for this selection in static mode.");
  }
  return (await res.json()) as T;
}

const LEVEL_RANK: Record<string, number> = { Low: 0, Medium: 1, High: 2, Critical: 3 };

function matchScenarioPreset(q: URLSearchParams): string | null {
  const days = Number(q.get("days") || "7");
  if (days !== 7) return null;
  const rain = Number(q.get("rain") || "1");
  const temp = Number(q.get("temp") || "0");
  const rh = Number(q.get("rh") || "0");
  const wind = Number(q.get("wind") || "1");
  const oniRaw = q.get("oni");
  const oni = oniRaw !== null ? Number(oniRaw) : null;
  const eq = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  if (eq(rain, 1) && eq(temp, 0) && eq(rh, 0) && eq(wind, 1) && oni === null) return "normal";
  if (eq(rain, 0.3) && eq(temp, 0.5) && eq(rh, -5) && eq(wind, 1) && oni === null) return "dry";
  if (eq(rain, 0) && eq(temp, 1.5) && eq(rh, -10) && eq(wind, 1.3) && oni !== null && eq(oni, 2)) return "extreme";
  if (eq(rain, 2) && eq(temp, -0.5) && eq(rh, 5) && eq(wind, 1) && oni === null) return "wet";
  return null;
}

async function requestStatic<T>(method: string, path: string): Promise<T> {
  if (!staticMeta) {
    staticMeta = await fetchStaticJson<{ date_max: string; static_dates?: string[] }>("meta.json");
  }
  const [pathname, qs = ""] = path.split("?");
  const q = new URLSearchParams(qs);

  if (pathname === "/meta") return staticMeta as T;
  if (pathname === "/model/info") return fetchStaticJson<T>("model_info.json");
  if (pathname === "/patrol/bases") return fetchStaticJson<T>("patrol_bases.json");
  if (pathname === "/risk") return fetchStaticJson<T>(`risk/${pickStaticDate(q.get("date"))}.json`);
  if (pathname === "/regions/summary") return fetchStaticJson<T>(`regions/${pickStaticDate(q.get("date"))}.json`);
  if (pathname === "/sitrep") return fetchStaticJson<T>(`sitrep/${pickStaticDate(q.get("date"))}.json`);
  if (pathname === "/patrol") return fetchStaticJson<T>(`patrol/${pickStaticDate(q.get("date"))}.json`);

  if (pathname === "/hotspots") {
    const start = q.get("start");
    const d = start ? addDays(start, -1) : staticMeta.date_max;
    return fetchStaticJson<T>(`hotspots/${pickStaticDate(d)}.json`);
  }

  if (pathname.startsWith("/cells/")) {
    const cid = decodeURIComponent(pathname.slice("/cells/".length)).replace(/\+/g, "p").replace(/-/g, "m");
    const d = pickStaticDate(q.get("date"));
    return fetchStaticJson<T>(`cells/${d}/${cid}.json`);
  }

  if (pathname === "/timeline") {
    const d = pickStaticDate(q.get("end"));
    const days = q.get("days") || "60";
    try {
      return await fetchStaticJson<T>(`timeline/${d}_${days}.json`);
    } catch {
      return fetchStaticJson<T>(`timeline/${d}_60.json`);
    }
  }

  if (pathname === "/alerts") {
    const d = pickStaticDate(q.get("date"));
    const days = q.get("days") || "7";
    const prov = q.get("province") || "";
    const minLvl = q.get("min_level") || "";
    let data: { alerts: Array<{ province: string; level: string }> };
    try {
      data = await fetchStaticJson(`alerts/${d}_${days}.json`);
    } catch {
      data = await fetchStaticJson(`alerts/${d}_7.json`);
    }
    const minRank = minLvl ? (LEVEL_RANK[minLvl] ?? 0) : 0;
    const filtered = (data.alerts || []).filter((a) => {
      if (prov && a.province !== prov) return false;
      if (minLvl && (LEVEL_RANK[a.level] ?? 0) < minRank) return false;
      return true;
    });
    return { ...data, count: filtered.length, alerts: filtered } as T;
  }

  if (pathname === "/verification") {
    const d = pickStaticDate(q.get("end"));
    const days = q.get("days") || "30";
    try {
      return await fetchStaticJson<T>(`verification/${d}_${days}.json`);
    } catch {
      return fetchStaticJson<T>(`verification/${d}_30.json`);
    }
  }

  if (pathname === "/analog") {
    const d = pickStaticDate(q.get("date"));
    const h = q.get("horizon") || "60";
    try {
      return await fetchStaticJson<T>(`analog/${d}_${h}.json`);
    } catch {
      return fetchStaticJson<T>(`analog/${d}_60.json`);
    }
  }

  if (pathname === "/scenario") {
    const d = pickStaticDate(q.get("date"));
    const preset = matchScenarioPreset(q);
    if (!preset) {
      throw new ApiError(400, "Custom weather sliders require a live backend. Choose one of the 4 preset scenarios in static demo mode.");
    }
    return fetchStaticJson<T>(`scenario/${d}_${preset}.json`);
  }

  if (pathname === "/notify/status") {
    return { mode: "dry", configured: false, bot: null, bot_error: null } as T;
  }
  if (pathname === "/notify/subscriptions") return { subscriptions: [] } as T;
  if (pathname === "/notify/log") return { log: [] } as T;

  if (method !== "GET" || pathname === "/area" || pathname.startsWith("/notify/")) {
    throw new ApiError(400, "This interactive action requires the live Python backend.");
  }

  throw new ApiError(404, `Not available in static demo mode: ${pathname}`);
}

async function requestJson<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (staticMode) return requestStatic<T>(method, path);

  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const ct = res.headers.get("content-type") || "";
    if (path === "/meta" && (!res.ok || !ct.includes("application/json"))) {
      // Auto-fallback to bundled static snapshot when deployed on Vercel / Cloudflare Pages / GitHub Pages
      staticMeta = await fetchStaticJson<{ date_max: string; static_dates?: string[] }>("meta.json");
      staticMode = true;
      return staticMeta as T;
    }
    let payload: { detail?: string; error?: string } | null = null;
    try {
      payload = await res.json();
    } catch {}
    if (!res.ok) {
      const msg = payload?.detail || payload?.error || `HTTP ${res.status}`;
      throw new ApiError(res.status, msg);
    }
    return payload as T;
  } catch (err) {
    if (path === "/meta" && !(err instanceof ApiError)) {
      try {
        staticMeta = await fetchStaticJson<{ date_max: string; static_dates?: string[] }>("meta.json");
        staticMode = true;
        return staticMeta as T;
      } catch {}
    }
    throw err;
  }
}

export function apiGet<T>(path: string): Promise<T> {
  return requestJson<T>("GET", path);
}

export function apiPost<T>(path: string, body: unknown): Promise<T> {
  return requestJson<T>("POST", path, body);
}

export function apiSend<T>(method: string, path: string, body?: unknown): Promise<T> {
  return requestJson<T>(method, path, body);
}

export interface HashState {
  route: RouteId;
  d: string | null;
  c: string | null;
  panel: SideMode;
  a: string | null;
}

export function parseHash(): HashState {
  const raw = location.hash.replace(/^#\/?/, "");
  const [pathPart, qs] = raw.split("?");
  const route = ROUTES.includes(pathPart as RouteId) ? (pathPart as RouteId) : "peta";
  const q = new URLSearchParams(qs || "");
  const panel = q.get("panel");
  return {
    route,
    d: q.get("d"),
    c: q.get("c"),
    panel: SIDE_MODES.includes(panel as SideMode) ? (panel as SideMode) : "sum",
    a: q.get("a"),
  };
}

export function buildHash(state: {
  route: RouteId;
  date: string | null;
  cellId: string | null;
  sideMode: SideMode;
  activeAreaId: string | null;
}): string {
  const q = new URLSearchParams();
  if (state.date) q.set("d", state.date);
  if (state.route === "peta" && state.cellId) q.set("c", state.cellId);
  if (state.route === "peta" && state.sideMode !== "sum") q.set("panel", state.sideMode);
  if (state.route === "peta" && state.sideMode === "area" && state.activeAreaId) {
    q.set("a", state.activeAreaId);
  }
  const s = q.toString();
  return `#/${state.route}${s ? `?${s}` : ""}`;
}

export function fmtNum(v: number | null | undefined, nd = 1): string {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "–";
  return Number(v).toFixed(nd);
}

export function pct(p: number | null | undefined): string {
  if (p === null || p === undefined || Number.isNaN(Number(p))) return "–";
  const v = Number(p) * 100;
  return v > 0 && v < 1 ? `${v.toFixed(1)}%` : `${Math.round(v)}%`;
}

export function fmtDate(lang: Lang, iso: string | null | undefined, opts?: Intl.DateTimeFormatOptions): string {
  if (!iso) return "–";
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString(lang === "id" ? "id-ID" : "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
    ...opts,
  });
}

export function fmtShort(lang: Lang, iso: string | null | undefined): string {
  return fmtDate(lang, iso, { day: "numeric", month: "short", year: undefined });
}

export function fmtDateTime(lang: Lang, iso: string | null | undefined): string {
  if (!iso) return "–";
  return new Date(iso).toLocaleString(lang === "id" ? "id-ID" : "en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function gmapsUrl(lat: number, lon: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(4)},${lon.toFixed(4)}`;
}

export function placeName(item: { town: string; province: string }): string {
  return item.province ? `${item.town}, ${item.province}` : item.town;
}
