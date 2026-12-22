export type RouteId = "peta" | "peringatan" | "akurasi" | "analog" | "model" | "tentang" | "darurat";
export type SideMode = "sum" | "sim" | "patrol" | "area";
export type LayerKind = "risk" | "prob" | "dc" | "delta";
export type BasemapKind = "street" | "satellite" | "light";
export type RiskLevel = "Rendah" | "Sedang" | "Tinggi";
export type RiskClass = "Low" | "Medium" | "High" | "Critical";
export type SampleKind = "train" | "validation" | "test" | "live";

export interface MetaResponse {
  date_min: string;
  date_max: string;
  last_run?: string;
  live: boolean;
  stale: boolean;
  data_age_days: number;
  alert_threshold: number;
  provinces: string[];
  cells: number;
  model_version?: string;
  hotspots_max?: string | null;
  static_mode?: boolean;
  static_dates?: string[];
  static_exported_at?: string;
}

export interface RiskCell {
  cell_id: string;
  lat: number;
  lon: number;
  town: string;
  province: string;
  country: "ID" | "MY" | "BN";
  peat_frac: number;
  risk_level: RiskLevel;
  risk_class: RiskClass;
  p_hotspot: number;
  alert: boolean;
  dc: number | null;
  dc_forecast?: (number | null)[] | null;
}

export interface RiskResponse {
  date: string;
  sample: SampleKind;
  counts: {
    Rendah: number;
    Sedang: number;
    Tinggi: number;
    alert: number;
  };
  cells: RiskCell[];
}

export interface TopAreaSummary {
  town: string;
  province: string;
  country: string;
  cells: number;
  alerts: number;
  p_max: number;
}

export interface ProvinceSummary {
  province: string;
  cells: number;
  tinggi: number;
  alerts: number;
  p_mean: number;
}

export interface RegionsSummaryResponse {
  date: string;
  top_areas: TopAreaSummary[];
  provinces: ProvinceSummary[];
}

export interface CellDetailResponse {
  cell_id: string;
  date: string;
  sample: SampleKind;
  lat: number;
  lon: number;
  town: string;
  town_km: number;
  province: string;
  country: "ID" | "MY" | "BN";
  peat_frac: number;
  risk_class: RiskClass;
  risk_level: RiskLevel;
  risk_probs: Record<RiskClass, number>;
  p_hotspot: number;
  alert: boolean;
  alert_threshold: number;
  action_level: RiskClass;
  dc_now_class: RiskClass;
  outlook?: Array<{ day: number; date: string; dc: number; dc_class: RiskClass; gwettop: number }> | null;
  drivers: Array<{ feature: string; effect: "raises" | "lowers"; shap: number; value?: number }>;
  indicators: Record<string, number | null>;
  trend: {
    dates: string[];
    dc: (number | null)[];
    prcp: (number | null)[];
    rh: (number | null)[];
    dry_days: (number | null)[];
    p_hotspot: (number | null)[];
  };
  verify: { hotspots_next5: number } | null;
}

export interface HotspotsResponse {
  start: string;
  end: string;
  available_until: string | null;
  count: number;
  truncated?: boolean;
  points: Array<[number, number, string]>;
}

export interface SimParams {
  days: number;
  rain: number;
  temp: number;
  rh: number;
  wind: number;
  oniOn: boolean;
  oni: number;
}

export interface SimDaySeries {
  alerts: number[];
  tinggi: number[];
  p_mean: number[];
  dc_mean: number[];
}

export interface SimCellResult {
  cell_id: string;
  town: string;
  province: string;
  lat: number;
  lon: number;
  dp: number;
  base: { risk_level: RiskLevel; p_hotspot: number; alert: boolean; dc: number };
  scen: { risk_level: RiskLevel; p_hotspot: number; alert: boolean; dc: number };
  series: { p_base: number[]; p_scen: number[]; dc_base: number[]; dc_scen: number[] };
}

export interface SimResponse {
  date: string;
  end_date: string;
  days: number;
  baseline: "observed" | "recent";
  oni_base: number | null;
  new_alerts: number;
  gone_alerts: number;
  dates: string[];
  counts: {
    base: { Rendah: number; Sedang: number; Tinggi: number; alert: number };
    scen: { Rendah: number; Sedang: number; Tinggi: number; alert: number };
  };
  series: { base: SimDaySeries; scen: SimDaySeries };
  cells: SimCellResult[];
}

export interface PatrolBase {
  id: string;
  town: string;
  province: string;
  lat: number;
  lon: number;
}

export interface PatrolStop {
  order: number;
  cell_id: string;
  town: string;
  province: string;
  lat: number;
  lon: number;
  peat_frac: number;
  p_hotspot: number;
  alert: boolean;
  leg_km: number;
}

export interface PatrolTeam {
  team: number;
  base: PatrolBase & { auto?: boolean };
  total_km: number;
  stops: PatrolStop[];
}

export interface PatrolResponse {
  date: string;
  min_p: number;
  total_km: number;
  covered_cells: number;
  candidates: number;
  covered_alerts: number;
  area_alerts: number;
  expected_hot_cells: number;
  expected_hot_cells_all: number;
  bases: PatrolBase[];
  teams: PatrolTeam[];
  unassigned: Array<{ cell_id: string; town: string; province: string; p_hotspot: number; reason: string }>;
}

export interface GeoPolygon {
  type: "Polygon" | "MultiPolygon";
  coordinates: unknown;
}

