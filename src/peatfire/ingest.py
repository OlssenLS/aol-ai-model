"""Load raw sources from data/raw into tidy pandas tables."""
import glob
import io
import os
import re

import numpy as np
import pandas as pd

RAW = os.path.join("data", "raw")
GRID_RES = 0.5
POWER_MISSING = -999.0
CONF_MIN = 30  # MODIS nominal-or-high confidence (C >= 30), see MODIS C6 guide Table 10


def cell_id(lat, lon):
    """Stable id for a 0.5 degree cell, named by its centre point."""
    return f"lat{lat:+.2f}_lon{lon:.2f}"


def snap_to_centre(lat, lon):
    """Map coordinates to the centre of the 0.5 degree cell that contains them."""
    lat_c = np.floor(lat / GRID_RES) * GRID_RES + GRID_RES / 2
    lon_c = np.floor(lon / GRID_RES) * GRID_RES + GRID_RES / 2
    return lat_c, lon_c


def load_power(raw_dir=os.path.join(RAW, "nasa_power")):
    """Load every NASA POWER cell CSV into one long table with one row per cell per day."""
    frames = []
    for path in sorted(glob.glob(os.path.join(raw_dir, "*.csv"))):
        name = os.path.basename(path)[:-4]
        m = re.match(r"lat(?P<lat>[+-][\d.]+)_lon(?P<lon>[\d.]+)", name)
        lat, lon = float(m.group("lat")), float(m.group("lon"))
        with open(path, encoding="utf-8") as fh:
            lines = fh.readlines()
        start = next(i for i, ln in enumerate(lines) if ln.startswith("YEAR,"))
        df = pd.read_csv(io.StringIO("".join(lines[start:])))
        df = df.replace(POWER_MISSING, np.nan)
        # POWER daily files give YEAR and day-of-year (DOY), not month and day.
        df["date"] = pd.to_datetime(df["YEAR"].astype(str), format="%Y") + pd.to_timedelta(df["DOY"] - 1, unit="D")
        df["cell_id"] = cell_id(lat, lon)
        df["lat"], df["lon"] = lat, lon
        frames.append(df.drop(columns=["YEAR", "DOY"]))
    out = pd.concat(frames, ignore_index=True)
    return out.rename(columns={
        "T2M": "tmean", "T2M_MAX": "tmax", "T2M_MIN": "tmin", "RH2M": "rh",
        "PRECTOTCORR": "prcp", "WS2M": "wind", "GWETTOP": "gwettop", "GWETROOT": "gwetroot",
    }).sort_values(["cell_id", "date"]).reset_index(drop=True)


def load_firms(raw_dir=os.path.join(RAW, "firms")):
    """Load MODIS hotspots. Keep only detections with confidence >= CONF_MIN."""
    frames = [pd.read_csv(p) for p in sorted(glob.glob(os.path.join(raw_dir, "modis_sp_*.csv")))]
    df = pd.concat(frames, ignore_index=True)
    df["date"] = pd.to_datetime(df["acq_date"])
    df = df[df["confidence"] >= CONF_MIN].copy()
    lat_c, lon_c = snap_to_centre(df["latitude"].values, df["longitude"].values)
    df["cell_id"] = [cell_id(a, b) for a, b in zip(lat_c, lon_c)]
    return df[["date", "cell_id", "latitude", "longitude", "confidence", "frp", "daynight"]]


def load_oni(path=os.path.join(RAW, "oni", "oni.ascii.txt")):
    """NOAA ONI monthly index as a table keyed by (year, month)."""
    df = pd.read_csv(path, sep=r"\s+")
    month = {"DJF": 1, "JFM": 2, "FMA": 3, "MAM": 4, "AMJ": 5, "MJJ": 6,
             "JJA": 7, "JAS": 8, "ASO": 9, "SON": 10, "OND": 11, "NDJ": 12}
    df["month"] = df["SEAS"].map(month)
    return df.rename(columns={"YR": "year", "ANOM": "oni"})[["year", "month", "oni"]]


def load_peat_fraction(path=os.path.join(RAW, "peat", "Peat-ML_global_peatland_extent.nc")):
    """Return the Peat-ML fraction grid as an xarray DataArray (needs xarray and netCDF4)."""
    import xarray as xr
    ds = xr.open_dataset(path)
    var = max(ds.data_vars, key=lambda v: ds[v].ndim)
    return ds[var]
