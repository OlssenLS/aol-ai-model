"""Daily situation report (feature 8): one structured summary of a day for print/PDF.

Everything comes from the other dashboard services, so the numbers match the map, the alerts
page, the accuracy report and the analog finder. Text is composed in the browser (ID/EN).
"""
import pandas as pd

from .features import DC_CLASSES

LEVELS = ("Rendah", "Sedang", "Tinggi")
ALERT_ROWS = 25          # active alerts listed in the report
RANK = {c: i for i, c in enumerate(DC_CLASSES)}


def _scope(cells, province):
    return [c for c in cells if not province or c["province"] == province]


def _counts(cells):
    out = {lvl: sum(c["risk_level"] == lvl for c in cells) for lvl in LEVELS}
    out["alert"] = sum(bool(c["alert"]) for c in cells)
    out["cells"] = len(cells)
    out["p_mean"] = round(sum(c["p_hotspot"] for c in cells) / len(cells), 4) if cells else None
    dcs = [c["dc"] for c in cells if c["dc"] is not None]
    out["dc_mean"] = round(sum(dcs) / len(dcs), 1) if dcs else None
    return out


def build(svc, d, province=None, analog=None):
    if province and province not in set(svc.cells["province"]):
        raise ValueError(f"unknown province: {province}")
    today = _scope(svc.risk(d)["cells"], province)
    prev_d = d - pd.Timedelta(days=1)
    yesterday = _scope(svc.risk(prev_d)["cells"], province) if prev_d >= svc.date_min else []
    week_d = d - pd.Timedelta(days=7)
    week = _scope(svc.risk(week_d)["cells"], province) if week_d >= svc.date_min else []

    # DC forecast t+1..t+5: mean over the cells that have an M3 window.
    fc = [c["dc_forecast"] for c in today if c["dc_forecast"]]
    dc_fc = [round(sum(f[k] for f in fc) / len(fc), 1) for k in range(len(fc[0]))] if fc else None

    eps = [a for a in svc.active_episodes(d) if not province or a["province"] == province]
    eps.sort(key=lambda a: (-RANK[a["level"]], -a["p_peak"]))
    new = [a for a in eps if a["first_date"] == d.date().isoformat()]
    by_level = {lvl: sum(a["level"] == lvl for a in eps) for lvl in DC_CLASSES[1:]}
    # Listed rows: today's new alerts always make the list, the rest by severity; shown in severity order.
    keep = {id(a) for a in new[:ALERT_ROWS]}
    for a in eps:
        if len(keep) >= ALERT_ROWS:
            break
        keep.add(id(a))
    listed = [a for a in eps if id(a) in keep]

    # Hotspots in the scope: the last 7 days against the 7 days before.
    ids = {c["cell_id"] for c in today}
    hot = svc.hot[svc.hot["cell_id"].isin(ids)]

    def hcount(start, end):
        if end > svc.hot_max:
            return None
        return int(((hot["date"] >= start) & (hot["date"] <= end)).sum())

    last7 = hcount(d - pd.Timedelta(days=6), d)
    prev7 = hcount(d - pd.Timedelta(days=13), d - pd.Timedelta(days=7))

    reg = svc.regions(d, top=10000)
    top_areas = [a for a in reg["top_areas"] if not province or a["province"] == province][:8]
    provinces = [p for p in reg["provinces"] if not province or p["province"] == province]

    ver = svc.verification(d, days=30, province=province)
    an = None
    if analog is not None:
        try:
            r = analog.find(d, province=province, top=3, horizon=30)
            an = {"years": [{"year": y["year"], "date": y["date"], "similarity": y["similarity"],
                             "hot_30": y["after"]["hot_30"]} for y in r["analogs"]],
                  "outlook": r["outlook"]}
        except ValueError:
            an = None

    return {
        "date": d.date().isoformat(),
        "province": province,
        "sample": svc._sample_note(d),
        "alert_threshold": float(svc.p.threshold),
        "data_until": svc.date_max.date().isoformat(),
        "hotspots_until": svc.hot_max.date().isoformat(),
        "today": _counts(today),
        "yesterday": _counts(yesterday) if yesterday else None,
        "week_ago": _counts(week) if week else None,
        "dc_forecast": dc_fc,
        "alerts": {"active": len(eps), "new": len(new), "by_level": by_level,
                   "list": listed, "more": len(eps) - len(listed)},
        "hotspots": {"last7": last7, "prev7": prev7},
        "top_areas": top_areas,
        "provinces": provinces,
        "verification": {"start": ver["start"], "evaluated_until": ver["evaluated_until"],
                         "recall": ver["totals"]["recall"], "precision": ver["totals"]["precision"],
                         "n": ver["totals"]["n"]},
        "analog": an,
        "map": [{"lat": c["lat"], "lon": c["lon"], "risk_level": c["risk_level"], "alert": c["alert"],
                 "p": c["p_hotspot"]} for c in today],
    }
