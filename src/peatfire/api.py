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
from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from . import patrol, sitrep
from .analog import HORIZONS as ANALOG_HORIZONS, AnalogEngine
from .area import AreaEngine, AreaError
from .notify import Notifier, NotifyError
from .bmkg import ATTRIBUTION, fetch_forecast
from .features import DC_CLASSES
from .infer import MIN_HISTORY_DAYS, Predictor
from .scenario import ScenarioEngine
from .service import TIMELINE_MAX_DAYS, DataNotReady, DataService

ART_DIR = os.environ.get("PEATFIRE_ARTIFACTS", os.path.join("artifacts", "v1"))
# Frontends allowed to call the API from the browser (PRD W3.4). Comma separated.
CORS_ORIGINS = os.environ.get("PEATFIRE_CORS_ORIGINS", "http://127.0.0.1:3000,http://localhost:3000")
state = {}


@asynccontextmanager
async def lifespan(app):
    state["predictor"] = Predictor(ART_DIR)
    try:
        state["data"] = DataService(state["predictor"], root=os.environ.get("PEATFIRE_ROOT", "."))
        state["scenario"] = ScenarioEngine(state["data"])
        state["area"] = AreaEngine(state["data"])
        state["notify"] = Notifier(state["data"])
        state["analog"] = AnalogEngine(state["data"])
        # Warm-up: fits the soil-wetness model and compiles the fire-weather code once (about 2 s).
        state["scenario"].run(state["data"].date_max, days=1)
    except DataNotReady as err:
        state["data_error"] = str(err)
    yield
    state.clear()


app = FastAPI(
    title="Peat fire early warning (Kalimantan)",
    version="1.1.0",
    description="M1 risk class (t+3), M2 hotspot probability (t+1..t+5), M3 DC and soil-moisture forecast (t+1..t+5). "
                "Dashboard endpoints serve precomputed daily predictions for every 0.5 degree cell.",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in CORS_ORIGINS.split(",") if o.strip()],
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type"],
)


def data_service():
    svc = state.get("data")
    if svc is None:
        raise HTTPException(status_code=503, detail=state.get("data_error", "prediction store not loaded"))
    return svc


def parse_date(svc, value):
    try:
        return svc.resolve_date(value)
    except ValueError as err:
        raise HTTPException(status_code=404, detail=str(err))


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
    out = {"status": "ok", "model_loaded": "predictor" in state, "data_loaded": "data" in state}
    if "data" in state:
        info = state["data"].info()
        out.update({"data_date_max": info["date_max"], "data_age_days": info["data_age_days"],
                    "stale": info["stale"]})
    elif "data_error" in state:
        out["data_error"] = state["data_error"]
    return out


# ----- dashboard (precomputed predictions, PRD 9) -----

@app.get("/api/v1/meta")
def meta():
    """Data range, freshness, alert threshold and the province list for filters."""
    return data_service().info()


@app.get("/api/v1/risk")
def risk(date: Optional[str] = Query(None, description="YYYY-MM-DD; default latest")):
    """Risk class, hotspot probability, alert and M3 DC forecast for every cell on one day."""
    svc = data_service()
    return svc.risk(parse_date(svc, date))


@app.get("/api/v1/heatmap")
def heatmap(response: Response, date: Optional[str] = Query(None, description="YYYY-MM-DD; default latest")):
    """Heat-map layer for a website: GeoJSON squares with probability_pct, colour, legend and disclaimer."""
    svc = data_service()
    out = svc.heatmap(parse_date(svc, date))
    response.headers["Cache-Control"] = "public, max-age=300"
    return out


@app.get("/api/v1/cells/{cell_id}")
def cell_detail(cell_id: str, date: Optional[str] = Query(None)):
    """Detail for one cell: probabilities, drivers, 5-day outlook, trends, recommended action level."""
    svc = data_service()
    d = parse_date(svc, date)
    try:
        return svc.cell(cell_id, d)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"unknown cell {cell_id}")
    except ValueError as err:
        raise HTTPException(status_code=404, detail=str(err))


@app.get("/api/v1/alerts")
def alerts(date: Optional[str] = Query(None), days: int = Query(7, ge=1, le=60),
           province: Optional[str] = Query(None),
           min_level: Optional[str] = Query(None, description="Medium, High or Critical")):
    """Alert episodes in the window ending at date, deduplicated per cell (PRD F-30, F-31, F-33)."""
    svc = data_service()
    lvl = None
    if min_level:
        if min_level not in DC_CLASSES:
            raise HTTPException(status_code=400, detail=f"min_level must be one of {DC_CLASSES}")
        lvl = DC_CLASSES.index(min_level)
    return svc.alerts(parse_date(svc, date), days=days, province=province or None, min_level=lvl)


