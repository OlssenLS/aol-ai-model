import { useState, type ChangeEvent } from "react";
import { Download, LocateFixed, Pencil, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { apiPost, fmtDate, fmtNum, fmtShort, pct, placeName, addDays } from "@/lib/api";
import { ChartCanvas } from "@/lib/charts";
import { CLASS_COLOR, dcClass, inkOn } from "@/lib/colors";
import { AREA_EXAMPLE, AREA_MAX_FILE, downloadAreaGeojson, sketchCrosses } from "@/lib/geo";
import { translate, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { AreaResponse, GeoPolygon, SavedArea } from "@/types/peatfire";
import type { ChartConfiguration } from "chart.js";

interface AreaTabProps {
  lang: Lang;
  date: string | null;
  areas: SavedArea[];
  activeArea: SavedArea | null;
  days: number;
  result: AreaResponse | null;
  loading: boolean;
  error: string | null;
  drawingPts: Array<[number, number]> | null;
  drawName: string;
  onChangeDrawName: (name: string) => void;
  onStartDraw: () => void;
  onUndoPoint: () => void;
  onCancelDraw: () => void;
  onFinishDraw: () => void;
  onAddArea: (name: string, geometry: GeoPolygon, source: string) => void;
  onSelectArea: (id: string) => void;
  onDeleteArea: (id: string) => void;
  onRenameArea: (id: string, name: string) => void;
  onChangeDays: (days: number) => void;
  onFitArea: () => void;
  onOpenCell: (cellId: string) => void;
}

export function AreaTab({
  lang,
  date,
  areas,
  activeArea,
  days,
  result,
  loading,
  error,
  drawingPts,
  drawName,
  onChangeDrawName,
  onStartDraw,
  onUndoPoint,
  onCancelDraw,
  onFinishDraw,
  onAddArea,
  onSelectArea,
  onDeleteArea,
  onRenameArea,
  onChangeDays,
  onFitArea,
  onOpenCell,
}: AreaTabProps) {
  const [importError, setImportError] = useState<string | null>(null);
  const [armedDeleteId, setArmedDeleteId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState<string | null>(null);
  const t = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    setImportError(null);
    if (!file) return;
    if (file.size > AREA_MAX_FILE) {
      setImportError(t("area.err.file_large", { mb: AREA_MAX_FILE / 1048576 }));
      return;
    }
    let obj: unknown;
    try {
      obj = JSON.parse(await file.text());
    } catch {
      setImportError(t("area.err.json"));
      return;
    }
    try {
      const r = await apiPost<AreaResponse>("/area", { geometry: obj, date, days: 7 });
      const name = r.name || file.name.replace(/\.(geo)?json$/i, "") || t("area.defaultName", { n: areas.length + 1 });
      onAddArea(name.slice(0, 80), r.geometry, "file");
    } catch (err) {
      setImportError((err as Error).message);
    }
  };

  const crosses = drawingPts ? sketchCrosses(drawingPts) : false;

  const trendConfig: ChartConfiguration | null = result
    ? {
        type: "bar",
        data: {
          labels: result.series.dates.map((d) => fmtShort(lang, d)),
          datasets: [
            {
              type: "bar",
              label: t("area.hotDay"),
              data: result.series.hotspots,
              backgroundColor: "rgba(255, 109, 0, 0.45)",
              yAxisID: "y1",
              barPercentage: 0.95,
              categoryPercentage: 0.95,
            },
            {
              type: "line",
              label: t("area.pMean"),
              data: result.series.p_mean,
              borderColor: "#184a37",
              pointRadius: 0,
              borderWidth: 2.2,
              yAxisID: "y",
            },
            {
              type: "line",
              label: t("area.pMax"),
              data: result.series.p_max,
              borderColor: "#d7191c",
              borderDash: [4, 3],
              pointRadius: 0,
              borderWidth: 1.5,
              yAxisID: "y",
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          interaction: { mode: "index", intersect: false },
          plugins: { legend: { labels: { boxWidth: 10, font: { size: 10 } } } },
          scales: {
            x: { ticks: { maxTicksLimit: 6, font: { size: 10 } }, grid: { display: false } },
            y: { position: "left", min: 0, max: 1, ticks: { callback: (v) => `${Math.round(Number(v) * 100)}%` } },
            y1: { position: "right", beginAtZero: true, grid: { drawOnChartArea: false }, ticks: { precision: 0 } },
          },
        },
      }
    : null;

  return (
    <div className="space-y-3.5">
      <Card className="gap-2.5 py-3.5">
        <CardHeader className="px-3.5 pb-0">
          <CardTitle className="text-sm">{t("area.title")}</CardTitle>
          <CardDescription className="text-xs">{t("area.intro")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 px-3.5">
          {drawingPts !== null ? (
            <div className="space-y-2 rounded-md border border-dashed border-primary bg-accent p-3">
              <div className="text-xs">{t("area.drawHelp")}</div>
              <div className="text-xs font-medium tabular-nums">
                {t("area.points", { n: drawingPts.length })}
                {crosses && (
                  <span className="ml-1 font-semibold text-[var(--alert-accent-ink)]">
                    {t("area.err.self_intersect")}
                  </span>
                )}
              </div>
              <Input
                value={drawName}
                maxLength={80}
                placeholder={t("area.name")}
                aria-label={t("area.name")}
                onChange={(e) => onChangeDrawName(e.target.value)}
                className="h-11 md:h-9"
              />
              <div className="flex flex-wrap gap-1.5">
                <Button type="button" className="h-11 md:h-9" disabled={drawingPts.length < 3 || crosses} onClick={onFinishDraw}>
                  {t("area.finish")}
                </Button>
                <Button type="button" variant="outline" className="h-11 md:h-9" disabled={!drawingPts.length} onClick={onUndoPoint}>
                  {t("area.undo")}
                </Button>
                <Button type="button" variant="outline" className="h-11 md:h-9" onClick={onCancelDraw}>
                  {t("area.cancel")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button type="button" className="h-11 md:h-9" onClick={onStartDraw}>
                <Pencil className="size-3.5" aria-hidden="true" />
                {t("area.draw")}
              </Button>
              <Button asChild variant="outline" className="h-11 md:h-9">
                <label className="cursor-pointer">
                  <Upload className="size-3.5" aria-hidden="true" />
                  {t("area.upload")}
                  <input type="file" accept=".geojson,.json" hidden onChange={handleFile} />
                </label>
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-11 md:h-9"
                onClick={() => onAddArea(t("area.exampleName"), AREA_EXAMPLE, "example")}
              >
                {t("area.example")}
              </Button>
            </div>
          )}

          {importError && (
            <div className="text-xs font-medium text-[var(--alert-accent-ink)]">{importError}</div>
          )}

          {!areas.length ? (
            <div className="text-xs text-muted-foreground">{t("area.empty")}</div>
          ) : (
            <ul className="space-y-1.5">
              {areas.map((a) => {
                const on = activeArea?.id === a.id;
                const armed = armedDeleteId === a.id;
                return (
                  <li
                    key={a.id}
                    className={cn(
                      "flex items-center gap-1.5 rounded-md border p-1 pr-2",
                      on ? "border-primary bg-accent shadow-[inset_3px_0_0_var(--primary)]" : "bg-card hover:bg-secondary/60"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectArea(a.id)}
                      className="min-w-0 flex-1 rounded-sm px-2 py-1 text-left"
                    >
                      <div className="truncate text-sm font-semibold">{a.name}</div>
                      {a.km2 ? (
                        <div className="text-[11px] text-muted-foreground tabular-nums">
                          {fmtNum(a.km2, a.km2 < 100 ? 1 : 0)} km²
                        </div>
                      ) : null}
                    </button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-11 md:h-8"
                      title={t("area.download")}
                      onClick={() => downloadAreaGeojson(a)}
                    >
                      GeoJSON
                    </Button>
                    <Button
                      type="button"
                      variant={armed ? "destructive" : "outline"}
                      size="sm"
                      className="h-11 md:h-8"
                      title={t("area.delete")}
                      onClick={() => {
                        if (armed) {
                          setArmedDeleteId(null);
                          onDeleteArea(a.id);
                          return;
                        }
                        setArmedDeleteId(a.id);
                        setTimeout(() => setArmedDeleteId((cur) => (cur === a.id ? null : cur)), 3000);
                      }}
                    >
                      {armed ? t("area.confirmDelete") : t("area.delete")}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {activeArea && error && (
        <Card className="border-destructive/40 py-3">
          <CardContent className="px-3.5 text-xs font-medium text-[var(--alert-accent-ink)]">
            {t("error.generic", { msg: error })}
          </CardContent>
        </Card>
      )}

      {activeArea && loading && !result && !error && (
        <Card className="py-3">
          <CardContent className="px-3.5 text-xs text-muted-foreground">{t("sim.running")}</CardContent>
        </Card>
      )}

      {activeArea && result && (
        <>
          <Card className="gap-2.5 py-3.5">
            <CardContent className="space-y-3 px-3.5">
              <Input
                aria-label={t("area.name")}
                maxLength={80}
                value={editingName ?? activeArea.name}
                onChange={(e) => setEditingName(e.target.value)}
                onBlur={() => {
                  if (editingName !== null) {
                    onRenameArea(activeArea.id, editingName);
                    setEditingName(null);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                }}
                className="h-11 border-transparent bg-transparent px-1 text-base font-bold hover:border-border focus:border-border focus:bg-background md:h-9"
              />
              <div className="text-xs text-muted-foreground tabular-nums">
                {t("area.sub", {
                  date: fmtDate(lang, result.date),
                  km2: fmtNum(result.area_km2, result.area_km2 < 100 ? 1 : 0),
                  n: result.n_cells,
                })}
              </div>

              {result.now ? (
                <>
                  <div className="rounded-md border-l-4 border-l-primary bg-secondary p-3">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <span>{t("area.status")}</span>
                      <Badge>{t(`class.${result.now.worst_action}`)}</Badge>
                    </div>
                    <div className="mt-1 text-sm font-medium">{t(`action.${result.now.worst_action}`)}</div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-md bg-secondary p-2">
                      <span className="block text-[11px] text-muted-foreground">{t("area.pMean")}</span>
                      <b className={cn("text-lg tabular-nums", result.now.p_mean >= result.alert_threshold && "text-[var(--high)]")}>
                        {pct(result.now.p_mean)}
                      </b>
                    </div>
                    <div className="rounded-md bg-secondary p-2">
                      <span className="block text-[11px] text-muted-foreground">{t("area.pMax")}</span>
                      <b className={cn("text-lg tabular-nums", result.now.p_max >= result.alert_threshold && "text-[var(--high)]")}>
                        {pct(result.now.p_max)}
                      </b>
                    </div>
                    <div className="rounded-md bg-secondary p-2">
                      <span className="block text-[11px] text-muted-foreground">{t("area.alertShare")}</span>
                      <b className="text-lg tabular-nums">
                        {!result.now.alert_cells ? "0%" : result.now.alert_share >= 0.9995 ? "100%" : pct(result.now.alert_share)}
                      </b>
                    </div>
                    <div className="rounded-md bg-secondary p-2">
                      <span className="block text-[11px] text-muted-foreground">{t("area.hot", { n: result.hotspots.window_days })}</span>
                      <b className="text-lg tabular-nums">{fmtNum(result.hotspots.window_total, 0)}</b>
                    </div>
                  </div>
                </>
              ) : (
                <div className="text-xs text-muted-foreground">{t("area.noData")}</div>
              )}

              {result.coverage < 0.995 && (
                <div className="text-xs font-medium text-[var(--mid-ink)]">
                  {t("area.partial", { pct: pct(1 - result.coverage) })}
                </div>
              )}
              {result.hotspots.next5 !== null && (
                <div className="text-xs font-medium">{t("area.next5", { n: fmtNum(result.hotspots.next5, 0) })}</div>
              )}

              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" className="h-11 md:h-9" onClick={onFitArea}>
                  <LocateFixed className="size-3.5" aria-hidden="true" />
                  {t("area.fit")}
                </Button>
                <Button type="button" variant="outline" className="h-11 md:h-9" onClick={() => downloadAreaGeojson(activeArea)}>
                  <Download className="size-3.5" aria-hidden="true" />
                  {t("area.download")}
                </Button>
              </div>
            </CardContent>
          </Card>

          {trendConfig && (
            <Card className="gap-2 py-3.5">
              <CardHeader className="px-3.5 pb-0">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm">{t("area.trend")}</CardTitle>
                  <Select value={String(days)} onValueChange={(v) => onChangeDays(Number(v))}>
                    <SelectTrigger size="sm" className="h-11 w-[96px] text-xs md:h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="z-[1200]">
                      {[30, 60, 90].map((n) => (
                        <SelectItem key={n} value={String(n)}>
                          {t("tl.days", { n })}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <CardDescription className="text-xs">{t("area.trendSub")}</CardDescription>
              </CardHeader>
              <CardContent className="px-3.5">
                <div className="h-[180px]">
                  <ChartCanvas config={trendConfig} />
                </div>
              </CardContent>
            </Card>
          )}

          {result.now?.dc_forecast && (
            <Card className="gap-2 py-3.5">
              <CardHeader className="px-3.5 pb-0">
                <CardTitle className="text-sm">{t("area.fcTitle")}</CardTitle>
                <CardDescription className="text-xs">{t("area.fcSub", { now: fmtNum(result.now.dc_mean, 0) })}</CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-5 gap-1 px-3.5">
                {result.now.dc_forecast.map((v, i) => {
                  const cls = dcClass(v);
                  const bg = CLASS_COLOR[cls];
                  return (
                    <div
                      key={i}
                      className="flex flex-col items-center rounded-md px-1 py-1.5 tabular-nums"
                      style={{ background: bg, color: inkOn(bg) }}
                    >
                      <span className="text-[10px]">{fmtShort(lang, addDays(result.date, i + 1))}</span>
                      <b className="text-sm">{fmtNum(v, 0)}</b>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}

          <Card className="gap-2 py-3.5">
            <CardHeader className="px-3.5 pb-0">
              <CardTitle className="text-sm">{t("area.cellsTitle")}</CardTitle>
              <CardDescription className="text-xs">{t("area.cellsSub")}</CardDescription>
            </CardHeader>
            <CardContent className="px-3.5">
              <Table className="text-xs tabular-nums">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("area.colPlace")}</TableHead>
                    <TableHead className="text-right">{t("area.colShare")}</TableHead>
                    <TableHead className="text-right">{t("layer.prob")}</TableHead>
                    <TableHead className="text-right">{t("drawer.riskTitle")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.cells.map((c) => (
                    <TableRow key={c.cell_id}>
                      <TableCell>
                        <button
                          type="button"
                          onClick={() => onOpenCell(c.cell_id)}
                          className="w-full text-left font-semibold hover:text-primary hover:underline"
                        >
                          <div>{c.town}</div>
                          <div className="text-[11px] font-normal text-muted-foreground">{c.province}</div>
                        </button>
                      </TableCell>
                      <TableCell className="text-right">{pct(c.share)}</TableCell>
                      <TableCell
                        className={cn(
                          "text-right",
                          c.p_hotspot !== null && c.p_hotspot >= result.alert_threshold && "font-bold text-[var(--high)]"
                        )}
                      >
                        {pct(c.p_hotspot)}
                      </TableCell>
                      <TableCell className="text-right">
                        {c.risk_level ? t(`level.${c.risk_level}`) : "–"}
                        {c.alert && (
                          <Badge variant="destructive" className="ml-1 h-4 px-1 text-[10px]">
                            {t("patrol.alert")}
                          </Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card className="gap-2 py-3.5">
            <CardHeader className="px-3.5 pb-0">
              <CardTitle className="text-sm">{t("area.alertsTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="px-3.5">
              {result.alerts.length ? (
                <ul className="space-y-1.5 text-xs">
                  {result.alerts.map((e) => (
                    <li key={`${e.cell_id}-${e.first_date}`}>
                      <button
                        type="button"
                        onClick={() => onOpenCell(e.cell_id)}
                        className="font-semibold text-primary hover:underline"
                      >
                        {placeName(e)}
                      </button>{" "}
                      · {fmtShort(lang, e.first_date)}–{fmtShort(lang, e.last_date)} · {pct(e.p_peak)} ·{" "}
                      {t(`outcome.${e.outcome}`, { n: fmtNum(e.outcome_hotspots, 0) })}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="text-xs text-muted-foreground">{t("area.noAlerts")}</div>
              )}
            </CardContent>
          </Card>

          <Card className="py-3">
            <CardContent className="px-3.5 text-xs text-muted-foreground">{t("area.caveat")}</CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
