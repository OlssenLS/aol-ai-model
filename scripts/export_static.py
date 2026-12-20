"""Export precomputed API snapshots to aol-ai-interface/static/static-api/ for static hosting.

Run from project root (after scripts/update_live.py + scripts/batch_predict.py when refreshing):
    .\\.venv\\Scripts\\python.exe scripts\\export_static.py
    cd aol-ai-interface && npm run build

The frontend automatically reads ./static-api/ when hosted on Vercel, Cloudflare Pages, or
GitHub Pages without a running Python backend.
"""
import argparse
import asyncio
import datetime as dt
import json
import math
import shutil
import sys
from pathlib import Path
from urllib.parse import quote

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from peatfire import api, patrol, sitrep  # noqa: E402
from peatfire.features import DC_CLASSES  # noqa: E402

OUT_DIR = ROOT / "aol-ai-interface" / "static" / "static-api"
EXAMPLES = ["2015-09-20", "2019-09-15", "2023-10-01", "2026-09-15"]
PRESETS = {
    "normal": {"days": 7, "rain": 1.0, "temp": 0.0, "rh": 0.0, "wind": 1.0, "oni": None},
    "dry": {"days": 7, "rain": 0.3, "temp": 0.5, "rh": -5.0, "wind": 1.0, "oni": None},
    "extreme": {"days": 7, "rain": 0.0, "temp": 1.5, "rh": -10.0, "wind": 1.3, "oni": 2.0},
    "wet": {"days": 7, "rain": 2.0, "temp": -0.5, "rh": 5.0, "wind": 1.0, "oni": None},
}


