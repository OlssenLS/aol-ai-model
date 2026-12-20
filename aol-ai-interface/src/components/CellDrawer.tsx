import { Copy, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { fmtDate, fmtNum, fmtShort, gmapsUrl, pct, placeName } from "@/lib/api";
import { ChartCanvas } from "@/lib/charts";
import { CLASS_COLOR, CLASSES, dcClass, inkOn } from "@/lib/colors";
import { translate, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { CellDetailResponse, RiskCell, SimResponse } from "@/types/peatfire";
import type { ChartConfiguration } from "chart.js";

interface CellDrawerProps {
  lang: Lang;
  cellId: string | null;
  cell: CellDetailResponse | null;
  fallbackCell: RiskCell | null;
  error: string | null;
  simResult: SimResponse | null;
  simActive: boolean;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const IND_KEYS = [
  "dry_days", "rain_7d", "rain_30d", "rh", "rh_delta_7d",
  "tmax", "wind", "gwettop", "dc", "dmc", "fwi", "oni", "peat_frac",
];

export function CellDrawer({
  lang,
  cellId,
  cell,
  fallbackCell,
  error,
  simResult,
  simActive,
  onClose,
  onToast,
}: CellDrawerProps) {
  const t = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);

  const simCell = simActive && simResult && cellId ? simResult.cells.find((x) => x.cell_id === cellId) : null;

  const simChartCfg: ChartConfiguration | null =
    simCell && simResult
      ? {
          type: "line",
          data: {
            labels: simResult.dates.map((d) => fmtShort(lang, d)),
            datasets: [
              { label: `${t("chart.p")} (${t("sim.colBase")})`, data: simCell.series.p_base, borderColor: "#184a37", borderDash: [5, 4], pointRadius: 0, borderWidth: 1.4, yAxisID: "y1" },
              { label: `${t("chart.p")} (${t("sim.colScen")})`, data: simCell.series.p_scen, borderColor: "#184a37", pointRadius: 0, borderWidth: 2.2, yAxisID: "y1" },
              { label: `DC (${t("sim.colBase")})`, data: simCell.series.dc_base, borderColor: "#f46d43", borderDash: [5, 4], pointRadius: 0, borderWidth: 1.4, yAxisID: "y" },
              { label: `DC (${t("sim.colScen")})`, data: simCell.series.dc_scen, borderColor: "#f46d43", pointRadius: 0, borderWidth: 2.2, yAxisID: "y" },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            interaction: { mode: "index", intersect: false },
            plugins: { legend: { labels: { boxWidth: 10, font: { size: 10 } } } },
            scales: {
              x: { ticks: { maxTicksLimit: 5, font: { size: 10 } }, grid: { display: false } },
              y: { beginAtZero: true, title: { display: true, text: "DC", font: { size: 10 } } },
              y1: { position: "right", min: 0, max: 1, grid: { drawOnChartArea: false }, ticks: { callback: (v) => `${Math.round(Number(v) * 100)}%` } },
            },
          },
        }
      : null;

  const trend1Cfg: ChartConfiguration | null = cell
    ? {
        type: "bar",
        data: {
          labels: cell.trend.dates.map((d) => fmtShort(lang, d)),
          datasets: [
            { type: "line", label: t("chart.dc"), data: cell.trend.dc, borderColor: "#a50026", pointRadius: 0, borderWidth: 2, yAxisID: "y" },
            { type: "bar", label: t("chart.rain"), data: cell.trend.prcp, backgroundColor: "rgba(69, 117, 180, 0.55)", yAxisID: "y1" },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          interaction: { mode: "index", intersect: false },
          plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } } },
          scales: {
            x: { ticks: { maxTicksLimit: 6, font: { size: 10 } }, grid: { display: false } },
            y: { position: "left", beginAtZero: true },
            y1: { position: "right", beginAtZero: true, grid: { drawOnChartArea: false } },
          },
        },
      }
    : null;

  const trend2Cfg: ChartConfiguration | null = cell
    ? {
        type: "line",
        data: {
          labels: cell.trend.dates.map((d) => fmtShort(lang, d)),
          datasets: [
            { label: t("chart.p"), data: cell.trend.p_hotspot, borderColor: "#d7191c", pointRadius: 0, borderWidth: 2, yAxisID: "y" },
            { label: t("chart.rh"), data: cell.trend.rh, borderColor: "#2a9d8f", pointRadius: 0, borderWidth: 1.5, yAxisID: "y1" },
            { label: t("chart.thr"), data: cell.trend.dates.map(() => cell.alert_threshold), borderColor: "#a50026", borderDash: [5, 5], pointRadius: 0, borderWidth: 1.2, yAxisID: "y" },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          interaction: { mode: "index", intersect: false },
          plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } } },
          scales: {
            x: { ticks: { maxTicksLimit: 6, font: { size: 10 } }, grid: { display: false } },
            y: { position: "left", min: 0, max: 1, ticks: { callback: (v) => `${Math.round(Number(v) * 100)}%` } },
            y1: { position: "right", min: 0, max: 100, grid: { drawOnChartArea: false } },
          },
        },
      }
    : null;

  const heading = cell ? placeName(cell) : fallbackCell ? placeName(fallbackCell) : cellId || "";

  return (
    <Sheet open={Boolean(cellId)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        className="z-[1100] w-full overflow-y-auto p-0 sm:max-w-[468px]"
      >
        <SheetHeader className="border-b px-4 py-3.5 pr-12 text-left">
          <SheetTitle className="text-lg">{heading}</SheetTitle>
          {cell ? (
            <SheetDescription asChild>
              <div className="space-y-0.5 text-xs text-muted-foreground">
                <div>{t("drawer.near", { town: cell.town, km: cell.town_km })}</div>
                <div className="tabular-nums">
                  {t(`country.${cell.country}`)} · {cell.lat.toFixed(2)}, {cell.lon.toFixed(2)} · {fmtDate(lang, cell.date)}
                </div>
                <div>{t("drawer.peat", { pct: fmtNum(cell.peat_frac, 0) })}</div>
                <div className="flex flex-wrap gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-11 md:h-8"
                    onClick={() => {
                      if (navigator.clipboard) {
                        navigator.clipboard.writeText(window.location.href).then(() => onToast(t("drawer.copied")), () => {});
                      }
                    }}
                  >
                    <Copy className="size-3.5" aria-hidden="true" />
                    {t("drawer.copy")}
                  </Button>
                  <Button asChild variant="outline" size="sm" className="h-11 md:h-8">
                    <a href={gmapsUrl(cell.lat, cell.lon)} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="size-3.5" aria-hidden="true" />
                      {t("drawer.gmaps")}
                    </a>
                  </Button>
                </div>
              </div>
            </SheetDescription>
          ) : (
            <SheetDescription>{t("loading")}</SheetDescription>
          )}
        </SheetHeader>

        <div className="space-y-4 p-4">
          {!cell ? (
            error ? (
              <div className="text-sm font-medium text-[var(--alert-accent-ink)]">
                {t("error.generic", { msg: error })}
              </div>
            ) : (
              <div className="text-sm text-muted-foreground">{t("loading")}</div>
            )
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-lg border bg-background p-3">
                  <div className="text-xs font-medium text-muted-foreground">{t("drawer.riskTitle")}</div>
                  <div className="my-1 text-2xl font-extrabold">{t(`level.${cell.risk_level}`)}</div>
                  <div className="text-[11px] text-muted-foreground">{t("drawer.riskSub")}</div>
                </div>
                <div className="rounded-lg border bg-background p-3">
                  <div className="text-xs font-medium text-muted-foreground">{t("drawer.probTitle")}</div>
                  <div className="my-1 text-2xl font-extrabold tabular-nums">{pct(cell.p_hotspot)}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {t("drawer.probSub", { thr: pct(cell.alert_threshold) })}
                  </div>
                </div>
                <div
                  className={cn(
                    "col-span-2 rounded-md px-3 py-2 text-center text-xs font-bold",
                    cell.alert ? "bg-[var(--high)] text-white" : "bg-secondary text-muted-foreground"
                  )}
                >
                  {cell.alert ? t("drawer.alertOn") : t("drawer.alertOff")}
                </div>
              </div>

              <div
                className="rounded-lg border-l-4 bg-secondary p-3"
                style={{ borderLeftColor: CLASS_COLOR[cell.action_level] }}
              >
                <div className="text-xs font-semibold text-muted-foreground">{t("drawer.actionTitle")}</div>
                <div className="mt-1 text-sm font-semibold">{t(`action.${cell.action_level}`)}</div>
                <div className="mt-1 text-[11px] text-muted-foreground">{t("action.note")}</div>
              </div>

              {simCell && simResult && (
                <section className="space-y-2 rounded-lg border border-primary bg-accent p-3">
                  <h3 className="text-sm font-semibold">{t("drawer.simTitle", { date: fmtDate(lang, simResult.end_date) })}</h3>
                  <p className="text-xs tabular-nums">
                    {t("drawer.riskTitle")}: {t(`level.${simCell.base.risk_level}`)} → {t(`level.${simCell.scen.risk_level}`)} ·{" "}
                    {t("layer.prob")}: {pct(simCell.base.p_hotspot)} → {pct(simCell.scen.p_hotspot)} · DC{" "}
                    {fmtNum(simCell.base.dc, 0)} → {fmtNum(simCell.scen.dc, 0)}
                  </p>
                  {simCell.scen.alert !== simCell.base.alert && (
                    <div className={cn("text-xs font-bold", simCell.scen.alert ? "text-[var(--high)]" : "text-[var(--low)]")}>
                      {simCell.scen.alert ? t("sim.tipNewAlert") : t("sim.tipGoneAlert")}
                    </div>
                  )}
                  {simChartCfg && (
                    <div className="h-[160px]">
                      <ChartCanvas config={simChartCfg} />
                    </div>
                  )}
                  <p className="text-[11px] text-muted-foreground">{t("drawer.simNote")}</p>
                </section>
              )}

              <section className="space-y-2">
                <h3 className="text-sm font-semibold">{t("drawer.outlookTitle")}</h3>
                {cell.indicators.dc !== null && cell.indicators.dc !== undefined && (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {t("drawer.dcNow", {
                      dc: fmtNum(cell.indicators.dc, 0),
                      cls: t(`class.${dcClass(cell.indicators.dc)}`),
                    })}
                  </p>
                )}
                {cell.outlook?.length ? (
                  <div className="grid grid-cols-5 gap-1.5">
                    {cell.outlook.map((f) => {
                      const cls = dcClass(f.dc);
                      const bg = CLASS_COLOR[cls];
                      return (
                        <div
                          key={f.day}
                          className="rounded-md px-1 py-1.5 text-center tabular-nums"
                          style={{ background: bg, color: inkOn(bg) }}
                        >
                          <div className="text-[10px] opacity-90">{fmtShort(lang, f.date)}</div>
                          <div className="text-sm font-bold">{fmtNum(f.dc, 0)}</div>
                          <div className="text-[10px]">{t(`class.${cls}`)}</div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">{t("drawer.outlookNone")}</p>
                )}
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold">{t("drawer.probsTitle")}</h3>
                {CLASSES.map((cls) => {
                  const p = cell.risk_probs[cls] || 0;
                  return (
                    <div key={cls} className="grid grid-cols-[70px_1fr_44px] items-center gap-2 text-xs">
                      <span>{t(`class.${cls}`)}</span>
                      <div className="h-2.5 overflow-hidden rounded-sm bg-secondary">
                        <div className="h-full rounded-sm" style={{ width: `${Math.round(p * 100)}%`, background: CLASS_COLOR[cls] }} />
                      </div>
                      <span className="text-right tabular-nums">{pct(p)}</span>
                    </div>
                  );
                })}
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold">{t("drawer.driversTitle")}</h3>
                <p className="text-xs text-muted-foreground">{t("drawer.driversHint")}</p>
                <ul className="divide-y divide-border text-xs">
                  {cell.drivers.map((d) => (
                    <li key={d.feature} className="grid grid-cols-[16px_1fr_auto] items-center gap-2 py-1.5">
                      <span className={cn("font-extrabold", d.effect === "raises" ? "text-[var(--high)]" : "text-[var(--low)]")}>
                        {d.effect === "raises" ? "▲" : "▼"}
                      </span>
                      <span>
                        {t(`feat.${d.feature}`)}{" "}
                        <span className="text-muted-foreground">({t(`drawer.${d.effect}`)})</span>
                      </span>
                      <span className="text-muted-foreground tabular-nums">
                        {d.shap >= 0 ? "+" : ""}
                        {fmtNum(d.shap, 2)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="space-y-2">
                <h3 className="text-sm font-semibold">{t("drawer.trendTitle")}</h3>
                {trend1Cfg && (
                  <div className="h-[175px]">
                    <ChartCanvas config={trend1Cfg} />
                  </div>
                )}
                {trend2Cfg && (
                  <div className="h-[175px]">
                    <ChartCanvas config={trend2Cfg} />
                  </div>
                )}
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold">{t("drawer.indTitle")}</h3>
                <div className="grid grid-cols-1 gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
                  {IND_KEYS.map((k) => {
                    const v = cell.indicators[k];
                    const nd = k === "gwettop" || k === "oni" ? 2 : k === "peat_frac" || k === "dry_days" ? 0 : 1;
                    return (
                      <div key={k} className="flex justify-between gap-2 border-b border-dotted py-1">
                        <span className="text-muted-foreground">{t(`feat.${k}`)}</span>
                        <span className="font-semibold tabular-nums">{v === null || v === undefined ? "–" : fmtNum(v, nd)}</span>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold">{t("drawer.verifyTitle")}</h3>
                <Badge variant={cell.verify?.hotspots_next5 ? "default" : "secondary"}>
                  {!cell.verify
                    ? t("drawer.verifyNone")
                    : t("drawer.verify", { n: cell.verify.hotspots_next5 })}
                </Badge>
              </section>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
