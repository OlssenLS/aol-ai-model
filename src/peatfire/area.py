"""Own area of interest (feature 5): risk, alerts and hotspots inside a user polygon.

The polygon comes as GeoJSON (Polygon, MultiPolygon, Feature or FeatureCollection) in lon/lat.
Each grid cell gets the exact area it shares with the polygon (Sutherland-Hodgman clipping of
every ring against the cell square, holes subtracted). Area values use a local equal-area
approximation (km per degree scaled by cos(lat)), accurate to well under 1% at Kalimantan
latitudes. Hotspots count only when the point lies inside the polygon itself, not just in a
touched cell.
"""
import hashlib
import json
import math
from collections import OrderedDict

import numpy as np
import pandas as pd

from .features import DC_CLASSES, HOT_HORIZON

HALF = 0.25              # half the grid cell size in degrees
KM_LAT = 110.574         # km per degree latitude
KM_LON = 111.320         # km per degree longitude at the equator
MAX_VERTICES = 20000     # all rings together
SELF_CHECK_MAX = 1500    # rings up to this many vertices are checked for self-crossing
MAX_AREA_KM2 = 600_000   # a bit more than all of Kalimantan
HOT_POINTS_DAYS = 7      # hotspot points returned for the map
LEVELS = ("Rendah", "Sedang", "Tinggi")
ACTION_ORDER = {c: i for i, c in enumerate(DC_CLASSES)}


class AreaError(ValueError):
    """Bad or unusable geometry. code is one of invalid, self_intersect, too_large, outside."""

    def __init__(self, code, msg):
        super().__init__(msg)
        self.code = code


# ----- geometry -----

def _ring(coords):
    a = np.asarray(coords, dtype=float)
    if a.ndim != 2 or a.shape[1] < 2 or not np.isfinite(a[:, :2]).all():
        raise AreaError("invalid", "ring coordinates must be [lon, lat] number pairs")
    a = a[:, :2]
    if (np.abs(a[:, 0]) > 180).any() or (np.abs(a[:, 1]) > 90).any():
        raise AreaError("invalid", "coordinates must be lon/lat in degrees (WGS84)")
    if len(a) > 1 and np.array_equal(a[0], a[-1]):
        a = a[:-1]
    if len(np.unique(a, axis=0)) < 3:
        raise AreaError("invalid", "a ring needs at least 3 distinct points")
    if len(a) <= SELF_CHECK_MAX and _self_intersects(a):
        raise AreaError("self_intersect", "a ring crosses itself; redraw the boundary without crossing lines")
    return a


def _self_intersects(ring):
    """True if two non-adjacent edges of the closed ring properly cross (O(n^2), vectorised)."""
    p = ring
    q = np.roll(ring, -1, axis=0)
    n = len(p)
    if n < 4:
        return False

    def orient(ax, ay, bx, by, cx, cy):
        return np.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax))

    for s in range(0, n, 512):
        i = np.arange(s, min(s + 512, n))[:, None]
        j = np.arange(n)[None, :]
        # Only pairs j > i + 1, and not the first/last edge pair (they share the closing vertex).
        ok = (j > i + 1) & ~((i == 0) & (j == n - 1))
        if not ok.any():
            continue
        px, py, qx, qy = p[i, 0], p[i, 1], q[i, 0], q[i, 1]
        rx, ry, sx, sy = p[j, 0], p[j, 1], q[j, 0], q[j, 1]
        d1 = orient(px, py, qx, qy, rx, ry)
        d2 = orient(px, py, qx, qy, sx, sy)
        d3 = orient(rx, ry, sx, sy, px, py)
        d4 = orient(rx, ry, sx, sy, qx, qy)
        if (ok & (d1 * d2 < 0) & (d3 * d4 < 0)).any():
            return True
    return False


def _polygons_of(geom):
    t = geom.get("type") if isinstance(geom, dict) else None
    c = geom.get("coordinates") if isinstance(geom, dict) else None
    try:
        if t == "Polygon":
            return [[_ring(r) for r in c]]
        if t == "MultiPolygon":
            return [[_ring(r) for r in p] for p in c]
    except AreaError:
        raise
    except (TypeError, ValueError) as err:
        raise AreaError("invalid", f"bad coordinates: {err}") from None
    return None


