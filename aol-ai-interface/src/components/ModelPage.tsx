import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { fmtNum, pct } from "@/lib/api";
import { MEMBER_NAMES } from "@/lib/colors";
import { translate, type Lang } from "@/lib/i18n";
import type { ModelInfoResponse } from "@/types/peatfire";

interface ModelPageProps {
  lang: Lang;
  info: (ModelInfoResponse & { error?: string }) | null;
}

export function ModelPage({ lang, info }: ModelPageProps) {
  const t = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);
  const f3 = (v: number | null | undefined) => (v === null || v === undefined ? "–" : Number(v).toFixed(3));

  return (
    <div className="mx-auto flex max-w-[1120px] flex-col gap-4 px-4 py-6 pb-12">
      <div>
        <h2 className="text-[clamp(1.2rem,2.5vw,1.45rem)] font-bold tracking-tight">{t("model.title")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("model.intro")}</p>
      </div>

      {!info ? (
        <div className="text-sm text-muted-foreground">{t("loading")}</div>
      ) : info.error ? (
        <div className="text-sm font-medium text-[var(--alert-accent-ink)]">
          {t("error.generic", { msg: info.error })}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <Card className="gap-2 py-4">
              <CardHeader className="px-4 pb-0">
                <CardTitle className="text-base text-primary">{t("model.m1")}</CardTitle>
                <CardDescription className="text-xs">
                  {t("model.m1d", { members: (info.M1.members || []).map((x) => MEMBER_NAMES[x] || x).join(" + ") })}
                </CardDescription>
              </CardHeader>
              <CardContent className="px-4">
                <Table className="text-xs tabular-nums">
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("model.macroF1")}</TableHead>
                      <TableHead className="text-right">{t("model.val")}</TableHead>
                      <TableHead className="text-right">{t("model.test")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow>
                      <TableCell className="font-medium">{t("model.model")}</TableCell>
                      <TableCell className="text-right">{f3(info.M1.val_macro_f1)}</TableCell>
                      <TableCell className="text-right">{f3(info.M1.test_macro_f1)}</TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell className="font-medium">{t("model.persistence")}</TableCell>
                      <TableCell className="text-right">{f3(info.M1.baseline_persistence_val)}</TableCell>
                      <TableCell className="text-right">{f3(info.M1.baseline_persistence_test)}</TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card className="gap-2 py-4">
              <CardHeader className="px-4 pb-0">
                <CardTitle className="text-base text-primary">{t("model.m2")}</CardTitle>
                <CardDescription className="text-xs">{t("model.m2d")}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 px-4">
                <Table className="text-xs tabular-nums">
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("model.metric")}</TableHead>
                      <TableHead className="text-right">{t("model.model")}</TableHead>
                      <TableHead className="text-right">{t("model.climatology")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow>
                      <TableCell className="font-medium">{t("model.prAuc")}</TableCell>
                      <TableCell className="text-right">{f3(info.M2.test_model_only.pr_auc)}</TableCell>
                      <TableCell className="text-right">{f3(info.M2.baseline_climatology_test.pr_auc)}</TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell className="font-medium">{t("model.rocAuc")}</TableCell>
                      <TableCell className="text-right">{f3(info.M2.test_model_only.roc_auc)}</TableCell>
                      <TableCell className="text-right">{f3(info.M2.baseline_climatology_test.roc_auc)}</TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell className="font-medium">{t("model.brier")}</TableCell>
                      <TableCell className="text-right">{f3(info.M2.test_model_only.brier)}</TableCell>
                      <TableCell className="text-right">{f3(info.M2.baseline_climatology_test.brier)}</TableCell>
                    </TableRow>
                  </TableBody>
                </Table>

                <div className="space-y-1 text-xs">
                  <h3 className="font-semibold text-primary">{t("model.alertTitle")}</h3>
                  <div className="flex justify-between border-b border-dotted py-1 tabular-nums">
                    <span className="text-muted-foreground">{t("model.alertRule")}</span>
                    <b>p ≥ {info.M2.alert_threshold.toFixed(4)}</b>
                  </div>
                  <div className="flex justify-between border-b border-dotted py-1 tabular-nums">
                    <span className="text-muted-foreground">{t("model.recall")}</span>
                    <b>{pct(info.M2.test_alert.recall)}</b>
                  </div>
                  <div className="flex justify-between border-b border-dotted py-1 tabular-nums">
                    <span className="text-muted-foreground">{t("model.precision")}</span>
                    <b>{pct(info.M2.test_alert.precision)}</b>
                  </div>
                  <div className="flex justify-between border-b border-dotted py-1 tabular-nums">
                    <span className="text-muted-foreground">{t("model.alertRate")}</span>
                    <b>{pct(info.M2.test_alert.alert_rate)}</b>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="gap-2 py-4">
              <CardHeader className="px-4 pb-0">
                <CardTitle className="text-base text-primary">{t("model.m3")}</CardTitle>
                <CardDescription className="text-xs">{t("model.m3d")}</CardDescription>
              </CardHeader>
              <CardContent className="px-4">
                <Table className="text-xs tabular-nums">
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("model.horizon")}</TableHead>
                      <TableHead className="text-right">{t("model.maeDc")} {t("model.gru")}</TableHead>
                      <TableHead className="text-right">{t("model.maeDc")} {t("model.persist")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {info.M3.test_mae_per_horizon.gru.map((g, i) => (
                      <TableRow key={i}>
                        <TableCell className="font-medium">+{i + 1}</TableCell>
                        <TableCell className="text-right">{fmtNum(g[0], 2)}</TableCell>
                        <TableCell className="text-right">{fmtNum(info.M3.test_mae_per_horizon.persistence[i][0], 2)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className="gap-2 py-4">
              <CardHeader className="px-4 pb-0">
                <CardTitle className="text-base">{t("model.pipeline")}</CardTitle>
              </CardHeader>
              <CardContent className="px-4">
                <ol className="list-decimal space-y-1.5 pl-5 text-sm">
                  {["pipe1", "pipe2", "pipe3", "pipe4"].map((k) => (
                    <li key={k}>{t(`model.${k}`)}</li>
                  ))}
                </ol>
              </CardContent>
            </Card>
            <Card className="gap-2 py-4">
              <CardHeader className="px-4 pb-0">
                <CardTitle className="text-base">{t("model.limits")}</CardTitle>
              </CardHeader>
              <CardContent className="px-4">
                <ul className="list-disc space-y-1.5 pl-5 text-sm">
                  {["lim7", "lim1", "lim2", "lim3", "lim4", "lim5", "lim6"].map((k) => (
                    <li key={k}>{t(`model.${k}`)}</li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </div>

          <Card className="gap-2 py-4">
            <CardHeader className="px-4 pb-0">
              <CardTitle className="text-base">{t("model.sdg")}</CardTitle>
            </CardHeader>
            <CardContent className="px-4 text-sm">{t("model.sdgText")}</CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
