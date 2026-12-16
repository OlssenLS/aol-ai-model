"""Precomputed predictions for the dashboard (PRD F-10, F-13).

The dashboard never asks users for weather history. A batch job runs the models for every cell and
every day that has features, and the API reads the stored results.

Files (all under data/, not committed):
  processed/cell_day.parquet   historical features 2015-2025 (scripts/build_dataset.py)
  live/features.parquet        features after the historical end (scripts/update_live.py)
  predictions/daily.parquet    M1 and M2 output per cell per day
  predictions/cells.parquet    cell metadata with nearest town and province
  predictions/hotspots.parquet MODIS hotspots used for the map overlay
  predictions/meta.json        run time and data ranges
"""
import json
import os

import numpy as np
import pandas as pd

from .models import FEATURES, load_table
from .regions import REGION_FILE, place_for

DATA = "data"
HIST_FEATURES = os.path.join(DATA, "processed", "cell_day.parquet")
LIVE_DIR = os.path.join(DATA, "live")
LIVE_FEATURES = os.path.join(LIVE_DIR, "features.parquet")
LIVE_HOTSPOTS = os.path.join(LIVE_DIR, "firms_nrt.csv")
PRED_DIR = os.path.join(DATA, "predictions")
PRED_DAILY = os.path.join(PRED_DIR, "daily.parquet")
PRED_CELLS = os.path.join(PRED_DIR, "cells.parquet")
PRED_HOTSPOTS = os.path.join(PRED_DIR, "hotspots.parquet")
PRED_META = os.path.join(PRED_DIR, "meta.json")

FEATURE_COLS = ["cell_id", "date", "lat", "lon"] + FEATURES


def load_features(root="."):
    """Historical plus live features, one row per cell per day, sorted. Live rows win on overlap."""
    hist = load_table(os.path.join(root, HIST_FEATURES))[FEATURE_COLS]
    frames = [hist]
    live_path = os.path.join(root, LIVE_FEATURES)
    if os.path.exists(live_path):
        live = pd.read_parquet(live_path)
        live = live[[c for c in FEATURE_COLS if c in live.columns]]
        frames.append(live)
    feat = pd.concat(frames, ignore_index=True)
    feat = feat.drop_duplicates(["cell_id", "date"], keep="last")
    feat = feat.sort_values(["cell_id", "date"]).reset_index(drop=True)
    float_cols = [c for c in FEATURE_COLS if c not in ("cell_id", "date")]
    feat[float_cols] = feat[float_cols].astype(np.float32)
    return feat


def cell_table(feat, root="."):
    """One row per cell: position, peat fraction, province (official boundaries) and town label."""
    cells = feat.drop_duplicates("cell_id")[["cell_id", "lat", "lon", "peat_frac"]].reset_index(drop=True)
    ref = {}
    path = os.path.join(root, REGION_FILE)
    if os.path.exists(path):
        ref = pd.read_csv(path).set_index("cell_id")[["province", "country"]].to_dict(orient="index")
    places = []
    for cid, a, b in zip(cells["cell_id"], cells["lat"], cells["lon"]):
        r = ref.get(cid, {})
        places.append(place_for(float(a), float(b), r.get("province"), r.get("country")))
    return pd.concat([cells, pd.DataFrame(places)], axis=1)


def predict_frame(predictor, feat, chunk=200_000):
    """Run M1 and M2 on every row with complete features. Returns one row per cell per day."""
    ok = feat.dropna(subset=FEATURES)
    out = []
    for start in range(0, len(ok), chunk):
        part = ok.iloc[start:start + chunk]
        X = part[FEATURES].to_numpy(np.float32)
        p1 = predictor.m1_proba(X)
        p2 = predictor.m2_proba(X)
        out.append(pd.DataFrame({
            "cell_id": part["cell_id"].to_numpy(),
            "date": part["date"].to_numpy(),
            "risk": p1.argmax(axis=1).astype(np.int8),
            "p_low": p1[:, 0].astype(np.float32),
            "p_medium": p1[:, 1].astype(np.float32),
            "p_high": p1[:, 2].astype(np.float32),
            "p_critical": p1[:, 3].astype(np.float32),
            "p_hot": np.asarray(p2, dtype=np.float32),
            "alert": predictor.alert_mask(p2, part["peat_frac"].to_numpy()),
        }))
    return pd.concat(out, ignore_index=True)


def write_meta(meta, root="."):
    path = os.path.join(root, PRED_META)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(meta, fh, indent=2, default=str)


def read_meta(root="."):
    path = os.path.join(root, PRED_META)
    if not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)
