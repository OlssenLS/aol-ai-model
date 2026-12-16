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


@pytest.mark.skipif(not (ROOT / "data" / "predictions" / "meta.json").exists(),
                    reason="prediction store not built (python scripts/batch_predict.py)")
def test_dashboard_endpoints():
    from fastapi.testclient import TestClient
    os.environ["PEATFIRE_ARTIFACTS"] = str(ART)
    os.environ["PEATFIRE_ROOT"] = str(ROOT)
    from peatfire.api import app

    d = "2019-09-15"
    with TestClient(app) as client:
        meta = client.get("/api/v1/meta").json()
        assert meta["cells"] == 223 and meta["date_min"] <= d <= meta["date_max"]

        risk = client.get("/api/v1/risk", params={"date": d}).json()
        assert risk["sample"] == "validation"
        assert len(risk["cells"]) == 223
        assert sum(risk["counts"][k] for k in ("Rendah", "Sedang", "Tinggi")) == 223
        c0 = risk["cells"][0]
        assert c0["risk_level"] in ("Rendah", "Sedang", "Tinggi")
        assert 0.0 <= c0["p_hotspot"] <= 1.0
        # The action level is never below Medium when the alert fires.
        assert all(c["action_level"] != "Low" for c in risk["cells"] if c["alert"])

        cell = client.get(f"/api/v1/cells/{c0['cell_id']}", params={"date": d}).json()
        assert len(cell["drivers"]) == 5 and len(cell["outlook"]) == 5
        assert abs(sum(cell["risk_probs"].values()) - 1.0) < 0.01
        assert len(cell["trend"]["dates"]) == 60

        alerts = client.get("/api/v1/alerts", params={"date": d, "days": 7}).json()
        assert alerts["count"] == len(alerts["alerts"]) > 0
        keys = [(a["cell_id"], a["first_date"]) for a in alerts["alerts"]]
        assert len(keys) == len(set(keys))  # one card per episode

        hi = client.get("/api/v1/alerts", params={"date": d, "province": "Kalimantan Tengah",
                                                   "min_level": "High"}).json()
        assert all(a["province"] == "Kalimantan Tengah" and a["level"] in ("High", "Critical") for a in hi["alerts"])

        reg = client.get("/api/v1/regions/summary", params={"date": d}).json()
        assert sum(p["cells"] for p in reg["provinces"]) == 223

        hot = client.get("/api/v1/hotspots", params={"start": "2019-09-16", "end": "2019-09-20"}).json()
        assert hot["count"] > 0 and len(hot["points"][0]) == 3

        csv = client.get("/api/v1/export", params={"date": d, "format": "csv"})
        assert csv.status_code == 200 and csv.text.count("\n") == 224
        geo = client.get("/api/v1/export", params={"date": d, "format": "geojson"}).json()
        assert len(geo["features"]) == 223

        assert client.get("/api/v1/risk", params={"date": "1999-01-01"}).status_code == 404
        assert client.get("/api/v1/cells/nope", params={"date": d}).status_code == 404


@pytest.mark.skipif(not (ROOT / "data" / "predictions" / "meta.json").exists(),
                    reason="prediction store not built (python scripts/batch_predict.py)")
