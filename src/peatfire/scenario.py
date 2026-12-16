"""What-if weather scenarios: run the served models on modified weather for the next 1 to 14 days.

How it works, per request:
1. Baseline weather for days d+1..d+H. If observed weather exists for every cell ("observed"), that is
   used, so a scenario with no changes reproduces the stored predictions exactly. At the end of the
   data there is no future weather, so the last H observed days are repeated ("recent").
2. The scenario changes the baseline: rain is scaled, temperature and humidity are shifted, wind is
   scaled, and optionally ONI is set to a fixed value.
3. Topsoil wetness (gwettop) has no formula, so it is adjusted with a simple linear model fitted on the
   historical data (daily change from rain, previous wetness, temperature and humidity, R2 about 0.5).
   Only the difference between scenario and baseline is added to the baseline wetness.
4. Features are rebuilt exactly like the training pipeline. Fire-weather codes (DC, DMC, FFMC, ...)
   continue from their stored values on day d (xclim with ffmc0/dmc0/dc0), and the dry-day count
   continues from its stored value, so no long spin-up is needed.
5. M1 and M2 run on every scenario day. The answer has per-day totals and per-cell results.
"""
import numpy as np
import pandas as pd
import xarray as xr
from xclim.compute.fire import cffwis_indices

from .features import DC_CLASSES, DRY_MM
from .fwi import INDEX_NAMES
from .infer import DISPLAY_LEVEL
from .models import FEATURES

RAW = ["tmean", "tmax", "tmin", "rh", "prcp", "wind", "gwettop"]
HIST_DAYS = 40          # rolling features look back at most 30 days
MAX_DAYS = 14
LIMITS = {"days": (1, MAX_DAYS), "rain": (0.0, 3.0), "temp": (-3.0, 5.0), "rh": (-30.0, 20.0),
          "wind": (0.5, 3.0), "oni": (-3.0, 3.0)}


def check_params(days, rain, temp, rh, wind, oni):
    """Raise ValueError when a parameter is outside its allowed range."""
    vals = {"days": days, "rain": rain, "temp": temp, "rh": rh, "wind": wind}
    if oni is not None:
        vals["oni"] = oni
    for k, v in vals.items():
        lo, hi = LIMITS[k]
        if v is None or not np.isfinite(v) or v < lo or v > hi:
            raise ValueError(f"{k} must be between {lo:g} and {hi:g}")


def fit_soil_model(feat_by_cell):
    """Linear model of the daily gwettop change. Returns the coefficient vector."""
    xs, ys = [], []
    for g in feat_by_cell.values():
        w = g["gwettop"].to_numpy(np.float64)
        p = g["prcp"].to_numpy(np.float64)
        X = _soil_design(p[1:], p[:-1], w[:-1], g["tmean"].to_numpy(np.float64)[1:], g["rh"].to_numpy(np.float64)[1:])
        y = w[1:] - w[:-1]
        ok = np.isfinite(X).all(axis=1) & np.isfinite(y)
        xs.append(X[ok])
        ys.append(y[ok])
    coef, *_ = np.linalg.lstsq(np.concatenate(xs), np.concatenate(ys), rcond=None)
    return coef


def _soil_design(prcp, prcp_prev, wet_prev, tmean, rh):
    return np.column_stack([np.ones_like(prcp), np.log1p(np.clip(prcp, 0, 200)), wet_prev, tmean, rh,
                            np.log1p(np.clip(prcp_prev, 0, 200))])


def _soil_path(coef, wet0, prcp_prev0, prcp, tmean, rh):
    """Run the wetness model forward. prcp, tmean, rh: (n, H). Returns (n, H)."""
    n, H = prcp.shape
    out = np.empty((n, H))
    w, pp = wet0.astype(np.float64), prcp_prev0.astype(np.float64)
    for k in range(H):
        X = _soil_design(prcp[:, k], pp, w, tmean[:, k], rh[:, k])
        w = np.clip(w + X @ coef, 0.0, 1.0)
        out[:, k] = w
        pp = prcp[:, k]
    return out


