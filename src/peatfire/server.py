"""One Python server for the website: model API, dashboard files and the dev helper routes.

This replaces aol-ai-interface/server.js (Node). Everything runs in a single process, so the browser
talks to one origin and no proxy or CORS setup is needed for the bundled dashboard.

Run from the project root:
    uvicorn peatfire.server:app --app-dir src --host 0.0.0.0 --port 8000

What it adds on top of peatfire.api:
  * the dashboard files from aol-ai-interface/public (env PEATFIRE_WEB_DIR to change the folder)
  * the same helper routes the Node server had: /api/health, /api/model/info, /api/predict,
    /api/bmkg/forecast, /api/test-data/nasa-power, /api/test-data/synthetic
  * Cache-Control: no-store on /api/*, no-cache on files (same as the Node server)

A separate website can call /api/v1/* directly; set PEATFIRE_CORS_ORIGINS to its address.
"""
import datetime as dt
import logging
import math
import os
from pathlib import Path
from typing import Optional

import requests
from fastapi import FastAPI, HTTPException, Request
from fastapi.staticfiles import StaticFiles

from . import api
from .ingest import cell_id as make_cell_id, snap_to_centre

log = logging.getLogger("peatfire.server")

ROOT = Path(__file__).resolve().parents[2]
WEB_DIR = os.environ.get("PEATFIRE_WEB_DIR", str(ROOT / "aol-ai-interface" / "public"))

POWER_URL = "https://power.larc.nasa.gov/api/temporal/daily/point"
POWER_PARAMS = "T2M,T2M_MAX,T2M_MIN,RH2M,PRECTOTCORR,WS2M,GWETTOP"
POWER_COLUMNS = {"tmean": "T2M", "tmax": "T2M_MAX", "tmin": "T2M_MIN", "rh": "RH2M",
                 "prcp": "PRECTOTCORR", "wind": "WS2M", "gwettop": "GWETTOP"}
POWER_TIMEOUT = 30
POWER_MISSING_BELOW = -990  # POWER marks missing values as -999


def clamp(v, lo, hi):
    return min(hi, max(lo, v))


def parse_power_csv(text, days):
    """Daily rows (date, tmean, tmax, tmin, rh, prcp, wind, gwettop) from a NASA POWER CSV, last `days` only.

    Rows with any missing value are dropped. POWER lags a few days, so the newest days are often absent.
    """
    lines = text.splitlines()
    start = next((i for i, ln in enumerate(lines) if ln.startswith("YEAR,")), None)
    if start is None:
        raise ValueError("Unexpected NASA POWER CSV format (missing YEAR header)")
    idx = {c.strip(): i for i, c in enumerate(lines[start].split(","))}
    for col in ["YEAR", "DOY", *POWER_COLUMNS.values()]:
        if col not in idx:
            raise ValueError(f"Missing column {col} in NASA POWER response")

    rows = []
    for line in lines[start + 1:]:
        line = line.strip()
        if not line:
            continue
        parts = line.split(",")
        try:
            year, doy = int(float(parts[idx["YEAR"]])), int(float(parts[idx["DOY"]]))
            vals = {k: float(parts[idx[col]]) for k, col in POWER_COLUMNS.items()}
        except (ValueError, IndexError):
            continue
        if any((not math.isfinite(v)) or v <= POWER_MISSING_BELOW for v in vals.values()):
            continue
        date = dt.date(year, 1, 1) + dt.timedelta(days=doy - 1)
        rows.append({
            "date": date.isoformat(),
            "tmean": round(vals["tmean"], 2), "tmax": round(vals["tmax"], 2), "tmin": round(vals["tmin"], 2),
            "rh": round(clamp(vals["rh"], 0, 100), 2),
            "prcp": round(max(0.0, vals["prcp"]), 2),
            "wind": round(max(0.0, vals["wind"]), 2),
            "gwettop": round(clamp(vals["gwettop"], 0, 1), 4),
        })
    return rows[-days:]


def check_coords(lat, lon):
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise HTTPException(status_code=400, detail="Invalid lat/lon coordinates")


def parse_end(value):
    if not value:
        return dt.datetime.now(dt.timezone.utc).date()
    try:
        return dt.date.fromisoformat(value)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid end date, expected YYYY-MM-DD")


def nasa_power(lat: float = -2.25, lon: float = 113.75, peat_frac: float = 50.0,
               days: float = 120, end: Optional[str] = None):
    """Real daily weather for the 0.5 degree cell containing (lat, lon), ready to paste into /predict."""
    check_coords(lat, lon)
    peat_frac = clamp(peat_frac, 0, 100)
    days = int(clamp(round(days), 30, 400))
    c_lat, c_lon = (float(v) for v in snap_to_centre(lat, lon))
    end_date = parse_end(end)
    # POWER daily values lag by 2-5 days, so ask for extra days and keep the last `days` complete ones.
    start_date = end_date - dt.timedelta(days=days + 14)
    params = {"parameters": POWER_PARAMS, "community": "AG", "longitude": f"{c_lon:.2f}",
              "latitude": f"{c_lat:.2f}", "start": start_date.strftime("%Y%m%d"),
              "end": end_date.strftime("%Y%m%d"), "format": "CSV"}
    try:
        resp = requests.get(POWER_URL, params=params, timeout=POWER_TIMEOUT)
    except requests.RequestException as err:
        raise HTTPException(status_code=502, detail=f"Failed to fetch NASA POWER: {err}")
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail=f"NASA POWER returned {resp.status_code}")
    try:
        history = parse_power_csv(resp.text, days)
    except ValueError as err:
        raise HTTPException(status_code=502, detail=str(err))
    if not history:
        raise HTTPException(status_code=502, detail="NASA POWER returned no complete daily rows for range")
    return {"source": "NASA POWER", "snapped_from": {"lat": lat, "lon": lon},
            "cell": {"cell_id": make_cell_id(c_lat, c_lon), "lat": c_lat, "lon": c_lon,
                     "peat_frac": peat_frac, "history": history}}


