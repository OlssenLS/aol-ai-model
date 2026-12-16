"""Patrol priority plan (feature 3): which cells each team visits on a day, and in which order.

Steps:
1. Priority score per cell: the calibrated hotspot probability (M2), optionally weighted by peat
   cover, score = p * (0.5 + peat/100), so a cell full of peat counts up to 3x a cell without peat.
   Only cells with p >= MIN_P are candidates.
2. Posts (bases): chosen by the user from the town list, or automatic. Automatic posts come from a
   weighted k-means of the top candidates; each centre is moved to the nearest Indonesian town.
3. Assignment, greedy by score: each candidate goes to the nearest post that still has capacity, is
   on the same island and is within max_km. Others stay unassigned, with the reason.
4. Route per team: nearest neighbour from the post, then 2-opt. Distances are straight lines
   (haversine); road or river distance is longer, the UI says so.
"""
import math

import numpy as np

from .features import DC_CLASSES
from .infer import DISPLAY_LEVEL
from .regions import TOWNS

MIN_P = 0.15
MAX_TEAMS = 10
MAX_STOPS = 15
SULAWESI = {"Sulawesi Barat"}
BASES = [{"town": t[0], "province": t[1], "lat": t[3], "lon": t[4]} for t in TOWNS if t[2] == "ID"]
BASE_BY_NAME = {b["town"]: b for b in BASES}


def island(province):
    return "sulawesi" if province in SULAWESI else "kalimantan"


def km(lat1, lon1, lat2, lon2):
    """Haversine distance in km; works on scalars or numpy arrays."""
    p1, p2 = np.radians(lat1), np.radians(lat2)
    dl = np.radians(np.asarray(lon2) - np.asarray(lon1))
    a = np.sin((p2 - p1) / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dl / 2) ** 2
    return 2 * 6371.0 * np.arcsin(np.sqrt(a))


def _auto_centres(lat, lon, w, k, iters=25):
    """Deterministic weighted k-means++ on (lat, lon). Returns k centres (may be fewer points than k)."""
    pts = np.column_stack([lat, lon])
    k = min(k, len(pts))
    centres = [pts[int(np.argmax(w))]]
    while len(centres) < k:
        d = np.min([km(pts[:, 0], pts[:, 1], c[0], c[1]) for c in centres], axis=0)
        centres.append(pts[int(np.argmax(d * d * w))])
    centres = np.array(centres)
    for _ in range(iters):
        dist = np.stack([km(pts[:, 0], pts[:, 1], c[0], c[1]) for c in centres], axis=1)
        lab = dist.argmin(axis=1)
        new = np.array([np.average(pts[lab == j], axis=0, weights=w[lab == j]) if (lab == j).any() else centres[j]
                        for j in range(k)])
        if np.allclose(new, centres):
            break
        centres = new
    return centres


def _nearest_base(lat, lon, isl, used):
    """Nearest Indonesian town on the same island; prefers a town not used yet when it is not much farther."""
    pool = [b for b in BASES if island(b["province"]) == isl] or BASES
    ranked = sorted(pool, key=lambda b: float(km(lat, lon, b["lat"], b["lon"])))
    best = ranked[0]
    for b in ranked:
        if b["town"] not in used and km(lat, lon, b["lat"], b["lon"]) <= 1.5 * km(lat, lon, best["lat"], best["lon"]) + 20:
            return b
    return best


EXACT_MAX = 10   # Held-Karp up to this many stops (2^10 * 10 * 10 steps), heuristic above


