"""Daily pipeline (PRD F-01, F-02, F-10, W4.1): fresh weather -> features -> predictions.

1. Download NASA POWER daily weather for every land cell from the day after the historical
   table ends up to today (cached in data/live/power/, refreshed when older than 12 hours).
2. Join with the last year of historical weather so DC and the rolling features run on.
3. Compute features with the same functions as training and save data/live/features.parquet.
4. Optional: MODIS hotspots for the live period if FIRMS_MAP_KEY is set (map overlay only).
5. Re-run scripts/batch_predict.py.

    python scripts/update_live.py

NASA POWER publishes with a delay of a few days, so the newest date is usually 2 to 5 days ago.
"""
import concurrent.futures as cf
import datetime as dt
import io
import json
import os
import sys
import time
import urllib.parse
import urllib.request

import numpy as np
import pandas as pd

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(ROOT, "src"))
sys.path.insert(0, os.path.dirname(__file__))
os.chdir(ROOT)

from peatfire import ingest, store  # noqa: E402
from peatfire.features import add_oni, add_rolling_features  # noqa: E402
from peatfire.fwi import compute_fwi  # noqa: E402
from peatfire.models import FEATURES  # noqa: E402

POWER_URL = "https://power.larc.nasa.gov/api/temporal/daily/point"
POWER_PARAMS = "T2M,T2M_MAX,T2M_MIN,RH2M,PRECTOTCORR,WS2M,GWETTOP"
ONI_URL = "https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt"
FIRMS_URL = "https://firms.modaps.eosdis.nasa.gov/api/area/csv"
FIRMS_AREA = "108,-4.5,119.5,4.5"
POWER_DIR = os.path.join(store.LIVE_DIR, "power")
FIRMS_LIVE = os.path.join(store.LIVE_DIR, "firms_live.csv")
FIRMS_DONE = os.path.join(store.LIVE_DIR, "firms_windows.json")
SPIN_UP_DAYS = 365        # historical days joined in front of live data so DC and rolling sums run on
REFRESH_HOURS = 12
CORE = ["tmean", "tmax", "tmin", "rh", "prcp", "wind", "gwettop"]


def log(msg):
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def http_get(url, timeout=180, retries=3):
    last = None
    for attempt in range(1, retries + 1):
        try:
            with urllib.request.urlopen(url, timeout=timeout) as resp:
                return resp.read().decode("utf-8")
        except Exception as err:  # network or HTTP error
            last = err
            time.sleep(5 * attempt)
    raise RuntimeError(f"{url.split('?')[0]}: {last}")


def fetch_power(cell, start, end):
    """Download one cell into data/live/power/<cell_id>.csv unless a fresh copy exists."""
    path = os.path.join(POWER_DIR, f"{cell.cell_id}.csv")
    if os.path.exists(path) and time.time() - os.path.getmtime(path) < REFRESH_HOURS * 3600:
        return "cached"
    query = urllib.parse.urlencode({
        "parameters": POWER_PARAMS, "community": "AG",
        "longitude": f"{cell.lon:.2f}", "latitude": f"{cell.lat:.2f}",
        "start": start.strftime("%Y%m%d"), "end": end.strftime("%Y%m%d"), "format": "CSV",
    })
    text = http_get(f"{POWER_URL}?{query}")
    with open(path + ".part", "w", encoding="utf-8", newline="") as fh:
        fh.write(text)
    os.replace(path + ".part", path)
    return "downloaded"


def refresh_oni():
    try:
        text = http_get(ONI_URL, timeout=60, retries=2)
        if text.lstrip().startswith("SEAS"):
            oni_path = os.path.join("data", "raw", "oni", "oni.ascii.txt")
            os.makedirs(os.path.dirname(oni_path), exist_ok=True)
            with open(oni_path, "w", encoding="utf-8") as fh:
                fh.write(text)
            log("ONI refreshed")
    except RuntimeError as err:
        log(f"ONI refresh failed, using the local file ({err})")


def fetch_hotspots(start, end):
    """MODIS hotspots for the live period, 5-day windows, standard processing then near real time."""
    key = os.environ.get("FIRMS_MAP_KEY")
    if not key:
        log("FIRMS_MAP_KEY not set: skipping live hotspots (map overlay only)")
        return
    done = {}
    if os.path.exists(FIRMS_DONE):
        with open(FIRMS_DONE, encoding="utf-8") as fh:
            done = json.load(fh)
    frames = [pd.read_csv(FIRMS_LIVE)] if os.path.exists(FIRMS_LIVE) else []
    day = start
    recent = dt.date.today() - dt.timedelta(days=60)
    while day <= end:
        key_day = day.isoformat()
        # Windows older than 60 days are final once fetched; recent ones are fetched again.
        if done.get(key_day) == "final":
            day += dt.timedelta(days=5)
            continue
        got = None
        for source in ("MODIS_SP", "MODIS_NRT"):
            try:
                text = http_get(f"{FIRMS_URL}/{key}/{source}/{FIRMS_AREA}/5/{key_day}", timeout=120)
            except RuntimeError as err:
                log(f"FIRMS {source} {key_day} failed: {err}")
                continue
            df = pd.read_csv(io.StringIO(text)) if text.strip() else pd.DataFrame()
            if len(df) and "latitude" in df.columns:
                got = df[["latitude", "longitude", "acq_date", "confidence"]]
                break
        if got is not None:
            frames.append(got)
        done[key_day] = "final" if day < recent else "recent"
        day += dt.timedelta(days=5)
        time.sleep(1)
    if frames:
        allh = pd.concat(frames, ignore_index=True).drop_duplicates(["latitude", "longitude", "acq_date"])
        allh.to_csv(FIRMS_LIVE, index=False)
        # batch_predict reads store.LIVE_HOTSPOTS
        allh.to_csv(store.LIVE_HOTSPOTS, index=False)
        log(f"live hotspots rows={len(allh):,}")
    with open(FIRMS_DONE, "w", encoding="utf-8") as fh:
        json.dump(done, fh, indent=1)


