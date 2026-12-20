import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { fmtDate, fmtNum, fmtShort, pct, placeName } from "@/lib/api";
import { ChartCanvas } from "@/lib/charts";
import { SIM_PRESETS } from "@/lib/colors";
import { translate, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { SimParams, SimResponse } from "@/types/peatfire";
import type { ChartConfiguration } from "chart.js";

interface SimTabProps {
  lang: Lang;
  date: string | null;
  params: SimParams;
  preset: string;
  result: SimResponse | null;
  loading: boolean;
  error: string | null;
  onChangeParams: (next: SimParams, preset: string) => void;
  onOpenCell: (cellId: string) => void;
}

export function SimTab({
  lang,
  date,
  params,
  preset,
  result,
  loading,
  error,
  onChangeParams,
  onOpenCell,
}: SimTabProps) {
  const t = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);

  const applyPreset = (name: keyof typeof SIM_PRESETS) => {
    const p = SIM_PRESETS[name];
    onChangeParams(
      {
        ...params,
        rain: p.rain,
        temp: p.temp,
        rh: p.rh,
        wind: p.wind,
        oniOn: p.oniOn,
        oni: "oni" in p ? p.oni : params.oni,
      },
      name
    );
  };

  const updateField = <K extends keyof SimParams>(key: K, value: SimParams[K]) => {
    onChangeParams({ ...params, [key]: value }, "custom");
  };

  const sliders: Array<{
    key: "days" | "rain" | "temp" | "rh" | "wind";
    min: number;
    max: number;
    step: number;
    fmt: (v: number) => string;
  }> = [
    { key: "days", min: 1, max: 14, step: 1, fmt: (v) => t("sim.daysVal", { n: v }) },
    {
      key: "rain",
      min: 0,
      max: 3,
      step: 0.1,
      fmt: (v) => (v === 0 ? t("sim.noRain") : t("sim.rainVal", { pct: Math.round(v * 100) })),
    },
    { key: "temp", min: -3, max: 5, step: 0.5, fmt: (v) => `${v > 0 ? "+" : ""}${fmtNum(v, 1)} °C` },
    { key: "rh", min: -30, max: 20, step: 1, fmt: (v) => `${v > 0 ? "+" : ""}${fmtNum(v, 0)} ${t("sim.pp")}` },
    { key: "wind", min: 0.5, max: 3, step: 0.1, fmt: (v) => `${Math.round(v * 100)}%` },
  ];

  const signed = (v: number, nd = 0) => `${v > 0 ? "+" : ""}${fmtNum(v, nd)}`;

  const alertsChartCfg: ChartConfiguration | null = result
    ? {
        type: "line",
        data: {
          labels: result.dates.map((d) => fmtShort(lang, d)),
          datasets: [
            { label: t("sim.colBase"), data: result.series.base.alerts, borderColor: "#8a948f", borderDash: [5, 4], pointRadius: 0, borderWidth: 1.6 },
            { label: t("sim.colScen"), data: result.series.scen.alerts, borderColor: "#d7191c", pointRadius: 0, borderWidth: 2.2 },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          interaction: { mode: "index", intersect: false },
          plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } } },
          scales: {
            x: { ticks: { maxTicksLimit: 5, font: { size: 10 } }, grid: { display: false } },
            y: { beginAtZero: true, title: { display: true, text: t("sim.chartAlerts"), font: { size: 10 } } },
          },
        },
      }
    : null;

  const dcChartCfg: ChartConfiguration | null = result
    ? {
        type: "line",
        data: {
          labels: result.dates.map((d) => fmtShort(lang, d)),
          datasets: [
            { label: t("sim.colBase"), data: result.series.base.dc_mean, borderColor: "#8a948f", borderDash: [5, 4], pointRadius: 0, borderWidth: 1.6 },
            { label: t("sim.colScen"), data: result.series.scen.dc_mean, borderColor: "#f46d43", pointRadius: 0, borderWidth: 2.2 },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          interaction: { mode: "index", intersect: false },
          plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } } },
          scales: {
            x: { ticks: { maxTicksLimit: 5, font: { size: 10 } }, grid: { display: false } },
            y: { beginAtZero: true, title: { display: true, text: t("sim.chartDc"), font: { size: 10 } } },
          },
        },
      }
    : null;

  const topCells = result
    ? result.cells.filter((c) => c.dp >= 0.05).sort((x, y) => y.dp - x.dp).slice(0, 8)
    : [];

  return (
    <div className="space-y-3.5">
      <Card className="gap-2.5 py-3.5">
        <CardHeader className="px-3.5 pb-0">
          <CardTitle className="text-sm">{t("sim.title")}</CardTitle>
          <CardDescription className="text-xs">{t("sim.intro", { date: fmtDate(lang, date) })}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 px-3.5">
          <div>
            <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">{t("sim.presets")}</div>
            <div className="grid grid-cols-2 gap-1.5">
              {(["extreme", "dry", "normal", "wet"] as const).map((name) => (
                <Button
                  key={name}
                  type="button"
                  size="sm"
                  variant={preset === name ? "default" : "outline"}
                  onClick={() => applyPreset(name)}
                  className="h-auto min-h-11 py-1.5 text-center text-xs whitespace-normal md:min-h-9"
                >
                  {t(`sim.preset.${name}`)}
                </Button>
              ))}
            </div>
          </div>

          <div
            aria-live="polite"
            className="flex min-h-11 flex-col justify-center rounded-md bg-accent px-3 py-1.5 text-xs text-accent-foreground"
          >
            {error ? (
              <span className="font-medium text-[var(--alert-accent-ink)]">{t("sim.error", { msg: error })}</span>
            ) : !result ? (
              <span>{t("sim.running")}</span>
            ) : (
              <>
                <b className="tabular-nums">
                  {t("sim.miniAlerts", {
                    a: result.counts.base.alert,
                    b: result.counts.scen.alert,
                    d: `${result.counts.scen.alert - result.counts.base.alert >= 0 ? "+" : ""}${result.counts.scen.alert - result.counts.base.alert}`,
                  })}
                </b>
                <span className="tabular-nums">
                  {t("sim.miniP", {
                    a: pct(result.series.base.p_mean.at(-1)),
                    b: pct(result.series.scen.p_mean.at(-1)),
                  })}
                  {loading ? ` · ${t("sim.running")}` : ""}
                </span>
              </>
            )}
          </div>

          <div className="space-y-3">
            {sliders.map((s) => (
              <div key={s.key} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span>{t(`sim.${s.key}`)}</span>
                  <span className="font-bold text-primary tabular-nums">{s.fmt(params[s.key])}</span>
                </div>
                <Slider
                  aria-label={t(`sim.${s.key}`)}
                  min={s.min}
                  max={s.max}
                  step={s.step}
                  value={[params[s.key]]}
                  onValueChange={(v) => updateField(s.key, v[0] ?? params[s.key])}
                />
              </div>
            ))}

            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="sim-oni" className="text-xs font-normal">
                  {t("sim.oni")}
                  {result?.oni_base !== null && result?.oni_base !== undefined
                    ? ` (${t("sim.oniObserved", { v: `${result.oni_base > 0 ? "+" : ""}${fmtNum(result.oni_base, 2)}` })})`
                    : ""}
                </Label>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-primary tabular-nums">
                    {params.oniOn ? `${params.oni > 0 ? "+" : ""}${fmtNum(params.oni, 1)}` : "–"}
                  </span>
                  <Switch
                    id="sim-oni"
                    checked={params.oniOn}
                    onCheckedChange={(v) => updateField("oniOn", v)}
                  />
                </div>
              </div>
              <Slider
                aria-label={t("sim.oni")}
                min={-2}
                max={3}
                step={0.1}
                disabled={!params.oniOn}
                value={[params.oni]}
                onValueChange={(v) => updateField("oni", v[0] ?? params.oni)}
              />
              <p className="text-[11px] text-muted-foreground">{t("sim.oniHint")}</p>
            </div>
          </div>

          <Button type="button" variant="outline" className="h-11 md:h-9" onClick={() => applyPreset("normal")}>
            {t("sim.reset")}
          </Button>
        </CardContent>
      </Card>

      {error && (
        <Card className="border-destructive/40 py-3">
          <CardContent className="px-3.5 text-xs font-medium text-[var(--alert-accent-ink)]">
            {t("sim.error", { msg: error })}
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
              <CardTitle className="text-sm">
                {t("sim.resultTitle", { date: fmtDate(lang, result.end_date), n: result.days })}
              </CardTitle>
              <CardDescription className="text-xs">
                {result.baseline === "observed"
                  ? t("sim.baseObserved", {
                      start: fmtShort(lang, result.dates[0]),
                      end: fmtShort(lang, result.end_date),
                    })
                  : t("sim.baseRecent", { date: fmtDate(lang, result.date), n: result.days })}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 px-3.5">
              <div className="text-sm font-bold">
                {t("sim.headline", { up: result.new_alerts, down: result.gone_alerts })}
              </div>
              <Table className="text-xs tabular-nums">
                <TableHeader>
                  <TableRow>
                    <TableHead />
                    <TableHead className="text-right">{t("sim.colBase")}</TableHead>
                    <TableHead className="text-right">{t("sim.colScen")}</TableHead>
                    <TableHead className="text-right">{t("sim.colDiff")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(
                    [
                      ["sim.rowAlerts", result.counts.base.alert, result.counts.scen.alert, false],
                      ["sim.rowHigh", result.counts.base.Tinggi, result.counts.scen.Tinggi, false],
                      ["sim.rowP", result.series.base.p_mean.at(-1) ?? 0, result.series.scen.p_mean.at(-1) ?? 0, true],
                      ["sim.rowDc", result.series.base.dc_mean.at(-1) ?? 0, result.series.scen.dc_mean.at(-1) ?? 0, false],
                    ] as const
                  ).map(([key, a, b, isPct]) => {
                    const diff = b - a;
                    const cls = diff > 0.0005 ? "text-[var(--high)] font-bold" : diff < -0.0005 ? "text-[var(--low)] font-bold" : "";
                    return (
                      <TableRow key={key}>
                        <TableCell className="font-medium">{t(key)}</TableCell>
                        <TableCell className="text-right">{isPct ? pct(a) : fmtNum(a, 0)}</TableCell>
                        <TableCell className="text-right">{isPct ? pct(b) : fmtNum(b, 0)}</TableCell>
                        <TableCell className={cn("text-right", cls)}>
                          {isPct ? `${signed(diff * 100, 1)} ${t("sim.points")}` : signed(diff, 0)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>

              {alertsChartCfg && (
                <div className="h-[150px]">
                  <ChartCanvas config={alertsChartCfg} />
                </div>
              )}
              {dcChartCfg && (
                <div className="h-[150px]">
                  <ChartCanvas config={dcChartCfg} />
                </div>
              )}
              <p className="text-[11px] text-muted-foreground">{t("sim.mapNote")}</p>
            </CardContent>
          </Card>

          <Card className="gap-2 py-3.5">
            <CardHeader className="px-3.5 pb-0">
              <CardTitle className="text-sm">{t("sim.top")}</CardTitle>
            </CardHeader>
            <CardContent className="px-3.5">
              {!topCells.length ? (
                <div className="text-xs text-muted-foreground">{t("sim.topNone")}</div>
              ) : (
                <ol className="divide-y divide-border">
                  {topCells.map((c, i) => (
                    <li key={c.cell_id}>
                      <button
                        type="button"
                        onClick={() => onOpenCell(c.cell_id)}
                        title={placeName(c)}
                        className="grid w-full grid-cols-[24px_1fr_auto] items-center gap-2 rounded-md px-1.5 py-2 text-left transition-colors hover:bg-secondary"
                      >
                        <span className="text-right text-xs font-semibold text-muted-foreground tabular-nums">{i + 1}</span>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold">{c.town}</div>
                          <div className="truncate text-[11px] text-muted-foreground">
                            {c.province} · {pct(c.base.p_hotspot)} → {pct(c.scen.p_hotspot)}
                            {c.scen.alert && !c.base.alert ? ` · ${t("sim.tipNewAlert")}` : ""}
                          </div>
                        </div>
                        <span className="text-sm font-bold text-[var(--high)] tabular-nums">
                          +{Math.round(c.dp * 100)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>

          <Card className="py-3">
            <CardContent className="px-3.5 text-xs text-muted-foreground">{t("sim.caveat")}</CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
