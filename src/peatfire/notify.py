"""Real notifications through a Telegram bot (feature 6).

The bot token is read from the environment variable TELEGRAM_BOT_TOKEN only; it is never written to
a file or returned by the API. Without a token the module runs in dry-run mode: messages are
composed and shown, nothing is sent.

Subscriptions live on the server in data/notify/subscriptions.json (git-ignored, it holds private
chat IDs). A subscription covers all of Kalimantan, one province, or an own area polygon (feature 5),
from a minimum alert level up. Each alert episode is sent at most once per subscription, and a cell
that was notified for an alert ending within the cooldown window is not sent again (PRD F-33).

Daily use after the prediction batch:  python scripts/notify_daily.py --send
"""
import json
import os
import re
import tempfile
import threading
import uuid
from datetime import datetime, timezone

import pandas as pd
import requests

from . import area as area_mod
from .features import DC_CLASSES
from .service import ALERT_GAP_DAYS

LEVELS = ["Medium", "High", "Critical"]
RANK = {c: i for i, c in enumerate(DC_CLASSES)}
EPISODE_WINDOW = 60          # days looked back to find the true start of an active alert episode
MAX_ITEMS = 15               # alerts listed per message; the rest is summarised
MAX_TEXT = 4000              # Telegram limit is 4096 characters
LOG_KEEP = 2000
CHAT_RE = re.compile(r"^(-?\d{5,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$")

TEXT = {
    "id": {
        "head": "SiagaGambut: peringatan kebakaran gambut",
        "scope_all": "seluruh Kalimantan",
        "scope_area": "area {name}",
        "line_date": "Tanggal data: {date} · Cakupan: {scope} · Level ≥ {level}",
        "count": "{n} peringatan baru:",
        "item": "{i}. {level} · {town}, {province}\n   Peluang hotspot 5 hari {p} · gambut {peat}% · aktif sejak {first}\n   Tindakan: {action}\n   Peta: {link}\n   Google Maps: {gmaps}",
        "more": "... dan {n} peringatan lain. Lihat dashboard.",
        "foot": "Resolusi 0,5° (±55 km), untuk triase regional. Verifikasi lapangan sebelum bertindak.",
        "test": "SiagaGambut: pesan uji. Bot terhubung dan langganan \"{name}\" siap menerima peringatan.",
        "levels": {"Low": "RENDAH", "Medium": "SEDANG", "High": "TINGGI", "Critical": "KRITIS"},
        "levels_lower": {"Low": "Rendah", "Medium": "Sedang", "High": "Tinggi", "Critical": "Kritis"},
        "action": {
            "Low": "Kondisi aman. Pemantauan rutin.",
            "Medium": "Pantau. Periksa tinggi muka air dan laporan hotspot harian.",
            "High": "Prioritaskan pembasahan (rewetting) dan periksa sekat kanal.",
            "Critical": "Pembasahan segera dan verifikasi lapangan. Siagakan regu pemadam.",
        },
    },
    "en": {
        "head": "SiagaGambut: peat-fire alert",
        "scope_all": "all of Kalimantan",
        "scope_area": "area {name}",
        "line_date": "Data date: {date} · Scope: {scope} · Level ≥ {level}",
        "count": "{n} new alerts:",
        "item": "{i}. {level} · {town}, {province}\n   5-day hotspot probability {p} · peat {peat}% · active since {first}\n   Action: {action}\n   Map: {link}\n   Google Maps: {gmaps}",
        "more": "... and {n} more alerts. See the dashboard.",
        "foot": "0.5° resolution (~55 km), for regional triage. Verify on the ground before acting.",
        "test": "SiagaGambut: test message. The bot is connected and subscription \"{name}\" is ready for alerts.",
        "levels": {"Low": "LOW", "Medium": "MODERATE", "High": "HIGH", "Critical": "CRITICAL"},
        "levels_lower": {"Low": "Low", "Medium": "Moderate", "High": "High", "Critical": "Critical"},
        "action": {
            "Low": "Safe. Routine monitoring.",
            "Medium": "Watch. Check water table and daily hotspot reports.",
            "High": "Prioritise rewetting and check canal blocks.",
            "Critical": "Rewet now and verify on the ground. Put fire crews on standby.",
        },
    },
}


