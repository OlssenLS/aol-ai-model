"""Analog-year finder (feature 7): past years whose regional conditions looked most like today.

For a date d the regional state (all of Kalimantan or one province) is summarised by a signature:
the drought code trajectory over the last 28 days, the share of cells in high DC classes, 30-day
rain, soil wetness, ONI and the hotspots of the last 30 days. Every other year is searched within
+-21 days of the same calendar day for its best matching day (smallest standardised distance).
What followed in those analog days (hotspots, alerts, DC) is the outlook.

Regional series are cell means weighted by peat cover (peat drives fire risk), with a floor so
that mineral-soil cells still count.
"""
import math
from collections import OrderedDict

import numpy as np
import pandas as pd

SEARCH_DAYS = 21          # calendar window searched in each candidate year
TRAJ_LAGS = (28, 21, 14, 7, 0)
HORIZONS = (30, 60, 90)
PRE_DAYS = 30             # days before day 0 shown in the charts
DC_HIGH = 261             # DC class High and above
# Signature terms and weights (z-scored over all days of the scope).
TERMS = [("dc", TRAJ_LAGS, 1.0), ("dc_high", (0,), 1.0), ("rain_30d", (0,), 0.7), ("gwettop", (0,), 0.5),
         ("oni", (0,), 0.7), ("hot_30d", (0,), 0.8)]
SCALE = 1.0               # similarity = exp(-distance / SCALE)