def build_live_features(cells, hist, hist_end):
    live = ingest.load_power(raw_dir=POWER_DIR)
    live = live[live["date"] > hist_end]
    keep = ["cell_id", "date", "lat", "lon"] + CORE
    spin = hist[hist["date"] > hist_end - pd.Timedelta(days=SPIN_UP_DAYS)][keep]
    raw = pd.concat([spin, live[keep]], ignore_index=True).sort_values(["cell_id", "date"])
    raw = raw.drop_duplicates(["cell_id", "date"], keep="last")

    # Same cleaning as scripts/build_dataset.py: fill gaps of up to 3 days, drop the rest.
    # limit_area="inside" matters here: the newest days are often still missing (POWER lag), and a
    # plain interpolate would copy the last value forward and invent weather for those days.
    for col in ["tmean", "tmax", "tmin", "rh", "prcp", "wind", "gwettop"]:
        raw[col] = raw.groupby("cell_id")[col].transform(lambda s: s.interpolate(limit=3, limit_area="inside"))
    raw = raw.dropna(subset=["tmean", "rh", "prcp", "wind"]).reset_index(drop=True)

    feat = add_rolling_features(raw)
    feat = compute_fwi(feat)
    feat = add_oni(feat, ingest.load_oni())
    # ONI is published with a delay; carry the last known value forward for the newest months.
    feat["oni"] = feat.groupby("cell_id")["oni"].ffill().fillna(0.0)
    feat = feat.merge(cells[["cell_id", "peat_frac"]], on="cell_id", how="left")
    feat["peat_frac"] = feat["peat_frac"].fillna(0.0)
    for c in ["rh_delta_3d", "rh_delta_7d", "gwettop_trend_7d"]:
        feat[c] = feat[c].fillna(0.0)
    feat = feat[feat["date"] > hist_end]
    return feat.dropna(subset=FEATURES)


def main():
    t0 = time.time()
    os.makedirs(POWER_DIR, exist_ok=True)
    hist = pd.read_parquet(store.HIST_FEATURES, columns=["cell_id", "date", "lat", "lon", "peat_frac"] + CORE)
    hist_end = hist["date"].max()
    cells = hist.drop_duplicates("cell_id")[["cell_id", "lat", "lon", "peat_frac"]].reset_index(drop=True)
    cells["peat_frac"] = cells["peat_frac"].fillna(0.0)
    start = (hist_end + pd.Timedelta(days=1)).date()
    end = dt.date.today()
    log(f"live range {start}..{end} for {len(cells)} cells")

    refresh_oni()

    status = {"downloaded": 0, "cached": 0, "failed": 0}
    with cf.ThreadPoolExecutor(max_workers=4) as pool:
        futs = {pool.submit(fetch_power, c, start, end): c.cell_id for c in cells.itertuples(index=False)}
        for i, fut in enumerate(cf.as_completed(futs), 1):
            try:
                status[fut.result()] += 1
            except RuntimeError as err:
                status["failed"] += 1
                log(f"[FAIL] {futs[fut]}: {err}")
            if i % 25 == 0 or i == len(futs):
                log(f"NASA POWER {i}/{len(futs)} {status}")
    if status["failed"] == len(cells):
        sys.exit("NASA POWER download failed for every cell; check the network and try again")

    feat = build_live_features(cells, hist, hist_end)
    if feat.empty:
        sys.exit("no complete live days yet (NASA POWER lag); nothing to add")
    os.makedirs(store.LIVE_DIR, exist_ok=True)
    feat.to_parquet(store.LIVE_FEATURES, index=False)
    per_day = feat.groupby("date")["cell_id"].nunique()
    log(f"live features rows={len(feat):,} days={per_day.size} last={per_day.index.max().date()} "
        f"cells_on_last_day={int(per_day.iloc[-1])}")

    fetch_hotspots(start, end)

    import batch_predict
    batch_predict.main()
    log(f"done secs={round(time.time() - t0)}")


if __name__ == "__main__":
    main()
