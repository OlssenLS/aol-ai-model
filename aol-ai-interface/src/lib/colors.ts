import type { RiskClass, RiskLevel } from "@/types/peatfire";

export const TEAM_COLORS = [
  "#1b9e77", "#7570b3", "#e7298a", "#66a61e", "#e6ab02",
  "#1f78b4", "#d95f02", "#a6761d", "#666666", "#b15928",
];

export const DELTA_COLORS = ["#2166ac", "#92c5de", "#e8e8e8", "#f4a582", "#b2182b"];
export const DELTA_BREAKS = [-0.2, -0.05, 0.05, 0.2];

export const EXAMPLES = ["2015-09-20", "2019-09-15", "2023-10-01", "2026-09-15"];
export const CLASSES: RiskClass[] = ["Low", "Medium", "High", "Critical"];
export const LEVEL_COLOR: Record<RiskLevel, string> = {
  Rendah: "#4575b4",
  Sedang: "#f2a541",
  Tinggi: "#a50026",
};
export const CLASS_COLOR: Record<RiskClass, string> = {
  Low: "#4575b4",
  Medium: "#fee090",
  High: "#f46d43",
  Critical: "#a50026",
};
export const P_COLORS = ["#ffffcc", "#fed976", "#fd8d3c", "#e31a1c", "#800026"];
export const DC_BINS = [141, 261, 351];

export const TEAM = [
  "Olssen Lorand Sujati",
  "Chelsea Nathasya",
  "Belinda Hendriyanto",
  "Clarissa Linoh",
  "Dhafin Ahmad Athalla",
];

export const MEMBER_NAMES: Record<string, string> = {
  mlp: "MLP",
  catboost: "CatBoost",
  xgboost: "XGBoost",
  lgbm: "LightGBM",
  lightgbm: "LightGBM",
};

export const SIM_PRESETS = {
  extreme: { rain: 0, temp: 1.5, rh: -10, wind: 1.3, oniOn: true, oni: 2.0 },
  dry: { rain: 0.3, temp: 0.5, rh: -5, wind: 1, oniOn: false },
  normal: { rain: 1, temp: 0, rh: 0, wind: 1, oniOn: false },
  wet: { rain: 2, temp: -0.5, rh: 5, wind: 1, oniOn: false },
} as const;

export function dcClass(v: number): RiskClass {
  if (v < DC_BINS[0]) return "Low";
  if (v < DC_BINS[1]) return "Medium";
  if (v < DC_BINS[2]) return "High";
  return "Critical";
}

export function pColor(p: number): string {
  if (p < 0.05) return P_COLORS[0];
  if (p < 0.15) return P_COLORS[1];
  if (p < 0.33) return P_COLORS[2];
  if (p < 0.6) return P_COLORS[3];
  return P_COLORS[4];
}

export function deltaColor(dp: number): string {
  for (let i = 0; i < DELTA_BREAKS.length; i += 1) {
    if (dp < DELTA_BREAKS[i]) return DELTA_COLORS[i];
  }
  return DELTA_COLORS[DELTA_COLORS.length - 1];
}

export function inkOn(hex: string): string {
  const c = hex.replace("#", "");
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#18201c" : "#ffffff";
}

export function teamColor(team: number): string {
  return TEAM_COLORS[(team - 1) % TEAM_COLORS.length];
}