def test_scenario_engine():
    """What-if: no change reproduces the stored features and predictions; drier weather raises risk."""
    from fastapi.testclient import TestClient
    from peatfire.models import FEATURES
    from peatfire.scenario import ScenarioEngine
    os.environ["PEATFIRE_ARTIFACTS"] = str(ART)
    os.environ["PEATFIRE_ROOT"] = str(ROOT)
    from peatfire.api import app, state

    with TestClient(app) as client:
        svc = state["data"]
        eng = ScenarioEngine(svc)
        d, H = pd.Timestamp("2019-08-20"), 7

        # Array features for the baseline equal the stored training-pipeline features.
        ids, hist, st, lat, base, oni, source = eng._inputs(d, H)
        assert source == "observed" and len(ids) == 223
        X = eng._features(d, H, hist, st, lat, base, oni).reshape(len(ids), H, len(FEATURES))
        for i, cid in enumerate(ids[:40]):
            dates, ref = svc.feat_arr[cid]
            j = int(np.searchsorted(dates, np.datetime64(d)))
            assert np.allclose(X[i], ref[j + 1: j + 1 + H], rtol=1e-4, atol=1e-3), cid

        r = client.get("/api/v1/scenario", params={"date": d.date().isoformat(), "days": H}).json()
        end = svc.pred[svc.pred["date"] == pd.Timestamp(r["end_date"])].set_index("cell_id")
        for c in r["cells"]:
            assert abs(c["base"]["p_hotspot"] - float(end.loc[c["cell_id"], "p_hot"])) < 1e-3
            assert c["base"] == c["scen"] and c["dp"] == 0.0
        assert r["counts"]["base"]["alert"] == int(end["alert"].sum())

        dry = client.get("/api/v1/scenario", params={"date": "2019-08-20", "days": 14, "rain": 0}).json()
        wet = client.get("/api/v1/scenario", params={"date": "2019-08-20", "days": 14, "rain": 2}).json()
        assert dry["series"]["scen"]["dc_mean"][-1] > dry["series"]["base"]["dc_mean"][-1]
        assert dry["series"]["scen"]["p_mean"][-1] > dry["series"]["base"]["p_mean"][-1]
        assert wet["series"]["scen"]["dc_mean"][-1] < wet["series"]["base"]["dc_mean"][-1]
        assert len(dry["dates"]) == 14 and len(dry["cells"][0]["series"]["p_scen"]) == 14

        latest = client.get("/api/v1/scenario", params={"days": 5}).json()
        assert latest["baseline"] == "recent" and latest["date"] == svc.date_max.date().isoformat()

        assert client.get("/api/v1/scenario", params={"days": 30}).status_code == 400
        assert client.get("/api/v1/scenario", params={"rain": -1}).status_code == 400
        assert client.get("/api/v1/scenario", params={"date": "1999-01-01"}).status_code == 404


@pytest.mark.skipif(not (ROOT / "data" / "predictions" / "meta.json").exists(),
                    reason="prediction store not built (python scripts/batch_predict.py)")
def test_timeline_matches_daily_layer():
    """Time-lapse frames carry the same values as the single-day map layer."""
    from fastapi.testclient import TestClient
    os.environ["PEATFIRE_ARTIFACTS"] = str(ART)
    os.environ["PEATFIRE_ROOT"] = str(ROOT)
    from peatfire.api import app

    with TestClient(app) as client:
        tl = client.get("/api/v1/timeline", params={"end": "2019-09-15", "days": 30}).json()
        assert tl["start"] == "2019-08-17" and len(tl["dates"]) == 30
        assert len(tl["p"]) == len(tl["risk"]) == len(tl["alert"]) == len(tl["dc"]) == len(tl["hot"]) == 30
        assert all(len(row) == len(tl["cells"]) == 223 for row in tl["p"])

        k = tl["dates"].index("2019-09-10")
        risk = client.get("/api/v1/risk", params={"date": "2019-09-10"}).json()
        by = {c["cell_id"]: c for c in risk["cells"]}
        for i, cid in enumerate(tl["cells"]):
            c = by[cid]
            assert abs(tl["p"][k][i] - c["p_hotspot"] * 100) <= 0.51
            assert tl["alert"][k][i] == int(c["alert"])
            assert abs(tl["dc"][k][i] - c["dc"]) <= 0.51
        assert tl["counts"]["alerts"][k] == risk["counts"]["alert"]

        hot = client.get("/api/v1/hotspots", params={"start": "2019-09-10", "end": "2019-09-10"}).json()
        assert tl["counts"]["hotspots"][k] == hot["count"]
        assert len(tl["hot"][k]) == min(hot["count"], 500)

        assert client.get("/api/v1/timeline", params={"days": 500}).status_code == 422
        assert client.get("/api/v1/timeline", params={"end": "1999-01-01"}).status_code == 404


@pytest.mark.skipif(not (ROOT / "data" / "predictions" / "meta.json").exists(),
                    reason="prediction store not built (python scripts/batch_predict.py)")
