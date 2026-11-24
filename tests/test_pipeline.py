"""Tests for the causal feature pipeline and the API contract.

Run from the project root:  python -m pytest -q
"""
import os
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from peatfire.features import add_rolling_features  # noqa: E402
from peatfire.fwi import compute_fwi  # noqa: E402


def synthetic_cell(days=600, seed=0):
    rng = np.random.default_rng(seed)
    dates = pd.date_range("2020-01-01", periods=days, freq="D")
    return pd.DataFrame({
        "cell_id": "lat+0.25_lon113.25",
        "lat": 0.25,
        "date": dates,
        "tmean": 26 + rng.normal(0, 1, days),
        "tmax": 31 + rng.normal(0, 1, days),
        "tmin": 22 + rng.normal(0, 1, days),
        "rh": np.clip(85 + rng.normal(0, 5, days), 40, 100),
        "prcp": np.clip(rng.gamma(0.6, 6, days), 0, None),
        "wind": np.clip(rng.normal(1.5, 0.7, days), 0, None),
        "gwettop": np.clip(0.9 + rng.normal(0, 0.05, days), 0, 1),
    })


def test_fwi_is_causal_past_only():
    base = synthetic_cell()
    T = pd.Timestamp("2021-03-31")
    full = compute_fwi(base)
    trunc = compute_fwi(base[base["date"] <= T])
    a = full.loc[full["date"] == T, "dc"].iloc[0]
    b = trunc.loc[trunc["date"] == T, "dc"].iloc[0]
    assert abs(a - b) < 1e-6


def test_fwi_ignores_future_rain():
    base = synthetic_cell()
    T = pd.Timestamp("2021-03-31")
    future = base.copy()
    future.loc[future["date"] > T, "prcp"] += 50.0
    a = compute_fwi(base).loc[lambda x: x["date"] == T, "dc"].iloc[0]
    b = compute_fwi(future).loc[lambda x: x["date"] == T, "dc"].iloc[0]
    assert abs(a - b) < 1e-6


def test_rolling_features_are_causal():
    base = synthetic_cell()
    T = pd.Timestamp("2021-03-31")
    cols = ["rain_30d", "dry_days", "rh_delta_7d", "gwettop_7d"]
    full = add_rolling_features(base).loc[lambda x: x["date"] == T, cols].iloc[0]
    trunc = add_rolling_features(base[base["date"] <= T]).loc[lambda x: x["date"] == T, cols].iloc[0]
    assert np.allclose(full.values.astype(float), trunc.values.astype(float))


ART = ROOT / "artifacts" / "v1"


@pytest.mark.skipif(not (ART / "config.json").exists(), reason="artifacts/v1 not built yet")
def test_api_contract():
    from fastapi.testclient import TestClient
    os.environ["PEATFIRE_ARTIFACTS"] = str(ART)
    from peatfire.api import app

    base = synthetic_cell(days=120)
    history = [{"date": d.date().isoformat(), "tmean": float(r.tmean), "tmax": float(r.tmax), "tmin": float(r.tmin),
                "rh": float(r.rh), "prcp": float(r.prcp), "wind": float(r.wind), "gwettop": float(r.gwettop)}
               for d, r in zip(base["date"], base.itertuples())]
    body = {"cells": [{"cell_id": "lat+0.25_lon113.25", "lat": 0.25, "lon": 113.25, "peat_frac": 40.0, "history": history}]}

    with TestClient(app) as client:
        assert client.get("/health").json()["model_loaded"] is True
        resp = client.post("/api/v1/predict", json=body)
        assert resp.status_code == 200, resp.text
        pred = resp.json()["predictions"][0]
        assert pred["risk_class_t_plus_3"] in ["Low", "Medium", "High", "Critical"]
        assert 0.0 <= pred["p_hotspot_5d"] <= 1.0
        assert len(pred["forecast"]) == 5
        assert not any("at least" in w for w in pred["warnings"])  # 120 days is above the minimum
        assert pred["alert"] in (True, False)


def test_bmkg_adm4_format():
    from peatfire.bmkg import valid_adm4
    assert valid_adm4("31.71.03.1001")
    assert not valid_adm4("31.71.03")
    assert not valid_adm4("Kemayoran")
