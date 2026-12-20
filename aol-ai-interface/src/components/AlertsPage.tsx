import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiGet, apiPost, apiSend, fmtDate, fmtDateTime, fmtNum, fmtShort, gmapsUrl, pct, placeName } from "@/lib/api";
import { CLASS_COLOR } from "@/lib/colors";
import { translate, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type {
  AlertEpisode,
  AlertsResponse,
  MetaResponse,
  RiskClass,
  SavedArea,
  SentLogEntry,
  TgLogEntry,
  TgRunResponse,
  TgStatus,
  TgSub,
} from "@/types/peatfire";

interface AlertsPageProps {
  lang: Lang;
  meta: MetaResponse | null;
  date: string | null;
  filter: { days: number; province: string; min: string };
  onChangeFilter: (next: { days: number; province: string; min: string }) => void;
  alerts: AlertsResponse | null;
  error: string | null;
  areas: SavedArea[];
  sentLog: SentLogEntry[];
  onLogSent: (entry: SentLogEntry) => void;
  onClearSentLog: () => void;
  tgState: {
    loaded: boolean;
    status: TgStatus | null;
    subs: TgSub[];
    log: TgLogEntry[];
    error: string | null;
  };
  onReloadTelegram: (check?: boolean) => Promise<void>;
  onViewCell: (cellId: string, episodeDate: string) => void;
  onToast: (msg: string) => void;
}

function alertKey(a: AlertEpisode): string {
  return `${a.cell_id}|${a.first_date}`;
}

export function AlertsPage(props: AlertsPageProps) {
  const {
    lang,
    meta,
    date,
    filter,
    onChangeFilter,
    alerts,
    error,
    areas,
    sentLog,
    onLogSent,
    onClearSentLog,
    tgState,
    onReloadTelegram,
    onViewCell,
    onToast,
  } = props;

  const t = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);

  const [notifyTarget, setNotifyTarget] = useState<AlertEpisode | null>(null);
  const [modalRes, setModalRes] = useState<TgRunResponse["results"] | null>(null);
  const [modalErr, setModalErr] = useState<string | null>(null);
  const [modalBusy, setModalBusy] = useState(false);

  const [tgBusy, setTgBusy] = useState(false);
  const [tgFormErr, setTgFormErr] = useState<string | null>(null);
  const [tgPreview, setTgPreview] = useState<TgRunResponse | null>(null);
  const [tgChats, setTgChats] = useState<Array<{ chat_id: string; title?: string; type: string }> | null>(null);
  const [tgArmed, setTgArmed] = useState(false);
  const [form, setForm] = useState<{ name: string; chat: string; scope: string; level: RiskClass; lang: "id" | "en" }>({
    name: "",
    chat: "",
    scope: "__all__",
    level: "High",
    lang: "id",
  });

  const live = Boolean(tgState.status?.configured);
  const gap = alerts?.cooldown_days || 3;

  const notifyState = (a: AlertEpisode) => {
    const key = alertKey(a);
    const exact = sentLog.find((e) => e.key === key);
    if (exact) return { sent: exact, cooldown: null };
    const cutoff = new Date(`${a.last_date}T00:00:00Z`).getTime() - gap * 86400000;
    const recent = sentLog.find((e) => {
      if (e.cell_id !== a.cell_id) return false;
      const d = new Date(`${e.alert_date}T00:00:00Z`).getTime();
      return d >= cutoff && d <= new Date(`${a.last_date}T00:00:00Z`).getTime();
    });
    return { sent: null, cooldown: recent || null };
  };

  const tgSent = (a: AlertEpisode) =>
    tgState.log.filter((e) => e.ok && e.cell_id === a.cell_id && (e.first_date === a.first_date || e.alert_date >= a.first_date));

  const openNotifyModal = async (a: AlertEpisode) => {
    setNotifyTarget(a);
    setModalRes(null);
    setModalErr(null);
    try {
      const r = await apiPost<TgRunResponse>("/notify/run", { date: a.last_date, send: false, cell_id: a.cell_id });
      setModalRes(r.results.filter((x) => x.status === "dry_run"));
    } catch (err) {
      setModalErr((err as Error).message);
    }
  };

  const fallbackNotif = (a: AlertEpisode) => {
    const lvl = t(`class.${a.level}`);
    return {
      subject: t("notif.subject", { level: lvl.toUpperCase(), town: a.town, province: a.province }),
      body: [
        t("notif.body1", { level: lvl, town: a.town, province: a.province, date: fmtDate(lang, a.last_date) }),
        t("notif.body2", { p: pct(a.p_peak), peat: fmtNum(a.peat_frac, 0) }),
        t("notif.body3", { action: t(`action.${a.level}`) }),
        "",
        t("notif.body4"),
        "",
        `${t("app.short")}: ${location.origin}/#/peta?d=${a.last_date}&c=${encodeURIComponent(a.cell_id)}`,
        `${t("notif.gmaps")}: ${gmapsUrl(a.lat, a.lon)}`,
      ].join("\n"),
    };
  };

  const runTgAction = async <T,>(fn: () => Promise<T>, okMsg?: string | ((r: T) => string)): Promise<T | null> => {
    setTgBusy(true);
    setTgFormErr(null);
    try {
      const r = await fn();
      if (okMsg) onToast(typeof okMsg === "function" ? okMsg(r) : okMsg);
      return r;
    } catch (err) {
      setTgFormErr((err as Error).message);
      return null;
    } finally {
      setTgBusy(false);
      await onReloadTelegram(false);
    }
  };

  const tgRunSummary = (r: TgRunResponse) => {
    const count = (st: string) => r.results.filter((x) => x.status === st).length;
    return t("tg.runDone", { sent: count("sent"), err: count("error"), none: count("nothing_new") });
  };

  const addSub = async () => {
    const body: Record<string, unknown> = {
      name: form.name.trim(),
      chat_id: form.chat.trim(),
      min_level: form.level,
      lang: form.lang,
      province: "",
    };
    if (form.scope.startsWith("p:")) body.province = form.scope.slice(2);
    if (form.scope.startsWith("a:")) {
      const a = areas.find((x) => x.id === form.scope.slice(2));
      if (a) body.area = { name: a.name, geometry: a.geometry };
    }
    if (!String(body.name) || !/^(-?\d{5,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/.test(String(body.chat_id))) {
      setTgFormErr(t("tg.invalid"));
      return;
    }
    const r = await runTgAction(() => apiPost("/notify/subscriptions", body), t("tg.added"));
    if (r) setForm((f) => ({ ...f, name: "", chat: "" }));
  };

  if (!meta) return null;

  const eps = alerts?.alerts || [];
  const subName = Object.fromEntries(tgState.subs.map((x) => [x.id, x.name]));

  return (
    <div className="mx-auto flex max-w-[1120px] flex-col gap-4 px-4 py-6 pb-12">
      <div>
        <h2 className="text-[clamp(1.2rem,2.5vw,1.45rem)] font-bold tracking-tight">{t("alerts.title")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("alerts.intro", { gap })}</p>
      </div>

      <Card className="py-3.5">
        <CardContent className="flex flex-wrap items-end gap-3 px-4">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">{t("alerts.window")}</Label>
            <Select
              value={String(filter.days)}
              onValueChange={(v) => onChangeFilter({ ...filter, days: Number(v) })}
            >
              <SelectTrigger className="h-11 w-[160px] text-xs md:h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[7, 14, 30, 60].map((d) => (
                  <SelectItem key={d} value={String(d)}>
                    {t("alerts.windowDays", { n: d })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">{t("alerts.province")}</Label>
            <Select
              value={filter.province || "__all__"}
              onValueChange={(v) => onChangeFilter({ ...filter, province: v === "__all__" ? "" : v })}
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
            <Label className="text-xs text-muted-foreground">{t("alerts.minLevel")}</Label>
            <Select
              value={filter.min || "__any__"}
              onValueChange={(v) => onChangeFilter({ ...filter, min: v === "__any__" ? "" : v })}
            >
              <SelectTrigger className="h-11 w-[160px] text-xs md:h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__any__">{t("alerts.anyLevel")}</SelectItem>
                {(["Medium", "High", "Critical"] as const).map((lv) => (
                  <SelectItem key={lv} value={lv}>
                    {t(`class.${lv}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {error ? (
        <div className="text-sm font-medium text-[var(--alert-accent-ink)]">{t("error.generic", { msg: error })}</div>
      ) : !alerts ? (
        <div className="text-sm text-muted-foreground">{t("loading")}</div>
      ) : (
        <>
          <div className="text-xs text-muted-foreground">
            {t("alerts.count", { n: eps.length, date: fmtDate(lang, alerts.date) })}
          </div>
          {!eps.length ? (
            <Card className="py-4">
              <CardContent className="text-sm text-muted-foreground">{t("alerts.none")}</CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {eps.map((a) => {
                const st = notifyState(a);
                const tgs = tgSent(a);
                return (
                  <Card
                    key={alertKey(a)}
                    className="gap-2 border-l-4 py-3.5"
                    style={{ borderLeftColor: CLASS_COLOR[a.level] }}
                  >
                    <CardContent className="space-y-1.5 px-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge style={{ background: CLASS_COLOR[a.level], color: a.level === "Medium" ? "#2d1b00" : "#ffffff" }}>
                          {t(`class.${a.level}`)}
                        </Badge>
                        <Badge variant={a.status === "active" ? "destructive" : "secondary"}>
                          {a.status === "active" ? t("alerts.active") : t("alerts.ended")}
                        </Badge>
                      </div>
                      <div className="text-sm font-bold">{placeName(a)}</div>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        {a.lat.toFixed(2)}, {a.lon.toFixed(2)} ·{" "}
                        {t("alerts.period", { start: fmtShort(lang, a.first_date), end: fmtShort(lang, a.last_date), n: a.days })}
                      </div>
                      <div className="text-xs tabular-nums">
                        {t("alerts.peak", { p: pct(a.p_peak) })} · {t("drawer.peat", { pct: fmtNum(a.peat_frac, 0) })}
                      </div>
                      <div className="text-xs font-medium">{t(`action.${a.level}`)}</div>
                      {a.outcome && (
                        <Badge variant="secondary" className="text-[11px]">
                          {t(`outcome.${a.outcome}`, { n: fmtNum(a.outcome_hotspots, 0) })}
                        </Badge>
                      )}
                      {tgs.length ? (
                        <div className="text-xs font-semibold text-primary">
                          {t("tg.cardSent", { n: tgs.length, when: fmtDateTime(lang, tgs[tgs.length - 1].sent_at) })}
                        </div>
                      ) : st.sent ? (
                        <div className="text-xs font-semibold text-primary">
                          {t("alerts.sent", { when: fmtDateTime(lang, st.sent.sent_at) })}
                        </div>
                      ) : st.cooldown ? (
                        <div className="text-xs text-muted-foreground">{t("alerts.cooldown", { gap })}</div>
                      ) : null}

                      <div className="flex flex-wrap gap-2 pt-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-11 md:h-8"
                          onClick={() => onViewCell(a.cell_id, a.last_date)}
                        >
                          {t("alerts.view")}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={Boolean(st.sent || st.cooldown || tgs.length)}
                          onClick={() => openNotifyModal(a)}
                          className="h-11 bg-[var(--alert-accent)] text-white hover:bg-[var(--alert-accent-ink)] md:h-8"
                        >
                          {t("alerts.notify")}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Telegram & Logs */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card id="tgCard" className="gap-3 py-4">
          <CardHeader className="px-4 pb-0">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base">{t("tg.title")}</CardTitle>
              <Badge variant={live ? "default" : "secondary"}>{live ? t("tg.live") : t("tg.dry")}</Badge>
            </div>
            <CardDescription className="text-xs">
              {live
                ? tgState.status?.bot
                  ? t("tg.liveBot", { bot: tgState.status.bot })
                  : tgState.status?.bot_error
                    ? t("error.generic", { msg: tgState.status.bot_error })
                    : t("tg.liveIntro")
                : t("tg.dryIntro")}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 px-4">
            {!tgState.loaded ? (
              <div className="text-xs text-muted-foreground">{t("loading")}</div>
            ) : (
              <>
                {live && (
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" className="h-11 md:h-8" disabled={tgBusy} onClick={() => onReloadTelegram(true)}>
                      {t("tg.check")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-11 md:h-8"
                      disabled={tgBusy}
                      onClick={async () => {
                        const r = await runTgAction(() => apiGet<{ chats: Array<{ chat_id: string; title?: string; type: string }> }>("/notify/chats"));
                        if (r) setTgChats(r.chats);
                      }}
                    >
                      {t("tg.findChat")}
                    </Button>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="tgName" className="text-xs">{t("sub.name")}</Label>
                    <Input
                      id="tgName"
                      maxLength={80}
                      className="h-11 md:h-9"
                      value={form.name}
                      onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="tgChat" className="text-xs">{t("tg.chat")}</Label>
                    <Input
                      id="tgChat"
                      maxLength={40}
                      className="h-11 md:h-9"
                      placeholder={t("tg.chatPh")}
                      value={form.chat}
                      onChange={(e) => setForm((f) => ({ ...f, chat: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{t("tg.scope")}</Label>
                    <Select value={form.scope} onValueChange={(v) => setForm((f) => ({ ...f, scope: v }))}>
                      <SelectTrigger className="h-11 w-full text-xs md:h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__all__">{t("alerts.all")}</SelectItem>
                        <SelectGroup>
                          <SelectLabel>{t("tg.provinces")}</SelectLabel>
                          {meta.provinces.map((p) => (
                            <SelectItem key={p} value={`p:${p}`}>
                              {p}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                        {areas.length > 0 && (
                          <SelectGroup>
                            <SelectLabel>{t("tg.myAreas")}</SelectLabel>
                            {areas.map((a) => (
                              <SelectItem key={a.id} value={`a:${a.id}`}>
                                {a.name}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label className="text-xs">{t("sub.level")}</Label>
                      <Select value={form.level} onValueChange={(v) => setForm((f) => ({ ...f, level: v as RiskClass }))}>
                        <SelectTrigger className="h-11 w-full text-xs md:h-9">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(["Medium", "High", "Critical"] as const).map((l) => (
                            <SelectItem key={l} value={l}>
                              ≥ {t(`class.${l}`)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">{t("tg.lang")}</Label>
                      <Select value={form.lang} onValueChange={(v) => setForm((f) => ({ ...f, lang: v as "id" | "en" }))}>
                        <SelectTrigger className="h-11 w-full text-xs md:h-9">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="id">Indonesia</SelectItem>
                          <SelectItem value="en">English</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" className="h-11 md:h-9" disabled={tgBusy} onClick={addSub}>
                    {t("sub.add")}
                  </Button>
                  <span className="text-[11px] text-muted-foreground">{t("tg.chatHelp")}</span>
                </div>

                {tgChats && (
                  <ul className="space-y-1 rounded-md border bg-secondary p-2 text-xs">
                    {tgChats.length ? (
                      tgChats.map((c) => (
                        <li key={c.chat_id}>
                          <button
                            type="button"
                            className="font-semibold text-primary hover:underline"
                            onClick={() => {
                              setForm((f) => ({ ...f, chat: c.chat_id }));
                              setTgChats(null);
                            }}
                          >
                            {c.title || c.type} ({c.chat_id})
                          </button>
                        </li>
                      ))
                    ) : (
                      <li className="text-muted-foreground">{t("tg.noChats")}</li>
                    )}
                  </ul>
                )}

                {(tgFormErr || tgState.error) && (
                  <div className="text-xs font-medium text-[var(--alert-accent-ink)]">
                    {tgFormErr || t("error.generic", { msg: tgState.error || "" })}
                  </div>
                )}

                <ul className="divide-y divide-border text-xs">
                  {!tgState.subs.length ? (
                    <li className="py-2 text-muted-foreground">{t("tg.empty")}</li>
                  ) : (
                    tgState.subs.map((s) => (
                      <li key={s.id} className="flex items-center justify-between gap-2 py-2">
                        <span className="min-w-0">
                          <b>{s.name}</b> · {s.chat} · {s.area_name ? `${t("tg.areaPrefix")} ${s.area_name}` : s.province || t("alerts.all")} · ≥{" "}
                          {t(`class.${s.min_level}`)} · {s.lang.toUpperCase()}
                        </span>
                        <div className="flex shrink-0 gap-1">
                          {live && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-11 md:h-8"
                              disabled={tgBusy}
                              onClick={() => runTgAction(() => apiPost(`/notify/test/${s.id}`, {}), t("tg.testSent"))}
                            >
                              {t("tg.test")}
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-11 md:h-8"
                            disabled={tgBusy}
                            onClick={() => runTgAction(() => apiSend("DELETE", `/notify/subscriptions/${s.id}`))}
                          >
                            {t("sub.remove")}
                          </Button>
                        </div>
                      </li>
                    ))
                  )}
                </ul>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 md:h-9"
                    disabled={tgBusy || !tgState.subs.length}
                    onClick={async () => {
                      const r = await runTgAction(() => apiPost<TgRunResponse>("/notify/run", { date, send: false }));
                      if (r) setTgPreview(r);
                    }}
                  >
                    {t("tg.preview", { date: fmtShort(lang, date) })}
                  </Button>
                  {live && (
                    <Button
                      type="button"
                      disabled={tgBusy || !tgState.subs.length}
                      className="h-11 bg-[var(--alert-accent)] text-white hover:bg-[var(--alert-accent-ink)] md:h-9"
                      onClick={async () => {
                        if (!tgArmed) {
                          setTgArmed(true);
                          setTimeout(() => setTgArmed(false), 4000);
                          return;
                        }
                        setTgArmed(false);
                        const r = await runTgAction(() => apiPost<TgRunResponse>("/notify/run", { date, send: true }), tgRunSummary);
                        if (r) setTgPreview(r);
                      }}
                    >
                      {tgArmed ? t("tg.sendConfirm", { n: tgState.subs.length }) : t("tg.sendNow")}
                    </Button>
                  )}
                </div>

                {tgPreview && (
                  <div className="space-y-2 pt-1">
                    <div className="text-xs font-semibold">
                      {t(tgPreview.mode === "live" ? "tg.resultTitle" : "tg.previewTitle", {
                        date: fmtDate(lang, tgPreview.date),
                        n: tgPreview.active_alerts,
                      })}
                    </div>
                    {tgPreview.results.length ? (
                      tgPreview.results.map((r, i) => (
                        <div key={i} className="rounded-md border p-2 text-xs">
                          <div>
                            <b>{r.sub.name}</b> · {r.sub.chat} · <span className="font-semibold">{t(`tg.st.${r.status}`, { n: r.n_alerts })}</span>
                            {r.error && <span className="ml-1 text-[var(--alert-accent-ink)]">{r.error}</span>}
                          </div>
                          {r.text && (
                            <pre className="mt-1.5 max-h-56 overflow-auto rounded-sm bg-secondary p-2 font-sans text-xs whitespace-pre-wrap">
                              {r.text}
                            </pre>
                          )}
                        </div>
                      ))
                    ) : (
                      <div className="text-xs text-muted-foreground">{t("tg.empty")}</div>
                    )}
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>

        <Card className="gap-2.5 py-4">
          <CardHeader className="px-4 pb-0">
            <CardTitle className="text-base">{t("log.title")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 px-4 text-xs">
            <div className="font-semibold">{t("tg.logTitle")}</div>
            <ul className="max-h-60 divide-y divide-border overflow-y-auto">
              {!tgState.log.length ? (
                <li className="py-2 text-muted-foreground">{t("log.empty")}</li>
              ) : (
                tgState.log.slice(0, 30).map((e, i) => (
                  <li key={i} className="py-2">
                    <b>{fmtDateTime(lang, e.sent_at)}</b> ·{" "}
                    <Badge className="mr-1" style={{ background: CLASS_COLOR[e.level], color: e.level === "Medium" ? "#2d1b00" : "#ffffff" }}>
                      {t(`class.${e.level}`)}
                    </Badge>
                    {e.town}, {e.province} · {fmtDate(lang, e.alert_date)} · {subName[e.sub_id] || "–"} ·{" "}
                    <span className={cn("font-semibold", e.ok ? "text-primary" : "text-[var(--alert-accent-ink)]")}>
                      {e.ok ? t("tg.ok") : t("tg.failed")}
                    </span>
                  </li>
                ))
              )}
            </ul>

            <div className="flex items-center justify-between pt-2">
              <span className="font-semibold">{t("log.simTitle")}</span>
              {sentLog.length > 0 && (
                <Button type="button" variant="outline" size="sm" className="h-11 md:h-8" onClick={onClearSentLog}>
                  {t("log.clear")}
                </Button>
              )}
            </div>
            <ul className="max-h-60 divide-y divide-border overflow-y-auto">
              {!sentLog.length ? (
                <li className="py-2 text-muted-foreground">{t("log.empty")}</li>
              ) : (
                sentLog.map((e, i) => (
                  <li key={i} className="py-2 tabular-nums">
                    <b>{fmtDateTime(lang, e.sent_at)}</b> ·{" "}
                    <Badge className="mr-1" style={{ background: CLASS_COLOR[e.level], color: e.level === "Medium" ? "#2d1b00" : "#ffffff" }}>
                      {t(`class.${e.level}`)}
                    </Badge>
                    {e.town}, {e.province}
                    {typeof e.lat === "number" ? ` (${e.lat.toFixed(2)}, ${e.lon.toFixed(2)})` : ""} ·{" "}
                    {fmtDate(lang, e.alert_date)} · {t("notif.to")}: {e.recipients}
                  </li>
                ))
              )}
            </ul>
          </CardContent>
        </Card>
      </div>

      {/* Notify Preview Dialog */}
      <Dialog open={Boolean(notifyTarget)} onOpenChange={(open) => !open && setNotifyTarget(null)}>
        <DialogContent className="z-[1200] max-w-xl">
          <DialogHeader>
            <DialogTitle>{t("notif.title")}</DialogTitle>
            <DialogDescription>{live ? t("tg.modalLive") : t("tg.modalDry")}</DialogDescription>
          </DialogHeader>

          {notifyTarget && (
            <div className="rounded-md border text-xs">
              {modalErr ? (
                <div className="p-3 font-medium text-[var(--alert-accent-ink)]">
                  {t("error.generic", { msg: modalErr })}
                </div>
              ) : modalRes === null ? (
                <div className="p-3 text-muted-foreground">{t("loading")}</div>
              ) : (
                <>
                  <div className="border-b bg-secondary px-3 py-2">
                    <b>{t("notif.to")}: </b>
                    {modalRes.length ? modalRes.map((x) => `${x.sub.name} (${x.sub.chat})`).join(", ") : t("tg.toNone")}
                  </div>
                  <div className="max-h-72 overflow-y-auto p-3 whitespace-pre-wrap">
                    {modalRes.length
                      ? modalRes[0].text
                      : (() => {
                          const fb = fallbackNotif(notifyTarget);
                          return `${fb.subject}\n\n${fb.body}`;
                        })()}
                  </div>
                </>
              )}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" className="h-11 md:h-9" onClick={() => setNotifyTarget(null)}>
              {t("notif.cancel")}
            </Button>
            {notifyTarget && modalRes !== null && (
              live && modalRes.length ? (
                <Button
                  type="button"
                  className="h-11 md:h-9"
                  disabled={modalBusy}
                  onClick={async () => {
                    setModalBusy(true);
                    try {
                      const r = await apiPost<TgRunResponse>("/notify/run", {
                        date: notifyTarget.last_date,
                        send: true,
                        cell_id: notifyTarget.cell_id,
                      });
                      onToast(tgRunSummary(r));
                    } catch (err) {
                      onToast(t("error.generic", { msg: (err as Error).message }));
                    } finally {
                      setModalBusy(false);
                      setNotifyTarget(null);
                      await onReloadTelegram(false);
                    }
                  }}
                >
                  {t("tg.sendTelegram", { n: modalRes.length })}
                </Button>
              ) : (
                <Button
                  type="button"
                  className="h-11 md:h-9"
                  onClick={() => {
                    onLogSent({
                      key: alertKey(notifyTarget),
                      cell_id: notifyTarget.cell_id,
                      town: notifyTarget.town,
                      province: notifyTarget.province,
                      level: notifyTarget.level,
                      lat: notifyTarget.lat,
                      lon: notifyTarget.lon,
                      alert_date: notifyTarget.last_date,
                      sent_at: new Date().toISOString(),
                      recipients: modalRes.length,
                    });
                    setNotifyTarget(null);
                    onToast(t("alerts.sent", { when: fmtDateTime(lang, new Date().toISOString()) }));
                  }}
                >
                  {t("notif.send")}
                </Button>
              )
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
