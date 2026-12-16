"""Tests for the website layer: GET /api/v1/heatmap and the single Python server (peatfire.server).

They use a small synthetic prediction store and a stand-in predictor, so they need neither
data/predictions nor the trained models. Run from the project root:  python -m pytest -q tests/test_site.py
"""
import datetime as dt
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from peatfire import api, server, store  # noqa: E402
from peatfire.ingest import cell_id as make_cell_id  # noqa: E402
from peatfire.models import FEATURES  # noqa: E402
from peatfire.service import HEAT_CAP, DataService, heat_band, heat_breaks  # noqa: E402

THRESHOLD = 0.3324
DAYS = 60
LAST = pd.Timestamp("2026-12-10")
# (lat, lon, probability on the last day): one cell per heat-map band, plus the 0.9 extreme.
CELLS = [(-2.25, 113.75, 0.05), (-2.25, 114.25, 0.15), (-1.75, 113.75, 0.25),
         (-1.75, 114.25, 0.40), (-1.25, 113.75, 0.60), (-1.25, 114.25, 0.90)]


class FakePredictor:
    """The parts of Predictor that DataService touches while serving a risk layer."""
    threshold = THRESHOLD
    metrics = {}

    def m3_forecast(self, windows):
        return np.full((len(windows), 5, 2), 123.4, dtype=np.float32)


@pytest.fixture(scope="module")
def svc(tmp_path_factory):
    root = tmp_path_factory.mktemp("store")
    rng = np.random.default_rng(0)
    dates = pd.date_range(end=LAST, periods=DAYS, freq="D")

    cells = pd.DataFrame([{"cell_id": make_cell_id(la, lo), "lat": la, "lon": lo, "peat_frac": 40.0,
                           "town": "Palangkaraya", "province": "Kalimantan Tengah", "country": "ID",
                           "town_km": 20} for la, lo, _ in CELLS])

    rows, feats = [], []
    for (la, lo, p_last), cid in zip(CELLS, cells["cell_id"]):
        for i, d in enumerate(dates):
            p = p_last * (0.5 + 0.5 * i / (DAYS - 1))  # equals p_last on the last day
            rows.append({"cell_id": cid, "date": d, "risk": np.int8(min(3, int(p * 5))),
                         "p_low": 0.7, "p_medium": 0.2, "p_high": 0.07, "p_critical": 0.03,
                         "p_hot": np.float32(p), "alert": bool(p >= THRESHOLD)})
            f = {"cell_id": cid, "date": d, "lat": la, "lon": lo}
            f.update({name: float(rng.normal(100, 10)) for name in FEATURES})
            f["peat_frac"] = 40.0
            feats.append(f)
    pred = pd.DataFrame(rows)
    hot = pd.DataFrame({"date": [LAST - pd.Timedelta(days=2)], "cell_id": [cells["cell_id"][4]],
                        "lat": [-1.25], "lon": [113.75], "confidence": [80.0]})

    (root / "data" / "processed").mkdir(parents=True)
    (root / "data" / "predictions").mkdir(parents=True)
    pd.DataFrame(feats).to_parquet(root / store.HIST_FEATURES, index=False)
    pred.to_parquet(root / store.PRED_DAILY, index=False)
    cells.to_parquet(root / store.PRED_CELLS, index=False)
    hot.to_parquet(root / store.PRED_HOTSPOTS, index=False)
    store.write_meta({"last_run": "2026-12-11T00:00:00", "model_version": "v1", "date_min": str(dates[0].date()),
                      "date_max": str(LAST.date()), "live": True, "cells": len(cells),
                      "hotspots_max": str(LAST.date())}, root=str(root))
    return DataService(FakePredictor(), root=str(root))


@pytest.fixture()
def client(svc):
    api.state.clear()
    api.state.update(data=svc, predictor=FakePredictor())
    yield TestClient(server.app)
    api.state.clear()


# ----- heat-map scale -----

def test_heat_breaks_follow_the_alert_threshold():
    edges = heat_breaks(THRESHOLD)
    assert edges == [0.0, 0.10, 0.20, THRESHOLD, HEAT_CAP, 1.0]


def test_heat_breaks_fall_back_when_threshold_is_out_of_range():
    for thr in (0.05, 0.9):
        edges = heat_breaks(thr)
        assert edges == [0.0, 0.2, 0.4, 0.6, 0.8, 1.0]