def sanitize(obj):
    if isinstance(obj, float):
        return obj if math.isfinite(obj) else None
    if isinstance(obj, dict):
        return {k: sanitize(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [sanitize(v) for v in obj]
    return obj


def write_json(path: Path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(sanitize(data), ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    path.write_text(text, encoding="utf-8")


def write_text(path: Path, text: str):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def safe_id(cell_id: str) -> str:
    return cell_id.replace("+", "p").replace("-", "m")


async def export_all(recent_days: int):
    async with api.lifespan(api.app):
        svc = api.state.get("data")
        if svc is None:
            raise SystemExit(api.state.get("data_error", "Prediction store missing."))

        if OUT_DIR.exists():
            shutil.rmtree(OUT_DIR)
        OUT_DIR.mkdir(parents=True, exist_ok=True)

        d_min = svc.date_min.date()
        d_max = svc.date_max.date()

        dates = set()
        # Recent window ending at latest date
        for delta in range(max(1, recent_days)):
            d = d_max - dt.timedelta(days=delta)
            if d >= d_min:
                dates.add(d)
        # Fire-season example dates (+ adjacent day so prev/next work around examples)
        valid_examples = []
        for s in EXAMPLES:
            d = dt.date.fromisoformat(s)
            if d_min <= d <= d_max:
                valid_examples.append(d)
                dates.add(d)
        sorted_dates = sorted(dates)
        date_strs = [d.isoformat() for d in sorted_dates]
        latest_str = d_max.isoformat()

        meta = svc.info()
        meta["static_mode"] = True
        meta["static_dates"] = date_strs
        meta["static_exported_at"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
        write_json(OUT_DIR / "meta.json", meta)
        write_json(OUT_DIR / "model_info.json", api.model_info())
        write_json(OUT_DIR / "patrol_bases.json", {"bases": patrol.BASES})

        key_dates = {d_max, *valid_examples}
        total_cells = 0

        for idx, d in enumerate(sorted_dates, 1):
            ds = d.isoformat()
            ts = pd.Timestamp(ds)
            print(f"[{idx}/{len(sorted_dates)}] exporting {ds}...")

            risk = svc.risk(ts)
            write_json(OUT_DIR / "risk" / f"{ds}.json", risk)
            write_json(OUT_DIR / "regions" / f"{ds}.json", svc.regions(ts, top=10))

            # Hotspots for day +1..+5
            hs = pd.Timestamp(d + dt.timedelta(days=1))
            he = pd.Timestamp(d + dt.timedelta(days=5))
            write_json(OUT_DIR / "hotspots" / f"{ds}.json", svc.hotspots(hs, he))

            # Default patrol plan
            write_json(
                OUT_DIR / "patrol" / f"{ds}.json",
                patrol.plan(svc, ts, teams=3, stops=5, peat_weight=True, bases=[], province=None, indonesia_only=True, max_km=300.0),
            )

            # Printable sitrep
            write_json(OUT_DIR / "sitrep" / f"{ds}.json", sitrep.build(svc, ts, province=None, analog=api.state.get("analog")))

            # Export downloads
            csv_body, _ = svc.export(ts, "csv")
            geo_body, _ = svc.export(ts, "geojson")
            write_text(OUT_DIR / "export" / f"{ds}.csv", csv_body)
            write_text(OUT_DIR / "export" / f"{ds}.geojson", geo_body)

            # Timeline windows
            tl_days = [30, 60, 90, 120] if d == d_max else [60]
            for n in tl_days:
                s = max(ts - pd.Timedelta(days=n - 1), svc.date_min)
                write_json(OUT_DIR / "timeline" / f"{ds}_{n}.json", svc.timeline(s, ts))

            # Alerts windows (province & min_level filtered client-side)
            al_days = [7, 14, 30, 60] if d in key_dates else [7]
            for n in al_days:
                write_json(OUT_DIR / "alerts" / f"{ds}_{n}.json", svc.alerts(ts, days=n, province=None, min_level=None))

            # Verification windows
            vf_days = [30, 60, 90, 180, 365] if d == d_max else [30]
            for n in vf_days:
                write_json(OUT_DIR / "verification" / f"{ds}_{n}.json", svc.verification(ts, days=n, province=None))

            # Analog horizons
            an_horizons = [30, 60, 90] if d == d_max else [60]
            for h in an_horizons:
                write_json(OUT_DIR / "analog" / f"{ds}_{h}.json", api.state["analog"].find(ts, province=None, top=3, horizon=h))

            # Scenario presets (only on latest + example dates to keep build fast and compact)
            if d in key_dates:
                for pname, cfg in PRESETS.items():
                    sc = api.state["scenario"].run(
                        ts,
                        days=cfg["days"],
                        rain=cfg["rain"],
                        temp=cfg["temp"],
                        rh=cfg["rh"],
                        wind=cfg["wind"],
                        oni=cfg["oni"],
                    )
                    write_json(OUT_DIR / "scenario" / f"{ds}_{pname}.json", sc)

            # Cell details: all cells on latest date, top 15 + active alerts on example dates, top 5 on other recent dates
            cells = risk["cells"]
            if d == d_max:
                chosen = [c["cell_id"] for c in cells]
            elif d in key_dates:
                ranked = sorted(cells, key=lambda c: c.get("p_hotspot", 0), reverse=True)
                ids = {c["cell_id"] for c in ranked[:15]}
                ids.update(c["cell_id"] for c in cells if c.get("alert"))
                chosen = sorted(ids)
            else:
                ranked = sorted(cells, key=lambda c: c.get("p_hotspot", 0), reverse=True)
                chosen = [c["cell_id"] for c in ranked[:5]]

            for cid in chosen:
                detail = svc.cell(cid, ts)
                write_json(OUT_DIR / "cells" / ds / f"{safe_id(cid)}.json", detail)
                total_cells += 1

        size_bytes = sum(p.stat().st_size for p in OUT_DIR.rglob("*") if p.is_file())
        print(f"Done: {len(sorted_dates)} dates, {total_cells} cell details, {size_bytes / 1024 / 1024:.2f} MB in {OUT_DIR}")


def main():
    ap = argparse.ArgumentParser(description="Export static JSON snapshots for Vercel / Cloudflare Pages / GitHub Pages")
    ap.add_argument("--recent-days", type=int, default=10, help="Number of most recent days to export (default: 10)")
    args = ap.parse_args()
    asyncio.run(export_all(args.recent_days))


if __name__ == "__main__":
    main()