def test_patrol_plan():
    """Patrol plan: capacity, no duplicates, Indonesia only, chosen posts, best route order."""
    import itertools
    from fastapi.testclient import TestClient
    from peatfire.patrol import km
    os.environ["PEATFIRE_ARTIFACTS"] = str(ART)
    os.environ["PEATFIRE_ROOT"] = str(ROOT)
    from peatfire.api import app

    with TestClient(app) as client:
        r = client.get("/api/v1/patrol", params={"date": "2019-09-15", "teams": 4, "stops": 6}).json()
        stops = [s for tm in r["teams"] for s in tm["stops"]]
        assert len(r["teams"]) == 4 and all(len(tm["stops"]) <= 6 for tm in r["teams"])
        assert len({s["cell_id"] for s in stops}) == len(stops) == r["covered_cells"] == 24
        assert all(s["province"] not in ("Sarawak", "Sabah", "Brunei") for s in stops)
        assert all(s["p_hotspot"] >= r["min_p"] for s in stops)
        assert r["covered_alerts"] == sum(s["alert"] for s in stops) <= r["area_alerts"]
        for tm in r["teams"]:
            b = tm["base"]
            assert all(km(b["lat"], b["lon"], s["lat"], s["lon"]) <= 300 for s in tm["stops"])
            assert abs(sum(s["leg_km"] for s in tm["stops"]) - tm["total_km"]) < 0.5
            # The route order is optimal for small teams (checked by brute force).
            pts = [(s["lat"], s["lon"]) for s in tm["stops"]]

            def length(order):
                prev, tot = (b["lat"], b["lon"]), 0.0
                for i in order:
                    tot += float(km(prev[0], prev[1], pts[i][0], pts[i][1]))
                    prev = pts[i]
                return tot
            best = min(length(o) for o in itertools.permutations(range(len(pts))))
            assert tm["total_km"] <= best + 0.5

        kt = client.get("/api/v1/patrol", params={"date": "2019-09-15", "teams": 2, "stops": 5,
                                                   "province": "Kalimantan Tengah", "bases": "Palangka Raya"}).json()
        assert kt["teams"][0]["base"]["town"] == "Palangka Raya" and kt["teams"][0]["base"]["auto"] is False
        assert all(s["province"] == "Kalimantan Tengah" for tm in kt["teams"] for s in tm["stops"])

        assert len(client.get("/api/v1/patrol/bases").json()["bases"]) > 40
        assert client.get("/api/v1/patrol", params={"bases": "Atlantis"}).status_code == 400
        assert client.get("/api/v1/patrol", params={"teams": 0}).status_code == 400


def test_bmkg_adm4_format():
    from peatfire.bmkg import valid_adm4
    assert valid_adm4("31.71.03.1001")
    assert not valid_adm4("31.71.03")
    assert not valid_adm4("Kemayoran")


def test_verification_matches_test_metrics():
    import json
    from fastapi.testclient import TestClient
    os.environ["PEATFIRE_ARTIFACTS"] = str(ART)
    os.environ["PEATFIRE_ROOT"] = str(ROOT)
    from peatfire.api import app, state

    ref = next(v["test_alert"] for v in json.loads((ART / "metrics.json").read_text()).values()
               if isinstance(v, dict) and "test_alert" in v)
    with TestClient(app) as client:
        svc = state["data"]
        # The whole test period (2020-2025) reproduces the offline test metrics exactly.
        tot = svc.verification(pd.Timestamp("2025-12-31"), days=2192)["totals"]
        assert abs(tot["recall"] - ref["recall"]) < 1e-3
        assert abs(tot["precision"] - ref["precision"]) < 1e-3
        assert abs(tot["alert_rate"] - ref["alert_rate"]) < 1e-3

        r = client.get("/api/v1/verification", params={"end": "2019-09-30", "days": 30}).json()
        t = r["totals"]
        assert t["tp"] + t["fp"] + t["fn"] + t["tn"] == t["n"] > 0
        assert sum(x or 0 for x in r["daily"]["tp"]) == t["tp"]
        assert sum(p["tp"] for p in r["provinces"]) == t["tp"]
        assert r["pending_days"] == 0
        kt = client.get("/api/v1/verification", params={"end": "2019-09-30", "days": 30,
                                                        "province": "Kalimantan Tengah"}).json()
        assert 0 < kt["totals"]["n"] < t["n"]

        alerts = client.get("/api/v1/alerts", params={"date": "2019-09-15", "days": 7}).json()
        eps = alerts["alerts"]
        assert eps and all(e["outcome"] in ("verified", "unverified", "pending") for e in eps)
        assert all((e["outcome"] == "verified") == (e["outcome_hotspots"] > 0) for e in eps)

        assert client.get("/api/v1/verification", params={"days": 3}).status_code == 422
        assert client.get("/api/v1/verification", params={"end": "1999-01-01"}).status_code == 404