def _apply(base, rain, temp, rh, wind):
    """Scenario weather from baseline weather. base: dict of (n, H) arrays."""
    s = {k: v.copy() for k, v in base.items()}
    s["prcp"] = base["prcp"] * rain
    for k in ("tmean", "tmax", "tmin"):
        s[k] = base[k] + temp
    s["rh"] = np.clip(base["rh"] + rh, 5.0, 100.0)
    s["wind"] = base["wind"] * wind
    return s


class ScenarioEngine:
    def __init__(self, svc):
        self.svc = svc
        self._soil = None
        self._cache = {}

    def soil_coef(self):
        if self._soil is None:
            self._soil = fit_soil_model(self.svc.feat_by_cell)
        return self._soil

    def run(self, d, days=7, rain=1.0, temp=0.0, rh=0.0, wind=1.0, oni=None):
        check_params(days, rain, temp, rh, wind, oni)
        days = int(days)
        key = (d, days, round(rain, 3), round(temp, 2), round(rh, 1), round(wind, 3),
               None if oni is None else round(oni, 2))
        if key not in self._cache:
            if len(self._cache) >= 64:
                self._cache.pop(next(iter(self._cache)))
            self._cache[key] = self._run(d, days, rain, temp, rh, wind, oni)
        return self._cache[key]

    # ----- internals -----

    def _inputs(self, d, H):
        """History window, state on day d and baseline weather for every cell with a full window on day d."""
        svc = self.svc
        fi = {k: FEATURES.index(k) for k in FEATURES}
        raw_idx = [fi[k] for k in RAW]
        d64 = np.datetime64(d)
        ids, hist, state, fut = [], [], [], []
        observed = True
        for cid in svc.cells.index:
            arr = svc.feat_arr.get(cid)
            if arr is None:
                continue
            dates, X = arr
            i = int(np.searchsorted(dates, d64))
            if i >= len(dates) or dates[i] != d64 or i < HIST_DAYS - 1:
                continue
            # Consecutive days only, and complete raw weather.
            if dates[i] - dates[i - HIST_DAYS + 1] != np.timedelta64(HIST_DAYS - 1, "D"):
                continue
            h = X[i - HIST_DAYS + 1: i + 1]
            if np.isnan(h[:, raw_idx]).any():
                continue
            ids.append(cid)
            hist.append(h)
            state.append(X[i])
            nxt = X[i + 1: i + 1 + H]
            ok = len(nxt) == H and dates[i + len(nxt)] - dates[i] == np.timedelta64(len(nxt), "D") \
                if len(nxt) else False
            if not ok or np.isnan(nxt[:, raw_idx]).any():
                observed = False
            fut.append(nxt)
        if not ids:
            raise ValueError(f"no cell has enough history on {d.date()}")
        hist = np.stack(hist).astype(np.float64)            # (n, HIST_DAYS, n_features)
        state = np.stack(state).astype(np.float64)          # (n, n_features)
        if observed:
            src = np.stack(fut).astype(np.float64)          # (n, H, n_features)
        else:
            src = hist[:, -H:, :]
        base = {k: src[:, :, fi[k]].copy() for k in RAW}
        oni = src[:, :, fi["oni"]].copy() if observed else np.repeat(state[:, fi["oni"]][:, None], H, axis=1)
        lat = np.array([float(svc.cell_info[c]["lat"]) for c in ids])
        return ids, hist, state, lat, base, oni, "observed" if observed else "recent"

    def _features(self, d, H, hist, state, lat, weather, oni):
        """Feature matrix (n * H, n_features) for the scenario days, rows ordered cell by cell.

        Same formulas as features.add_rolling_features, written on arrays (n cells x days) for speed;
        tests/test_pipeline.py checks that both give the same numbers.
        """
        fi = {k: FEATURES.index(k) for k in FEATURES}
        n = len(state)
        full = {k: np.concatenate([hist[:, :, fi[k]], weather[k]], axis=1) for k in RAW}
        T = HIST_DAYS + H
        cols = np.arange(HIST_DAYS, T)                      # positions of the scenario days
        out = np.zeros((n, H, len(FEATURES)))
        for k in RAW:
            out[:, :, fi[k]] = weather[k]

        def roll_sum(a, w):
            c = np.concatenate([np.zeros((n, 1)), np.cumsum(a, axis=1)], axis=1)
            return c[:, cols + 1] - c[:, cols + 1 - w]

        for w in (7, 14, 30):
            out[:, :, fi[f"rain_{w}d"]] = roll_sum(full["prcp"], w)
        for w in (3, 7):
            out[:, :, fi[f"rh_delta_{w}d"]] = full["rh"][:, cols] - full["rh"][:, cols - w]
        out[:, :, fi["rh_mean_7d"]] = roll_sum(full["rh"], 7) / 7
        out[:, :, fi["tmean_7d"]] = roll_sum(full["tmean"], 7) / 7
        out[:, :, fi["wind_7d"]] = roll_sum(full["wind"], 7) / 7
        out[:, :, fi["gwettop_7d"]] = roll_sum(full["gwettop"], 7) / 7
        out[:, :, fi["gwettop_trend_7d"]] = full["gwettop"][:, cols] - full["gwettop"][:, cols - 7]

        dates = pd.date_range(d + pd.Timedelta(days=1), periods=H, freq="D")
        doy = dates.day_of_year.to_numpy()
        out[:, :, fi["doy_sin"]] = np.sin(2 * np.pi * doy / 365.25)[None, :]
        out[:, :, fi["doy_cos"]] = np.cos(2 * np.pi * doy / 365.25)[None, :]

        # Dry-day count continues from the stored value on day d.
        run = state[:, fi["dry_days"]].copy()
        for k in range(H):
            run = np.where(weather["prcp"][:, k] < DRY_MM, run + 1, 0.0)
            out[:, k, fi["dry_days"]] = run

        # Fire-weather codes continue from the stored codes on day d.
        cell = np.arange(n)

        def cube(k, units):
            return xr.DataArray(weather[k].T, dims=("time", "cell"), coords={"time": dates, "cell": cell},
                                attrs={"units": units})

        def init(k):
            return xr.DataArray(state[:, fi[k]], dims="cell", coords={"cell": cell}, attrs={"units": ""})

        lat_da = xr.DataArray(lat, dims="cell", coords={"cell": cell}, attrs={"units": "degrees_north"})
        codes = cffwis_indices(tas=cube("tmean", "degC"), pr=cube("prcp", "mm/d"), sfcWind=cube("wind", "m/s"),
                               hurs=cube("rh", "%"), lat=lat_da, ffmc0=init("ffmc"), dmc0=init("dmc"), dc0=init("dc"))
        for name, arr in zip(INDEX_NAMES, codes):
            out[:, :, fi[name]] = arr.transpose("cell", "time").values

        out[:, :, fi["oni"]] = oni
        out[:, :, fi["peat_frac"]] = state[:, fi["peat_frac"]][:, None]
        return out.reshape(n * H, len(FEATURES)).astype(np.float32)

    def _predict(self, X, peat, n, H):
        p = self.svc.p
        p1 = p.m1_proba(X)
        p2 = np.asarray(p.m2_proba(X), np.float64)
        alert = p.alert_mask(p2, peat)
        return p1.argmax(axis=1).reshape(n, H), p2.reshape(n, H), alert.reshape(n, H)

    def _run(self, d, H, rain, temp, rh, wind, oni):
        ids, hist, state, lat, base, oni_base, source = self._inputs(d, H)
        fi = {k: FEATURES.index(k) for k in FEATURES}
        n = len(ids)
        scen = _apply(base, rain, temp, rh, wind)

        # Topsoil wetness: add the modelled difference between scenario and baseline weather.
        coef = self.soil_coef()
        w0 = state[:, fi["gwettop"]]
        p0 = state[:, fi["prcp"]]
        path_b = _soil_path(coef, w0, p0, base["prcp"], base["tmean"], base["rh"])
        path_s = _soil_path(coef, w0, p0, scen["prcp"], scen["tmean"], scen["rh"])
        scen["gwettop"] = np.clip(base["gwettop"] + (path_s - path_b), 0.0, 1.0)
        oni_scen = oni_base if oni is None else np.full_like(oni_base, float(oni))

        Xb = self._features(d, H, hist, state, lat, base, oni_base)
        Xs = self._features(d, H, hist, state, lat, scen, oni_scen)
        peat = np.repeat(state[:, fi["peat_frac"]], H)
        rb, pb, ab = self._predict(Xb, peat, n, H)
        rs, ps, as_ = self._predict(Xs, peat, n, H)
        i_dc = FEATURES.index("dc")
        dcb = Xb[:, i_dc].reshape(n, H).astype(np.float64)
        dcs = Xs[:, i_dc].reshape(n, H).astype(np.float64)

        dates = [(d + pd.Timedelta(days=k + 1)).date().isoformat() for k in range(H)]

        def daily(r, p, a, dc):
            return {"alerts": a.sum(axis=0).astype(int).tolist(),
                    "tinggi": (r >= 2).sum(axis=0).astype(int).tolist(),
                    "p_mean": np.round(p.mean(axis=0), 4).tolist(),
                    "dc_mean": np.round(dc.mean(axis=0), 1).tolist()}

        def counts(r, a):
            lv = [DISPLAY_LEVEL[DC_CLASSES[int(x)]] for x in r]
            out = {k: lv.count(k) for k in ("Rendah", "Sedang", "Tinggi")}
            out["alert"] = int(a.sum())
            return out

        def end_of(r, p, a, dc, i):
            cls = DC_CLASSES[int(r[i, -1])]
            return {"risk_class": cls, "risk_level": DISPLAY_LEVEL[cls], "p_hotspot": round(float(p[i, -1]), 4),
                    "alert": bool(a[i, -1]), "dc": round(float(dc[i, -1]), 1)}

        cells = []
        for i, cid in enumerate(ids):
            c = self.svc.cell_info[cid]
            cells.append({
                "cell_id": cid, "lat": float(c["lat"]), "lon": float(c["lon"]), "town": c["town"],
                "province": c["province"], "country": c["country"], "peat_frac": round(float(c["peat_frac"]), 1),
                "base": end_of(rb, pb, ab, dcb, i),
                "scen": end_of(rs, ps, as_, dcs, i),
                "dp": round(float(ps[i, -1] - pb[i, -1]), 4),
                "series": {"p_base": np.round(pb[i], 4).tolist(), "p_scen": np.round(ps[i], 4).tolist(),
                           "dc_base": np.round(dcb[i], 1).tolist(), "dc_scen": np.round(dcs[i], 1).tolist()},
            })

        new_alerts = int((as_[:, -1] & ~ab[:, -1]).sum())
        gone_alerts = int((ab[:, -1] & ~as_[:, -1]).sum())
        return {
            "date": d.date().isoformat(),
            "end_date": dates[-1],
            "days": H,
            "baseline": source,
            "params": {"rain": rain, "temp": temp, "rh": rh, "wind": wind, "oni": oni},
            "oni_base": round(float(oni_base[:, -1].mean()), 2),
            "alert_threshold": float(self.svc.p.threshold),
            "dates": dates,
            "series": {"base": daily(rb, pb, ab, dcb), "scen": daily(rs, ps, as_, dcs)},
            "counts": {"base": counts(rb[:, -1], ab[:, -1]), "scen": counts(rs[:, -1], as_[:, -1])},
            "new_alerts": new_alerts,
            "gone_alerts": gone_alerts,
            "cells": cells,
        }
