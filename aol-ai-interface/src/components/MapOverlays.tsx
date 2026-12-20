import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Layers, Pause, Play, SlidersHorizontal, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { addDays, fmtDate, fmtNum, fmtShort } from "@/lib/api";
import { ChartCanvas } from "@/lib/charts";
import { CLASS_COLOR, CLASSES, DELTA_COLORS, LEVEL_COLOR, P_COLORS } from "@/lib/colors";
import { translate, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type {
  AreaResponse,
  BasemapKind,
  HotspotsResponse,
  LayerKind,
  MetaResponse,
  RiskResponse,
  SideMode,
  SimResponse,
  TimelineFrame,
  TimelineResponse,
} from "@/types/peatfire";
import type { ChartConfiguration, Plugin } from "chart.js";

interface MapOverlaysProps {
  lang: Lang;
  meta: MetaResponse | null;
  risk: RiskResponse | null;
  date: string | null;
  basemap: BasemapKind;
  onBasemapChange: (b: BasemapKind) => void;
  layer: LayerKind;
  onLayerChange: (l: LayerKind) => void;
  horizon: number;
  onHorizonChange: (h: number) => void;
  showPeat: boolean;
  onTogglePeat: (v: boolean) => void;
  showHotspots: boolean;
  onToggleHotspots: (v: boolean) => void;
  showGrid: boolean;
  onToggleGrid: (v: boolean) => void;
  hotspots: HotspotsResponse | null;
  sideMode: SideMode;
  simResult: SimResponse | null;
  areaResult: AreaResponse | null;
  tlOpen: boolean;
  tlLoading: boolean;
  tlError: string | null;
  tlData: TimelineResponse | null;
  tlFrames: TimelineFrame[] | null;
  tlIdx: number;
  tlPlaying: boolean;
  tlSpeed: number;
  tlLen: number;
  tlShowHot: boolean;
  onOpenPlayer: () => void;
  onClosePlayer: () => void;
  onTogglePlay: () => void;
  onSeekFrame: (idx: number) => void;
  onChangeSpeed: (s: number) => void;
  onChangeLen: (len: number) => void;
  onToggleTlHot: (v: boolean) => void;
  onGotoFrameDate: (date: string) => void;
}

export function MapOverlays(props: MapOverlaysProps) {
  const {
    lang,
    meta,
    risk,
    date,
    basemap,
    onBasemapChange,
    layer,
    onLayerChange,
    horizon,
    onHorizonChange,
    showPeat,
    onTogglePeat,
    showHotspots,
    onToggleHotspots,
    showGrid,
    onToggleGrid,
    hotspots,
    sideMode,
    simResult,
    areaResult,
    tlOpen,
    tlLoading,
    tlError,
    tlData,
    tlFrames,
    tlIdx,
    tlPlaying,
    tlSpeed,
    tlLen,
    tlShowHot,
    onOpenPlayer,
    onClosePlayer,
    onTogglePlay,
    onSeekFrame,
    onChangeSpeed,
    onChangeLen,
    onToggleTlHot,
    onGotoFrameDate,
  } = props;

  const [ctlExpanded, setCtlExpanded] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 768 : true
  );
  const [legendOpen, setLegendOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 768 : true
  );

  // Sync panel visibility when crossing the md breakpoint so narrow viewports stay unobstructed
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const onChange = (e: MediaQueryListEvent) => {
      if (!e.matches) {
        setCtlExpanded(false);
        setLegendOpen(false);
      }
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const toggleCtl = () => {
    setCtlExpanded((prev) => {
      const next = !prev;
      if (next && typeof window !== "undefined" && window.innerWidth < 768) {
        setLegendOpen(false);
      }
      return next;
    });
  };

  const openLegend = () => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setCtlExpanded(false);
    }
    setLegendOpen(true);
  };
  const t = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);

  const simActive = sideMode === "sim" && simResult !== null;
  const activeFrame = tlFrames ? tlFrames[tlIdx] : null;
  const effectiveLayer: LayerKind = tlOpen && activeFrame?.fc ? "dc" : layer;

  const layerOptions: Array<{ key: LayerKind; label: string }> = [
    { key: "risk", label: t("layer.risk") },
    { key: "prob", label: t("layer.prob") },
    { key: "dc", label: t("layer.dc") },
  ];
  if (simActive) layerOptions.push({ key: "delta", label: t("layer.delta") });

  const thrPct = meta ? Math.round(meta.alert_threshold * 100) : 33;

  // Timeline Chart.js config
  const tlChartConfig: ChartConfiguration | null = (() => {
    if (!tlOpen || !tlData || !tlFrames) return null;
    const hmax = tlData.hotspots_until;
    const labels = tlFrames.map((f) => f.date);
    const alerts = tlFrames.map((f) => (f.fc ? null : tlData.counts.alerts[f.k]));
    const hots = tlFrames.map((f) => (f.fc || !hmax || f.date > hmax ? null : tlData.counts.hotspots[f.k]));
    return {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            type: "bar",
            label: t("tl.chartHot"),
            data: hots,
            backgroundColor: "rgba(255, 109, 0, 0.55)",
            yAxisID: "y1",
            barPercentage: 1,
            categoryPercentage: 1,
          },
          {
            type: "line",
            label: t("tl.chartAlerts"),
            data: alerts,
            borderColor: "#d7191c",
            pointRadius: 0,
            borderWidth: 1.8,
            yAxisID: "y",
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { position: "right", labels: { boxWidth: 10, font: { size: 10 } } },
          tooltip: { callbacks: { title: (items) => fmtDate(lang, labels[items[0].dataIndex]) } },
        },
        scales: {
          x: {
            ticks: { maxTicksLimit: 8, font: { size: 10 }, callback: (v) => fmtShort(lang, labels[Number(v)]) },
            grid: { display: false },
          },
          y: { beginAtZero: true, ticks: { font: { size: 9 }, maxTicksLimit: 3 } },
          y1: { position: "right", beginAtZero: true, grid: { drawOnChartArea: false }, ticks: { font: { size: 9 }, maxTicksLimit: 3 } },
        },
      },
    };
  })();

  const playheadPlugin: Plugin[] = [
    {
      id: "playhead",
      afterDatasetsDraw(chart) {
        if (!tlFrames) return;
        const x = chart.scales.x.getPixelForValue(tlIdx);
        const { top, bottom } = chart.chartArea;
        const ctx = chart.ctx;
        ctx.save();
        ctx.strokeStyle = document.documentElement.classList.contains("dark") ? "#eef2ef" : "#18201c";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.lineTo(x, bottom);
        ctx.stroke();
        const first = tlFrames.findIndex((f) => f.fc);
        if (first > 0) {
          const x0 = chart.scales.x.getPixelForValue(first - 0.5);
          ctx.fillStyle = "rgba(24, 74, 55, 0.14)";
          ctx.fillRect(x0, top, chart.chartArea.right - x0, bottom - top);
        }
        ctx.restore();
      },
    },
  ];

  const activeAlertCount =
    activeFrame && tlData
      ? activeFrame.fc
        ? 0
        : tlData.alert[activeFrame.k].reduce((s, x) => s + x, 0)
      : 0;
  const activeHotCount =
    activeFrame && tlData && !activeFrame.fc && (!tlData.hotspots_until || activeFrame.date <= tlData.hotspots_until)
      ? tlData.counts.hotspots[activeFrame.k]
      : null;

  return (
    <>
      {/* Map Controls */}
      <Card
        id="mapCtl"
        className="absolute top-3 left-3 z-20 max-h-[calc(100%-6.5rem)] w-auto max-w-[calc(100%-68px)] gap-2 overflow-y-auto p-3 shadow-[var(--hud-shadow)] md:w-[276px]"
      >
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-semibold tracking-tight text-foreground">{t("layer.title")}</h2>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="ctl-toggle ml-auto h-11 w-11 px-2 md:h-8 md:w-8"
            aria-expanded={ctlExpanded}
            aria-label={t("layer.toggle")}
            title={t("layer.toggle")}
            onClick={toggleCtl}
          >
            <SlidersHorizontal className="size-4 md:hidden" aria-hidden="true" />
            {ctlExpanded ? (
              <ChevronUp className="hidden size-4 md:block" aria-hidden="true" />
            ) : (
              <ChevronDown className="hidden size-4 md:block" aria-hidden="true" />
            )}
          </Button>
        </div>

        <div className={cn("space-y-2.5", ctlExpanded ? "block" : "hidden")}>
          <div>
            <div className="mb-1 text-[11px] font-medium text-muted-foreground">{t("base.title")}</div>
            <div className="grid grid-cols-3 gap-1">
              {(["street", "satellite", "light"] as BasemapKind[]).map((b) => (
                <Button
                  key={b}
                  type="button"
                  size="sm"
                  variant={basemap === b ? "default" : "outline"}
                  onClick={() => onBasemapChange(b)}
                  className="h-11 px-2 text-xs md:h-8"
                >
                  {t(`base.${b}`)}
                </Button>
              ))}
            </div>
          </div>

          <Separator />

          {simActive && simResult && (
            <div className="rounded-md bg-accent px-2.5 py-1.5 text-xs font-semibold text-accent-foreground">
              {t("sim.mapFlag", { date: fmtDate(lang, simResult.end_date) })}
            </div>
          )}

          <RadioGroup
            value={layer}
            onValueChange={(val) => onLayerChange(val as LayerKind)}
            className="gap-1.5"
          >
            {layerOptions.map((opt) => (
              <div key={opt.key} className="flex items-center gap-2">
                <RadioGroupItem value={opt.key} id={`layer-${opt.key}`} />
                <Label htmlFor={`layer-${opt.key}`} className="text-xs font-normal">
                  {opt.label}
                </Label>
              </div>
            ))}
          </RadioGroup>

          {layer === "dc" && !simActive && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs">
                <span>{t("layer.horizon")}</span>
                <span className="font-semibold tabular-nums">
                  {horizon === 0
                    ? t("layer.horizonToday")
                    : date
                      ? t("layer.horizonDay", { n: horizon, date: fmtShort(lang, addDays(date, horizon)) })
                      : `+${horizon}`}
                </span>
              </div>
              <Slider
                aria-label={t("layer.horizon")}
                min={0}
                max={5}
                step={1}
                value={[horizon]}
                onValueChange={(v) => onHorizonChange(v[0] ?? 0)}
              />
            </div>
          )}

          <Separator />

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="sw-peat" className="text-xs font-normal">
                {t("layer.peat")}
              </Label>
              <Switch id="sw-peat" checked={showPeat} onCheckedChange={onTogglePeat} />
            </div>
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="sw-hot" className="text-xs font-normal">
                {t("layer.hotspots")}
              </Label>
              <Switch id="sw-hot" checked={showHotspots} onCheckedChange={onToggleHotspots} />
            </div>
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="sw-grid" className="text-xs font-normal">
                {t("layer.grid")}
              </Label>
              <Switch id="sw-grid" checked={showGrid} onCheckedChange={onToggleGrid} />
            </div>
            {showHotspots && hotspots && (
              <p className="text-[11px] text-muted-foreground">
                {hotspots.points.length
                  ? `${t("layer.hotspotsCount", { n: fmtNum(hotspots.points.length, 0) })}${hotspots.truncated ? ` ${t("layer.hotspotsTrunc")}` : ""}`
                  : t("layer.hotspotsNone", { date: fmtDate(lang, hotspots.available_until || "") })}
              </p>
            )}
          </div>
        </div>
      </Card>

      {/* Sample Note */}
      {risk && (
        <div
          id="sampleNote"
          className={cn(
            "absolute top-3 right-14 z-20 hidden max-w-[240px] rounded-lg border bg-card px-3 py-2 text-xs shadow-[var(--hud-shadow)] md:block lg:max-w-[300px]",
            risk.sample === "train" && "border-l-4 border-l-orange-500",
            risk.sample === "validation" && "border-l-4 border-l-amber-500",
            risk.sample === "test" && "border-l-4 border-l-teal-600",
            risk.sample === "live" && "border-l-4 border-l-primary"
          )}
        >
          {t(`sample.${risk.sample}`)}
        </div>
      )}

      {/* Bottom HUD dock: Legend (collapsible) + Time-lapse trigger, safely above attribution & scale */}
      {!tlOpen ? (
        <div
          id="mapBottomDock"
          className="pointer-events-none absolute right-3 bottom-10 left-3 z-20 flex flex-wrap items-end justify-between gap-2 md:bottom-11"
        >
          <div className="pointer-events-auto max-w-full">
            {legendOpen ? (
              <Card
                id="legend"
                className="max-h-[44dvh] max-w-[248px] gap-1.5 overflow-y-auto p-2.5 text-xs shadow-[var(--hud-shadow)] md:max-h-[60dvh]"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold">{t("legend.title")}</h3>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    id="legendHide"
                    aria-label={t("legend.hide")}
                    title={t("legend.hide")}
                    onClick={() => setLegendOpen(false)}
                    className="h-11 w-11 md:h-8 md:w-8"
                  >
                    <ChevronDown className="size-4" aria-hidden="true" />
                  </Button>
                </div>
                {simActive && (
                  <Badge variant="secondary" className="w-fit text-[11px] font-semibold text-primary">
                    {t("sim.legendFlag")}
                  </Badge>
                )}
                {effectiveLayer === "delta" ? (
                  ["≤ −20", "−20 … −5", "± 5", "+5 … +20", "≥ +20"].map((lbl, i) => (
                    <LegendRow key={lbl} color={DELTA_COLORS[i]} label={`${lbl} ${t("sim.points")}`} shape="circle" />
                  ))
                ) : effectiveLayer === "risk" ? (
                  (["Rendah", "Sedang", "Tinggi"] as const).map((lvl) => (
                    <LegendRow key={lvl} color={LEVEL_COLOR[lvl]} label={t(`level.${lvl}`)} shape="circle" />
                  ))
                ) : effectiveLayer === "prob" ? (
                  ["< 5%", "5–15%", `15–${thrPct}%`, `${thrPct}–60%`, "≥ 60%"].map((lbl, i) => (
                    <LegendRow key={lbl} color={P_COLORS[i]} label={lbl} shape="circle" />
                  ))
                ) : (
                  <>
                    {CLASSES.map((c, i) => {
                      const ranges = ["< 141", "141–260", "261–350", "≥ 351"];
                      return <LegendRow key={c} color={CLASS_COLOR[c]} label={`${t(`class.${c}`)} (${ranges[i]})`} shape="circle" />;
                    })}
                    <LegendRow color="#9aa3a0" label={t("legend.noData")} shape="circle" />
                  </>
                )}
                <LegendRow shape="ring" label={t("legend.alert")} />
                {showPeat && <LegendRow shape="dashed" label={t("layer.peat")} />}
                {showHotspots && <LegendRow shape="dot" label={t("layer.hotspots")} />}
                {sideMode === "area" && areaResult && (
                  <>
                    <LegendRow shape="area" label={t("area.legendArea")} />
                    <LegendRow shape="dot" label={t("area.legendHot", { n: areaResult.hotspots.window_days })} />
                  </>
                )}
                <p className="pt-0.5 text-[11px] text-muted-foreground">{t("legend.small")}</p>
              </Card>
            ) : (
              <Button
                type="button"
                variant="secondary"
                id="legendToggle"
                aria-label={t("legend.show")}
                title={t("legend.show")}
                onClick={openLegend}
                className="h-11 border bg-card px-3 text-xs font-semibold shadow-[var(--hud-shadow)] hover:bg-accent md:h-9"
              >
                <Layers className="size-3.5" aria-hidden="true" />
                <span>{t("legend.title")}</span>
              </Button>
            )}
          </div>

          <Button
            type="button"
            variant="secondary"
            id="tlOpen"
            disabled={!risk}
            onClick={onOpenPlayer}
            className="pointer-events-auto ml-auto h-11 border bg-card px-3.5 text-xs font-semibold shadow-[var(--hud-shadow)] hover:bg-accent md:mx-auto md:h-9"
          >
            <Play className="size-3.5" aria-hidden="true" />
            <span>{t("tl.open")}</span>
          </Button>
        </div>
      ) : (
        <Card
          id="player"
          className="absolute right-2 bottom-10 left-2 z-30 gap-2 p-3 shadow-[var(--hud-shadow)] md:right-3 md:bottom-11 md:left-3"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="icon-sm"
              id="tlPlay"
              disabled={!tlFrames}
              aria-label={t("tl.play")}
              onClick={onTogglePlay}
              className="h-11 w-11 md:h-8 md:w-8"
            >
              {tlPlaying ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
            </Button>

            {activeFrame && (
              <div className="min-w-[130px]">
                <div className="text-sm font-bold tabular-nums">{fmtDate(lang, activeFrame.date)}</div>
                <div className={cn("text-[11px]", activeFrame.fc ? "font-semibold text-primary" : "text-muted-foreground")}>
                  {activeFrame.fc ? t("tl.fc", { n: activeFrame.fc }) : t("tl.obs")}
                </div>
              </div>
            )}

            {activeFrame && (
              <div className="text-xs font-semibold tabular-nums">
                {activeFrame.fc
                  ? t("tl.fcNote")
                  : `${t("tl.chartAlerts")}: ${activeAlertCount}${
                      activeHotCount !== null ? ` · ${t("tl.chartHot")}: ${fmtNum(activeHotCount, 0)}` : ""
                    }`}
              </div>
            )}

            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              <div className="hidden gap-1 sm:flex" title={t("tl.speed")}>
                {[1, 2, 4].map((s) => (
                  <Button
                    key={s}
                    type="button"
                    size="sm"
                    variant={tlSpeed === s ? "default" : "outline"}
                    onClick={() => onChangeSpeed(s)}
                    className="h-11 min-w-11 px-2.5 text-xs tabular-nums md:h-8 md:min-w-8"
                  >
                    {s}×
                  </Button>
                ))}
              </div>

              <div className="hidden sm:block">
                <Select value={String(tlLen)} onValueChange={(v) => onChangeLen(Number(v))}>
                  <SelectTrigger size="sm" aria-label={t("tl.window")} className="h-11 w-[96px] text-xs md:h-8">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="z-[1200]">
                    {[30, 60, 90, 120].map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {t("tl.days", { n })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="hidden items-center gap-1.5 md:flex">
                <Switch id="tlHot" checked={tlShowHot} onCheckedChange={onToggleTlHot} />
                <Label htmlFor="tlHot" className="text-xs font-normal">
                  {t("tl.showHot")}
                </Label>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                id="tlGoto"
                disabled={!activeFrame || activeFrame.fc > 0}
                onClick={() => activeFrame && !activeFrame.fc && onGotoFrameDate(activeFrame.date)}
                className="h-11 px-2.5 text-xs md:h-8"
              >
                {t("tl.goto")}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label={t("tl.close")}
                title={t("tl.close")}
                onClick={onClosePlayer}
                className="h-11 w-11 md:h-8 md:w-8"
              >
                <X className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </div>

          {tlLoading ? (
            <div className="text-xs text-muted-foreground">{t("loading")}</div>
          ) : tlError || !tlFrames ? (
            <div className="text-xs font-medium text-[var(--alert-accent-ink)]">
              {t("error.generic", { msg: tlError || "–" })}
            </div>
          ) : (
            <>
              <Slider
                aria-label={t("tl.title")}
                min={0}
                max={Math.max(0, tlFrames.length - 1)}
                step={1}
                value={[tlIdx]}
                onValueChange={(v) => onSeekFrame(v[0] ?? 0)}
              />
              {tlChartConfig && (
                <div className="h-[74px] cursor-pointer">
                  <ChartCanvas config={tlChartConfig} plugins={playheadPlugin} onClickIndex={onSeekFrame} />
                </div>
              )}
              <div className="hidden items-center justify-between gap-2 text-[11px] text-muted-foreground sm:flex">
                <span>{t("tl.hint")}</span>
              </div>
            </>
          )}
        </Card>
      )}
    </>
  );
}

function LegendRow({
  color,
  label,
  shape,
}: {
  color?: string;
  label: string;
  shape: "circle" | "ring" | "dashed" | "dot" | "area";
}) {
  return (
    <div className="flex items-center gap-2">
      {shape === "circle" && (
        <span
          className="size-3.5 shrink-0 rounded-full border border-white shadow-[0_0_0_1px_rgba(0,0,0,0.25)]"
          style={{ background: color }}
        />
      )}
      {shape === "ring" && (
        <span className="size-3.5 shrink-0 rounded-full border-2 border-[#d7191c] bg-transparent" />
      )}
      {shape === "dashed" && (
        <span className="h-3 w-4 shrink-0 rounded-[3px] border-2 border-dashed border-[#2f6b3a]" />
      )}
      {shape === "dot" && (
        <span className="mx-0.5 size-2 shrink-0 rounded-full border border-[#5c1a00] bg-[#ff6d00]" />
      )}
      {shape === "area" && (
        <span className="h-3 w-4 shrink-0 rounded-[2px] border-2 border-primary bg-primary/15" />
      )}
      <span>{label}</span>
    </div>
  );
}