def _held_karp(D, n):
    """Shortest open path from node 0 through nodes 1..n (exact dynamic programming)."""
    full = 1 << n
    dp = np.full((full, n), np.inf)
    parent = np.full((full, n), -1, dtype=int)
    for j in range(n):
        dp[1 << j, j] = D[0, j + 1]
    for mask in range(1, full):
        for j in range(n):
            if not (mask >> j) & 1 or not np.isfinite(dp[mask, j]):
                continue
            for k in range(n):
                if (mask >> k) & 1:
                    continue
                nm = mask | (1 << k)
                c = dp[mask, j] + D[j + 1, k + 1]
                if c < dp[nm, k]:
                    dp[nm, k] = c
                    parent[nm, k] = j
    j, mask, order = int(np.argmin(dp[full - 1])), full - 1, []
    while j != -1:
        order.append(j)
        pj = parent[mask, j]
        mask ^= 1 << j
        j = int(pj)
    return order[::-1]


def _heuristic(D, n):
    """Nearest neighbour, then 2-opt and or-opt moves until no move shortens the path."""
    order, left = [0], set(range(1, n + 1))
    while left:
        nxt = min(left, key=lambda j: D[order[-1], j])
        order.append(nxt)
        left.remove(nxt)

    def length(o):
        return sum(D[o[i], o[i + 1]] for i in range(len(o) - 1))

    best = length(order)
    improved = True
    while improved:
        improved = False
        for i in range(1, len(order) - 1):
            for j in range(i + 1, len(order)):
                cand = order[:i] + order[i:j + 1][::-1] + order[j + 1:]
                c = length(cand)
                if c < best - 1e-9:
                    order, best, improved = cand, c, True
        for i in range(1, len(order)):
            node = order[i]
            rest = order[:i] + order[i + 1:]
            for j in range(1, len(rest) + 1):
                cand = rest[:j] + [node] + rest[j:]
                c = length(cand)
                if c < best - 1e-9:
                    order, best, improved = cand, c, True
                    break
    return [o - 1 for o in order[1:]]


def _route(base, pts):
    """Visiting order of pts for an open route that starts at the base (shortest straight-line length)."""
    n = len(pts)
    if n <= 1:
        return list(range(n))
    nodes = [(base["lat"], base["lon"])] + pts
    lat = np.array([p[0] for p in nodes])
    lon = np.array([p[1] for p in nodes])
    D = km(lat[:, None], lon[:, None], lat[None, :], lon[None, :])
    return _held_karp(D, n) if n <= EXACT_MAX else _heuristic(D, n)


