"""Canadian Fire Weather Index (FFMC, DMC, DC, ISI, BUI, FWI) on daily cell data.

Implementation: xclim.compute.fire.cffwis_indices (xclim 1.0).
Adaptation: CFFWIS is defined on noon observations. We have daily means only, so the
inputs are daily mean temperature, mean RH, mean wind and 24 h rain. Document this in the report.
"""
import numpy as np
import pandas as pd
import xarray as xr
from xclim.compute.fire import cffwis_indices

INDEX_NAMES = ["dc", "dmc", "ffmc", "isi", "bui", "fwi"]


def compute_fwi(df):
    """Return df with dc, dmc, ffmc, isi, bui, fwi columns. df needs cell_id, lat, date, tmean, prcp, wind, rh."""
    out = df.sort_values(["cell_id", "date"]).copy()
    cells = out["cell_id"].unique()
    dates = pd.DatetimeIndex(sorted(out["date"].unique()))

    def cube(col):
        wide = out.pivot(index="date", columns="cell_id", values=col).reindex(index=dates, columns=cells)
        return wide

    tas = cube("tmean")
    pr = cube("prcp")
    ws = cube("wind")
    hurs = cube("rh")
    lat_by_cell = out.drop_duplicates("cell_id").set_index("cell_id")["lat"].reindex(cells)

    def da(wide, units):
        arr = xr.DataArray(wide.values, dims=("time", "cell"),
                           coords={"time": dates, "cell": cells}, attrs={"units": units})
        return arr

    lat = xr.DataArray(lat_by_cell.values, dims="cell", coords={"cell": cells}, attrs={"units": "degrees_north"})
    dc, dmc, ffmc, isi, bui, fwi = cffwis_indices(
        tas=da(tas, "degC"),
        pr=da(pr, "mm/d"),
        sfcWind=da(ws, "m/s"),
        hurs=da(hurs, "%"),
        lat=lat,
    )

    res = []
    for name, arr in zip(INDEX_NAMES, [dc, dmc, ffmc, isi, bui, fwi]):
        long = arr.to_series().rename(name).reset_index()
        long = long.rename(columns={"time": "date", "cell": "cell_id"})
        res.append(long.set_index(["cell_id", "date"])[name])
    codes = pd.concat(res, axis=1).reset_index()

    out = out.merge(codes, on=["cell_id", "date"], how="left")
    return out