def test_heat_band_edges():
    e = heat_breaks(THRESHOLD)
    assert heat_band(0.0, e) == 0 and heat_band(0.0999, e) == 0
    assert heat_band(0.10, e) == 1 and heat_band(0.1999, e) == 1
    assert heat_band(THRESHOLD - 1e-9, e) == 2
    assert heat_band(THRESHOLD, e) == 3          # the red band starts exactly at the alert threshold
    assert heat_band(HEAT_CAP, e) == 4 and heat_band(1.0, e) == 4


# ----- GET /api/v1/heatmap -----

def test_heatmap_is_geojson_with_one_square_per_cell(client):
    r = client.get("/api/v1/heatmap")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["type"] == "FeatureCollection"
    assert body["date"] == str(LAST.date())
    assert len(body["features"]) == len(CELLS) == body["meta"]["cells"]
    for f in body["features"]:
        ring = f["geometry"]["coordinates"][0]
        assert f["geometry"]["type"] == "Polygon" and len(ring) == 5 and ring[0] == ring[-1]
        lons, lats = [c[0] for c in ring], [c[1] for c in ring]
        assert round(max(lons) - min(lons), 6) == 0.5 and round(max(lats) - min(lats), 6) == 0.5
        p = f["properties"]
        assert p["lon"] == pytest.approx((max(lons) + min(lons)) / 2)
        assert p["lat"] == pytest.approx((max(lats) + min(lats)) / 2)


def test_heatmap_percentages_match_the_risk_layer(client):
    heat = {f["properties"]["cell_id"]: f["properties"] for f in client.get("/api/v1/heatmap").json()["features"]}
    risk = {c["cell_id"]: c for c in client.get("/api/v1/risk").json()["cells"]}
    assert heat.keys() == risk.keys()
    for cid, h in heat.items():
        assert h["probability_pct"] == pytest.approx(risk[cid]["p_hotspot"] * 100, abs=0.051)
        assert h["alert"] == risk[cid]["alert"]
        assert h["risk_level"] == risk[cid]["risk_level"]
    by_p = sorted(heat.values(), key=lambda h: h["probability_pct"])
    assert [h["probability_pct"] for h in by_p] == pytest.approx([5, 15, 25, 40, 60, 90], abs=0.1)


def test_darker_red_means_higher_probability(client):
    props = [f["properties"] for f in client.get("/api/v1/heatmap").json()["features"]]
    props.sort(key=lambda p: p["probability_pct"])
    bands = [p["band"] for p in props]
    assert bands == sorted(bands) and bands == [0, 1, 2, 3, 4, 4]   # one cell per band, 60% and 90% both dark red
    intensity = [p["intensity"] for p in props]
    assert intensity == sorted(intensity) and 0 <= intensity[0] and intensity[-1] == 1.0
    colors = [p["color"] for p in props]
    assert colors[0] == "#ffffb2" and colors[-1] == "#7f0000"
    # Green and blue channels fall as the colour gets redder: darker means a lower channel sum.
    sums = [sum(int(c[i:i + 2], 16) for i in (1, 3, 5)) for c in colors]
    assert sums == sorted(sums, reverse=True)


def test_heatmap_legend_is_contiguous_and_marks_alert_bands(client):
    body = client.get("/api/v1/heatmap").json()
    legend = body["legend"]
    assert len(legend) == 5
    assert legend[0]["min_pct"] == 0 and legend[-1]["max_pct"] == 100
    for a, b in zip(legend, legend[1:]):
        assert a["max_pct"] == b["min_pct"]
    assert [b["alert"] for b in legend] == [False, False, False, True, True]
    assert body["meta"]["alert_threshold_pct"] == pytest.approx(THRESHOLD * 100, abs=0.05)
    for f in body["features"]:
        assert f["properties"]["color"] == legend[f["properties"]["band"]]["color"]
        assert f["properties"]["alert"] == (f["properties"]["band"] >= 3)


def test_heatmap_meta_and_disclaimer(client):
    body = client.get("/api/v1/heatmap").json()
    m = body["meta"]
    assert m["max_probability_pct"] == pytest.approx(90.0, abs=0.1)
    assert m["mean_probability_pct"] == pytest.approx(np.mean([c[2] for c in CELLS]) * 100, abs=0.1)
    assert m["counts"]["alert"] == 3 and m["grid_deg"] == 0.5
    assert set(body["disclaimer"]) == {"id", "en"} and "hotspot" in body["disclaimer"]["id"]