@app.get("/api/v1/regions/summary")
def regions_summary(date: Optional[str] = Query(None), top: int = Query(10, ge=1, le=50)):
    """Province summary and ranking of nearest-town areas (PRD F-24)."""
    svc = data_service()
    return svc.regions(parse_date(svc, date), top=top)


@app.get("/api/v1/hotspots")
def hotspots(start: str = Query(..., description="YYYY-MM-DD"), end: str = Query(..., description="YYYY-MM-DD")):
    """Actual MODIS hotspots (confidence >= 30) between start and end, for the map overlay (PRD F-23)."""
    import pandas as pd
    svc = data_service()
    try:
        s, e = pd.Timestamp(start), pd.Timestamp(end)
    except ValueError:
        raise HTTPException(status_code=400, detail="start and end must be YYYY-MM-DD")
    if e < s or (e - s).days > 31:
        raise HTTPException(status_code=400, detail="end must be after start, at most 31 days")
    return svc.hotspots(s, e)


@app.get("/api/v1/export")
def export(date: Optional[str] = Query(None), format: str = Query("csv", pattern="^(csv|geojson)$")):
    """Download the risk layer for one day as CSV or GeoJSON (PRD F-26)."""
    svc = data_service()
    d = parse_date(svc, date)
    body, media = svc.export(d, format)
    ext = "csv" if format == "csv" else "geojson"
    return Response(content=body, media_type=media,
                    headers={"Content-Disposition": f'attachment; filename="risk_{d.date()}.{ext}"'})


@app.get("/api/v1/timeline")
def timeline(end: Optional[str] = Query(None, description="last day YYYY-MM-DD; default latest"),
             days: int = Query(60, ge=2, le=TIMELINE_MAX_DAYS, description="window length in days")):
    """Daily frames (probability, class, alert, DC, actual hotspots) for the time-lapse player."""
    import pandas as pd
    svc = data_service()
    e = parse_date(svc, end)
    s = max(e - pd.Timedelta(days=days - 1), svc.date_min)
    return svc.timeline(s, e)


@app.get("/api/v1/verification")
def verification(end: Optional[str] = Query(None, description="last day YYYY-MM-DD; default latest"),
                 days: int = Query(30, ge=7, le=730, description="window length in days"),
                 province: Optional[str] = Query(None)):
    """Live accuracy: alerts in the window checked against the actual hotspots that followed (feature 4)."""
    svc = data_service()
    return svc.verification(parse_date(svc, end), days=days, province=province or None)


@app.get("/api/v1/patrol/bases")
def patrol_bases():
    """Indonesian towns that can be chosen as patrol posts."""
    return {"bases": patrol.BASES}


@app.get("/api/v1/patrol")
def patrol_plan(date: Optional[str] = Query(None, description="YYYY-MM-DD; default latest"),
                teams: int = Query(3, description="number of teams, 1 to 10"),
                stops: int = Query(5, description="cells per team, 1 to 15"),
                peat: bool = Query(True, description="weight the priority by peat cover"),
                bases: Optional[str] = Query(None, description="chosen posts, town names separated by |"),
                province: Optional[str] = Query(None, description="only cells in this province"),
                indonesia_only: bool = Query(True),
                max_km: float = Query(300.0, description="farthest cell from a post, km")):
    """Patrol priority plan for one day: cells per team and visiting order (feature 3)."""
    svc = data_service()
    d = parse_date(svc, date)
    names = [b.strip() for b in (bases or "").split("|") if b.strip()]
    try:
        return patrol.plan(svc, d, teams=teams, stops=stops, peat_weight=peat, bases=names,
                           province=province or None, indonesia_only=indonesia_only, max_km=max_km)
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))


class AreaRequest(BaseModel):
    geometry: dict = Field(..., description="GeoJSON Polygon, MultiPolygon, Feature or FeatureCollection (lon/lat)")
    date: Optional[str] = Field(None, description="YYYY-MM-DD; default latest")
    days: int = Field(30, ge=7, le=TIMELINE_MAX_DAYS, description="length of the trend series")


@app.post("/api/v1/area")
def area_summary(req: AreaRequest):
    """Own area of interest (feature 5): risk, alerts and hotspots inside a user polygon.

    Errors come back as 400 with detail {code, msg}; code is invalid, self_intersect, too_large or outside.
    """
    svc = data_service()
    d = parse_date(svc, req.date)
    try:
        return state["area"].summary(req.geometry, d, days=req.days)
    except AreaError as err:
        raise HTTPException(status_code=400, detail={"code": err.code, "msg": str(err)})


class SubscriptionIn(BaseModel):
    name: str = Field(..., max_length=80)
    chat_id: str = Field(..., max_length=40, description="numeric Telegram chat ID or @channelname")
    province: Optional[str] = Field("", description="empty = all of Kalimantan")
    min_level: str = Field("High", description="Medium, High or Critical")
    lang: str = Field("id", description="id or en")
    area: Optional[dict] = Field(None, description="{name, geometry}: an own area (feature 5) instead of a province")


