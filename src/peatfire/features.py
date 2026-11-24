"""Daily cell-level features and labels.

Rule: every feature at day t uses data from day t and earlier only (PRD D4).
Labels use data after t and are kept separate from features.
"""
import numpy as np
import pandas as pd
import xarray as xr

DRY_MM = 1.0        # a dry day has rain < 1 mm (PRD 4.1)
HOT_HORIZON = 5     # M2 looks at t+1..t+5 (PRD 4.2)
RISK_LEAD = 3       # M1 predicts the class at t+3 (PRD E1, option a)
ONI_LAG_MONTHS = 2  # ONI is a 3-month mean centred on month m-1, so it is complete only after month m-1 ends

# M1 classes come from the Drought Code (DC), not FWI. Reason: in this data the daily-mean FWI
# is almost always ~0 (calm 2 m wind in MERRA-2, daily means instead of noon values), so FWI
# cut-offs give a single class. DC tracks deep peat drying, which PRD 4.1 highlights.
# Thresholds follow the BMKG karhutla DC categories (basah, lembap, kering, sangat kering):
#   0-140 basah -> Low, 141-260 lembap -> Medium, 261-350 kering -> High, >350 sangat kering -> Critical
# Using BMKG's cut-offs keeps the classes consistent with the official source. Expect class imbalance;
# see the modelling notebook.
DC_BINS = [-np.inf, 141, 261, 351, np.inf]
DC_CLASSES = ["Low", "Medium", "High", "Critical"]


def add_rolling_features(df):
    """Weather-derived features per cell. df must be sorted by cell_id, date."""
    out = df.copy()
    g = out.groupby("cell_id", sort=False)

    # Consecutive dry days: a new run starts after every wet day.
    dry = out["prcp"] < DRY_MM
    run = (~dry).groupby(out["cell_id"], sort=False).cumsum()
    out["dry_days"] = dry.astype(int).groupby([out["cell_id"], run]).cumsum()

    for w in (7, 14, 30):
        out[f"rain_{w}d"] = g["prcp"].transform(lambda s: s.rolling(w, min_periods=1).sum())
    for w in (3, 7):
        out[f"rh_delta_{w}d"] = g["rh"].transform(lambda s: s - s.shift(w))
    out["rh_mean_7d"] = g["rh"].transform(lambda s: s.rolling(7, min_periods=1).mean())
    out["tmean_7d"] = g["tmean"].transform(lambda s: s.rolling(7, min_periods=1).mean())
    out["wind_7d"] = g["wind"].transform(lambda s: s.rolling(7, min_periods=1).mean())
    out["gwettop_7d"] = g["gwettop"].transform(lambda s: s.rolling(7, min_periods=1).mean())
    out["gwettop_trend_7d"] = g["gwettop"].transform(lambda s: s - s.shift(7))

    doy = out["date"].dt.dayofyear
    out["doy_sin"] = np.sin(2 * np.pi * doy / 365.25)
    out["doy_cos"] = np.cos(2 * np.pi * doy / 365.25)
    return out


def add_oni(df, oni):
    """Attach ONI using the value from ONI_LAG_MONTHS months earlier, which is known in advance."""
    out = df.copy()
    lagged = out["date"].dt.to_period("M") - ONI_LAG_MONTHS
    key = pd.DataFrame({"year": lagged.dt.year.values, "month": lagged.dt.month.values})
    out = pd.concat([out.reset_index(drop=True), key], axis=1)
    out = out.merge(oni, on=["year", "month"], how="left").drop(columns=["year", "month"])
    return out


def add_peat_fraction(df, peat):
    """Sample the Peat-ML fraction at each cell centre (nearest pixel). peat is an xarray DataArray."""
    lat = xr.DataArray(df["lat"].values, dims="cell")
    lon = xr.DataArray(df["lon"].values, dims="cell")
    out = df.copy()
    out["peat_frac"] = peat.sel(lat=lat, lon=lon, method="nearest").values
    return out


def add_labels(df, hotspots):
    """Attach M2 flag (hotspot in t+1..t+5) and M1 class (DC class at t+3). Needs a 'dc' column."""
    out = df.sort_values(["cell_id", "date"]).copy()

    counts = hotspots.groupby(["cell_id", "date"]).size().rename("hot").reset_index()
    out = out.merge(counts, on=["cell_id", "date"], how="left")
    out["hot"] = out["hot"].fillna(0)

    g = out.groupby("cell_id", sort=False)["hot"]
    future = sum(g.shift(-k) for k in range(1, HOT_HORIZON + 1))
    out["y_hotspot_5d"] = (future > 0).astype(float).where(future.notna())

    dc_future = out.groupby("cell_id", sort=False)["dc"].shift(-RISK_LEAD)
    out["y_risk_t3"] = pd.cut(dc_future, bins=DC_BINS, labels=DC_CLASSES, right=False)
    return out.drop(columns=["hot"])