export interface SavedArea {
  id: string;
  name: string;
  geometry: GeoPolygon;
  km2?: number;
  source?: string;
}

export interface AreaResponse {
  date: string;
  name?: string;
  geometry: GeoPolygon;
  area_km2: number;
  n_cells: number;
  coverage: number;
  alert_threshold: number;
  now: {
    worst_action: RiskClass;
    p_mean: number;
    p_max: number;
    alert_cells: number;
    alert_share: number;
    dc_mean: number;
    dc_forecast?: number[];
  } | null;
  hotspots: {
    window_days: number;
    window_total: number;
    next5: number | null;
    recent: Array<[number, number]>;
  };
  series: {
    dates: string[];
    p_mean: (number | null)[];
    p_max: (number | null)[];
    hotspots: number[];
  };
  cells: Array<{
    cell_id: string;
    town: string;
    province: string;
    lat: number;
    lon: number;
    share: number;
    p_hotspot: number | null;
    risk_level: RiskLevel | null;
    alert: boolean;
  }>;
  alerts: Array<{
    cell_id: string;
    town: string;
    province: string;
    first_date: string;
    last_date: string;
    p_peak: number;
    outcome: "verified" | "unverified" | "pending";
    outcome_hotspots: number;
  }>;
}

export interface TimelineFrame {
  date: string;
  k: number;
  fc: number;
}

export interface TimelineResponse {
  start: string;
  end: string;
  hotspots_until: string | null;
  dates: string[];
  cells: string[];
  p: number[][];
  risk: number[][];
  alert: number[][];
  dc: number[][];
  hot: Array<Array<[number, number]>>;
  counts: { alerts: number[]; hotspots: number[] };
}

export interface AlertEpisode {
  cell_id: string;
  town: string;
  province: string;
  country: string;
  lat: number;
  lon: number;
  peat_frac: number;
  first_date: string;
  last_date: string;
  days: number;
  status: string;
  level: RiskClass;
  p_peak: number;
  outcome?: "verified" | "unverified" | "pending" | null;
  outcome_hotspots?: number;
}

export interface AlertsResponse {
  date: string;
  cooldown_days: number;
  count: number;
  window_days: number;
  alerts: AlertEpisode[];
}

export interface SentLogEntry {
  key: string;
  cell_id: string;
  town: string;
  province: string;
  level: RiskClass;
  lat: number;
  lon: number;
  alert_date: string;
  sent_at: string;
  recipients: number;
}

export interface TgSub {
  id: string;
  name: string;
  chat: string;
  province: string;
  area_name?: string | null;
  min_level: RiskClass;
  lang: "id" | "en";
}

export interface TgStatus {
  configured: boolean;
  bot?: string;
  bot_error?: string;
}

export interface TgLogEntry {
  sent_at: string;
  ok: boolean;
  cell_id: string;
  town: string;
  province: string;
  level: RiskClass;
  first_date?: string;
  alert_date: string;
  sub_id: string;
}

export interface TgRunResponse {
  date: string;
  mode: "live" | "dry_run";
  active_alerts: number;
  results: Array<{
    status: "sent" | "dry_run" | "nothing_new" | "error";
    sub: { id: string; name: string; chat: string };
    n_alerts: number;
    text?: string;
    error?: string;
  }>;
}

export interface VerificationResponse {
  start: string;
  end: string;
  evaluated_until?: string;
  pending_days: number;
  hotspots_until?: string;
  alert_threshold: number;
  horizon_days: number;
  totals: {
    n: number;
    tp: number;
    fp: number;
    fn: number;
    tn: number;
    recall: number;
    precision: number;
    lift: number | null;
    base_rate: number;
    alert_rate: number;
  };
  reference_test: { recall: number; precision: number; alert_rate: number };
  daily: { dates: string[]; tp: number[]; fp: number[]; fn: number[] };
  provinces: Array<{ province: string; tp: number; fn: number; recall: number; precision: number; lift: number | null }>;
  reliability: Array<{ lo: number; hi: number; n: number; p_mean: number; obs_rate: number }>;
}

export interface AnalogResponse {
  date: string;
  horizon: number;
  province: string | null;
  method: { search_days: number };
  state: { dc: number; dc_high: number; rain_30d: number; oni: number; hot_30d: number };
  outlook: {
    category: "much_above" | "above" | "normal" | "below";
    median: number;
    min: number;
    max: number;
    clim_median: number;
    percentile: number;
  } | null;
  actual_after: Record<string, number | null>;
  analogs: Array<{ year: number; similarity: number }>;
  years: Array<{
    year: number;
    date: string;
    offset_days: number;
    similarity: number;
    state: { dc: number; rain_30d: number; oni: number; hot_30d: number };
    after: Record<string, number | null>;
  }>;
  charts: {
    days: number[];
    current: { dc: (number | null)[]; hot: (number | null)[] };
    analogs: Array<{ year: number; dc: (number | null)[]; hot: (number | null)[] }>;
  };
}

export interface ModelInfoResponse {
  M1: { members: string[]; val_macro_f1: number; test_macro_f1: number; baseline_persistence_val: number; baseline_persistence_test: number };
  M2: {
    alert_threshold: number;
    test_model_only: { pr_auc: number; roc_auc: number; brier: number };
    baseline_climatology_test: { pr_auc: number; roc_auc: number; brier: number };
    test_alert: { recall: number; precision: number; alert_rate: number };
  };
  M3: { test_mae_per_horizon: { gru: number[][]; persistence: number[][] } };
}