class NotifyRun(BaseModel):
    date: Optional[str] = None
    send: bool = False
    sub_id: Optional[str] = None
    cell_id: Optional[str] = None


def notifier():
    data_service()
    return state["notify"]


@app.get("/api/v1/notify/status")
def notify_status(check: bool = Query(False, description="also ask Telegram for the bot name")):
    """Telegram notifications (feature 6): live when TELEGRAM_BOT_TOKEN is set, otherwise dry-run."""
    return notifier().status(check=check)


@app.get("/api/v1/notify/subscriptions")
def notify_subscriptions():
    n = notifier()
    return {"subscriptions": [n.public_sub(s) for s in n.subscriptions()]}


@app.post("/api/v1/notify/subscriptions")
def notify_add(sub: SubscriptionIn):
    n = notifier()
    try:
        return n.public_sub(n.add(sub.name, sub.chat_id, sub.province, sub.min_level, sub.lang, sub.area))
    except AreaError as err:
        raise HTTPException(status_code=400, detail={"code": err.code, "msg": str(err)})
    except NotifyError as err:
        raise HTTPException(status_code=400, detail=str(err))


@app.delete("/api/v1/notify/subscriptions/{sub_id}")
def notify_remove(sub_id: str):
    try:
        notifier().remove(sub_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="unknown subscription")
    return {"ok": True}


@app.post("/api/v1/notify/run")
def notify_run(req: NotifyRun):
    """Compose the alert messages for a date; with send=true deliver them through Telegram."""
    n = notifier()
    d = parse_date(n.svc, req.date)
    try:
        return n.run(d, send=req.send, sub_id=req.sub_id, cell_id=req.cell_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="unknown subscription")
    except NotifyError as err:
        raise HTTPException(status_code=400, detail=str(err))


@app.post("/api/v1/notify/test/{sub_id}")
def notify_test(sub_id: str):
    try:
        return notifier().test(sub_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="unknown subscription")
    except NotifyError as err:
        raise HTTPException(status_code=400, detail=str(err))


@app.get("/api/v1/notify/chats")
def notify_chats():
    """Chats that recently wrote to the bot, to find a chat ID (needs the token)."""
    try:
        return {"chats": notifier().chats()}
    except NotifyError as err:
        raise HTTPException(status_code=400, detail=str(err))


@app.get("/api/v1/notify/log")
def notify_log():
    return {"log": notifier().recent_log()}


@app.get("/api/v1/analog")
def analog(date: Optional[str] = Query(None, description="YYYY-MM-DD; default latest"),
           province: Optional[str] = Query(None, description="empty = all of Kalimantan"),
           top: int = Query(3, description="number of analog years, 1 to 10"),
           horizon: int = Query(60, description="outlook length in days: 30, 60 or 90")):
    """Analog-year finder (feature 7): past years with the most similar regional conditions and what followed."""
    svc = data_service()
    d = parse_date(svc, date)
    if horizon not in ANALOG_HORIZONS:
        raise HTTPException(status_code=400, detail=f"horizon must be one of {list(ANALOG_HORIZONS)}")
    try:
        return state["analog"].find(d, province=province or None, top=top, horizon=horizon)
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))


@app.get("/api/v1/sitrep")
def situation_report(date: Optional[str] = Query(None, description="YYYY-MM-DD; default latest"),
                     province: Optional[str] = Query(None, description="empty = all of Kalimantan")):
    """Daily situation report (feature 8): risk, alerts, hotspots, outlook and accuracy for one day."""
    svc = data_service()
    d = parse_date(svc, date)
    try:
        return sitrep.build(svc, d, province=province or None, analog=state.get("analog"))
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))


@app.get("/api/v1/scenario")
def scenario(date: Optional[str] = Query(None, description="start day YYYY-MM-DD; default latest"),
             days: int = Query(7, description="scenario length, 1 to 14 days"),
             rain: float = Query(1.0, description="rain multiplier, 0 (no rain) to 3"),
             temp: float = Query(0.0, description="temperature change, -3 to +5 degC"),
             rh: float = Query(0.0, description="humidity change, -30 to +20 percentage points"),
             wind: float = Query(1.0, description="wind multiplier, 0.5 to 3"),
             oni: Optional[float] = Query(None, description="fixed ONI value, -3 to 3; default observed")):
    """What-if: M1 and M2 on modified weather for the next days (see peatfire/scenario.py)."""
    svc = data_service()
    d = parse_date(svc, date)
    try:
        return state["scenario"].run(d, days=days, rain=rain, temp=temp, rh=rh, wind=wind, oni=oni)
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))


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
