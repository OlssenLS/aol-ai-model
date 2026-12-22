import { ChevronLeft, ChevronRight, Moon, Sun } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { fmtDate, fmtDateTime } from "@/lib/api";
import { EXAMPLES } from "@/lib/colors";
import { translate, type Lang } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import type { MetaResponse, RiskResponse, RouteId } from "@/types/peatfire";

interface HeaderProps {
  lang: Lang;
  onToggleLang: () => void;
  route: RouteId;
  onNavigate: (route: RouteId) => void;
  meta: MetaResponse | null;
  risk: RiskResponse | null;
  date: string | null;
  onSelectDate: (iso: string) => void;
}

const NAV_ITEMS: Array<{ route: RouteId; key: string }> = [
  { route: "peta", key: "nav.map" },
  { route: "peringatan", key: "nav.alerts" },
  { route: "akurasi", key: "nav.accuracy" },
  { route: "analog", key: "nav.analog" },
  { route: "model", key: "nav.model" },
  { route: "tentang", key: "nav.about" },
  { route: "darurat", key: "nav.emergency" },
];

export function Header({
  lang,
  onToggleLang,
  route,
  onNavigate,
  meta,
  risk,
  date,
  onSelectDate,
}: HeaderProps) {
  const { resolvedTheme, toggleTheme } = useTheme();
  const t = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);
  const alertCount = risk ? risk.counts.alert : 0;

  const shiftDay = (delta: number) => {
    if (!date) return;
    if (meta?.static_dates?.length) {
      const idx = meta.static_dates.indexOf(date);
      if (idx !== -1) {
        const next = meta.static_dates[idx + delta];
        if (next) onSelectDate(next);
        return;
      }
      const candidates = meta.static_dates.filter((x) => (delta < 0 ? x < date : x > date));
      if (candidates.length) {
        onSelectDate(delta < 0 ? candidates[candidates.length - 1] : candidates[0]);
      }
      return;
    }
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + delta);
    onSelectDate(d.toISOString().slice(0, 10));
  };

  const validExamples = meta
    ? EXAMPLES.filter((d) => d >= meta.date_min && d <= meta.date_max)
    : [];

  return (
    <header className="z-40 flex flex-none flex-wrap items-center gap-x-4 gap-y-2 border-b border-primary/20 bg-primary px-3 py-2 text-primary-foreground dark:border-border dark:bg-card dark:text-foreground lg:sticky lg:top-0 lg:px-4">
      <div className="flex min-w-0 flex-col">
        <h1 className="text-base font-bold tracking-tight leading-tight sm:text-[17px]">
          {t("app.short")}
        </h1>
        <span className="truncate text-xs opacity-85">{t("app.title")}</span>
      </div>

      <nav
        aria-label="main"
        className="order-3 flex w-full gap-1 overflow-x-auto pb-0.5 lg:order-2 lg:w-auto lg:pb-0"
      >
        {NAV_ITEMS.map((item) => {
          const active = route === item.route;
          return (
            <a
              key={item.route}
              href={`#/${item.route}`}
              data-route={item.route}
              onClick={(e) => {
                e.preventDefault();
                onNavigate(item.route);
              }}
              className={cn(
                "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors lg:h-8",
                active
                  ? "bg-white/20 text-white shadow-[inset_0_-2px_0_#ffffff] dark:bg-primary/20 dark:text-primary dark:shadow-[inset_0_-2px_0_var(--primary)]"
                  : "text-white/85 hover:bg-white/12 hover:text-white dark:text-muted-foreground dark:hover:bg-muted dark:hover:text-foreground"
              )}
            >
              <span>{t(item.key)}</span>
              {item.route === "peringatan" && alertCount > 0 && (
                <Badge
                  variant="destructive"
                  className="h-5 min-w-5 rounded-sm bg-[var(--alert-accent)] px-1.5 text-[11px] font-bold text-white tabular-nums"
                >
                  {alertCount}
                </Badge>
              )}
            </a>
          );
        })}
      </nav>

      <div className="order-2 ml-auto flex flex-wrap items-center gap-1.5 lg:order-3">
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            id="prevDay"
            aria-label={t("hdr.prev")}
            title={t("hdr.prev")}
            disabled={!date || !meta || date <= meta.date_min}
            onClick={() => shiftDay(-1)}
            className="h-11 w-11 border-white/30 bg-white/10 text-white hover:bg-white/20 hover:text-white dark:border-border dark:bg-secondary dark:text-foreground dark:hover:bg-accent lg:h-8 lg:w-8"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </Button>
          <Input
            id="datePick"
            type="date"
            aria-label={t("hdr.date")}
            value={date || ""}
            min={meta?.date_min}
            max={meta?.date_max}
            onChange={(e) => onSelectDate(e.target.value)}
            className="h-11 w-[142px] border-white/25 bg-white text-xs font-medium text-[#18201c] tabular-nums dark:border-border dark:bg-secondary dark:text-foreground lg:h-8"
          />
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            id="nextDay"
            aria-label={t("hdr.next")}
            title={t("hdr.next")}
            disabled={!date || !meta || date >= meta.date_max}
            onClick={() => shiftDay(1)}
            className="h-11 w-11 border-white/30 bg-white/10 text-white hover:bg-white/20 hover:text-white dark:border-border dark:bg-secondary dark:text-foreground dark:hover:bg-accent lg:h-8 lg:w-8"
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            id="latestBtn"
            disabled={!meta || date === meta.date_max}
            onClick={() => meta && onSelectDate(meta.date_max)}
            className="h-11 border-white/30 bg-white/10 px-2.5 text-xs font-semibold text-white hover:bg-white/20 hover:text-white dark:border-border dark:bg-secondary dark:text-foreground dark:hover:bg-accent lg:h-8"
          >
            {t("hdr.latest")}
          </Button>
        </div>

        <Select
          value=""
          onValueChange={(val) => {
            if (val) onSelectDate(val);
          }}
        >
          <SelectTrigger
            id="exampleSel"
            size="sm"
            aria-label={t("hdr.examples")}
            className="h-11 w-[170px] border-white/25 bg-white text-xs font-medium text-[#18201c] dark:border-border dark:bg-secondary dark:text-foreground lg:h-8"
          >
            <SelectValue placeholder={t("hdr.examples")} />
          </SelectTrigger>
          <SelectContent className="z-[1200]">
            {validExamples.map((d) => (
              <SelectItem key={d} value={d}>
                {fmtDate(lang, d)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {meta && (
          <span
            id="updatedBadge"
            title={meta.last_run ? t("hdr.updated", { date: fmtDateTime(lang, meta.last_run) }) : ""}
            className="hidden h-8 items-center gap-1.5 rounded-md bg-white/15 px-2.5 text-xs font-medium whitespace-nowrap tabular-nums dark:bg-secondary dark:text-muted-foreground xl:inline-flex"
          >
            <span
              className={cn(
                "size-2 rounded-full",
                meta.stale ? "bg-amber-400" : "bg-emerald-300 dark:bg-emerald-400"
              )}
            />
            <span>
              {t("hdr.dataUntil", { date: fmtDate(lang, meta.date_max) })} ·{" "}
              {meta.live ? t("hdr.live") : t("hdr.archive")}
            </span>
          </span>
        )}

        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          id="themeToggle"
          onClick={toggleTheme}
          aria-label={resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          title={resolvedTheme === "dark" ? "Light mode" : "Dark mode"}
          className="h-11 w-11 border-white/30 bg-white/10 text-white hover:bg-white/20 hover:text-white dark:border-border dark:bg-secondary dark:text-foreground dark:hover:bg-accent lg:h-8 lg:w-8"
        >
          {resolvedTheme === "dark" ? (
            <Sun className="size-4" aria-hidden="true" />
          ) : (
            <Moon className="size-4" aria-hidden="true" />
          )}
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          id="langBtn"
          onClick={onToggleLang}
          className="h-11 border-white/30 bg-white/10 px-2.5 text-xs font-semibold text-white hover:bg-white/20 hover:text-white dark:border-border dark:bg-secondary dark:text-foreground dark:hover:bg-accent lg:h-8"
        >
          {lang === "id" ? "EN" : "ID"}
        </Button>
      </div>
    </header>
  );
}
