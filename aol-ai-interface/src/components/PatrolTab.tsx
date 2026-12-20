import { Download, ExternalLink, Printer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { fmtDate, fmtNum, pct, placeName } from "@/lib/api";
import { teamColor } from "@/lib/colors";
import { downloadBlob } from "@/lib/geo";
import { translate, type Lang } from "@/lib/i18n";
import { openPatrolPrintWindow } from "@/lib/sitrep";
import { cn } from "@/lib/utils";
import type { MetaResponse, PatrolBase, PatrolResponse, PatrolTeam } from "@/types/peatfire";

export interface PatrolParams {
  teams: number;
  stops: number;
  peat: boolean;
  bases: string[];
  province: string;
  maxKm: number;
}

interface PatrolTabProps {
  lang: Lang;
  meta: MetaResponse | null;
  date: string | null;
  params: PatrolParams;
  bases: PatrolBase[];
  result: PatrolResponse | null;
  loading: boolean;
  error: string | null;
  onChangeParams: (next: PatrolParams) => void;
  onOpenCell: (cellId: string) => void;
  onToast: (msg: string) => void;
}

const REASONS: Record<string, string> = {
  capacity: "patrol.rCapacity",
  range: "patrol.rRange",
  island: "patrol.rIsland",
};

function gmapsRoute(tm: PatrolTeam): string | null {
  if (!tm.stops.length) return null;
  const ll = (o: { lat: number; lon: number }) => `${o.lat.toFixed(4)},${o.lon.toFixed(4)}`;
  const stops = tm.stops.slice(0, 10);
  const q = new URLSearchParams({
    api: "1",
    origin: ll(tm.base),
    destination: ll(stops[stops.length - 1]),
  });
  if (stops.length > 1) q.set("waypoints", stops.slice(0, -1).map(ll).join("|"));
  return `https://www.google.com/maps/dir/?${q.toString()}`;
}

function csvCell(v: unknown): string {
  const s = String(v ?? "");
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function PatrolTab({
  lang,
  meta,
  date,
  params,
  bases,
  result,
  loading,
  error,
  onChangeParams,
  onOpenCell,
  onToast,
}: PatrolTabProps) {
  const t = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);
  const thr = meta ? meta.alert_threshold : 0.3324;

  const baseProvinces = [...new Set(bases.map((b) => b.province))];
  const idProvinces = (meta?.provinces || []).filter((pv) => !["Sarawak", "Sabah", "Brunei"].includes(pv));

  const downloadCsv = (r: PatrolResponse) => {
    const rows = [
      ["date", "team", "post", "order", "cell_id", "town", "province", "lat", "lon", "p_hotspot", "alert", "peat_pct", "leg_km"],
    ];
    for (const tm of r.teams) {
      for (const s of tm.stops) {
        rows.push([
          r.date,
          String(tm.team),
          tm.base.town,
          String(s.order),
          s.cell_id,
          s.town,
          s.province,
          s.lat.toFixed(2),
          s.lon.toFixed(2),
          s.p_hotspot.toFixed(4),
          s.alert ? "1" : "0",
          String(Math.round(s.peat_frac)),
          String(s.leg_km),
        ]);
      }
    }
    const csv = rows.map((row) => row.map(csvCell).join(",")).join("\n");
    downloadBlob(`patrol_${r.date}.csv`, csv, "text/csv;charset=utf-8");
  };

  const share = result && result.expected_hot_cells_all ? result.expected_hot_cells / result.expected_hot_cells_all : 0;

  return (
    <div className="space-y-3.5">
      <Card className="gap-2.5 py-3.5">
        <CardHeader className="px-3.5 pb-0">
          <CardTitle className="text-sm">{t("patrol.title")}</CardTitle>
          <CardDescription className="text-xs">{t("patrol.intro", { date: fmtDate(lang, date) })}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 px-3.5">
          <div
            aria-live="polite"
            className="flex min-h-11 flex-col justify-center rounded-md bg-accent px-3 py-1.5 text-xs text-accent-foreground"
          >
            {error ? (
              <span className="font-medium text-[var(--alert-accent-ink)]">{t("error.generic", { msg: error })}</span>
            ) : !result ? (
              <span>{t("sim.running")}</span>
            ) : (
              <>
                <b className="tabular-nums">
                  {t("patrol.mini", { n: result.covered_cells, a: result.covered_alerts, all: result.area_alerts })}
                </b>
                <span className="tabular-nums">
                  {t("patrol.km", { km: fmtNum(result.total_km, 0) })}
                  {loading ? ` · ${t("sim.running")}` : ""}
                </span>
              </>
            )}
          </div>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span>{t("patrol.teams")}</span>
                <span className="font-bold text-primary tabular-nums">{t("patrol.teamsVal", { n: params.teams })}</span>
              </div>
              <Slider
                aria-label={t("patrol.teams")}
                min={1}
                max={10}
                step={1}
                value={[params.teams]}
                onValueChange={(v) => onChangeParams({ ...params, teams: v[0] ?? params.teams })}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span>{t("patrol.stops")}</span>
                <span className="font-bold text-primary tabular-nums">{t("patrol.stopsVal", { n: params.stops })}</span>
              </div>
              <Slider
                aria-label={t("patrol.stops")}
                min={1}
                max={15}
                step={1}
                value={[params.stops]}
                onValueChange={(v) => onChangeParams({ ...params, stops: v[0] ?? params.stops })}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span>{t("patrol.maxKm")}</span>
                <span className="font-bold text-primary tabular-nums">{params.maxKm} km</span>
              </div>
              <Slider
                aria-label={t("patrol.maxKm")}
                min={50}
                max={500}
                step={25}
                value={[params.maxKm]}
                onValueChange={(v) => onChangeParams({ ...params, maxKm: v[0] ?? params.maxKm })}
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="patrol-peat" className="text-xs font-normal">
                {t("patrol.peat")}
              </Label>
              <Switch
                id="patrol-peat"
                checked={params.peat}
                onCheckedChange={(v) => onChangeParams({ ...params, peat: v })}
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">{t("alerts.province")}</Label>
              <Select
                value={params.province || "__all__"}
                onValueChange={(val) => onChangeParams({ ...params, province: val === "__all__" ? "" : val })}
              >
                <SelectTrigger className="h-11 w-full text-xs md:h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="z-[1200]">
                  <SelectItem value="__all__">{t("alerts.all")}</SelectItem>
                  {idProvinces.map((pv) => (
                    <SelectItem key={pv} value={pv}>
                      {pv}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs text-muted-foreground">{t("patrol.posts")}</div>
              <div className="space-y-1.5">
                {Array.from({ length: params.teams }, (_, i) => {
                  const chosen = params.bases[i] || "__auto__";
                  return (
                    <div key={i} className="flex items-center gap-2">
                      <span
                        className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-[11px] font-bold text-white"
                        style={{ background: teamColor(i + 1) }}
                      >
                        {i + 1}
                      </span>
                      <Select
                        value={chosen}
                        onValueChange={(val) => {
                          const nextBases = [...params.bases];
                          nextBases[i] = val === "__auto__" ? "" : val;
                          onChangeParams({ ...params, bases: nextBases });
                        }}
                      >
                        <SelectTrigger size="sm" aria-label={t("patrol.team", { n: i + 1 })} className="h-11 flex-1 text-xs md:h-8">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="z-[1200]">
                          <SelectItem value="__auto__">{t("patrol.auto")}</SelectItem>
                          {baseProvinces.map((pv) => (
                            <SelectGroup key={pv}>
                              <SelectLabel>{pv}</SelectLabel>
                              {bases
                                .filter((b) => b.province === pv)
                                .map((b) => (
                                  <SelectItem key={b.town} value={b.town}>
                                    {b.town}
                                  </SelectItem>
                                ))}
                            </SelectGroup>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {error && (
        <Card className="border-destructive/40 py-3">
          <CardContent className="px-3.5 text-xs font-medium text-[var(--alert-accent-ink)]">
            {t("error.generic", { msg: error })}
          </CardContent>
        </Card>
      )}

      {!result && !error && (
        <Card className="py-3">
          <CardContent className="px-3.5 text-xs text-muted-foreground">{t("sim.running")}</CardContent>
        </Card>
      )}

      {result && (
        <>
          <Card className="gap-2.5 py-3.5">
            <CardHeader className="px-3.5 pb-0">
              <CardTitle className="text-sm">{t("patrol.sumTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 px-3.5 text-xs">
              <div className="flex justify-between border-b border-dotted py-1 tabular-nums">
                <span className="text-muted-foreground">{t("patrol.cells")}</span>
                <b>{result.covered_cells} / {result.candidates}</b>
              </div>
              <div className="flex justify-between border-b border-dotted py-1 tabular-nums">
                <span className="text-muted-foreground">{t("patrol.alertsCovered")}</span>
                <b>{result.covered_alerts} / {result.area_alerts}</b>
              </div>
              <div className="flex justify-between border-b border-dotted py-1 tabular-nums">
                <span className="text-muted-foreground">{t("patrol.expected")}</span>
                <b>{fmtNum(result.expected_hot_cells, 1)} / {fmtNum(result.expected_hot_cells_all, 1)} ({pct(share)})</b>
              </div>
              <div className="flex justify-between border-b border-dotted py-1 tabular-nums">
                <span className="text-muted-foreground">{t("patrol.totalKm")}</span>
                <b>{fmtNum(result.total_km, 0)} km</b>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button type="button" variant="outline" className="h-11 md:h-9" onClick={() => downloadCsv(result)}>
                  <Download className="size-3.5" aria-hidden="true" />
                  {t("patrol.csv")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 md:h-9"
                  onClick={() => openPatrolPrintWindow(lang, result, () => onToast(t("print.blocked")))}
                >
                  <Printer className="size-3.5" aria-hidden="true" />
                  {t("patrol.print")}
                </Button>
              </div>
            </CardContent>
          </Card>

          {!result.teams.some((tm) => tm.stops.length) && (
            <Card className="py-3">
              <CardContent className="px-3.5 text-xs text-muted-foreground">{t("patrol.none")}</CardContent>
            </Card>
          )}

          {result.teams.map((tm) => {
            const col = teamColor(tm.team);
            const url = gmapsRoute(tm);
            return (
              <Card key={tm.team} className="gap-2 border-l-4 py-3.5" style={{ borderLeftColor: col }}>
                <CardHeader className="px-3.5 pb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <CardTitle className="text-sm">{t("patrol.team", { n: tm.team })}</CardTitle>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {t("patrol.post")} {tm.base.town}
                      {tm.base.auto ? ` (${t("patrol.autoShort")})` : ""} · {fmtNum(tm.total_km, 0)} km
                    </span>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2 px-3.5">
                  {tm.stops.length ? (
                    <ol className="divide-y divide-border">
                      {tm.stops.map((s) => (
                        <li key={s.cell_id}>
                          <button
                            type="button"
                            onClick={() => onOpenCell(s.cell_id)}
                            title={placeName(s)}
                            className="grid w-full grid-cols-[24px_1fr_auto] items-center gap-2 rounded-md px-1 py-2 text-left transition-colors hover:bg-secondary"
                          >
                            <span
                              className="inline-flex size-5 items-center justify-center rounded-full border-2 text-[11px] font-bold"
                              style={{ borderColor: col }}
                            >
                              {s.order}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 truncate text-sm font-semibold">
                                <span className="truncate">{s.town}</span>
                                {s.alert && (
                                  <Badge variant="destructive" className="h-4 px-1.5 text-[10px]">
                                    {t("patrol.alert")}
                                  </Badge>
                                )}
                              </div>
                              <div className="truncate text-[11px] text-muted-foreground tabular-nums">
                                {s.province} · {t("drawer.peat", { pct: fmtNum(s.peat_frac, 0) })} · +{fmtNum(s.leg_km, 0)} km
                              </div>
                            </div>
                            <span
                              className={cn(
                                "text-sm font-bold tabular-nums",
                                s.p_hotspot >= thr ? "text-[var(--high)]" : "text-foreground"
                              )}
                            >
                              {pct(s.p_hotspot)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <div className="text-xs text-muted-foreground">{t("patrol.teamEmpty")}</div>
                  )}

                  {url && (
                    <Button asChild variant="outline" size="sm" className="h-11 md:h-8">
                      <a href={url} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="size-3.5" aria-hidden="true" />
                        {t("patrol.gmaps")}
                      </a>
                    </Button>
                  )}
                </CardContent>
              </Card>
            );
          })}

          {result.unassigned.length > 0 && (
            <Card className="gap-2 py-3.5">
              <CardHeader className="px-3.5 pb-0">
                <CardTitle className="text-sm">{t("patrol.unassigned")}</CardTitle>
              </CardHeader>
              <CardContent className="px-3.5">
                <ul className="space-y-1 text-xs">
                  {result.unassigned.map((u) => (
                    <li key={u.cell_id}>
                      <button
                        type="button"
                        onClick={() => onOpenCell(u.cell_id)}
                        className="font-semibold text-primary hover:underline"
                      >
                        {placeName(u)}
                      </button>{" "}
                      · {pct(u.p_hotspot)} · {t(REASONS[u.reason] || "patrol.rCapacity")}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          <Card className="py-3">
            <CardContent className="px-3.5 text-xs text-muted-foreground">
              {t("patrol.caveat", { p: Math.round(result.min_p * 100) })}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