class AnalogEngine:
    def __init__(self, svc, cache_size=32):
        self.svc = svc
        self._series = {}
        self._cache = OrderedDict()
        self.cache_size = cache_size

    # ----- regional daily series -----
    def series(self, province=None):
        key = province or ""
        if key in self._series:
            return self._series[key]
        svc = self.svc
        cells = svc.cells if not province else svc.cells[svc.cells["province"] == province]
        if not len(cells):
            raise ValueError(f"unknown province: {province}")
        ids = set(cells.index)
        w = (0.2 + cells["peat_frac"].clip(0, 100) / 100.0)
        frames = []
        for cid in ids:
            g = svc.feat_by_cell.get(cid)
            if g is None:
                continue
            frames.append(g[["dc", "rain_30d", "gwettop", "oni"]].assign(w=float(w[cid]), cell_id=cid))
        f = pd.concat(frames).reset_index()
        f["dc_high"] = (f["dc"] >= DC_HIGH).astype(float)
        cols = ["dc", "dc_high", "rain_30d", "gwettop"]
        wsum = f.groupby("date")["w"].sum()
        agg = pd.DataFrame({c: (f[c] * f["w"]).groupby(f["date"]).sum() / wsum for c in cols})
        agg["oni"] = f.groupby("date")["oni"].mean()

        pred = svc.pred[svc.pred["cell_id"].isin(ids)]
        agg["alerts"] = pred.groupby("date")["alert"].sum().reindex(agg.index, fill_value=0)
        agg["p_mean"] = pred.groupby("date")["p_hot"].mean().reindex(agg.index)

        idx = pd.date_range(agg.index.min(), max(agg.index.max(), svc.hot_max), freq="D")
        agg = agg.reindex(idx)
        hot = svc.hot[svc.hot["cell_id"].isin(ids)]
        daily_hot = hot.groupby("date").size().reindex(idx, fill_value=0).astype(float)
        daily_hot[idx > svc.hot_max] = np.nan
        agg["hot"] = daily_hot
        agg["hot_30d"] = np.log1p(daily_hot.rolling(30, min_periods=30).sum())
        agg["n_cells"] = len(ids)
        self._series[key] = agg
        return agg

    def _signature(self, s, d, stats):
        vals = []
        for col, lags, wt in TERMS:
            mu, sd = stats[col]
            for lag in lags:
                t = d - pd.Timedelta(days=lag)
                v = s[col].get(t, np.nan)
                vals.append((v - mu) / sd * math.sqrt(wt / len(lags)) if sd > 0 else np.nan)
        return np.array(vals, float)

    # ----- search -----
    def find(self, d, province=None, top=3, horizon=60):
        if horizon not in HORIZONS:
            raise ValueError(f"horizon must be one of {HORIZONS}")
        if not 1 <= top <= 10:
            raise ValueError("top must be 1..10")
        key = (d.date().isoformat(), province or "", top, horizon)
        if key in self._cache:
            self._cache.move_to_end(key)
            return self._cache[key]
        out = self._find(d, province, top, horizon)
        self._cache[key] = out
        if len(self._cache) > self.cache_size:
            self._cache.popitem(last=False)
        return out

    def _find(self, d, province, top, horizon):
        svc = self.svc
        s = self.series(province)
        stats = {c: (float(s[c].mean()), float(s[c].std())) for c, _, _ in TERMS}
        q = self._signature(s, d, stats)
        if np.isnan(q).all():
            raise ValueError("no data for this date")
        first, last = s.index.min(), s.index.max()
        cands = []
        for year in range(first.year, last.year + 1):
            if year == d.year:
                continue
            try:
                centre = d.replace(year=year)
            except ValueError:            # 29 Feb
                centre = d.replace(year=year, day=28)
            best = None
            for k in range(-SEARCH_DAYS, SEARCH_DAYS + 1):
                t = centre + pd.Timedelta(days=k)
                if t - pd.Timedelta(days=max(TRAJ_LAGS) + 29) < first or t > svc.date_max:
                    continue
                v = self._signature(s, t, stats)
                ok = ~np.isnan(q) & ~np.isnan(v)
                if ok.sum() < len(q) - 1:
                    continue
                dist = float(np.sqrt(np.mean((q[ok] - v[ok]) ** 2)))
                if best is None or dist < best[0]:
                    best = (dist, t, k)
            if best is not None:
                cands.append({"year": year, "date": best[1], "distance": best[0], "offset": best[2]})
        if not cands:
            raise ValueError("no analog candidates")
        cands.sort(key=lambda c: c["distance"])

        def window(t, col, lo, hi):
            idx = pd.date_range(t + pd.Timedelta(days=lo), t + pd.Timedelta(days=hi), freq="D")
            v = s[col].reindex(idx)
            return [None if pd.isna(x) else round(float(x), 2 if col != "hot" else 0) for x in v]

        def follow(t):
            res = {}
            for hz in HORIZONS:
                end = t + pd.Timedelta(days=hz)
                seg = s["hot"].loc[t + pd.Timedelta(days=1): end]
                complete = end <= svc.hot_max
                res[f"hot_{hz}"] = int(seg.sum()) if complete else None
            seg = s.loc[t + pd.Timedelta(days=1): t + pd.Timedelta(days=30)]
            res["alerts_peak_30"] = None if seg["alerts"].isna().all() else int(seg["alerts"].max())
            res["dc_peak_30"] = None if seg["dc"].isna().all() else round(float(seg["dc"].max()), 1)
            return res

        def state(t):
            r = s.loc[t]
            return {"dc": round(float(r["dc"]), 1), "dc_high": round(float(r["dc_high"]), 4),
                    "rain_30d": round(float(r["rain_30d"]), 1), "gwettop": round(float(r["gwettop"]), 3),
                    "oni": round(float(r["oni"]), 2),
                    "hot_30d": None if pd.isna(r["hot_30d"]) else int(round(math.expm1(r["hot_30d"]))),
                    "alerts": None if pd.isna(r["alerts"]) else int(r["alerts"])}

        years = []
        for c in cands:
            t = c["date"]
            years.append({"year": c["year"], "date": t.date().isoformat(), "offset_days": c["offset"],
                          "similarity": round(math.exp(-c["distance"] / SCALE), 4), "distance": round(c["distance"], 4),
                          "state": state(t), "after": follow(t)})
        top_years = years[:top]

        # Outlook from the top analogs, against all candidate years as the climatology.
        key = f"hot_{horizon}"
        vals = [y["after"][key] for y in top_years if y["after"][key] is not None]
        clim = [y["after"][key] for y in years if y["after"][key] is not None]
        outlook = None
        if vals and len(clim) >= 3:
            med = float(np.median(vals))
            rank = float(np.mean([x <= med for x in clim]))
            cat = "much_above" if rank >= 0.8 else "above" if rank >= 0.6 else "below" if rank <= 0.3 else "normal"
            outlook = {"horizon": horizon, "median": int(round(med)), "min": int(min(vals)), "max": int(max(vals)),
                       "clim_median": int(round(float(np.median(clim)))), "percentile": round(rank, 2), "category": cat}

        lo, hi = -PRE_DAYS, horizon
        charts = {
            "days": list(range(lo, hi + 1)),
            "current": {"dc": window(d, "dc", lo, hi), "hot": window(d, "hot", lo, hi)},
            "analogs": [{"year": y["year"], "dc": window(pd.Timestamp(y["date"]), "dc", lo, hi),
                         "hot": window(pd.Timestamp(y["date"]), "hot", lo, hi)} for y in top_years],
        }
        actual = follow(d)
        return {
            "date": d.date().isoformat(),
            "province": province,
            "n_cells": int(s["n_cells"].iloc[0]),
            "horizon": horizon,
            "state": state(d),
            "actual_after": actual,
            "analogs": top_years,
            "years": years,
            "outlook": outlook,
            "charts": charts,
            "hotspots_until": svc.hot_max.date().isoformat(),
            "method": {"search_days": SEARCH_DAYS, "lags": list(TRAJ_LAGS), "terms": [t[0] for t in TERMS]},
        }
