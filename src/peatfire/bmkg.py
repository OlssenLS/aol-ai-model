"""BMKG village-level weather forecast, used for display only (PRD 4 and 16).

Source: https://api.bmkg.go.id/publik/prakiraan-cuaca?adm4=<kode desa>
This is a forecast, not history, so it is never used as model input or training data.
Attribution: BMKG must be credited as the data source wherever this is shown.
"""
import re
import time

import pandas as pd
import requests

BASE = "https://api.bmkg.go.id/publik/prakiraan-cuaca"
CACHE_SECONDS = 60 * 60   # forecasts update a few times a day; one hour is enough
TIMEOUT = 15
ADM4_RE = re.compile(r"^\d{2}\.\d{2}\.\d{2}\.\d{4}$")
ATTRIBUTION = "Sumber data: BMKG (Badan Meteorologi, Klimatologi, dan Geofisika)"

_cache = {}


def valid_adm4(code):
    return bool(ADM4_RE.match(code))


def fetch_forecast(adm4):
    """Return (lokasi dict, tidy forecast DataFrame) for one village code. Cached for CACHE_SECONDS."""
    if not valid_adm4(adm4):
        raise ValueError("adm4 must look like 31.71.03.1001")
    now = time.time()
    hit = _cache.get(adm4)
    if hit and now - hit[0] < CACHE_SECONDS:
        return hit[1], hit[2]

    resp = requests.get(BASE, params={"adm4": adm4}, timeout=TIMEOUT)
    resp.raise_for_status()
    payload = resp.json()
    item = payload["data"][0]
    lokasi = item["lokasi"]

    rows = []
    for group in item["cuaca"]:          # BMKG groups the 3-hourly records
        for rec in group:
            rows.append({
                "datetime_utc": rec["datetime"],
                "local_datetime": rec.get("local_datetime"),
                "temp_c": rec.get("t"),
                "rh_pct": rec.get("hu"),
                "rain_mm": rec.get("tp"),
                "cloud_pct": rec.get("tcc"),
                "wind_ms": rec.get("ws"),
                "wind_from": rec.get("wd"),
                "weather": rec.get("weather_desc"),
            })
    df = pd.DataFrame(rows).sort_values("datetime_utc").reset_index(drop=True)
    _cache[adm4] = (now, lokasi, df)
    return lokasi, df