def plan(svc, d, teams=3, stops=5, peat_weight=True, bases=None, province=None, indonesia_only=True, max_km=300.0):
    if not (1 <= teams <= MAX_TEAMS) or not (1 <= stops <= MAX_STOPS):
        raise ValueError(f"teams must be 1..{MAX_TEAMS} and stops 1..{MAX_STOPS}")
    if not (20 <= max_km <= 1000):
        raise ValueError("max_km must be 20..1000")
    bases = [b for b in (bases or []) if b]
    unknown = [b for b in bases if b not in BASE_BY_NAME]
    if unknown:
        raise ValueError(f"unknown post: {', '.join(unknown)}")
    if len(bases) > teams:
        raise ValueError("more posts than teams")

    rows = svc._rows_for_date(d).merge(svc.cells, left_on="cell_id", right_index=True)
    if indonesia_only:
        rows = rows[rows["country"] == "ID"]
    if province:
        rows = rows[rows["province"] == province]
    area_alerts = int(rows["alert"].sum())
    rows = rows.assign(score=rows["p_hot"] * ((0.5 + rows["peat_frac"] / 100.0) if peat_weight else 1.0))
    cand = rows[rows["p_hot"] >= MIN_P].sort_values("score", ascending=False)
    cand = cand.head(teams * stops * 3).reset_index(drop=True)

    # Posts: chosen ones first, the rest automatic from the top candidates.
    chosen = [dict(BASE_BY_NAME[b], auto=False) for b in bases]
    n_auto = teams - len(chosen)
    if n_auto and len(cand):
        top = cand.head(max(teams * stops, n_auto))
        free = top
        if chosen:  # leave out candidates already close to a chosen post
            near = np.min([km(top["lat"].to_numpy(), top["lon"].to_numpy(), b["lat"], b["lon"]) for b in chosen], axis=0)
            free = top[near > 120] if (near > 120).sum() >= n_auto else top
        centres = _auto_centres(free["lat"].to_numpy(), free["lon"].to_numpy(), free["score"].to_numpy() + 1e-6, n_auto)
        used = {b["town"] for b in chosen}
        for c in centres:
            isl = island(free.iloc[int(np.argmin(km(free["lat"].to_numpy(), free["lon"].to_numpy(), c[0], c[1])))]["province"])
            b = _nearest_base(float(c[0]), float(c[1]), isl, used)
            used.add(b["town"])
            chosen.append(dict(b, auto=True))
    team_list = [{"team": i + 1, "base": b, "cells": []} for i, b in enumerate(chosen)]

    # Greedy assignment by score.
    unassigned = []
    for r in cand.itertuples(index=False):
        isl = island(r.province)
        same = [tm for tm in team_list if island(tm["base"]["province"]) == isl]
        reach = [(float(km(r.lat, r.lon, tm["base"]["lat"], tm["base"]["lon"])), tm) for tm in same]
        reach = [(dist, tm) for dist, tm in reach if dist <= max_km]
        free = [(dist, tm) for dist, tm in reach if len(tm["cells"]) < stops]
        if free:
            min(free, key=lambda x: x[0])[1]["cells"].append(r)
            continue
        reason = "island" if not same else "range" if not reach else "capacity"
        if r.alert or len(unassigned) < 10:
            unassigned.append((r, reason))

    def stop_rec(r):
        cls = DC_CLASSES[int(r.risk)]
        return {"cell_id": r.cell_id, "lat": float(r.lat), "lon": float(r.lon), "town": r.town,
                "province": r.province, "p_hotspot": round(float(r.p_hot), 4), "peat_frac": round(float(r.peat_frac), 1),
                "alert": bool(r.alert), "risk_level": DISPLAY_LEVEL[cls], "score": round(float(r.score), 4)}

    out_teams, covered = [], []
    for tm in team_list:
        b = tm["base"]
        cells = tm["cells"]
        order = _route(b, [(float(r.lat), float(r.lon)) for r in cells])
        seq, prev, total = [], (b["lat"], b["lon"]), 0.0
        for k, i in enumerate(order):
            r = cells[i]
            leg = float(km(prev[0], prev[1], r.lat, r.lon))
            total += leg
            seq.append(dict(stop_rec(r), order=k + 1, leg_km=round(leg, 1)))
            prev = (r.lat, r.lon)
            covered.append(r)
        out_teams.append({"team": tm["team"], "base": {k: b[k] for k in ("town", "province", "lat", "lon", "auto")},
                          "stops": seq, "total_km": round(total, 1)})

    cand_p = float(cand["p_hot"].sum()) if len(cand) else 0.0
    return {
        "date": d.date().isoformat(),
        "params": {"teams": teams, "stops": stops, "peat_weight": peat_weight, "bases": bases, "province": province,
                   "indonesia_only": indonesia_only, "max_km": max_km},
        "min_p": MIN_P,
        "candidates": int(len(rows[rows["p_hot"] >= MIN_P])),
        "area_cells": int(len(rows)),
        "area_alerts": area_alerts,
        "covered_cells": len(covered),
        "covered_alerts": int(sum(bool(r.alert) for r in covered)),
        "expected_hot_cells": round(sum(float(r.p_hot) for r in covered), 2),
        "expected_hot_cells_all": round(float(rows.loc[rows["p_hot"] >= MIN_P, "p_hot"].sum()), 2),
        "candidate_p_share": round(sum(float(r.p_hot) for r in covered) / cand_p, 4) if cand_p else 0.0,
        "total_km": round(sum(t["total_km"] for t in out_teams), 1),
        "teams": out_teams,
        "unassigned": [dict(stop_rec(r), reason=why) for r, why in unassigned[:15]],
    }