def synthetic_history(days, scenario, end_date):
    """Deterministic test weather: normal, a progressive dry spell (dry) or a wet spell (wet)."""
    seed = 42

    def rand():
        nonlocal seed
        seed = (seed * 1664525 + 1013904223) % 4294967296
        return seed / 4294967296

    start = dt.datetime(end_date.year, end_date.month, end_date.day, tzinfo=dt.timezone.utc) \
        - dt.timedelta(days=days)
    out = []
    for i in range(days):
        date = (start + dt.timedelta(days=i)).date().isoformat()
        progress = i / max(1, days - 1)
        noise = (rand() - 0.5) * 2

        tmean = 26.8 + noise * 0.9
        rh = 83 + noise * 4
        prcp = rand() * 14 if rand() < 0.45 else 0.0
        wind = 1.1 + rand() * 0.9
        gwettop = 0.85 + noise * 0.04

        if scenario == "dry":
            tmean += progress * 3.8
            rh -= progress * 26
            if i > days - 45:
                prcp = 0.4 if rand() < 0.05 else 0.0
            else:
                prcp = rand() * 5 if rand() < 0.25 else 0.0
            wind += progress * 1.1
            gwettop = 0.82 - progress * 0.48 + noise * 0.02
        elif scenario == "wet":
            tmean -= 1.0
            rh += 6
            prcp = 4 + rand() * 22 if rand() < 0.7 else 0.5
            gwettop = 0.92 + noise * 0.03

        out.append({
            "date": date,
            "tmean": round(tmean, 2),
            "tmax": round(tmean + 4.2 + abs(noise) * 1.2, 2),
            "tmin": round(tmean - 3.6 - abs(noise) * 0.8, 2),
            "rh": round(clamp(rh, 20, 100), 2),
            "prcp": round(max(0.0, prcp), 2),
            "wind": round(max(0.0, wind), 2),
            "gwettop": round(clamp(gwettop, 0.05, 1), 4),
        })
    return out


def synthetic(lat: float = -2.25, lon: float = 113.75, peat_frac: float = 50.0, days: float = 120,
              scenario: str = "normal", end: Optional[str] = None):
    """Synthetic weather for the cell containing (lat, lon). Only for testing /predict."""
    check_coords(lat, lon)
    scenario = scenario if scenario in ("normal", "dry", "wet") else "normal"
    days = int(clamp(round(days), 30, 400))
    c_lat, c_lon = (float(v) for v in snap_to_centre(lat, lon))
    return {"source": f"synthetic:{scenario}",
            "cell": {"cell_id": make_cell_id(c_lat, c_lon), "lat": c_lat, "lon": c_lon,
                     "peat_frac": clamp(peat_frac, 0, 100),
                     "history": synthetic_history(days, scenario, parse_end(end))}}


def site_health():
    """Same shape the Node server returned, so the dev console keeps working."""
    return {"interface": "ok", "model_api_url": "in-process", "model_api": api.health()}


def api_not_found(rest: str):
    raise HTTPException(status_code=404, detail="Not found")


async def default_headers(request: Request, call_next):
    resp = await call_next(request)
    if request.url.path.startswith("/api/"):
        resp.headers.setdefault("Cache-Control", "no-store")
    else:
        resp.headers.setdefault("Cache-Control", "no-cache")
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    return resp


def install(app: FastAPI, web_dir: Optional[str] = WEB_DIR):
    """Add the helper routes, headers and (if the folder exists) the dashboard files to `app`."""
    if getattr(app.state, "site_installed", False):
        return app
    app.state.site_installed = True

    app.middleware("http")(default_headers)

    # Old paths of the Node server. They point at the same handlers as /api/v1/*.
    app.add_api_route("/api/health", site_health, methods=["GET"], include_in_schema=False)
    app.add_api_route("/api/model/info", api.model_info, methods=["GET"], include_in_schema=False)
    app.add_api_route("/api/predict", api.predict, methods=["POST"], include_in_schema=False)
    app.add_api_route("/api/bmkg/forecast", api.bmkg_forecast, methods=["GET"], include_in_schema=False)
    app.add_api_route("/api/test-data/nasa-power", nasa_power, methods=["GET"], tags=["dev"])
    app.add_api_route("/api/test-data/synthetic", synthetic, methods=["GET"], tags=["dev"])
    # Unknown /api paths answer with JSON, not with the file server's plain text.
    app.add_api_route("/api/{rest:path}", api_not_found, methods=["GET", "HEAD"], include_in_schema=False)

    if web_dir and os.path.isdir(web_dir):
        # Mounted last: routes above win, everything else is a dashboard file (/ gives index.html).
        app.mount("/", StaticFiles(directory=web_dir, html=True), name="web")
    else:
        log.warning("dashboard folder not found (%s); serving the API only", web_dir)
    return app


app = install(api.app)