def test_heatmap_date_parameter_and_errors(client):
    early = str((LAST - pd.Timedelta(days=DAYS - 1)).date())
    r = client.get(f"/api/v1/heatmap?date={early}")
    assert r.status_code == 200 and r.json()["date"] == early
    assert max(f["properties"]["probability_pct"] for f in r.json()["features"]) < 50   # earlier days are milder
    assert client.get("/api/v1/heatmap?date=2020-01-01").status_code == 404
    assert client.get("/api/v1/heatmap?date=not-a-date").status_code == 404   # same handling as /api/v1/risk


def test_heatmap_is_cacheable_for_a_few_minutes(client):
    r = client.get("/api/v1/heatmap")
    assert r.headers["cache-control"] == "public, max-age=300"
    assert client.get("/api/v1/risk").headers["cache-control"] == "no-store"


def test_heatmap_without_prediction_store_is_503():
    api.state.clear()
    api.state["data_error"] = "prediction store missing; run: python scripts/batch_predict.py"
    r = TestClient(server.app).get("/api/v1/heatmap")
    api.state.clear()
    assert r.status_code == 503 and "batch_predict" in r.json()["detail"]


# ----- the Python server replaces the Node one -----

@pytest.fixture()
def site(tmp_path, svc):
    web = tmp_path / "public"
    (web / "assets").mkdir(parents=True)
    (web / "index.html").write_text("<html><title>SiagaGambut</title></html>", encoding="utf-8")
    (web / "dev.html").write_text("<html>dev</html>", encoding="utf-8")
    (web / "assets" / "app.js").write_text("console.log('ok');", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("do not serve", encoding="utf-8")
    app = server.install(FastAPI(), web_dir=str(web))
    api.state.clear()
    api.state.update(data=svc, predictor=FakePredictor())
    yield TestClient(app)
    api.state.clear()


def test_server_serves_dashboard_files(site):
    r = site.get("/")
    assert r.status_code == 200 and "SiagaGambut" in r.text and r.headers["content-type"].startswith("text/html")
    assert site.get("/dev.html").status_code == 200
    js = site.get("/assets/app.js")
    assert js.status_code == 200 and "javascript" in js.headers["content-type"]
    assert js.headers["cache-control"] == "no-cache" and js.headers["x-content-type-options"] == "nosniff"
    assert site.get("/missing.html").status_code == 404


def test_server_does_not_leak_files_outside_the_web_folder(site):
    for path in ("/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/assets/../../secret.txt"):
        r = site.get(path)
        assert "do not serve" not in r.text, path


def test_server_unknown_api_path_is_json_404_and_api_is_never_cached(site):
    r = site.get("/api/nope")
    assert r.status_code == 404 and r.json() == {"detail": "Not found"}
    assert r.headers["cache-control"] == "no-store"
    assert site.get("/api/health").headers["cache-control"] == "no-store"


def test_server_health_keeps_the_shape_the_dev_console_reads(site):
    d = site.get("/api/health").json()
    assert d["interface"] == "ok" and d["model_api_url"] == "in-process"
    assert d["model_api"]["status"] == "ok" and d["model_api"]["model_loaded"] is True


def test_server_without_web_folder_still_serves_the_api(tmp_path):
    app = server.install(FastAPI(), web_dir=str(tmp_path / "does-not-exist"))
    api.state.clear()
    r = TestClient(app).get("/api/health")
    assert r.status_code == 200
    assert TestClient(app).get("/").status_code == 404


def test_server_install_is_idempotent(tmp_path):
    app = FastAPI()
    server.install(app, web_dir=str(tmp_path))
    n = len(app.routes)
    server.install(app, web_dir=str(tmp_path))
    assert len(app.routes) == n


def test_legacy_paths_point_at_the_same_handlers_as_v1():
    handlers = {r.path: r.endpoint for r in server.app.routes if hasattr(r, "endpoint")}
    assert handlers["/api/model/info"] is api.model_info is handlers["/api/v1/model/info"]
    assert handlers["/api/predict"] is api.predict is handlers["/api/v1/predict"]
    assert handlers["/api/bmkg/forecast"] is api.bmkg_forecast is handlers["/api/v1/bmkg/forecast"]
    assert "/api/v1/heatmap" in handlers


def test_legacy_predict_forwards_to_the_predictor(site):
    class Stub(FakePredictor):
        def predict(self, cells):
            return [{"cell_id": c["cell_id"], "p_hotspot_5d": 0.5} for c in cells]
    api.state["predictor"] = Stub()
    hist = [{"date": "2026-01-01", "tmean": 26, "tmax": 31, "tmin": 22, "rh": 80, "prcp": 1, "wind": 1, "gwettop": 0.9}]
    body = {"cells": [{"cell_id": "lat-2.25_lon113.75", "lat": -2.25, "lon": 113.75, "history": hist}]}
    r = site.post("/api/predict", json=body)
    assert r.status_code == 200 and r.json()["predictions"][0]["cell_id"] == "lat-2.25_lon113.75"


# ----- synthetic test weather -----

def test_synthetic_returns_a_predict_ready_cell(site):
    d = site.get("/api/test-data/synthetic?lat=-2.1&lon=113.9&days=120&peat_frac=40&end=2026-12-01").json()
    assert d["source"] == "synthetic:normal"
    c = d["cell"]
    assert c["cell_id"] == "lat-2.25_lon113.75" and (c["lat"], c["lon"]) == (-2.25, 113.75) and c["peat_frac"] == 40
    h = c["history"]
    assert len(h) == 120 and h[-1]["date"] == "2026-11-30"
    dates = [dt.date.fromisoformat(x["date"]) for x in h]
    assert all((b - a).days == 1 for a, b in zip(dates, dates[1:]))
    for row in h:
        assert 0 <= row["rh"] <= 100 and row["prcp"] >= 0 and row["wind"] >= 0 and 0 <= row["gwettop"] <= 1
        assert row["tmin"] < row["tmean"] < row["tmax"]
    # the payload goes straight into POST /api/predict
    api.state["predictor"].predict = lambda cells: [{"cell_id": cells[0]["cell_id"]}]
    r = site.post("/api/predict", json={"cells": [c]})
    assert r.status_code == 200


def test_synthetic_scenarios_differ_in_the_expected_direction(site):
    def tail(scn):
        h = site.get(f"/api/test-data/synthetic?days=120&end=2026-12-01&scenario={scn}").json()["cell"]["history"][-30:]
        return {k: float(np.mean([r[k] for r in h])) for k in ("rh", "prcp", "gwettop", "tmean")}
    normal, dry, wet = tail("normal"), tail("dry"), tail("wet")
    assert dry["rh"] < normal["rh"] - 10 and dry["gwettop"] < normal["gwettop"] - 0.2 and dry["prcp"] < normal["prcp"]
    assert dry["tmean"] > normal["tmean"] + 2
    assert wet["prcp"] > normal["prcp"] and wet["gwettop"] > normal["gwettop"]


def test_synthetic_is_deterministic_and_validates_input(site):
    a = site.get("/api/test-data/synthetic?end=2026-12-01").json()
    b = site.get("/api/test-data/synthetic?end=2026-12-01").json()
    assert a == b
    assert len(site.get("/api/test-data/synthetic?days=5").json()["cell"]["history"]) == 30      # clamped to 30..400
    assert len(site.get("/api/test-data/synthetic?days=9999").json()["cell"]["history"]) == 400
    assert site.get("/api/test-data/synthetic?scenario=bogus").json()["source"] == "synthetic:normal"
    assert site.get("/api/test-data/synthetic?lat=95").status_code == 400
    assert site.get("/api/test-data/synthetic?lon=-181").status_code == 400
    assert site.get("/api/test-data/synthetic?end=2026-13-45").status_code == 400


# ----- NASA POWER helper -----

POWER_HEAD = ("-BEGIN HEADER-\nNASA/POWER Source Native Resolution Daily Data\n-END HEADER-\n"
              "YEAR,DOY,T2M,T2M_MAX,T2M_MIN,RH2M,PRECTOTCORR,WS2M,GWETTOP\n")


def power_csv(rows):
    return POWER_HEAD + "\n".join(",".join(str(v) for v in r) for r in rows) + "\n"


def test_parse_power_csv_cleans_and_limits():
    text = power_csv([
        (2026, 1, 26.0, 31.0, 22.0, 80.0, 2.0, 1.2, 0.9),
        (2026, 2, -999, -999, -999, -999, -999, -999, -999),   # missing day: dropped
        (2026, 3, 26.5, 31.5, 22.5, 101.5, -0.3, 1.0, 1.2),    # out-of-range values are clamped
        (2026, 4, 27.0, 32.0, 23.0, 70.0, 0.0, 2.0, 0.5),
        (2026, 5, 27.0, 32.0, 23.0, 70.0, 0.0, 2.0, -999),     # one missing value drops the whole day
    ])
    rows = server.parse_power_csv(text, 365)
    assert [r["date"] for r in rows] == ["2026-01-01", "2026-01-03", "2026-01-04"]
    assert rows[1]["rh"] == 100 and rows[1]["prcp"] == 0 and rows[1]["gwettop"] == 1
    assert server.parse_power_csv(text, 2)[0]["date"] == "2026-01-03"
    assert server.parse_power_csv(power_csv([(2024, 366, 26, 31, 22, 80, 1, 1, 0.9)]), 5)[0]["date"] == "2024-12-31"


def test_parse_power_csv_rejects_unexpected_formats():
    with pytest.raises(ValueError, match="YEAR header"):
        server.parse_power_csv("hello\nworld\n", 10)
    with pytest.raises(ValueError, match="Missing column GWETTOP"):
        server.parse_power_csv("YEAR,DOY,T2M,T2M_MAX,T2M_MIN,RH2M,PRECTOTCORR,WS2M\n2026,1,1,1,1,1,1,1\n", 10)


class FakeResponse:
    def __init__(self, status=200, text=""):
        self.status_code, self.text = status, text


def test_nasa_power_endpoint_snaps_to_the_cell_and_builds_the_request(site, monkeypatch):
    seen = {}

    def fake_get(url, params=None, timeout=None):
        seen.update(url=url, params=params, timeout=timeout)
        return FakeResponse(200, power_csv([(2026, d, 26, 31, 22, 80, 1.0, 1.0, 0.9) for d in range(1, 41)]))
    monkeypatch.setattr(server.requests, "get", fake_get)

    d = site.get("/api/test-data/nasa-power?lat=-2.1&lon=113.9&days=30&end=2026-02-20&peat_frac=120").json()
    assert d["source"] == "NASA POWER" and d["snapped_from"] == {"lat": -2.1, "lon": 113.9}
    assert d["cell"]["cell_id"] == "lat-2.25_lon113.75" and d["cell"]["peat_frac"] == 100
    assert len(d["cell"]["history"]) == 30 and d["cell"]["history"][-1]["date"] == "2026-02-09"
    p = seen["params"]
    assert seen["url"].startswith("https://power.larc.nasa.gov/") and seen["timeout"] == 30
    assert (p["latitude"], p["longitude"], p["format"], p["community"]) == ("-2.25", "113.75", "CSV", "AG")
    assert p["end"] == "20260220" and p["start"] == "20260107"      # 30 days + 14 spare days before the end
    assert p["parameters"] == "T2M,T2M_MAX,T2M_MIN,RH2M,PRECTOTCORR,WS2M,GWETTOP"


def test_nasa_power_endpoint_reports_upstream_problems_as_502(site, monkeypatch):
    monkeypatch.setattr(server.requests, "get", lambda *a, **k: FakeResponse(500, "boom"))
    r = site.get("/api/test-data/nasa-power")
    assert r.status_code == 502 and "500" in r.json()["detail"]

    def down(*a, **k):
        raise server.requests.ConnectionError("no route")
    monkeypatch.setattr(server.requests, "get", down)
    r = site.get("/api/test-data/nasa-power")
    assert r.status_code == 502 and "no route" in r.json()["detail"]

    monkeypatch.setattr(server.requests, "get", lambda *a, **k: FakeResponse(200, power_csv([(2026, 1, -999, -999, -999, -999, -999, -999, -999)])))
    assert site.get("/api/test-data/nasa-power").status_code == 502

    monkeypatch.setattr(server.requests, "get", lambda *a, **k: FakeResponse(200, "<html>maintenance</html>"))
    assert site.get("/api/test-data/nasa-power").status_code == 502
    assert site.get("/api/test-data/nasa-power?lat=100").status_code == 400
