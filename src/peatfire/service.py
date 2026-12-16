"""Read side of the dashboard (PRD 9, F-11 to F-13, F-21 to F-26, F-30 to F-33).

Serves precomputed predictions from data/predictions/ (scripts/batch_predict.py). Per-cell extras
that are cheap for one cell (SHAP drivers, M3 forecast, trend series) are computed on request.
All text that users read is built in the frontend from keys returned here, so both languages
(PRD F-28) come from one place.
"""
import datetime as dt
import io
import json
import os

import numpy as np
import pandas as pd

from . import store
from .features import DC_BINS, DC_CLASSES, HOT_HORIZON
from .infer import DISPLAY_LEVEL
from .models import FEATURES, M3_HORIZON, M3_WINDOW, TRAIN_END, VAL_END

STALE_DAYS = 7            # data older than this is flagged as stale (PRD 7, W4.3)
ALERT_GAP_DAYS = 3        # alert days closer than this belong to one episode (PRD F-33 cooldown)
TREND_DAYS = 60           # length of the trend charts in the detail drawer (PRD F-25)
HOTSPOT_LIMIT = 8000      # cap for the hotspot overlay
TIMELINE_MAX_DAYS = 120   # longest time-lapse window
HOT_PER_DAY = 500         # hotspot points drawn per time-lapse frame (totals stay exact)
INDICATORS = ["dry_days", "rain_7d", "rain_30d", "rh", "rh_delta_7d", "tmax", "wind",
              "gwettop", "dc", "dmc", "fwi", "oni", "peat_frac"]


# Heat-map display scale. These are display choices, not model output, except that the red band
# starts exactly at the model's alert threshold. Dark red (>= HEAT_CAP) is the top band.
HEAT_COLORS = ["#ffffb2", "#fecc5c", "#fd8d3c", "#e31a1c", "#7f0000"]
HEAT_CAP = 0.55
HEATMAP_NOTE = {
    "id": ("Persentase = peluang terdeteksi minimal satu hotspot MODIS di dalam sel 0,5 derajat "
           "(sekitar 55 km) dalam 1 sampai 5 hari ke depan, hasil model yang sudah dikalibrasi. "
           "Ini bukan peluang kebakaran di satu desa atau titik, dan bukan jaminan kebakaran terjadi."),
    "en": ("Percentage = calibrated chance of at least one MODIS hotspot inside the 0.5 degree cell "
           "(about 55 km) within the next 1 to 5 days. It is not the chance of a fire at a single "
           "village or point, and not a guarantee that a fire will occur."),
}


def heat_breaks(threshold):
    """Probability band edges (0..1) for the heat map; the 4th band starts at the alert threshold."""
    edges = [0.0, 0.10, 0.20, float(threshold), HEAT_CAP, 1.0]
    if any(b <= a for a, b in zip(edges, edges[1:])):
        edges = [0.0, 0.2, 0.4, 0.6, 0.8, 1.0]  # threshold outside the usual range: even bands
    return edges


def heat_band(p, edges):
    """Band index 0..4 for a probability."""
    return int(np.digitize(float(p), edges[1:-1], right=False))

class DataNotReady(Exception):
    """Raised when scripts/batch_predict.py has not produced the prediction store yet."""


def dc_class_index(dc):
    """BMKG DC category index (0 Low .. 3 Critical) for one or more DC values."""
    return np.digitize(np.asarray(dc, dtype=float), DC_BINS[1:-1], right=False)


def num(v, nd=1):
    """Rounded float, or None for NaN (JSON has no NaN)."""
    v = float(v)
    return None if np.isnan(v) else round(v, nd)


def action_level(risk_idx, alert):
    """Recommended-action level: the M1 class, raised to at least Medium when the alert fires."""
    return max(int(risk_idx), 1 if alert else 0)