def test_area_of_interest():
    from fastapi.testclient import TestClient
    from peatfire import area as A
    os.environ["PEATFIRE_ARTIFACTS"] = str(ART)
    os.environ["PEATFIRE_ROOT"] = str(ROOT)
    from peatfire.api import app, state

    # Geometry: a cell-sized square overlaps exactly one cell; clipped pieces add up to the polygon area.
    sq = lambda la, lo, h=0.25: [[lo - h, la - h], [lo + h, la - h], [lo + h, la + h], [lo - h, la + h], [lo - h, la - h]]
    one, _ = A.parse({"type": "Polygon", "coordinates": [sq(-1.75, 113.75)]})
    assert A.overlap_km2(one, -1.75, 113.75) == pytest.approx(A.area_km2(one), rel=1e-9)
    assert A.overlap_km2(one, -1.75, 114.25) == 0
    tri, _ = A.parse({"type": "Polygon", "coordinates": [[[113.1, -2.9], [114.9, -2.2], [113.6, -0.6], [113.1, -2.9]],
                                                          [[113.6, -2.0], [113.8, -1.6], [113.9, -2.1], [113.6, -2.0]]]})
    pieces = sum(A.overlap_km2(tri, la, lo) for la in np.arange(-3.25, 0, 0.5) for lo in np.arange(112.75, 115.5, 0.5))
    assert pieces == pytest.approx(A.area_km2(tri), rel=5e-3)
    pts = np.array([[113.75, -1.9], [113.3, -2.0], [114.8, -1.0]])   # in the hole, inside, outside
    assert A.contains(tri, pts[:, 0], pts[:, 1]).tolist() == [False, True, False]
    with pytest.raises(A.AreaError) as e:
        A.parse({"type": "Polygon", "coordinates": [[[113, -1], [114, -2], [114, -1], [113, -2], [113, -1]]]})
    assert e.value.code == "self_intersect"

    d = "2019-09-15"
    ids = ["lat-1.75_lon113.75", "lat-2.25_lon113.75"]
    with TestClient(app) as client:
        svc = state["data"]
        geo = {"type": "FeatureCollection", "features": [
            {"type": "Feature", "properties": {"name": "Uji"},
             "geometry": {"type": "MultiPolygon", "coordinates": [[sq(svc.cell_info[c]["lat"], svc.cell_info[c]["lon"])] for c in ids]}}]}
        r = client.post("/api/v1/area", json={"geometry": geo, "date": d, "days": 30}).json()
        assert r["name"] == "Uji" and sorted(c["cell_id"] for c in r["cells"]) == ids
        assert all(c["cell_frac"] == pytest.approx(1.0, abs=1e-3) for c in r["cells"]) and r["coverage"] == 1.0
        layer = {c["cell_id"]: c for c in client.get("/api/v1/risk", params={"date": d}).json()["cells"]}
        w = {c["cell_id"]: c["overlap_km2"] for c in r["cells"]}
        exp = sum(w[c] * layer[c]["p_hotspot"] for c in ids) / sum(w.values())
        assert r["now"]["p_mean"] == pytest.approx(exp, abs=1e-4)
        assert r["now"]["alert_cells"] == sum(layer[c]["alert"] for c in ids)
        dd = pd.Timestamp(d)
        hot = svc.hot[(svc.hot["date"] > dd - pd.Timedelta(days=30)) & (svc.hot["date"] <= dd) & svc.hot["cell_id"].isin(ids)]
        assert r["hotspots"]["window_total"] == sum(r["series"]["hotspots"]) == len(hot)
        assert len(r["series"]["dates"]) == 30 and r["series"]["dates"][-1] == d
        assert {a["cell_id"] for a in r["alerts"]} <= set(ids)

        bad = lambda g: client.post("/api/v1/area", json={"geometry": g, "date": d})
        assert bad({"type": "Point", "coordinates": [113, -2]}).json()["detail"]["code"] == "invalid"
        assert bad({"type": "Polygon", "coordinates": [sq(-7.75, 110.25)]}).json()["detail"]["code"] == "outside"
        assert bad({"type": "Polygon", "coordinates": [sq(-7.75, 110.25)]}).status_code == 400
        assert client.post("/api/v1/area", json={"geometry": geo, "days": 3}).status_code == 422


