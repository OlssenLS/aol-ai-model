import { fmtDate } from "@/lib/api";
import { translate, type Lang } from "@/lib/i18n";
import type { MetaResponse, RouteId } from "@/types/peatfire";

interface BannersProps {
  lang: Lang;
  route: RouteId;
  meta: MetaResponse | null;
  error: string | null;
}

export function Banners({ lang, route, meta, error }: BannersProps) {
  const t = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);

  const items: Array<{ kind: "err" | "warn" | "info"; text: string }> = [];
  if (error === "down") items.push({ kind: "err", text: t("banner.down") });
  else if (error === "notReady") items.push({ kind: "err", text: t("banner.notReady") });
  else if (error) items.push({ kind: "err", text: t("error.generic", { msg: error }) });

  if (meta?.static_mode) {
    items.push({
      kind: "info",
      text: t("banner.static", { date: fmtDate(lang, meta.date_max) }),
    });
  }
  if (meta?.stale) {
    items.push({
      kind: "warn",
      text: t("banner.stale", { date: fmtDate(lang, meta.date_max), days: meta.data_age_days }),
    });
  }
  if (route === "peta" && meta) {
    items.push({ kind: "info", text: t("banner.resolution") });
  }

  if (!items.length) return null;

  return (
    <div id="banners" className="flex-none">
      {items.map((b, i) => (
        <div
          key={i}
          className={
            b.kind === "err"
              ? "border-b border-destructive/30 bg-[var(--alert-accent-soft)] px-4 py-1.5 text-xs font-medium text-[var(--alert-accent-ink)]"
              : b.kind === "warn"
                ? "border-b border-amber-400/50 bg-amber-50 px-4 py-1.5 text-xs text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/50 dark:text-amber-200"
                : "border-b border-border bg-secondary/70 px-4 py-1.5 text-xs text-muted-foreground"
          }
        >
          {b.text}
        </div>
      ))}
    </div>
  );
}
