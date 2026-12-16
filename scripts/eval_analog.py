"""Leave-one-out check of the analog-year finder (feature 7).

For dry-season dates 2015-2025 the outlook (median hotspots after the top-3 analog days; the query
year is never a candidate) is compared with the hotspots that really followed.

    python scripts/eval_analog.py
"""
import os
import sys

import numpy as np
import pandas as pd
from scipy.stats import spearmanr

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(ROOT, "src"))
os.chdir(ROOT)

from peatfire.analog import AnalogEngine  # noqa: E402
from peatfire.infer import Predictor  # noqa: E402
from peatfire.service import DataService  # noqa: E402

DAYS = ["07-01", "08-01", "08-15", "09-01", "09-15", "10-01"]


def evaluate(eng, years=range(2015, 2026), days=DAYS):
    rows = []
    for year in years:
        for md in days:
            r = eng.find(pd.Timestamp(f"{year}-{md}"), horizon=60)
            row = {"date": f"{year}-{md}"}
            for hz in (30, 60):
                k = f"hot_{hz}"
                row[f"actual_{hz}"] = r["actual_after"][k]
                row[f"analog_{hz}"] = float(np.median([y["after"][k] for y in r["analogs"] if y["after"][k] is not None]))
                row[f"clim_{hz}"] = float(np.median([y["after"][k] for y in r["years"] if y["after"][k] is not None]))
            rows.append(row)
    df = pd.DataFrame(rows)
    out = {"n": len(df)}
    lmae = lambda a, b: float(np.mean(np.abs(np.log1p(a) - np.log1p(b))))
    for hz in (30, 60):
        out[f"spearman_{hz}"] = float(spearmanr(df[f"actual_{hz}"], df[f"analog_{hz}"]).correlation)
        out[f"logmae_{hz}"] = lmae(df[f"actual_{hz}"], df[f"analog_{hz}"])
        out[f"logmae_clim_{hz}"] = lmae(df[f"actual_{hz}"], df[f"clim_{hz}"])
    return out, df


if __name__ == "__main__":
    svc = DataService(Predictor(os.path.join("artifacts", "v1")), root=ROOT)
    res, df = evaluate(AnalogEngine(svc))
    for k, v in res.items():
        print(f"{k}: {v:.3f}" if isinstance(v, float) else f"{k}: {v}")