def test_telegram_notifications(tmp_path):
    """Feature 6 against a local fake Bot API: nothing goes to Telegram."""
    import json as _json
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer
    from fastapi.testclient import TestClient
    from peatfire.notify import Notifier, NotifyError, Telegram

    calls, fail = [], {"on": False}

    class Fake(BaseHTTPRequestHandler):
        def do_POST(self):
            body = _json.loads(self.rfile.read(int(self.headers["Content-Length"])) or b"{}")
            calls.append((self.path, body))
            if fail["on"]:
                out = {"ok": False, "description": "Bad Request: chat not found"}
            elif self.path.endswith("/getMe"):
                out = {"ok": True, "result": {"username": "siaga_test_bot"}}
            elif self.path.endswith("/getUpdates"):
                out = {"ok": True, "result": [{"message": {"chat": {"id": 123456789, "type": "private", "first_name": "Uji"}}}]}
            else:
                out = {"ok": True, "result": {"message_id": len(calls)}}
            data = _json.dumps(out).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *a):
            pass

    srv = HTTPServer(("127.0.0.1", 0), Fake)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_port}"
    token = "123:SECRET-TOKEN"

    os.environ["PEATFIRE_ARTIFACTS"] = str(ART)
    os.environ["PEATFIRE_ROOT"] = str(ROOT)
    os.environ["PEATFIRE_NOTIFY_DIR"] = str(tmp_path / "api")
    from peatfire.api import app, state
    try:
        with TestClient(app) as client:
            svc = state["data"]
            n = Notifier(svc, root=str(tmp_path / "n"), telegram=Telegram(token=token, base=base), public_url="http://x")
            kt = n.add("Posko Kalteng", "123456789", province="Kalimantan Tengah", min_level="High")
            sq = [[113.5, -3.0], [114.5, -3.0], [114.5, -2.0], [113.5, -2.0], [113.5, -3.0]]
            ar = n.add("Area uji", "-1001234567890", min_level="Critical", lang="en",
                       area={"name": "Kotak", "geometry": {"type": "Polygon", "coordinates": [sq]}})
            for bad in [dict(chat_id="abc"), dict(chat_id="12345", province="Atlantis"), dict(chat_id="12345", min_level="Low")]:
                with pytest.raises(NotifyError):
                    n.add("x", **{"province": "", **bad})

            d = pd.Timestamp("2019-09-15")
            dry = n.run(d)
            assert not calls and dry["mode"] == "dry_run"
            res = {r["sub"]["id"]: r for r in dry["results"]}
            active = [a for a in svc.alerts(d, days=60)["alerts"] if a["status"] == "active"]
            exp_kt = {a["cell_id"] for a in active if a["province"] == "Kalimantan Tengah" and a["level"] in ("High", "Critical")}
            assert set(res[kt["id"]]["cells"]) == exp_kt and res[kt["id"]]["status"] == "dry_run"
            assert "Kalimantan Tengah" in res[kt["id"]]["text"] and len(res[kt["id"]]["text"]) <= 4000
            assert res[ar["id"]]["text"].startswith("SiagaGambut: peat-fire alert")
            assert all(a in n._area_cell_ids(ar) for a in res[ar["id"]]["cells"])

            sent = n.run(d, send=True)
            msgs = [b for p, b in calls if p.endswith("/sendMessage")]
            assert len(msgs) == sum(r["status"] == "sent" for r in sent["results"]) >= 1
            assert {m["chat_id"] for m in msgs} <= {"123456789", "-1001234567890"}
            assert all(p.startswith(f"/bot{token}/") for p, _ in calls)
            # Same day again: every episode was already sent.
            again = n.run(d, send=True)
            assert all(r["status"] == "nothing_new" for r in again["results"])
            # Next day: only episodes that started after the first run.
            nxt = n.run(d + pd.Timedelta(days=1))
            old = set(res[kt["id"]]["cells"])
            assert not old & set({r["sub"]["id"]: r for r in nxt["results"]}[kt["id"]]["cells"])

            fail["on"] = True
            err = n.run(d + pd.Timedelta(days=2), send=True)
            assert all(r["status"] in ("error", "nothing_new") for r in err["results"])
            assert all(token not in (r.get("error") or "") for r in err["results"])
            with pytest.raises(NotifyError) as e:
                n.test(kt["id"])
            assert token not in str(e.value)
            fail["on"] = False
            assert n.chats() == [{"chat_id": "123456789", "type": "private", "title": "Uji"}]
            assert n.status(check=True)["bot"] == "siaga_test_bot"
            with pytest.raises(NotifyError):
                Notifier(svc, root=str(tmp_path / "z"), telegram=Telegram(token="")).run(d, send=True)

            # HTTP API (no token in this process -> dry-run).
            st = client.get("/api/v1/notify/status").json()
            assert st["mode"] in ("dry_run", "live") and "token" not in _json.dumps(st).lower()
            r = client.post("/api/v1/notify/subscriptions", json={"name": "A", "chat_id": "987654321", "province": "Kalimantan Barat"})
            assert r.status_code == 200 and r.json()["chat"] == "…4321" and "chat_id" not in r.json()
            assert client.post("/api/v1/notify/subscriptions", json={"name": "A", "chat_id": "x"}).status_code == 400
            assert client.post("/api/v1/notify/subscriptions", json={"name": "A", "chat_id": "987654321",
                                "area": {"name": "j", "geometry": {"type": "Polygon", "coordinates": [[[110, -8], [110.5, -8], [110.5, -7.5], [110, -8]]]}}}).json()["detail"]["code"] == "outside"
            run = client.post("/api/v1/notify/run", json={"date": "2019-09-15"}).json()
            assert run["mode"] == "dry_run" and len(run["results"]) == 1
            sid = r.json()["id"]
            assert client.delete(f"/api/v1/notify/subscriptions/{sid}").json()["ok"]
            assert client.delete(f"/api/v1/notify/subscriptions/{sid}").status_code == 404
            assert "987654321" not in (tmp_path / "api" / "subscriptions.json").read_text()
    finally:
        srv.shutdown()
        os.environ.pop("PEATFIRE_NOTIFY_DIR", None)