class DataService:
    def __init__(self, predictor, root="."):
        self.p = predictor
        self.root = root
        need = [store.PRED_DAILY, store.PRED_CELLS, store.PRED_HOTSPOTS]
        missing = [n for n in need if not os.path.exists(os.path.join(root, n))]
        if missing:
            raise DataNotReady("prediction store missing; run: python scripts/batch_predict.py")

        self.meta = store.read_meta(root)
        self.cells = pd.read_parquet(os.path.join(root, store.PRED_CELLS)).set_index("cell_id")
        pred = pd.read_parquet(os.path.join(root, store.PRED_DAILY))
        pred = pred.sort_values(["date", "cell_id"]).reset_index(drop=True)
        self.pred = pred
        self.pred_dates = pred["date"].to_numpy()
        self.pred_by_cell = {cid: g.set_index("date").sort_index() for cid, g in pred.groupby("cell_id", sort=False)}

        feat = store.load_features(root)
        self.feat_by_cell = {cid: g.set_index("date").sort_index() for cid, g in feat.groupby("cell_id", sort=False)}
        # Numpy copies for fast M3 windows over all cells (the map layer needs 223 windows per request).
        self.feat_arr = {cid: (g.index.to_numpy(), g[FEATURES].to_numpy(np.float32))
                         for cid, g in self.feat_by_cell.items()}
        self.i_dc = FEATURES.index("dc")
        self.cell_info = self.cells.to_dict(orient="index")
        self._risk_cache = {}
        self._timeline_cache = {}

        hot = pd.read_parquet(os.path.join(root, store.PRED_HOTSPOTS))
        self.hot = hot.sort_values("date").reset_index(drop=True)
        self.hot_dates = self.hot["date"].to_numpy()
        self.hot_by_cell = {cid: g["date"].to_numpy() for cid, g in self.hot.groupby("cell_id", sort=False)}
        self._add_outcomes()

        self.date_min = pd.Timestamp(pred["date"].min())
        # Default and newest date: the last day with at least 90% of cells. With live data the newest
        # days can be incomplete because NASA POWER publishes cells with a delay.
        per_day = pred.groupby("date")["cell_id"].size()
        full = per_day[per_day >= 0.9 * len(self.cells)]
        self.date_max = pd.Timestamp(full.index.max() if len(full) else per_day.index.max())

    def _add_outcomes(self):
        """Observed outcome per prediction row: a hotspot in the cell on t+1..t+5 (the M2 target).

        NaN where the hotspot data does not reach t+5 yet (outcome still pending).
        """
        pred = self.pred
        if len(self.hot):
            hmax = pd.Timestamp(self.meta.get("hotspots_max") or self.hot["date"].max())
        else:
            hmax = pred["date"].min() - pd.Timedelta(days=1)
        self.hot_max = hmax
        ids = list(self.cells.index)
        pos = {c: i for i, c in enumerate(ids)}
        d0 = pred["date"].min()
        T = int((max(pred["date"].max(), hmax) - d0).days) + 7
        H = np.zeros((T, len(ids)), bool)
        h = self.hot[(self.hot["date"] >= d0) & self.hot["cell_id"].isin(pos)]
        H[(h["date"] - d0).dt.days.to_numpy(), h["cell_id"].map(pos).to_numpy()] = True
        F = np.zeros_like(H)
        for k in range(1, HOT_HORIZON + 1):
            F[:-k] |= H[k:]
        di = (pred["date"] - d0).dt.days.to_numpy()
        y = F[di, pred["cell_id"].map(pos).to_numpy()].astype(np.float32)
        y[(pred["date"] + pd.Timedelta(days=HOT_HORIZON) > hmax).to_numpy()] = np.nan
        self.pred["y5"] = y

    # ----- helpers -----

    def resolve_date(self, value):
        """Parse YYYY-MM-DD, default to the latest date. Raises ValueError outside the data range."""
        if not value:
            return self.date_max
        d = pd.Timestamp(value).normalize()
        if d < self.date_min or d > self.date_max:
            raise ValueError(f"date outside data range {self.date_min.date()}..{self.date_max.date()}")
        return d

    def _rows_for_date(self, d):
        lo = np.searchsorted(self.pred_dates, np.datetime64(d), side="left")
        hi = np.searchsorted(self.pred_dates, np.datetime64(d), side="right")
        return self.pred.iloc[lo:hi]

    def _rows_between(self, start, end):
        lo = np.searchsorted(self.pred_dates, np.datetime64(start), side="left")
        hi = np.searchsorted(self.pred_dates, np.datetime64(end), side="right")
        return self.pred.iloc[lo:hi]

    def _window(self, cell_id, d):
        """The M3 input window ending at d, or None if the 30 days are not all there."""
        arr = self.feat_arr.get(cell_id)
        if arr is None:
            return None
        dates, X = arr
        idx = int(np.searchsorted(dates, np.datetime64(d), side="right"))
        if idx < M3_WINDOW or dates[idx - 1] != np.datetime64(d):
            return None
        w = X[idx - M3_WINDOW: idx]
        # Consecutive days only: a gap would make the window span more than 30 days.
        if (dates[idx - 1] - dates[idx - M3_WINDOW]) != np.timedelta64(M3_WINDOW - 1, "D"):
            return None
        return None if np.isnan(w).any() else w

    def _dc_at(self, cell_id, d):
        dates, X = self.feat_arr[cell_id]
        idx = int(np.searchsorted(dates, np.datetime64(d), side="left"))
        if idx < len(dates) and dates[idx] == np.datetime64(d):
            return float(X[idx, self.i_dc])
        return None

    def _forecasts(self, cell_ids, d):
        """M3 forecast (dc, gwettop) per cell for t+1..t+5. Missing windows give None."""
        ids, Xw = [], []
        for cid in cell_ids:
            X = self._window(cid, d)
            if X is not None:
                ids.append(cid)
                Xw.append(X)
        out = {cid: None for cid in cell_ids}
        if Xw:
            fc = self.p.m3_forecast(np.stack(Xw))
            for cid, f in zip(ids, fc):
                out[cid] = f
        return out

    def _sample_note(self, d):
        if d <= TRAIN_END:
            return "train"
        if d <= VAL_END:
            return "validation"
        return "test" if d.year <= 2025 else "live"

    # ----- endpoints -----

    def info(self):
        today = pd.Timestamp(dt.date.today())
        age = int((today - self.date_max).days)
        return {
            "date_min": self.date_min.date().isoformat(),
            "date_max": self.date_max.date().isoformat(),
            "last_run": self.meta.get("last_run"),
            "model_version": self.meta.get("model_version", "v1"),
            "data_age_days": age,
            "stale": age > STALE_DAYS,
            "live": bool(self.meta.get("live")),
            "hotspots_min": self.meta.get("hotspots_min"),
            "hotspots_max": self.meta.get("hotspots_max"),
            "cells": int(len(self.cells)),
            "alert_threshold": float(self.p.threshold),
            "train_end": TRAIN_END.date().isoformat(),
            "val_end": VAL_END.date().isoformat(),
            "grid_deg": 0.5,
            "dc_bins": [141, 261, 351],
            "provinces": sorted(self.cells["province"].unique().tolist()),
        }

    def risk(self, d):
        """Map layer for one day. Results are cached per date because predictions do not change."""
        key = d.date().isoformat()
        if key not in self._risk_cache:
            if len(self._risk_cache) >= 256:
                self._risk_cache.pop(next(iter(self._risk_cache)))
            self._risk_cache[key] = self._risk(d)
        return self._risk_cache[key]

    def _risk(self, d):
        rows = self._rows_for_date(d)
        fc = self._forecasts(rows["cell_id"].tolist(), d)
        cells = []
        for r in rows.itertuples(index=False):
            c = self.cell_info[r.cell_id]
            dc_now = self._dc_at(r.cell_id, d)
            dc_fc = fc.get(r.cell_id)
            cells.append({
                "cell_id": r.cell_id,
                "lat": float(c["lat"]),
                "lon": float(c["lon"]),
                "town": c["town"],
                "province": c["province"],
                "country": c["country"],
                "peat_frac": round(float(c["peat_frac"]), 1),
                "risk_class": DC_CLASSES[int(r.risk)],
                "risk_level": DISPLAY_LEVEL[DC_CLASSES[int(r.risk)]],
                "p_hotspot": round(float(r.p_hot), 4),
                "alert": bool(r.alert),
                "action_level": DC_CLASSES[action_level(r.risk, r.alert)],
                "dc": None if dc_now is None else num(dc_now),
                "dc_forecast": None if dc_fc is None else [round(float(v), 1) for v in dc_fc[:, 0]],
            })
        counts = {lvl: sum(1 for c in cells if c["risk_level"] == lvl) for lvl in ("Rendah", "Sedang", "Tinggi")}
        counts["alert"] = sum(1 for c in cells if c["alert"])
        return {"date": d.date().isoformat(), "sample": self._sample_note(d), "counts": counts, "cells": cells}

    def heatmap(self, d):
        """GeoJSON heat-map layer for one day (for websites).

        One 0.5 degree square per cell with the M2 hotspot probability in percent and a ready colour.
        Built from risk(d), so every number matches /api/v1/risk.
        """
        r = self.risk(d)
        thr = float(self.p.threshold)
        edges = heat_breaks(thr)
        half = 0.25
        feats, pcts = [], []
        for c in r["cells"]:
            p = float(c["p_hotspot"])
            band = heat_band(p, edges)
            pcts.append(p * 100)
            lat, lon = c["lat"], c["lon"]
            ring = [[lon - half, lat - half], [lon + half, lat - half], [lon + half, lat + half],
                    [lon - half, lat + half], [lon - half, lat - half]]
            feats.append({
                "type": "Feature",
                "geometry": {"type": "Polygon", "coordinates": [ring]},
                "properties": {
                    "cell_id": c["cell_id"], "town": c["town"], "province": c["province"],
                    "country": c["country"], "lat": lat, "lon": lon, "peat_frac": c["peat_frac"],
                    "probability_pct": round(p * 100, 1),
                    "intensity": round(min(p / HEAT_CAP, 1.0), 3),
                    "band": band, "color": HEAT_COLORS[band],
                    "risk_level": c["risk_level"], "risk_class": c["risk_class"],
                    "alert": c["alert"], "action_level": c["action_level"], "dc": c["dc"],
                },
            })
        legend = []
        for i, (lo, hi) in enumerate(zip(edges, edges[1:])):
            legend.append({"band": i, "min_pct": round(lo * 100, 1), "max_pct": round(hi * 100, 1),
                           "color": HEAT_COLORS[i], "label": f"{lo * 100:.0f}-{hi * 100:.0f}%",
                           "alert": lo >= thr - 1e-9})
        info = self.info()
        return {
            "type": "FeatureCollection",
            "date": r["date"],
            "sample": r["sample"],
            "meta": {
                "cells": len(feats),
                "counts": r["counts"],
                "alert_threshold_pct": round(thr * 100, 1),
                "max_probability_pct": round(max(pcts), 1) if pcts else None,
                "mean_probability_pct": round(sum(pcts) / len(pcts), 1) if pcts else None,
                "data_age_days": info["data_age_days"],
                "stale": info["stale"],
                "model_version": info["model_version"],
                "grid_deg": 0.5,
            },
            "legend": legend,
            "disclaimer": HEATMAP_NOTE,
            "features": feats,
        }

    def cell(self, cell_id, d):
        if cell_id not in self.cells.index:
            raise KeyError(cell_id)
        pc = self.pred_by_cell[cell_id]
        if d not in pc.index:
            raise ValueError(f"no prediction for {cell_id} on {d.date()}")
        r = pc.loc[d]
        c = self.cells.loc[cell_id]
        f = self.feat_by_cell[cell_id]
        row = f.loc[d]
        X = row[FEATURES].to_numpy(np.float32)[None, :]

        sv = self.p.shap_values(X)[0]
        contrib = {FEATURES[j]: (float(sv[j]), float(X[0, j])) for j in range(len(FEATURES))}
        # doy_sin and doy_cos encode one thing, the time of year: report them as one "season" driver.
        s_sin, _ = contrib.pop("doy_sin")
        s_cos, _ = contrib.pop("doy_cos")
        contrib["season"] = (s_sin + s_cos, float(d.month))
        ranked = sorted(contrib.items(), key=lambda kv: -abs(kv[1][0]))[:5]
        drivers = [{"feature": k, "effect": "raises" if s > 0 else "lowers",
                    "shap": round(s, 4), "value": round(v, 3)} for k, (s, v) in ranked]

        risk_idx = int(r["risk"])
        alert = bool(r["alert"])
        fc = self._forecasts([cell_id], d)[cell_id]
        outlook = []
        if fc is not None:
            for k in range(M3_HORIZON):
                day = d + pd.Timedelta(days=k + 1)
                dc_k = float(fc[k, 0])
                outlook.append({"day": k + 1, "date": day.date().isoformat(), "dc": round(dc_k, 1),
                                "dc_class": DC_CLASSES[int(dc_class_index(dc_k))],
                                "gwettop": round(float(fc[k, 1]), 4)})

        start = d - pd.Timedelta(days=TREND_DAYS - 1)
        tf = f.loc[start:d]
        tp = pc.loc[start:d]
        trend = {
            "dates": [x.date().isoformat() for x in tf.index],
            "prcp": [num(v) for v in tf["prcp"]],
            "rh": [num(v) for v in tf["rh"]],
            "dry_days": [num(v, 0) for v in tf["dry_days"]],
            "dc": [num(v) for v in tf["dc"]],
            "p_hotspot": [num(v, 4) for v in tp["p_hot"].reindex(tf.index)],
        }

        nxt = self.hotspots(d + pd.Timedelta(days=1), d + pd.Timedelta(days=5), cell_id=cell_id)
        verify = None
        hmax = self.meta.get("hotspots_max")
        if hmax and d + pd.Timedelta(days=5) <= pd.Timestamp(hmax):
            verify = {"hotspots_next5": nxt["count"]}

        return {
            "cell_id": cell_id,
            "date": d.date().isoformat(),
            "sample": self._sample_note(d),
            "lat": float(c["lat"]),
            "lon": float(c["lon"]),
            "town": c["town"],
            "town_km": int(c["town_km"]),
            "province": c["province"],
            "country": c["country"],
            "peat_frac": round(float(c["peat_frac"]), 1),
            "risk_class": DC_CLASSES[risk_idx],
            "risk_level": DISPLAY_LEVEL[DC_CLASSES[risk_idx]],
            "risk_probs": {k: round(float(r[f"p_{k.lower()}"]), 4) for k in DC_CLASSES},
            "p_hotspot": round(float(r["p_hot"]), 4),
            "alert": alert,
            "alert_threshold": float(self.p.threshold),
            "action_level": DC_CLASSES[action_level(risk_idx, alert)],
            "dc_now_class": DC_CLASSES[int(dc_class_index(float(row["dc"])))],
            "indicators": {k: num(row[k], 3) for k in INDICATORS},
            "drivers": drivers,
            "outlook": outlook,
            "trend": trend,
            "verify": verify,
        }

    def alerts(self, d, days=7, province=None, min_level=None):
        """Alert episodes in the window (d - days + 1 .. d). One episode per cell per run of alert days."""
        start = d - pd.Timedelta(days=days - 1)
        rows = self._rows_between(start, d)
        rows = rows[rows["alert"]].sort_values(["cell_id", "date"])
        out = []
        if len(rows):
            cid = rows["cell_id"].to_numpy()
            dates = rows["date"].to_numpy()
            risk = rows["risk"].to_numpy().astype(int)
            p = rows["p_hot"].to_numpy()
            gap = np.diff(dates).astype("timedelta64[D]").astype(int)
            # A new episode starts at a new cell or after a break longer than the cooldown.
            new = np.concatenate([[True], (cid[1:] != cid[:-1]) | (gap > ALERT_GAP_DAYS)])
            starts = np.flatnonzero(new)
            ends = np.concatenate([starts[1:], [len(rows)]])
            d64 = np.datetime64(d)
            for s, e in zip(starts, ends):
                c = self.cell_info[cid[s]]
                if province and c["province"] != province:
                    continue
                level = max(action_level(rk, True) for rk in risk[s:e])
                if min_level is not None and level < min_level:
                    continue
                k = s + int(np.argmax(p[s:e]))
                first = pd.Timestamp(dates[s])
                last = pd.Timestamp(dates[e - 1])
                n_hot = self._hot_count(cid[s], first + pd.Timedelta(days=1), last + pd.Timedelta(days=HOT_HORIZON))
                if n_hot:
                    outcome = "verified"
                elif last + pd.Timedelta(days=HOT_HORIZON) > self.hot_max:
                    outcome = "pending"
                else:
                    outcome = "unverified"
                out.append({
                    "cell_id": cid[s],
                    "town": c["town"],
                    "province": c["province"],
                    "country": c["country"],
                    "lat": float(c["lat"]),
                    "lon": float(c["lon"]),
                    "peat_frac": round(float(c["peat_frac"]), 1),
                    "first_date": pd.Timestamp(dates[s]).date().isoformat(),
                    "last_date": pd.Timestamp(dates[e - 1]).date().isoformat(),
                    "days": int(e - s),
                    "status": "active" if dates[e - 1] == d64 else "ended",
                    "level": DC_CLASSES[level],
                    "risk_class": DC_CLASSES[int(risk[e - 1])],
                    "p_peak": round(float(p[k]), 4),
                    "p_last": round(float(p[e - 1]), 4),
                    "outcome": outcome,
                    "outcome_hotspots": n_hot,
                })
        order = {k: i for i, k in enumerate(DC_CLASSES)}
        out.sort(key=lambda a: (a["status"] != "active", -order[a["level"]], -a["p_peak"]))
        return {"date": d.date().isoformat(), "window_days": days, "cooldown_days": ALERT_GAP_DAYS,
                "count": len(out), "alerts": out}

    def active_episodes(self, d, lookback=60):
        """Alert episodes still active on d, with their true first day.

        svc.alerts only sees its window, so a long episode looks as if it started at the window
        edge; the start is traced back over alert days with breaks of at most ALERT_GAP_DAYS.
        """
        out = [a for a in self.alerts(d, days=lookback)["alerts"] if a["status"] == "active"]
        for a in out:
            s = self.pred_by_cell[a["cell_id"]]["alert"]
            first = pd.Timestamp(a["first_date"])
            start = first
            for t in s.index[s.to_numpy(bool) & (s.index < first)][::-1]:
                if (start - t).days > ALERT_GAP_DAYS:
                    break
                start = t
            a["first_date"] = start.date().isoformat()
            a["days"] = int(s[(s.index >= start) & (s.index <= d)].sum())    # alert days, as in svc.alerts
        return out

    def _hot_count(self, cell_id, start, end):
        """Number of hotspots in a cell between start and end (inclusive)."""
        hd = self.hot_by_cell.get(cell_id)
        if hd is None:
            return 0
        return int(np.searchsorted(hd, np.datetime64(end), side="right") - np.searchsorted(hd, np.datetime64(start), side="left"))

    def verification(self, end, days=30, province=None):
        """Live accuracy (feature 4): alerts against the hotspots that followed them.

        Every cell-day in the window whose outcome is known counts: an alert followed by a hotspot in
        t+1..t+5 is a hit, an alert without one a false alarm, a hotspot without an alert a miss.
        The same definition as the test metrics in artifacts/v1/metrics.json (test_alert).
        """
        start = max(end - pd.Timedelta(days=days - 1), self.date_min)
        rows = self._rows_between(start, end)
        if province:
            rows = rows[rows["cell_id"].map(lambda c: self.cell_info[c]["province"]) == province]
        known = rows[rows["y5"].notna()]
        a = known["alert"].to_numpy(bool)
        y = known["y5"].to_numpy() == 1

        def scores(a, y):
            tp, fp, fn = int((a & y).sum()), int((a & ~y).sum()), int((~a & y).sum())
            tn = int(len(a) - tp - fp - fn)
            rec = tp / (tp + fn) if tp + fn else None
            prec = tp / (tp + fp) if tp + fp else None
            base = float(y.mean()) if len(y) else None
            f1 = 2 * rec * prec / (rec + prec) if rec and prec else None
            r = lambda v: None if v is None else round(v, 4)
            return {"n": int(len(a)), "tp": tp, "fp": fp, "fn": fn, "tn": tn, "recall": r(rec), "precision": r(prec),
                    "f1": r(f1), "alert_rate": r(float(a.mean())) if len(a) else None, "base_rate": r(base),
                    "lift": r(prec / base) if prec is not None and base else None}

        dates = pd.date_range(start, end, freq="D")
        g = known.assign(hit=a & y, fa=a & ~y, miss=~a & y, pos=y).groupby("date")
        per = g[["hit", "fa", "miss", "pos"]].sum().reindex(dates)
        alerts_all = rows.groupby("date")["alert"].sum().reindex(dates, fill_value=0)
        daily = {
            "dates": [x.date().isoformat() for x in dates],
            "alerts": alerts_all.astype(int).tolist(),
            "tp": [None if np.isnan(v) else int(v) for v in per["hit"]],
            "fp": [None if np.isnan(v) else int(v) for v in per["fa"]],
            "fn": [None if np.isnan(v) else int(v) for v in per["miss"]],
            "hot_cells": [None if np.isnan(v) else int(v) for v in per["pos"]],
        }

        prov = []
        if len(known):
            pr = known["cell_id"].map(lambda c: self.cell_info[c]["province"]).to_numpy()
            for name in sorted(set(pr)):
                m = pr == name
                prov.append(dict(scores(a[m], y[m]), province=name))
            prov.sort(key=lambda r: -(r["tp"] + r["fn"]))

        bins = [0.0, 0.05, 0.15, float(self.p.threshold), 0.6, 1.0001]
        rel = []
        pk = known["p_hot"].to_numpy()
        for lo, hi in zip(bins[:-1], bins[1:]):
            m = (pk >= lo) & (pk < hi)
            rel.append({"lo": round(lo, 4), "hi": round(min(hi, 1.0), 4), "n": int(m.sum()),
                        "p_mean": round(float(pk[m].mean()), 4) if m.any() else None,
                        "obs_rate": round(float(y[m].mean()), 4) if m.any() else None})

        ref = self.p.metrics["M2"]["test_alert"]
        last_known = known["date"].max() if len(known) else None
        return {
            "start": start.date().isoformat(),
            "end": end.date().isoformat(),
            "province": province,
            "evaluated_until": None if last_known is None else pd.Timestamp(last_known).date().isoformat(),
            "hotspots_until": self.hot_max.date().isoformat(),
            "pending_days": int(len(set(rows["date"])) - len(set(known["date"]))),
            "horizon_days": HOT_HORIZON,
            "totals": scores(a, y),
            "daily": daily,
            "provinces": prov,
            "reliability": rel,
            "reference_test": {k: round(float(ref[k]), 4) for k in ("recall", "precision", "alert_rate")},
            "alert_threshold": float(self.p.threshold),
        }

    def regions(self, d, top=10):
        """Province summary and a ranking of nearest-town areas (PRD F-24)."""
        rows = self._rows_for_date(d).merge(self.cells, left_on="cell_id", right_index=True)
        rows["tinggi"] = rows["risk"] >= 2
        prov = rows.groupby(["province", "country"]).agg(
            cells=("cell_id", "size"), alerts=("alert", "sum"), tinggi=("tinggi", "sum"),
            p_mean=("p_hot", "mean"), p_max=("p_hot", "max")).reset_index()
        prov = prov.sort_values(["alerts", "p_mean"], ascending=False)
        town = rows.groupby(["town", "province", "country"]).agg(
            cells=("cell_id", "size"), alerts=("alert", "sum"), tinggi=("tinggi", "sum"),
            p_max=("p_hot", "max"), p_mean=("p_hot", "mean")).reset_index()
        town = town.sort_values(["p_max", "alerts"], ascending=False).head(top)

        def records(df):
            recs = json.loads(df.to_json(orient="records"))
            for rec in recs:
                for k in ("p_mean", "p_max"):
                    rec[k] = round(rec[k], 4)
            return recs

        return {"date": d.date().isoformat(), "provinces": records(prov), "top_areas": records(town)}

    def hotspots(self, start, end, cell_id=None):
        lo = np.searchsorted(self.hot_dates, np.datetime64(start), side="left")
        hi = np.searchsorted(self.hot_dates, np.datetime64(end), side="right")
        h = self.hot.iloc[lo:hi]
        if cell_id:
            h = h[h["cell_id"] == cell_id]
        total = int(len(h))
        h = h.head(HOTSPOT_LIMIT)
        return {
            "start": pd.Timestamp(start).date().isoformat(),
            "end": pd.Timestamp(end).date().isoformat(),
            "count": total,
            "truncated": total > HOTSPOT_LIMIT,
            "available_until": self.meta.get("hotspots_max"),
            "points": [[round(float(a), 4), round(float(b), 4), pd.Timestamp(t).date().isoformat()]
                       for a, b, t in zip(h["lat"], h["lon"], h["date"])],
        }

    def timeline(self, start, end):
        """Daily map frames for the time-lapse player (feature 2), in a compact layout.

        Cells come in one fixed order; per day there is one value per cell (-1 = no data).
        p is the hotspot probability in percent, risk the M1 class index, dc the observed DC.
        Hotspots are the actual MODIS points per day, thinned to HOT_PER_DAY for drawing; the
        daily totals are exact.
        """
        key = (start.date().isoformat(), end.date().isoformat())
        cache = self._timeline_cache
        if key in cache:
            return cache[key]
        ids = list(self.cells.index)
        pos = {c: i for i, c in enumerate(ids)}
        dates = pd.date_range(start, end, freq="D")
        T, n = len(dates), len(ids)
        p = np.full((T, n), -1, np.int16)
        risk = np.full((T, n), -1, np.int8)
        alert = np.zeros((T, n), np.int8)
        dc = np.full((T, n), -1, np.int32)

        rows = self._rows_between(start, end)
        di = ((rows["date"] - start).dt.days).to_numpy()
        ci = rows["cell_id"].map(pos).to_numpy()
        p[di, ci] = np.round(rows["p_hot"].to_numpy() * 100).astype(np.int16)
        risk[di, ci] = rows["risk"].to_numpy()
        alert[di, ci] = rows["alert"].to_numpy().astype(np.int8)
        s64, e64 = np.datetime64(start), np.datetime64(end)
        for cid, (fd, X) in self.feat_arr.items():
            lo = np.searchsorted(fd, s64, side="left")
            hi = np.searchsorted(fd, e64, side="right")
            if hi <= lo or cid not in pos:
                continue
            v = X[lo:hi, self.i_dc]
            k = ((fd[lo:hi] - s64) // np.timedelta64(1, "D")).astype(int)
            ok = ~np.isnan(v)
            dc[k[ok], pos[cid]] = np.round(v[ok]).astype(np.int32)

        lo = np.searchsorted(self.hot_dates, s64, side="left")
        hi = np.searchsorted(self.hot_dates, e64, side="right")
        h = self.hot.iloc[lo:hi]
        hd = ((h["date"].to_numpy() - s64) // np.timedelta64(1, "D")).astype(int)
        hot_total = np.bincount(hd, minlength=T).astype(int)
        lat, lon = h["lat"].to_numpy(), h["lon"].to_numpy()
        hot = []
        for k in range(T):
            idx = np.flatnonzero(hd == k)
            if len(idx) > HOT_PER_DAY:
                idx = idx[np.linspace(0, len(idx) - 1, HOT_PER_DAY).astype(int)]
            hot.append([[round(float(lat[j]), 3), round(float(lon[j]), 3)] for j in idx])

        hmax = self.meta.get("hotspots_max")
        out = {
            "start": start.date().isoformat(),
            "end": end.date().isoformat(),
            "cells": ids,
            "dates": [x.date().isoformat() for x in dates],
            "p": p.tolist(),
            "risk": risk.tolist(),
            "alert": alert.tolist(),
            "dc": dc.tolist(),
            "counts": {
                "alerts": alert.sum(axis=1).astype(int).tolist(),
                "tinggi": (risk >= 2).sum(axis=1).astype(int).tolist(),
                "hotspots": hot_total.tolist(),
            },
            "hot": hot,
            "hotspots_until": hmax,
        }
        if len(cache) >= 16:
            cache.pop(next(iter(cache)))
        cache[key] = out
        return out

    def export(self, d, fmt):
        data = self.risk(d)["cells"]
        df = pd.DataFrame(data)
        df["dc_forecast"] = df["dc_forecast"].apply(lambda v: None if v is None else ";".join(map(str, v)))
        df.insert(0, "date", d.date().isoformat())
        if fmt == "csv":
            buf = io.StringIO()
            df.to_csv(buf, index=False)
            return buf.getvalue(), "text/csv"
        half = 0.25
        features = []
        for rec in json.loads(df.to_json(orient="records")):
            lat, lon = rec["lat"], rec["lon"]
            ring = [[lon - half, lat - half], [lon + half, lat - half], [lon + half, lat + half],
                    [lon - half, lat + half], [lon - half, lat - half]]
            features.append({"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]},
                             "properties": rec})
        return json.dumps({"type": "FeatureCollection", "features": features}), "application/geo+json"