class NotifyError(ValueError):
    pass


def _pct(p):
    if p >= 0.995:
        return ">99%"
    if p < 0.005:
        return "<1%"
    return f"{round(p * 100)}%"


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def mask(chat_id):
    s = str(chat_id)
    return s if s.startswith("@") else ("…" + s[-4:] if len(s) > 4 else s)


class Telegram:
    """Minimal Bot API client. The token never appears in returned errors."""

    def __init__(self, token=None, base=None, timeout=15):
        self.token = token if token is not None else os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
        self.base = (base or os.environ.get("TELEGRAM_API_BASE") or "https://api.telegram.org").rstrip("/")
        self.timeout = timeout

    @property
    def configured(self):
        return bool(self.token)

    def _clean(self, msg):
        return str(msg).replace(self.token, "<token>") if self.token else str(msg)

    def call(self, method, payload=None):
        if not self.configured:
            raise NotifyError("TELEGRAM_BOT_TOKEN is not set (dry-run mode)")
        try:
            r = requests.post(f"{self.base}/bot{self.token}/{method}", json=payload or {}, timeout=self.timeout)
            body = r.json()
        except (requests.RequestException, ValueError) as err:
            raise NotifyError(f"Telegram unreachable: {self._clean(err)}") from None
        if not body.get("ok"):
            raise NotifyError(f"Telegram error: {self._clean(body.get('description', r.status_code))}")
        return body["result"]

    def send(self, chat_id, text):
        return self.call("sendMessage", {"chat_id": chat_id, "text": text, "disable_web_page_preview": True})


