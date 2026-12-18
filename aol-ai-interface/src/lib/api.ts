import type { Lang } from "./i18n";
import type { RouteId, SideMode } from "@/types/peatfire";

export const API_BASE = "/api/v1";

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

async function requestJson<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let payload: { detail?: string; error?: string } | null = null;
  try {
    payload = await res.json();
  } catch {}
  if (!res.ok) {
    const msg = payload?.detail || payload?.error || `HTTP ${res.status}`;
    throw new ApiError(res.status, msg);
  }
  return payload as T;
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