def test_analog_years():
    from fastapi.testclient import TestClient
    from peatfire.analog import PRE_DAYS, SEARCH_DAYS
    os.environ["PEATFIRE_ARTIFACTS"] = str(ART)
    os.environ["PEATFIRE_ROOT"] = str(ROOT)
    from peatfire.api import app, state

    with TestClient(app) as client:
        svc = state["data"]
        r = client.get("/api/v1/analog", params={"date": "2019-09-15", "horizon": 60}).json()
        years = [y["year"] for y in r["years"]]
        assert 2019 not in years and len(years) == len(set(years)) >= 10
        sims = [y["similarity"] for y in r["years"]]
        assert sims == sorted(sims, reverse=True) and r["analogs"] == r["years"][:3]
        assert all(abs(y["offset_days"]) <= SEARCH_DAYS for y in r["years"])
        assert len(r["charts"]["days"]) == PRE_DAYS + 60 + 1 == len(r["charts"]["current"]["dc"])

        # Regional state = peat-weighted mean DC of all cells on that day.
        f = svc.cells.assign(w=0.2 + svc.cells["peat_frac"].clip(0, 100) / 100)
        d = pd.Timestamp("2019-09-15")
        dc = {cid: g.loc[d, "dc"] for cid, g in svc.feat_by_cell.items() if d in g.index}
        exp = sum(f.loc[c, "w"] * v for c, v in dc.items()) / sum(f.loc[c, "w"] for c in dc)
        assert r["state"]["dc"] == pytest.approx(exp, abs=0.06)

        # Follow-up hotspots = archive count in the 60 days after the matching day.
        top = r["analogs"][0]
        t = pd.Timestamp(top["date"])
        n = ((svc.hot["date"] > t) & (svc.hot["date"] <= t + pd.Timedelta(days=60))).sum()
        assert top["after"]["hot_60"] == n
        actual = ((svc.hot["date"] > d) & (svc.hot["date"] <= d + pd.Timedelta(days=60))).sum()
        assert r["actual_after"]["hot_60"] == actual

        eng = state["analog"]

        kt = client.get("/api/v1/analog", params={"date": "2019-09-15", "province": "Kalimantan Tengah"}).json()
        assert kt["n_cells"] < r["n_cells"] and kt["province"] == "Kalimantan Tengah"
        assert client.get("/api/v1/analog", params={"horizon": 45}).status_code == 400
        assert client.get("/api/v1/analog", params={"province": "Atlantis"}).status_code == 400
        assert client.get("/api/v1/analog", params={"date": "1999-01-01"}).status_code == 404

    # Leave-one-out skill on a reduced set (full run: scripts/eval_analog.py).
    sys.path.insert(0, str(ROOT / "scripts"))
    from eval_analog import evaluate
    res, _ = evaluate(eng, years=range(2015, 2026), days=["08-15", "09-15"])
    assert res["spearman_60"] > 0.5 and res["logmae_60"] < res["logmae_clim_60"]


