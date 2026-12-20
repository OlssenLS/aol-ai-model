import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { exportUrl, fmtDate, pct, placeName } from "@/lib/api";
import { translate, type Lang } from "@/lib/i18n";
import { openSitrepWindow } from "@/lib/sitrep";
import { cn } from "@/lib/utils";
import type { MetaResponse, RegionsSummaryResponse, RiskResponse } from "@/types/peatfire";

interface SumTabProps {
  lang: Lang;
  meta: MetaResponse | null;
  risk: RiskResponse | null;
  regions: RegionsSummaryResponse | null;
  date: string | null;
  error: string | null;
  onOpenTown: (town: string) => void;
  onToast: (msg: string) => void;
}

export function SumTab({
  lang,
  meta,
  risk,
  regions,
  date,
  error,
  onOpenTown,
  onToast,
}: SumTabProps) {
  const [srProvince, setSrProvince] = useState<string>("__all__");
  const t = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);

  if (!risk) {
    return (
      <div className="p-2 text-sm text-muted-foreground">
        {error ? "" : t("loading")}
      </div>
    );
  }

  const c = risk.counts;
  const thr = meta ? meta.alert_threshold : 0.3324;

  return (
    <div className="space-y-3.5">
      <Card className="gap-2.5 py-3.5">
        <CardHeader className="px-3.5 pb-0">
          <CardTitle className="text-sm">{t("sum.title", { date: fmtDate(lang, risk.date) })}</CardTitle>
        </CardHeader>
        <CardContent className="px-3.5">
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            <div className="rounded-md bg-secondary p-2 text-center">
              <span className="block text-xl font-bold text-[var(--low)] tabular-nums">{c.Rendah}</span>
              <span className="text-[11px] text-muted-foreground">{t("level.Rendah")}</span>
            </div>
            <div className="rounded-md bg-secondary p-2 text-center">
              <span className="block text-xl font-bold text-[var(--mid-ink)] tabular-nums">{c.Sedang}</span>
              <span className="text-[11px] text-muted-foreground">{t("level.Sedang")}</span>
            </div>
            <div className="rounded-md bg-secondary p-2 text-center">
              <span className="block text-xl font-bold text-[var(--high)] tabular-nums">{c.Tinggi}</span>
              <span className="text-[11px] text-muted-foreground">{t("level.Tinggi")}</span>
            </div>
            <div className="rounded-md bg-[var(--alert-accent-soft)] p-2 text-center">
              <span className="block text-xl font-bold text-[var(--alert-accent-ink)] tabular-nums">{c.alert}</span>
              <span className="text-[11px] text-muted-foreground">{t("sum.alerts")}</span>
            </div>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{t("sum.cells", { n: risk.cells.length })}</p>
        </CardContent>
      </Card>

      <Card className="gap-2 py-3.5">
        <CardHeader className="px-3.5 pb-0">
          <CardTitle className="text-sm">{t("rank.title")}</CardTitle>
          <CardDescription className="text-xs">{t("rank.hint")}</CardDescription>
        </CardHeader>
        <CardContent className="px-3.5">
          {!regions ? (
            <div className="text-xs text-muted-foreground">{t("loading")}</div>
          ) : (
            <ol className="divide-y divide-border">
              {regions.top_areas.map((a, i) => (
                <li key={`${a.town}-${a.province}`}>
                  <button
                    type="button"
                    onClick={() => onOpenTown(a.town)}
                    title={placeName(a)}
                    className="grid w-full grid-cols-[24px_1fr_auto] items-center gap-2 rounded-md px-1.5 py-2 text-left transition-colors hover:bg-secondary"
                  >
                    <span className="text-right text-xs font-semibold text-muted-foreground tabular-nums">{i + 1}</span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{a.town}</div>
                      <div className="truncate text-[11px] text-muted-foreground">
                        {a.province} · {t("rank.cells", { n: a.cells })}
                        {a.alerts ? ` · ${t("rank.alerts", { n: a.alerts })}` : ""}
                      </div>
                    </div>
                    <span
                      className={cn(
                        "text-sm font-bold tabular-nums",
                        a.p_max >= thr ? "text-[var(--high)]" : "text-foreground"
                      )}
                    >
                      {pct(a.p_max)}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>

      {regions && (
        <Card className="gap-2 py-3.5">
          <CardHeader className="px-3.5 pb-0">
            <CardTitle className="text-sm">{t("prov.title")}</CardTitle>
          </CardHeader>
          <CardContent className="px-3.5">
            <Table className="text-xs tabular-nums">
              <TableHeader>
                <TableRow>
                  <TableHead>{t("prov.name")}</TableHead>
                  <TableHead className="text-right">{t("prov.cells")}</TableHead>
                  <TableHead className="text-right">{t("prov.high")}</TableHead>
                  <TableHead className="text-right">{t("prov.alerts")}</TableHead>
                  <TableHead className="text-right">{t("prov.pmean")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {regions.provinces.map((p) => (
                  <TableRow key={p.province}>
                    <TableCell className="font-medium">{p.province}</TableCell>
                    <TableCell className="text-right">{p.cells}</TableCell>
                    <TableCell className="text-right">{p.tinggi}</TableCell>
                    <TableCell className={cn("text-right", p.alerts ? "font-bold text-[var(--high)]" : "")}>
                      {p.alerts}
                    </TableCell>
                    <TableCell className="text-right">{pct(p.p_mean)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Card id="srCard" className="gap-2.5 py-3.5">
        <CardHeader className="px-3.5 pb-0">
          <CardTitle className="text-sm">{t("sr.cardTitle")}</CardTitle>
          <CardDescription className="text-xs">{t("sr.cardSub", { date: fmtDate(lang, date) })}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2 px-3.5">
          <Select value={srProvince} onValueChange={setSrProvince}>
            <SelectTrigger aria-label={t("alerts.province")} className="h-11 min-w-[140px] flex-1 text-xs md:h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="z-[1200]">
              <SelectItem value="__all__">{t("alerts.all")}</SelectItem>
              {(meta?.provinces || []).map((pv) => (
                <SelectItem key={pv} value={pv}>
                  {pv}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            id="srOpen"
            className="h-11 md:h-9"
            onClick={() => {
              if (!date) return;
              openSitrepWindow(lang, date, srProvince === "__all__" ? "" : srProvince, () =>
                onToast(t("print.blocked"))
              );
            }}
          >
            {t("sr.open")}
          </Button>
        </CardContent>
      </Card>

      <Card className="gap-2.5 py-3.5">
        <CardHeader className="px-3.5 pb-0">
          <CardTitle className="text-sm">{t("export.title")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2 px-3.5">
          <Button asChild variant="outline" className="h-11 md:h-9">
            <a href={exportUrl(date, "csv")} download={`risk_${date || "latest"}.csv`}>
              <Download className="size-3.5" aria-hidden="true" />
              {t("export.csv")}
            </a>
          </Button>
          <Button asChild variant="outline" className="h-11 md:h-9">
            <a href={exportUrl(date, "geojson")} download={`risk_${date || "latest"}.geojson`}>
              <Download className="size-3.5" aria-hidden="true" />
              {t("export.geojson")}
            </a>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
