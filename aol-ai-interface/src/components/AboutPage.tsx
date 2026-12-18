import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TEAM } from "@/lib/colors";
import { translate, type Lang } from "@/lib/i18n";

export function AboutPage({ lang }: { lang: Lang }) {
  const t = (k: string) => translate(lang, k);
  return (
    <div className="mx-auto flex max-w-[1120px] flex-col gap-4 px-4 py-6 pb-12">
      <div>
        <h2 className="text-[clamp(1.2rem,2.5vw,1.45rem)] font-bold tracking-tight">{t("about.title")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("about.text")}</p>
      </div>

      <Card className="gap-2 py-4">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="text-base">{t("about.team")}</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-2.5 px-4 sm:grid-cols-2 lg:grid-cols-3">
          {TEAM.map((n) => (
            <div key={n} className="rounded-lg border bg-secondary/50 px-3.5 py-2.5 text-sm font-semibold">
              {n}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="gap-2 py-4">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="text-base">{t("about.data")}</CardTitle>
        </CardHeader>
        <CardContent className="px-4">
          <ul className="list-disc space-y-1.5 pl-5 text-sm">
            {["power", "firms", "oni", "peat", "bmkg", "bound", "osm"].map((k) => (
              <li key={k}>{t(`credit.${k}`)}</li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card className="gap-2 py-4">
        <CardHeader className="px-4 pb-0">
          <CardTitle className="text-base">{t("about.disclaimer")}</CardTitle>
        </CardHeader>
        <CardContent className="px-4 text-sm">{t("about.disclaimerText")}</CardContent>
      </Card>

      <div>
        <a href="/dev.html" className="text-sm font-medium text-primary hover:underline">
          {t("about.dev")}
        </a>
      </div>
    </div>
  );
}