def test_situation_report():
    from fastapi.testclient import TestClient
    os.environ["PEATFIRE_ARTIFACTS"] = str(ART)
    os.environ["PEATFIRE_ROOT"] = str(ROOT)
    from peatfire.api import app, state

    d = "2019-09-15"
    with TestClient(app) as client:
        svc = state["data"]
        r = client.get("/api/v1/sitrep", params={"date": d}).json()
        risk = client.get("/api/v1/risk", params={"date": d}).json()
        assert {k: r["today"][k] for k in ("Rendah", "Sedang", "Tinggi", "alert")} == risk["counts"]
        assert r["today"]["cells"] == len(risk["cells"]) == len(r["map"])
        prev = client.get("/api/v1/risk", params={"date": "2019-09-14"}).json()
        assert r["yesterday"]["alert"] == prev["counts"]["alert"]
        # Active alerts = cells with an alert today; new = episodes that start today.
        assert r["alerts"]["active"] == risk["counts"]["alert"]
        assert r["alerts"]["new"] == sum(a["first_date"] == d for a in svc.active_episodes(pd.Timestamp(d)))
        assert len(r["alerts"]["list"]) + r["alerts"]["more"] == r["alerts"]["active"]
        assert sum(r["alerts"]["by_level"].values()) == r["alerts"]["active"]
        # New alerts are always listed even when they rank below the cut; the list stays in severity order.
        lst = r["alerts"]["list"]
        assert len(lst) == min(25, r["alerts"]["active"])
        assert sum(a["first_date"] == d for a in lst) == r["alerts"]["new"]
        rank = {"Medium": 1, "High": 2, "Critical": 3}
        keys = [(-rank[a["level"]], -a["p_peak"]) for a in lst]
        assert keys == sorted(keys)
        dd = pd.Timestamp(d)
        h = svc.hot
        assert r["hotspots"]["last7"] == int(((h["date"] > dd - pd.Timedelta(days=7)) & (h["date"] <= dd)).sum())
        ver = client.get("/api/v1/verification", params={"end": d, "days": 30}).json()
        assert r["verification"]["recall"] == ver["totals"]["recall"]
        an = client.get("/api/v1/analog", params={"date": d, "horizon": 30}).json()
        assert [y["year"] for y in r["analog"]["years"]] == [y["year"] for y in an["analogs"]]
        assert len(r["dc_forecast"]) == 5

        kt = client.get("/api/v1/sitrep", params={"date": d, "province": "Kalimantan Tengah"}).json()
        assert kt["today"]["cells"] < r["today"]["cells"]
        assert all(a["province"] == "Kalimantan Tengah" for a in kt["alerts"]["list"])
        assert [p["province"] for p in kt["provinces"]] == ["Kalimantan Tengah"]
        latest = client.get("/api/v1/sitrep").json()
        assert latest["date"] == svc.date_max.date().isoformat()
        assert client.get("/api/v1/sitrep", params={"province": "Atlantis"}).status_code == 400
        assert client.get("/api/v1/sitrep", params={"date": "1999-01-01"}).status_code == 404
