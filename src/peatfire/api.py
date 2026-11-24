"""HTTP API for the peat-fire early-warning models.

Run from the project root:
    uvicorn peatfire.api:app --app-dir src --host 0.0.0.0 --port 8000

Other backends call POST /api/v1/predict with daily weather per cell (see docs/API.md).
"""
import json
import os
from contextlib import asynccontextmanager
from typing import List, Optional

import requests
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from .bmkg import ATTRIBUTION, fetch_forecast
from .infer import MIN_HISTORY_DAYS, Predictor

ART_DIR = os.environ.get("PEATFIRE_ARTIFACTS", os.path.join("artifacts", "v1"))
state = {}


@asynccontextmanager
async def lifespan(app):
    state["predictor"] = Predictor(ART_DIR)
    yield
    state.clear()


app = FastAPI(
    title="Peat fire early warning (Kalimantan)",
    version="1.0.0",
    description="M1 risk class (t+3), M2 hotspot probability (t+1..t+5), M3 DC and soil-moisture forecast (t+1..t+5).",
    lifespan=lifespan,
)


class DayWeather(BaseModel):
    date: str = Field(description="YYYY-MM-DD")
    tmean: float = Field(description="daily mean temperature, degC")
    tmax: float = Field(description="daily max temperature, degC")
    tmin: float = Field(description="daily min temperature, degC")
    rh: float = Field(ge=0, le=100, description="daily mean relative humidity, %")
    prcp: float = Field(ge=0, description="daily precipitation, mm/day")
    wind: float = Field(ge=0, description="daily mean wind speed at 2 m, m/s")
    gwettop: float = Field(ge=0, le=1, description="surface soil wetness, 0 to 1")


class CellInput(BaseModel):
    cell_id: str
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    peat_frac: Optional[float] = Field(default=None, ge=0, le=100, description="Peat-ML fraction, percent")
    history: List[DayWeather] = Field(min_length=1)


class PredictRequest(BaseModel):
    cells: List[CellInput] = Field(min_length=1, max_length=500)


@app.get("/health")
def health():
    return {"status": "ok", "model_loaded": "predictor" in state}


@app.get("/api/v1/model/info")
def model_info():
    p = state["predictor"]
    m = p.metrics
    return {
        "model_version": "v1",
        "data": m["data"],
        "M1": {"target": "DC class at t+3 (Low, Medium, High, Critical)", "members": m["M1"]["members"],
               "val_macro_f1": m["M1"]["val_macro_f1"], "test_macro_f1": m["M1"]["test_macro_f1"],
               "baseline_persistence_val": m["M1"]["baseline_persistence_val"],
               "baseline_persistence_test": m["M1"]["baseline_persistence_test"]},
        "M2": {"target": "hotspot (MODIS conf>=30) in t+1..t+5", "model": m["M2"]["selected"],
               "alert_threshold": p.threshold, "alert_budget": m["M2"]["alert_budget"],
               "test_alert": m["M2"]["test_alert"], "test_model_only": m["M2"]["test_model_only"],
               "baseline_climatology_test": m["M2"]["baseline_climatology_test"]},
        "M3": {"target": "DC and gwettop at t+1..t+5", "test_mae_per_horizon": {
            "persistence": m["M3"]["persistence"], "gru": m["M3"]["gru"]}},
        "alert_rule": f"p_hotspot_5d >= {p.threshold:.4f}"
                      + ("" if p.alert_peat_min is None else f" AND peat_frac >= {p.alert_peat_min:g}"),
        "min_history_days": MIN_HISTORY_DAYS,
        "caveats": [
            "Regional triage at 0.5 degree resolution, not village-level.",
            "Daily-mean fire-weather inputs; CFFWIS is defined on noon observations.",
            "Calm 2 m wind in MERRA-2 at interior cells keeps ISI and FWI low; DC is used for M1 labels.",
            "M1 is close to the persistence baseline; High and Critical are under 1% of days, so their F1 is less stable.",
            "The alert threshold was chosen on 2019 and transfers poorly to 2020-2025; see metrics.",
            "The alert rule uses M2 only. The PRD gate (M1 >= High, peat) was tested and dropped.",
        ],
    }


@app.get("/api/v1/bmkg/forecast")
def bmkg_forecast(adm4: str):
    """BMKG village forecast for display. Not model input. adm4 example: 31.71.03.1001 (Kemayoran)."""
    try:
        lokasi, df = fetch_forecast(adm4)
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))
    except requests.RequestException as err:
        raise HTTPException(status_code=502, detail=f"BMKG unavailable: {err}")
    return {"attribution": ATTRIBUTION, "lokasi": lokasi,
            "forecast": json.loads(df.to_json(orient="records"))}


@app.post("/api/v1/predict")
def predict(req: PredictRequest):
    cells = [c.model_dump() for c in req.cells]
    try:
        preds = state["predictor"].predict(cells)
    except Exception as err:  # bad input shapes or missing history
        raise HTTPException(status_code=422, detail=f"prediction failed: {err}")
    if not preds:
        raise HTTPException(status_code=422, detail="no cell had usable history")
    return {"model_version": "v1", "predictions": preds}
