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
import { fmtDate, fmtNum, fmtShort, pct } from "@/lib/api";
import { ChartCanvas } from "@/lib/charts";
import { translate, type Lang } from "@/lib/i18n";
import type { MetaResponse, VerificationResponse } from "@/types/peatfire";
import type { ChartConfiguration } from "chart.js";

interface AccuracyPageProps {
  lang: Lang;
  meta: MetaResponse | null;
  date: string | null;
  days: number;
  province: string;
  data: VerificationResponse | null;
  error: string | null;
  onChangeFilter: (next: { days: number; province: string }) => void;
}

export function AccuracyPage({
  lang,
  meta,
  date,
  days,
  province,
  data,
  error,
  onChangeFilter,
}: AccuracyPageProps) {
  const t = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);
  if (!meta) return null;

  const dailyCfg: ChartConfiguration | null = data?.totals.n
    ? {
        type: "bar",
        data: {
          labels: data.daily.dates.map((d) => fmtShort(lang, d)),
          datasets: [
            { label: t("acc.tp"), data: data.daily.tp, backgroundColor: "#2a9d8f", stack: "s" },
            { label: t("acc.fp"), data: data.daily.fp, backgroundColor: "#e9c46a", stack: "s" },
            { label: t("acc.fn"), data: data.daily.fn, backgroundColor: "#d7191c", stack: "s" },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          interaction: { mode: "index", intersect: false },
          plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } } },
          scales: {
            x: { stacked: true, ticks: { maxTicksLimit: 8, font: { size: 10 } }, grid: { display: false } },
            y: { stacked: true, beginAtZero: true, title: { display: true, text: t("acc.cells"), font: { size: 10 } } },
          },
        },
      }
    : null;

  const rel = data?.reliability.filter((b) => b.n > 0) || [];
  const relCfg: ChartConfiguration | null = rel.length
    ? {
        type: "bar",
        data: {
          labels: rel.map((b) => `${Math.round(b.lo * 100)}–${Math.round(b.hi * 100)}%`),
          datasets: [
            { label: t("acc.relModel"), data: rel.map((b) => b.p_mean), backgroundColor: "#184a37" },
            { label: t("acc.relObs"), data: rel.map((b) => b.obs_rate), backgroundColor: "#d95f02" },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          plugins: {
            legend: { labels: { boxWidth: 10, font: { size: 11 } } },
            tooltip: { callbacks: { afterBody: (items) => t("acc.relN", { n: fmtNum(rel[items[0].dataIndex].n, 0) }) } },
          },
          scales: {
            x: { title: { display: true, text: t("acc.relX"), font: { size: 10 } }, grid: { display: false } },
            y: { min: 0, max: 1, ticks: { callback: (v) => `${Math.round(Number(v) * 100)}%` } },
          },
        },
      }
    : null;

  return (
    <div className="mx-auto flex max-w-[1120px] flex-col gap-4 px-4 py-6 pb-12">
      <div>
        <h2 className="text-[clamp(1.2rem,2.5vw,1.45rem)] font-bold tracking-tight">{t("acc.title")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("acc.intro")}</p>
      </div>

      <Card className="py-3.5">
        <CardContent className="flex flex-wrap items-end gap-3 px-4">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">{t("acc.until")}</Label>
            <Input readOnly value={fmtDate(lang, date)} className="h-11 w-[150px] text-xs tabular-nums md:h-9" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">{t("acc.window")}</Label>
            <Select value={String(days)} onValueChange={(v) => onChangeFilter({ days: Number(v), province })}>
              <SelectTrigger className="h-11 w-[160px] text-xs md:h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[30, 60, 90, 180, 365].map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {t("alerts.windowDays", { n })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">{t("alerts.province")}</Label>
            <Select
              value={province || "__all__"}
              onValueChange={(v) => onChangeFilter({ days, province: v === "__all__" ? "" : v })}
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
        </CardContent>
      </Card>

      {error ? (
        <div className="text-sm font-medium text-[var(--alert-accent-ink)]">{t("error.generic", { msg: error })}</div>
      ) : !data ? (
        <div className="text-sm text-muted-foreground">{t("loading")}</div>
      ) : (
        <>
          <div className="text-xs text-muted-foreground">
            {t("acc.scope", { start: fmtDate(lang, data.start), end: fmtDate(lang, data.evaluated_until || data.end), n: fmtNum(data.totals.n, 0) })}
            {data.pending_days ? ` ${t("acc.pending", { n: data.pending_days, date: fmtDate(lang, data.hotspots_until) })}` : ""}
          </div>

          {!data.totals.n ? (
            <Card className="py-4">
              <CardContent className="text-sm text-muted-foreground">{t("acc.none")}</CardContent>
            </Card>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[
                  {
                    label: t("acc.recall"),
                    val: pct(data.totals.recall),
                    sub: t("acc.recallSub"),
                    ref: t("acc.ref", { v: pct(data.reference_test.recall) }),
                  },
                  {
                    label: t("acc.precision"),
                    val: pct(data.totals.precision),
                    sub: t("acc.precisionSub"),
                    ref: t("acc.ref", { v: pct(data.reference_test.precision) }),
                  },
                  {
                    label: t("acc.lift"),
                    val: data.totals.lift === null ? "–" : `${fmtNum(data.totals.lift, 1)}×`,
                    sub: t("acc.liftSub", { base: pct(data.totals.base_rate) }),
                    ref: null,
                  },
                  {
                    label: t("acc.rate"),
                    val: pct(data.totals.alert_rate),
                    sub: t("acc.rateSub"),
                    ref: t("acc.ref", { v: pct(data.reference_test.alert_rate) }),
                  },
                ].map((k) => (
                  <Card key={k.label} className="gap-1 py-3.5">
                    <CardContent className="space-y-1 px-4">
                      <div className="text-xs font-semibold text-muted-foreground">{k.label}</div>
                      <div className="text-2xl font-extrabold tabular-nums sm:text-[28px]">{k.val}</div>
                      <div className="text-xs text-muted-foreground">{k.sub}</div>
                      {k.ref && <div className="border-t border-dotted pt-1.5 text-[11px] text-muted-foreground">{k.ref}</div>}
                    </CardContent>
                  </Card>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Card className="gap-2 py-4">
                  <CardHeader className="px-4 pb-0">
                    <CardTitle className="text-base">{t("acc.cmTitle")}</CardTitle>
                    <CardDescription className="text-xs">{t("acc.cmSub")}</CardDescription>
                  </CardHeader>
                  <CardContent className="grid grid-cols-2 gap-2 px-4">
                    <div className="rounded-md bg-accent p-3">
                      <b className="block text-xl tabular-nums">{fmtNum(data.totals.tp, 0)}</b>
                      <span className="text-xs">{t("acc.tp")}</span>
                    </div>
                    <div className="rounded-md bg-amber-50 p-3 dark:bg-amber-950/40">
                      <b className="block text-xl tabular-nums">{fmtNum(data.totals.fp, 0)}</b>
                      <span className="text-xs">{t("acc.fp")}</span>
                    </div>
                    <div className="rounded-md bg-[var(--alert-accent-soft)] p-3">
                      <b className="block text-xl tabular-nums">{fmtNum(data.totals.fn, 0)}</b>
                      <span className="text-xs">{t("acc.fn")}</span>
                    </div>
                    <div className="rounded-md bg-secondary p-3">
                      <b className="block text-xl tabular-nums">{fmtNum(data.totals.tn, 0)}</b>
                      <span className="text-xs">{t("acc.tn")}</span>
                    </div>
                  </CardContent>
                </Card>

                <Card className="gap-2 py-4">
                  <CardHeader className="px-4 pb-0">
                    <CardTitle className="text-base">{t("acc.dailyTitle")}</CardTitle>
                    <CardDescription className="text-xs">{t("acc.dailySub")}</CardDescription>
                  </CardHeader>
                  <CardContent className="px-4">
                    {dailyCfg && (
                      <div className="h-[190px]">
                        <ChartCanvas config={dailyCfg} />
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Card className="gap-2 py-4">
                  <CardHeader className="px-4 pb-0">
                    <CardTitle className="text-base">{t("acc.provTitle")}</CardTitle>
                  </CardHeader>
                  <CardContent className="px-4">
                    <Table className="text-xs tabular-nums">
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("prov.name")}</TableHead>
                          <TableHead className="text-right">{t("acc.colPos")}</TableHead>
                          <TableHead className="text-right">{t("acc.recall")}</TableHead>
                          <TableHead className="text-right">{t("acc.precision")}</TableHead>
                          <TableHead className="text-right">{t("acc.lift")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.provinces.map((p) => (
                          <TableRow key={p.province}>
                            <TableCell className="font-medium">{p.province}</TableCell>
                            <TableCell className="text-right">{fmtNum(p.tp + p.fn, 0)}</TableCell>
                            <TableCell className="text-right">{pct(p.recall)}</TableCell>
                            <TableCell className="text-right">{pct(p.precision)}</TableCell>
                            <TableCell className="text-right">{p.lift === null ? "–" : `${fmtNum(p.lift, 1)}×`}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>

                <Card className="gap-2 py-4">
                  <CardHeader className="px-4 pb-0">
                    <CardTitle className="text-base">{t("acc.relTitle")}</CardTitle>
                    <CardDescription className="text-xs">{t("acc.relSub")}</CardDescription>
                  </CardHeader>
                  <CardContent className="px-4">
                    {relCfg && (
                      <div className="h-[190px]">
                        <ChartCanvas config={relCfg} />
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>

              {data.start <= "2018-12-31" && (
                <div className="rounded-lg border border-amber-400/50 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 dark:bg-amber-950/40 dark:text-amber-200">
                  {t("acc.trainWarn")}
                </div>
              )}

              <Card className="py-3">
                <CardContent className="px-4 text-xs text-muted-foreground">
                  {t("acc.method", { thr: pct(data.alert_threshold), h: data.horizon_days })}
                </CardContent>
              </Card>
            </>
          )}
        </>
      )}
    </div>
  );
}
