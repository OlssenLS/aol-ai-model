import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { fmtDate, fmtNum, pct } from "@/lib/api";
import { ChartCanvas } from "@/lib/charts";
import { translate, type Lang } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import type { AnalogResponse, MetaResponse } from "@/types/peatfire";
import type { ChartConfiguration, Plugin } from "chart.js";

const ANALOG_COLORS = ["#184a37", "#2b6cb0", "#c07a00", "#b83b0e", "#525e58"];
const OUTLOOK_COLOR = {
  much_above: "#a50026",
  above: "#d95f02",
  normal: "#525e58",
  below: "#2166ac",
};

interface AnalogPageProps {
  lang: Lang;
  meta: MetaResponse | null;
  date: string | null;
  province: string;
  horizon: number;
  data: AnalogResponse | null;
  error: string | null;
  onChangeFilter: (next: { province: string; horizon: number }) => void;
  onOpenDate: (iso: string) => void;
}

export function AnalogPage({
  lang,
  meta,
  date,
  province,
  horizon,
  data,
  error,
  onChangeFilter,
  onOpenDate,
}: AnalogPageProps) {
  const { resolvedTheme } = useTheme();
  const t = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);
  if (!meta) return null;

  const isDark = resolvedTheme === "dark";
  const curLineColor = isDark ? "#eef2ef" : "#18201c";

  const labels = data?.charts.days || [];
  const dayZeroPlugin: Plugin[] = [
    {
      id: "dayZero",
      afterDraw(chart) {
        const idx = labels.indexOf(0);
        if (idx < 0) return;
        const x = chart.scales.x.getPixelForValue(idx);
        const { top, bottom } = chart.chartArea;
        const ctx = chart.ctx;
        ctx.save();
        ctx.strokeStyle = isDark ? "rgba(255,255,255,0.45)" : "rgba(0,0,0,0.45)";
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.lineTo(x, bottom);
        ctx.stroke();
        ctx.restore();
      },
    },
  ];

  const xAxis = {
    ticks: {
      maxTicksLimit: 9,
      font: { size: 10 },
      callback: (v: string | number) => {
        const d = labels[Number(v)];
        return d === 0 ? t("an.day0") : `${d > 0 ? "+" : ""}${d}`;
      },
    },
    grid: { display: false },
  };

  const dcCfg: ChartConfiguration | null = data
    ? {
        type: "line",
        data: {
          labels,
          datasets: [
            ...data.charts.analogs.map((s, i) => ({
              label: String(s.year),
              data: s.dc,
              borderColor: ANALOG_COLORS[i],
              borderWidth: 1.8,
              pointRadius: 0,
              spanGaps: true,
            })),
            {
              label: fmtDate(lang, data.date),
              data: data.charts.current.dc,
              borderColor: curLineColor,
              borderWidth: 3,
              pointRadius: 0,
              spanGaps: false,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          interaction: { mode: "index", intersect: false },
          plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } } },
          scales: { x: xAxis, y: { beginAtZero: true, title: { display: true, text: "DC", font: { size: 10 } } } },
        },
      }
    : null;

  const cum = (arr: (number | null)[]) => {
    let s = 0;
    return arr.map((v, i) => {
      if (labels[i] <= 0) return labels[i] === 0 ? 0 : null;
      if (v === null) return null;
      s += v;
      return s;
    });
  };

  const hotCfg: ChartConfiguration | null = data
    ? {
        type: "line",
        data: {
          labels,
          datasets: [
            ...data.charts.analogs.map((s, i) => ({
              label: String(s.year),
              data: cum(s.hot),
              borderColor: ANALOG_COLORS[i],
              borderWidth: 1.8,
              pointRadius: 0,
            })),
            {
              label: t("an.actualLine", { date: fmtDate(lang, data.date) }),
              data: cum(data.charts.current.hot),
              borderColor: curLineColor,
              borderWidth: 3,
              borderDash: [6, 4],
              pointRadius: 0,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          interaction: { mode: "index", intersect: false },
          plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } } },
          scales: { x: { ...xAxis, min: 0 }, y: { beginAtZero: true, title: { display: true, text: t("an.cumHot"), font: { size: 10 } } } },
        },
      }
    : null;

  return (
    <div className="mx-auto flex max-w-[1120px] flex-col gap-4 px-4 py-6 pb-12">
      <div>
        <h2 className="text-[clamp(1.2rem,2.5vw,1.45rem)] font-bold tracking-tight">{t("an.title")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("an.intro")}</p>
      </div>

      <Card className="py-3.5">
        <CardContent className="flex flex-wrap items-end gap-3 px-4">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">{t("hdr.date")}</Label>
            <Input readOnly value={fmtDate(lang, date)} className="h-11 w-[150px] text-xs tabular-nums md:h-9" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">{t("alerts.province")}</Label>
            <Select
              value={province || "__all__"}
              onValueChange={(v) => onChangeFilter({ province: v === "__all__" ? "" : v, horizon })}
            >
              <SelectTrigger className="h-11 w-[180px] text-xs md:h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">{t("alerts.all")}</SelectItem>
                {meta.provinces.map((pv) => (
                  <SelectItem key={pv} value={pv}>
                    {pv}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">{t("an.horizon")}</Label>
            <Select value={String(horizon)} onValueChange={(v) => onChangeFilter({ province, horizon: Number(v) })}>
              <SelectTrigger className="h-11 w-[130px] text-xs md:h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[30, 60, 90].map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {t("tl.days", { n })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {error ? (
        <div className="text-sm font-medium text-[var(--alert-accent-ink)]">{t("error.generic", { msg: error })}</div>
      ) : !data ? (
        <div className="text-sm text-muted-foreground">{t("loading")}</div>
      ) : (
        <>
          <Card
            className="gap-2 border-l-4 py-4"
            style={{ borderLeftColor: data.outlook ? OUTLOOK_COLOR[data.outlook.category] : undefined }}
          >
            <CardHeader className="px-4 pb-0">
              <CardTitle className="text-base">
                {t("an.outlookTitle", { date: fmtDate(lang, data.date), scope: data.province || t("an.allKalimantan") })}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 px-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">{t("an.mostSimilar")}</span>
                {data.analogs.map((y, i) => (
                  <Badge key={y.year} variant="outline" className="border-2 tabular-nums" style={{ borderColor: ANALOG_COLORS[i] }}>
                    <b>{y.year}</b>&nbsp;{pct(y.similarity)}
                  </Badge>
                ))}
              </div>
              {data.outlook ? (
                <>
                  <div className="text-xl font-extrabold" style={{ color: OUTLOOK_COLOR[data.outlook.category] }}>
                    {t(`an.cat.${data.outlook.category}`)}
                  </div>
                  <p className="text-sm">
                    {t("an.outlookText", {
                      n: data.horizon,
                      med: fmtNum(data.outlook.median, 0),
                      min: fmtNum(data.outlook.min, 0),
                      max: fmtNum(data.outlook.max, 0),
                      clim: fmtNum(data.outlook.clim_median, 0),
                      pct: Math.round(data.outlook.percentile * 100),
                    })}
                  </p>
                </>
              ) : (
                <div className="text-xs text-muted-foreground">{t("an.noOutlook")}</div>
              )}
              {data.actual_after[`hot_${data.horizon}`] !== null && data.actual_after[`hot_${data.horizon}`] !== undefined && (
                <div className="rounded-md bg-secondary px-3 py-1.5 text-xs font-semibold">
                  {t("an.actual", { n: data.horizon, v: fmtNum(data.actual_after[`hot_${data.horizon}`], 0) })}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {[
              [t("an.sigDc"), fmtNum(data.state.dc, 0)],
              [t("an.sigHigh"), pct(data.state.dc_high)],
              [t("an.sigRain"), `${fmtNum(data.state.rain_30d, 0)} mm`],
              [t("an.sigOni"), `${data.state.oni > 0 ? "+" : ""}${fmtNum(data.state.oni, 2)}`],
              [t("an.sigHot"), fmtNum(data.state.hot_30d, 0)],
            ].map(([label, val]) => (
              <Card key={label} className="gap-1 py-3">
                <CardContent className="px-3.5">
                  <div className="text-xs font-semibold text-muted-foreground">{label}</div>
                  <div className="mt-1 text-xl font-extrabold tabular-nums">{val}</div>
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className="gap-2 py-4">
              <CardHeader className="px-4 pb-0">
                <CardTitle className="text-base">{t("an.dcTitle")}</CardTitle>
                <CardDescription className="text-xs">{t("an.dcSub")}</CardDescription>
              </CardHeader>
              <CardContent className="px-4">
                {dcCfg && (
                  <div className="h-[200px]">
                    <ChartCanvas config={dcCfg} plugins={dayZeroPlugin} />
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="gap-2 py-4">
              <CardHeader className="px-4 pb-0">
                <CardTitle className="text-base">{t("an.hotTitle", { n: data.horizon })}</CardTitle>
                <CardDescription className="text-xs">{t("an.hotSub")}</CardDescription>
              </CardHeader>
              <CardContent className="px-4">
                {hotCfg && (
                  <div className="h-[200px]">
                    <ChartCanvas config={hotCfg} plugins={dayZeroPlugin} />
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card className="gap-2 py-4">
            <CardHeader className="px-4 pb-0">
              <CardTitle className="text-base">{t("an.tableTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="px-4">
              <Table className="text-xs tabular-nums">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("an.colYear")}</TableHead>
                    <TableHead>{t("an.colDate")}</TableHead>
                    <TableHead>{t("an.colSim")}</TableHead>
                    <TableHead className="text-right">DC</TableHead>
                    <TableHead className="text-right">{t("an.colRain")}</TableHead>
                    <TableHead className="text-right">ONI</TableHead>
                    <TableHead className="text-right">{t("an.colHotBefore")}</TableHead>
                    <TableHead className="text-right">{t("an.colHotAfter", { n: data.horizon })}</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.years.map((y, i) => {
                    const top = i < data.analogs.length;
                    const afterVal = y.after[`hot_${data.horizon}`];
                    return (
                      <TableRow key={y.year} className={cn(top && "bg-accent/60")}>
                        <TableCell>
                          {top && (
                            <span
                              className="mr-1.5 inline-flex size-5 items-center justify-center rounded-sm text-[11px] font-bold text-white"
                              style={{ background: ANALOG_COLORS[i] }}
                            >
                              {i + 1}
                            </span>
                          )}
                          <b>{y.year}</b>
                        </TableCell>
                        <TableCell>
                          <div>{fmtDate(lang, y.date)}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {y.offset_days ? t("an.offset", { n: `${y.offset_days > 0 ? "+" : ""}${y.offset_days}` }) : t("an.sameDay")}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="mb-1 h-1.5 w-[70px] overflow-hidden rounded-sm bg-secondary">
                            <div className="h-full bg-primary" style={{ width: `${Math.round(y.similarity * 100)}%` }} />
                          </div>
                          {pct(y.similarity)}
                        </TableCell>
                        <TableCell className="text-right">{fmtNum(y.state.dc, 0)}</TableCell>
                        <TableCell className="text-right">{fmtNum(y.state.rain_30d, 0)}</TableCell>
                        <TableCell className="text-right">{fmtNum(y.state.oni, 2)}</TableCell>
                        <TableCell className="text-right">{fmtNum(y.state.hot_30d, 0)}</TableCell>
                        <TableCell className="text-right font-bold">
                          {afterVal === null || afterVal === undefined ? t("an.notYet") : fmtNum(afterVal, 0)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button type="button" variant="outline" size="sm" className="h-11 md:h-8" onClick={() => onOpenDate(y.date)}>
                            {t("an.open")}
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card className="py-3">
            <CardContent className="px-4 text-xs text-muted-foreground">
              {t("an.method", { w: data.method.search_days })}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