def parse(obj):
    """GeoJSON object -> (polygons, name). A polygon is a list of rings (outer first) of (lon, lat) arrays."""
    if not isinstance(obj, dict):
        raise AreaError("invalid", "geometry must be a GeoJSON object")
    name = None
    if obj.get("type") == "FeatureCollection":
        feats = obj.get("features") or []
    elif obj.get("type") == "Feature":
        feats = [obj]
    else:
        feats = [{"geometry": obj}]
    polys = []
    for f in feats:
        if not isinstance(f, dict):
            continue
        p = _polygons_of(f.get("geometry"))
        if p is None:
            continue
        polys.extend(x for x in p if x)
        props = f.get("properties") or {}
        if name is None and isinstance(props, dict):
            for k in ("name", "NAME", "nama", "NAMA", "Name", "title"):
                if isinstance(props.get(k), str) and props[k].strip():
                    name = props[k].strip()[:80]
                    break
    if not polys:
        raise AreaError("invalid", "no Polygon or MultiPolygon found")
    if sum(len(r) for p in polys for r in p) > MAX_VERTICES:
        raise AreaError("too_large", f"too many vertices (max {MAX_VERTICES})")
    return polys, name


def _shoelace(xy):
    x, y = xy[:, 0], xy[:, 1]
    return 0.5 * float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))


def _km2(ring, lat0):
    """Unsigned area in km2 of a lon/lat ring, equal-area scaled at lat0."""
    if len(ring) < 3:
        return 0.0
    return abs(_shoelace(ring)) * KM_LON * math.cos(math.radians(lat0)) * KM_LAT


def _clip(ring, x0, y0, x1, y1):
    """Sutherland-Hodgman clip of a ring against the box [x0,x1] x [y0,y1]."""
    pts = ring
    for axis, bound, keep_ge in ((0, x0, True), (0, x1, False), (1, y0, True), (1, y1, False)):
        if len(pts) == 0:
            break
        v = pts[:, axis]
        inside = v >= bound if keep_ge else v <= bound
        prev = np.roll(pts, 1, axis=0)
        prev_in = np.roll(inside, 1)
        out = []
        for i in range(len(pts)):
            cur, pv = pts[i], prev[i]
            if inside[i] != prev_in[i]:
                t = (bound - pv[axis]) / (cur[axis] - pv[axis])
                out.append(pv + t * (cur - pv))
            if inside[i]:
                out.append(cur)
        pts = np.asarray(out) if out else np.zeros((0, 2))
    return pts


def _bbox(polys):
    allp = np.concatenate([p[0] for p in polys])
    return allp[:, 0].min(), allp[:, 1].min(), allp[:, 0].max(), allp[:, 1].max()


def area_km2(polys):
    total = 0.0
    for p in polys:
        lat0 = float(p[0][:, 1].mean())
        total += _km2(p[0], lat0) - sum(_km2(h, lat0) for h in p[1:])
    return max(total, 0.0)


def overlap_km2(polys, lat, lon):
    """Area in km2 shared by the polygons and the grid cell centred at (lat, lon)."""
    x0, y0, x1, y1 = lon - HALF, lat - HALF, lon + HALF, lat + HALF
    total = 0.0
    for p in polys:
        r0 = p[0]
        if r0[:, 0].max() < x0 or r0[:, 0].min() > x1 or r0[:, 1].max() < y0 or r0[:, 1].min() > y1:
            continue
        total += _km2(_clip(r0, x0, y0, x1, y1), lat)
        total -= sum(_km2(_clip(h, x0, y0, x1, y1), lat) for h in p[1:])
    return max(total, 0.0)


def contains(polys, lon, lat):
    """Boolean mask: which points lie inside the polygons (even-odd rule, holes excluded)."""
    lon = np.asarray(lon, float)
    lat = np.asarray(lat, float)
    hit = np.zeros(len(lon), bool)
    for p in polys:
        inside = np.zeros(len(lon), bool)
        for r in p:
            xa, ya = r[:, 0], r[:, 1]
            xb, yb = np.roll(xa, -1), np.roll(ya, -1)
            for i in range(len(r)):
                crosses = (ya[i] > lat) != (yb[i] > lat)
                if not crosses.any():
                    continue
                with np.errstate(divide="ignore", invalid="ignore"):
                    xint = xa[i] + (lat - ya[i]) * (xb[i] - xa[i]) / (yb[i] - ya[i])
                inside ^= crosses & (lon < xint)
        hit |= inside
    return hit


