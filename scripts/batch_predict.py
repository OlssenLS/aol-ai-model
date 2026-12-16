"""Daily batch inference (PRD F-10): M1 and M2 for every cell and every day with features.

Reads historical features (and live features, if scripts/update_live.py has run), writes
data/predictions/. The dashboard API serves these files. Re-run after any feature or model update.

    python scripts/batch_predict.py
"""
import datetime as dt
import os
import sys
import time

import pandas as pd

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(ROOT, "src"))
os.chdir(ROOT)

from peatfire import ingest, store  # noqa: E402
from peatfire.infer import Predictor  # noqa: E402

ART_DIR = os.environ.get("PEATFIRE_ARTIFACTS", os.path.join("artifacts", "v1"))


def log(msg):
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def load_hotspots(cells):
    """MODIS hotspots inside grid cells: archive (standard processing) plus live NRT if present."""
    frames = []
    if os.path.isdir(os.path.join("data", "raw", "firms")):
        h = ingest.load_firms()
        frames.append(h[["date", "cell_id", "latitude", "longitude", "confidence"]])
    if os.path.exists(store.LIVE_HOTSPOTS):
        n = pd.read_csv(store.LIVE_HOTSPOTS)
        n["date"] = pd.to_datetime(n["acq_date"])
        n = n[pd.to_numeric(n["confidence"], errors="coerce") >= ingest.CONF_MIN].copy()
        lat_c, lon_c = ingest.snap_to_centre(n["latitude"].values, n["longitude"].values)
        n["cell_id"] = [ingest.cell_id(a, b) for a, b in zip(lat_c, lon_c)]
        frames.append(n[["date", "cell_id", "latitude", "longitude", "confidence"]])
    if not frames:
        return pd.DataFrame(columns=["date", "cell_id", "lat", "lon", "confidence"])
    hot = pd.concat(frames, ignore_index=True)
    hot = hot[hot["cell_id"].isin(set(cells["cell_id"]))]
    hot = hot.drop_duplicates(["date", "latitude", "longitude"])
    hot = hot.rename(columns={"latitude": "lat", "longitude": "lon"})
    hot["confidence"] = pd.to_numeric(hot["confidence"], errors="coerce").astype("float32")
    return hot.sort_values("date").reset_index(drop=True)


def main():
    t0 = time.time()
    predictor = Predictor(ART_DIR)
    feat = store.load_features()
    log(f"features rows={len(feat):,} cells={feat.cell_id.nunique()} "
        f"range={feat.date.min().date()}..{feat.date.max().date()}")

    cells = store.cell_table(feat)
    preds = store.predict_frame(predictor, feat)
    log(f"predictions rows={len(preds):,} alerts={int(preds['alert'].sum()):,}")

    hot = load_hotspots(cells)
    log(f"hotspots rows={len(hot):,}")

    os.makedirs(store.PRED_DIR, exist_ok=True)
    cells.to_parquet(store.PRED_CELLS, index=False)
    preds.to_parquet(store.PRED_DAILY, index=False)
    hot.to_parquet(store.PRED_HOTSPOTS, index=False)

    hist_end = pd.read_parquet(store.HIST_FEATURES, columns=["date"])["date"].max()
    store.write_meta({
        "last_run": dt.datetime.now().isoformat(timespec="seconds"),
        "model_version": os.path.basename(ART_DIR.rstrip("/\\")),
        "date_min": preds["date"].min().date().isoformat(),
        "date_max": preds["date"].max().date().isoformat(),
        "hist_end": pd.Timestamp(hist_end).date().isoformat(),
        "live": os.path.exists(store.LIVE_FEATURES),
        "hotspots_min": hot["date"].min().date().isoformat() if len(hot) else None,
        "hotspots_max": hot["date"].max().date().isoformat() if len(hot) else None,
        "cells": int(len(cells)),
    })
    log(f"saved to {store.PRED_DIR} secs={round(time.time() - t0)}")


if __name__ == "__main__":
    main()
