"""Build the cell-day modelling table from raw data.

Output: data/processed/cell_day.parquet
Steps: load -> land filter -> rolling weather features -> FWI -> ONI and peat -> labels.
"""
import os
import sys
import time

import pandas as pd
from global_land_mask import globe

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
from peatfire import ingest as g  # noqa: E402
from peatfire.features import (  # noqa: E402
    add_labels, add_oni, add_peat_fraction, add_rolling_features,
)
from peatfire.fwi import compute_fwi  # noqa: E402

OUT = os.path.join("data", "processed", "cell_day.parquet")


def log(msg):
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def main():
    t0 = time.time()
    power = g.load_power()
    log(f"power rows={len(power):,} cells={power.cell_id.nunique()}")

    land = globe.is_land(power["lat"].values, power["lon"].values)
    power = power[land].copy()
    log(f"land cells={power.cell_id.nunique()} rows={len(power):,}")

    # FWI needs complete daily inputs. Fill short gaps per cell, then drop the rest.
    power = power.sort_values(["cell_id", "date"])
    for col in ["tmean", "rh", "prcp", "wind", "gwettop"]:
        power[col] = power.groupby("cell_id")[col].transform(lambda s: s.interpolate(limit=3))
    power = power.dropna(subset=["tmean", "rh", "prcp", "wind"]).copy()
    log(f"after gap fill rows={len(power):,}")

    feats = add_rolling_features(power)
    log("rolling features done")

    fwi_df = compute_fwi(feats)
    log("FWI done")

    oni = g.load_oni()
    fwi_df = add_oni(fwi_df, oni)
    peat = g.load_peat_fraction()
    fwi_df = add_peat_fraction(fwi_df, peat)
    log("ONI and peat attached")

    hotspots = g.load_firms()
    labelled = add_labels(fwi_df, hotspots)
    log("labels done")

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    labelled.to_parquet(OUT, index=False)
    log(f"saved {OUT} rows={len(labelled):,} cols={labelled.shape[1]} secs={round(time.time()-t0)}")


if __name__ == "__main__":
    main()