def to_geojson(polys):
    """Closed rings back as a GeoJSON MultiPolygon (used for echo and export)."""
    return {"type": "MultiPolygon",
            "coordinates": [[[[round(float(x), 6), round(float(y), 6)] for x, y in np.vstack([r, r[:1]])]
                             for r in p] for p in polys]}


# ----- summary -----

class AreaEngine:
    def __init__(self, svc, cache_size=64):
        self.svc = svc
        self._cache = OrderedDict()
        self.cache_size = cache_size
        ids = list(svc.cells.index)
        self.ids = ids
        self.lat = svc.cells["lat"].to_numpy(float)
        self.lon = svc.cells["lon"].to_numpy(float)

    def summary(self, geometry, d, days=30):
        polys, name = parse(geometry)
        x0, y0, x1, y1 = _bbox(polys)
        total = area_km2(polys)
        if total <= 0:
            raise AreaError("invalid", "the polygon has no area")
        if total > MAX_AREA_KM2:
            raise AreaError("too_large", f"area larger than {MAX_AREA_KM2:,} km2")
        key = hashlib.sha1(json.dumps(to_geojson(polys), sort_keys=True).encode()).hexdigest() + f"|{d.date()}|{days}"
        if key in self._cache:
            self._cache.move_to_end(key)
            return self._cache[key]
        out = self._summary(polys, name, (x0, y0, x1, y1), total, d, days)
        self._cache[key] = out
        if len(self._cache) > self.cache_size:
            self._cache.popitem(last=False)
        return out

    def _summary(self, polys, name, bbox, total, d, days):
        svc = self.svc
        x0, y0, x1, y1 = bbox
        cand = np.flatnonzero((self.lon + HALF > x0) & (self.lon - HALF < x1) &
                              (self.lat + HALF > y0) & (self.lat - HALF < y1))
        ov = {}
        for i in cand:
            a = overlap_km2(polys, self.lat[i], self.lon[i])
            if a > 1e-6:
                ov[self.ids[i]] = a
        if not ov:
            raise AreaError("outside", "the area does not overlap the model grid (Kalimantan)")
        covered = sum(ov.values())

        layer = {c["cell_id"]: c for c in svc.risk(d)["cells"]}
        cells = []
        for cid, a in sorted(ov.items(), key=lambda kv: -kv[1]):
            info = svc.cell_info[cid]
            lat = float(info["lat"])
            cell_km2 = (2 * HALF) ** 2 * KM_LON * math.cos(math.radians(lat)) * KM_LAT
            c = layer.get(cid)
            cells.append({
                "cell_id": cid, "lat": lat, "lon": float(info["lon"]), "town": info["town"],
                "province": info["province"], "peat_frac": round(float(info["peat_frac"]), 1),
                "overlap_km2": round(a, 2), "share": round(a / covered, 4),
                "cell_frac": round(min(a / cell_km2, 1.0), 4),
                "p_hotspot": c["p_hotspot"] if c else None,
                "risk_level": c["risk_level"] if c else None,
                "alert": c["alert"] if c else None,
                "action_level": c["action_level"] if c else None,
                "dc": c["dc"] if c else None,
                "dc_forecast": c["dc_forecast"] if c else None,
            })

        have = [c for c in cells if c["p_hotspot"] is not None]
        wsum = sum(ov[c["cell_id"]] for c in have)
        w = {c["cell_id"]: ov[c["cell_id"]] / wsum for c in have} if wsum else {}
        now = None
        if have:
            dcs = [c for c in have if c["dc"] is not None]
            wdc = sum(w[c["cell_id"]] for c in dcs)
            fcs = [c for c in have if c["dc_forecast"]]
            wfc = sum(w[c["cell_id"]] for c in fcs)
            worst = max(have, key=lambda c: (ACTION_ORDER.get(c["action_level"], 0), c["p_hotspot"]))
            now = {
                "p_mean": round(sum(w[c["cell_id"]] * c["p_hotspot"] for c in have), 4),
                "p_max": max(c["p_hotspot"] for c in have),
                "alert_cells": sum(1 for c in have if c["alert"]),
                "alert_share": round(sum(w[c["cell_id"]] for c in have if c["alert"]), 4),
                "level_share": {lv: round(sum(w[c["cell_id"]] for c in have if c["risk_level"] == lv), 4) for lv in LEVELS},
                "worst_action": worst["action_level"],
                "worst_cell": worst["cell_id"],
                "dc_mean": round(sum(w[c["cell_id"]] * c["dc"] for c in dcs) / wdc, 1) if wdc else None,
                "dc_forecast": [round(sum(w[c["cell_id"]] * c["dc_forecast"][k] for c in fcs) / wfc, 1)
                                for k in range(len(fcs[0]["dc_forecast"]))] if wfc else None,
            }

        # Daily series over the window, area-weighted over the cells with data that day.
        start = max(d - pd.Timedelta(days=days - 1), svc.date_min)
        dates = pd.date_range(start, d, freq="D")
        rows = svc._rows_between(start, d)
        rows = rows[rows["cell_id"].isin(ov)]
        wt = rows["cell_id"].map(ov).to_numpy(float)
        g = pd.DataFrame({"date": rows["date"].to_numpy(), "w": wt, "wp": wt * rows["p_hot"].to_numpy(),
                          "wa": wt * rows["alert"].to_numpy(float), "p": rows["p_hot"].to_numpy()}).groupby("date")
        agg = g.agg(w=("w", "sum"), wp=("wp", "sum"), wa=("wa", "sum"), pmax=("p", "max")).reindex(dates)

        # Hotspots strictly inside the polygon (window plus the 5 days after d for checking).
        hot_end = d + pd.Timedelta(days=HOT_HORIZON)
        lo = np.searchsorted(svc.hot_dates, np.datetime64(start), side="left")
        hi = np.searchsorted(svc.hot_dates, np.datetime64(hot_end), side="right")
        h = svc.hot.iloc[lo:hi]
        h = h[(h["lon"] >= x0) & (h["lon"] <= x1) & (h["lat"] >= y0) & (h["lat"] <= y1)]
        h = h[contains(polys, h["lon"].to_numpy(), h["lat"].to_numpy())] if len(h) else h
        hin = h[h["date"] <= d]
        per_day = hin.groupby("date").size().reindex(dates, fill_value=0)
        recent = hin[hin["date"] > d - pd.Timedelta(days=HOT_POINTS_DAYS)]
        after = h[h["date"] > d]
        after_known = svc.hot_max >= hot_end

        alerts = [a for a in svc.alerts(d, days=7)["alerts"] if a["cell_id"] in ov]

        r4 = lambda v: None if v is None or (isinstance(v, float) and math.isnan(v)) else round(float(v), 4)
        return {
            "date": d.date().isoformat(),
            "name": name,
            "geometry": to_geojson(polys),
            "bbox": [round(float(v), 5) for v in bbox],
            "area_km2": round(total, 2),
            "covered_km2": round(covered, 2),
            "coverage": round(min(covered / total, 1.0), 4),
            "n_cells": len(cells),
            "now": now,
            "cells": cells,
            "series": {
                "dates": [x.date().isoformat() for x in dates],
                "p_mean": [r4(a / b) if b and b > 0 else None for a, b in zip(agg["wp"], agg["w"])],
                "p_max": [r4(v) for v in agg["pmax"]],
                "alert_share": [r4(a / b) if b and b > 0 else None for a, b in zip(agg["wa"], agg["w"])],
                "hotspots": per_day.astype(int).tolist(),
            },
            "hotspots": {
                "window_days": len(dates),
                "window_total": int(len(hin)),
                "recent_days": HOT_POINTS_DAYS,
                "recent": [[round(float(a), 4), round(float(b), 4), pd.Timestamp(t).date().isoformat()]
                           for a, b, t in zip(recent["lat"], recent["lon"], recent["date"])],
                "next5": int(len(after)) if after_known else None,
                "next5_partial": int(len(after)),
                "available_until": svc.hot_max.date().isoformat(),
            },
            "alerts": alerts,
            "alert_threshold": float(svc.p.threshold),
        }