class Notifier:
    def __init__(self, svc, root=None, telegram=None, public_url=None):
        self.svc = svc
        self.dir = root or os.environ.get("PEATFIRE_NOTIFY_DIR") or os.path.join(svc.root, "data", "notify")
        self.tg = telegram or Telegram()
        self.public_url = (public_url or os.environ.get("PEATFIRE_PUBLIC_URL") or "http://127.0.0.1:3000").rstrip("/")
        self._lock = threading.Lock()
        self._area_cells = {}

    # ----- storage -----
    def _path(self, name):
        return os.path.join(self.dir, name)

    def _read(self, name, default):
        try:
            with open(self._path(name), encoding="utf-8") as f:
                return json.load(f)
        except (FileNotFoundError, json.JSONDecodeError):
            return default

    def _write(self, name, data):
        os.makedirs(self.dir, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=self.dir, suffix=".tmp")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
        os.replace(tmp, self._path(name))

    def subscriptions(self):
        return self._read("subscriptions.json", [])

    def log(self):
        return self._read("sent.json", [])

    def public_sub(self, s):
        out = {k: v for k, v in s.items() if k not in ("chat_id", "area")}
        out["chat"] = mask(s["chat_id"])
        if s.get("area"):
            out["area_name"] = s["area"]["name"]
        return out

    # ----- subscriptions -----
    def add(self, name, chat_id, province="", min_level="High", lang="id", area=None):
        name = (name or "").strip()[:80]
        chat = str(chat_id or "").strip()
        if not name:
            raise NotifyError("name is required")
        if not CHAT_RE.match(chat):
            raise NotifyError("chat_id must be a numeric Telegram chat ID or @channelname")
        if min_level not in LEVELS:
            raise NotifyError(f"min_level must be one of {LEVELS}")
        if lang not in TEXT:
            raise NotifyError("lang must be id or en")
        province = (province or "").strip()
        if province and province not in set(self.svc.cells["province"]):
            raise NotifyError(f"unknown province: {province}")
        if area is not None:
            if province:
                raise NotifyError("choose a province or an area, not both")
            aname = str(area.get("name") or "").strip()[:80] if isinstance(area, dict) else ""
            geom = area.get("geometry") if isinstance(area, dict) else None
            polys, _ = area_mod.parse(geom)        # raises AreaError on bad geometry
            if not self._cells_for(polys):
                raise area_mod.AreaError("outside", "the area does not overlap the model grid (Kalimantan)")
            area = {"name": aname or "area", "geometry": area_mod.to_geojson(polys)}
        sub = {"id": uuid.uuid4().hex[:10], "name": name, "chat_id": chat, "province": province, "min_level": min_level,
               "lang": lang, "area": area, "created": _now()}
        with self._lock:
            subs = self.subscriptions()
            if len(subs) >= 200:
                raise NotifyError("too many subscriptions (max 200)")
            subs.append(sub)
            self._write("subscriptions.json", subs)
        return sub

    def remove(self, sub_id):
        with self._lock:
            subs = self.subscriptions()
            keep = [s for s in subs if s["id"] != sub_id]
            if len(keep) == len(subs):
                raise KeyError(sub_id)
            self._write("subscriptions.json", keep)

    def get(self, sub_id):
        for s in self.subscriptions():
            if s["id"] == sub_id:
                return s
        raise KeyError(sub_id)

    # ----- matching and messages -----
    def _cells_for(self, polys):
        svc = self.svc
        lat = svc.cells["lat"].to_numpy(float)
        lon = svc.cells["lon"].to_numpy(float)
        return {cid for cid, la, lo in zip(svc.cells.index, lat, lon) if area_mod.overlap_km2(polys, la, lo) > 1e-6}

    def _area_cell_ids(self, sub):
        key = sub["id"]
        if key not in self._area_cells:
            polys, _ = area_mod.parse(sub["area"]["geometry"])
            self._area_cells[key] = self._cells_for(polys)
        return self._area_cells[key]

    def active_episodes(self, d):
        return self.svc.active_episodes(d, lookback=EPISODE_WINDOW)

    def matches(self, sub, episodes):
        cells = self._area_cell_ids(sub) if sub.get("area") else None
        lo = RANK[sub["min_level"]]
        out = []
        for a in episodes:
            if RANK[a["level"]] < lo:
                continue
            if cells is not None and a["cell_id"] not in cells:
                continue
            if cells is None and sub["province"] and a["province"] != sub["province"]:
                continue
            out.append(a)
        out.sort(key=lambda a: (-RANK[a["level"]], -a["p_peak"]))
        return out

    def _is_new(self, sub, a, log):
        """Not sent before for this episode, and outside the cooldown of an earlier one in the cell."""
        # The episode runs without a break from first_date to today, so any send for this cell on or
        # after first_date belongs to it, even if a long episode was cut at the look-back window and
        # its first_date shifted. Sends shortly before first_date fall in the cooldown.
        since = pd.Timestamp(a["first_date"]) - pd.Timedelta(days=ALERT_GAP_DAYS)
        for e in log:
            if e["sub_id"] != sub["id"] or e["cell_id"] != a["cell_id"] or not e.get("ok"):
                continue
            if e["first_date"] == a["first_date"] or pd.Timestamp(e["alert_date"]) >= since:
                return False
        return True

    def compose(self, sub, items, d):
        T = TEXT[sub.get("lang", "id")]
        if sub.get("area"):
            scope = T["scope_area"].format(name=sub["area"]["name"])
        else:
            scope = sub["province"] or T["scope_all"]
        lines = [T["head"], T["line_date"].format(date=d.date().isoformat(), scope=scope,
                                                  level=T["levels_lower"][sub["min_level"]]), "",
                 T["count"].format(n=len(items))]
        body = []
        for i, a in enumerate(items[:MAX_ITEMS], 1):
            link = f"{self.public_url}/#/peta?d={d.date().isoformat()}&c={a['cell_id']}"
            body.append(T["item"].format(
                i=i, level=T["levels"][a["level"]], town=a["town"], province=a["province"], p=_pct(a["p_peak"]),
                peat=int(round(a["peat_frac"])), first=a["first_date"], action=T["action"][a["level"]], link=link,
                gmaps=f"https://www.google.com/maps/search/?api=1&query={a['lat']:.4f},{a['lon']:.4f}"))
        rest = len(items) - len(body)
        foot = ([T["more"].format(n=rest)] if rest > 0 else []) + ["", T["foot"]]
        text = "\n".join(lines + body + foot)
        while len(text) > MAX_TEXT and len(body) > 1:      # keep under the Telegram limit
            body.pop()
            rest += 1
            foot = [T["more"].format(n=rest), "", T["foot"]]
            text = "\n".join(lines + body + foot)
        return text

    # ----- run -----
    def run(self, d, send=False, sub_id=None, cell_id=None):
        """Compose (and with send=True deliver) the messages for date d.

        Returns one entry per subscription: status sent, dry_run, nothing_new or error.
        """
        if send and not self.tg.configured:
            raise NotifyError("TELEGRAM_BOT_TOKEN is not set; only dry-run is possible")
        subs = self.subscriptions()
        if sub_id:
            subs = [s for s in subs if s["id"] == sub_id]
            if not subs:
                raise KeyError(sub_id)
        episodes = self.active_episodes(d)
        if cell_id:
            episodes = [a for a in episodes if a["cell_id"] == cell_id]
        with self._lock:
            log = self.log()
            results = []
            for s in subs:
                items = [a for a in self.matches(s, episodes) if self._is_new(s, a, log)]
                entry = {"sub": self.public_sub(s), "n_alerts": len(items), "cells": [a["cell_id"] for a in items]}
                if not items:
                    results.append({**entry, "status": "nothing_new", "text": None})
                    continue
                text = self.compose(s, items, d)
                if not send:
                    results.append({**entry, "status": "dry_run", "text": text})
                    continue
                try:
                    self.tg.send(s["chat_id"], text)
                    status, error = "sent", None
                except NotifyError as err:
                    status, error = "error", str(err)
                stamp = _now()
                for a in items:
                    log.append({"sub_id": s["id"], "cell_id": a["cell_id"], "first_date": a["first_date"],
                                "alert_date": d.date().isoformat(), "level": a["level"], "town": a["town"],
                                "province": a["province"], "sent_at": stamp, "ok": status == "sent"})
                results.append({**entry, "status": status, "error": error, "text": text})
            if send:
                self._write("sent.json", log[-LOG_KEEP:])
                self._write("last_run.json", {"date": d.date().isoformat(), "at": _now(),
                                              "sent": sum(r["status"] == "sent" for r in results)})
        return {"date": d.date().isoformat(), "mode": "live" if send else "dry_run", "results": results,
                "active_alerts": len(episodes)}

    def test(self, sub_id):
        s = self.get(sub_id)
        self.tg.send(s["chat_id"], TEXT[s.get("lang", "id")]["test"].format(name=s["name"]))
        return {"ok": True, "sub": self.public_sub(s)}

    def chats(self):
        """Recent chats that wrote to the bot (to find a chat ID). Needs the token."""
        seen = {}
        for u in self.tg.call("getUpdates", {"limit": 100, "timeout": 0}):
            m = u.get("message") or u.get("channel_post") or u.get("my_chat_member") or {}
            c = m.get("chat") or {}
            if "id" in c:
                title = c.get("title") or " ".join(x for x in (c.get("first_name"), c.get("last_name")) if x) or c.get("username") or ""
                seen[c["id"]] = {"chat_id": str(c["id"]), "type": c.get("type"), "title": title[:80]}
        return list(seen.values())

    def status(self, check=False):
        out = {"configured": self.tg.configured, "mode": "live" if self.tg.configured else "dry_run",
               "subscriptions": len(self.subscriptions()), "last_run": self._read("last_run.json", None),
               "public_url": self.public_url, "bot": None, "bot_error": None}
        if check and self.tg.configured:
            try:
                me = self.tg.call("getMe")
                out["bot"] = me.get("username")
            except NotifyError as err:
                out["bot_error"] = str(err)
        return out

    def recent_log(self, n=50):
        return [{k: v for k, v in e.items()} for e in reversed(self.log()[-n:])]
