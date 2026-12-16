"""Assign each 0.5 degree cell to its province / state from official ADM1 boundaries.

Source: geoBoundaries gbOpen ADM1 (simplified) for Indonesia, Malaysia and Brunei, CC BY 4.0.
The cell centre decides the province. Centres that fall in the sea take the nearest province.
Writes data/reference/cell_regions.csv (small, committed), which store.cell_table() reads.

Run from the project root:  python scripts/build_cell_regions.py
"""
import json
import math
import os
import sys

import numpy as np
import pandas as pd
import requests
from matplotlib.path import Path

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "src"))
from peatfire.regions import REGION_FILE  # noqa: E402

RAW = os.path.join(ROOT, "data", "raw", "boundaries")
API = "https://www.geoboundaries.org/api/current/gbOpen/{iso}/ADM1/"
COUNTRY = {"IDN": "ID", "MYS": "MY", "BRN": "BN"}
# geoBoundaries uses English names; the dashboard uses the local names.
NAMES = {
    "West Kalimantan": "Kalimantan Barat",
    "Central Kalimantan": "Kalimantan Tengah",
    "South Kalimantan": "Kalimantan Selatan",
    "East Kalimantan": "Kalimantan Timur",
    "North Kalimantan": "Kalimantan Utara",
    "West Sulawesi": "Sulawesi Barat",
    "Central Sulawesi": "Sulawesi Tengah",
    "South Sulawesi": "Sulawesi Selatan",
    "Bangka-Belitung Islands": "Kepulauan Bangka Belitung",
    "Riau Islands": "Kepulauan Riau",
}


def download(iso):
    os.makedirs(RAW, exist_ok=True)
    path = os.path.join(RAW, f"{iso}-ADM1.geojson")
    if not os.path.exists(path):
        meta = requests.get(API.format(iso=iso), timeout=60).json()
        data = requests.get(meta["simplifiedGeometryGeoJSON"], timeout=120)
        data.raise_for_status()
        with open(path, "wb") as fh:
            fh.write(data.content)
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def rings(geom):
    """Exterior rings of a Polygon or MultiPolygon as (n, 2) lon/lat arrays."""
    polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
    return [np.asarray(p[0], dtype=float) for p in polys]


def km(lat1, lon1, lat2, lon2):
    """Vectorised haversine distance in km."""
    p1, p2 = np.radians(lat1), np.radians(lat2)
    a = np.sin((p2 - p1) / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(np.radians(lon2 - lon1) / 2) ** 2
    return 2 * 6371.0 * np.arcsin(np.sqrt(a))


def main():
    cells = pd.read_parquet(os.path.join(ROOT, "data", "processed", "cell_day.parquet"),
                            columns=["cell_id", "lat", "lon"]).drop_duplicates("cell_id")
    lat0, lat1 = cells["lat"].min() - 2, cells["lat"].max() + 2
    lon0, lon1 = cells["lon"].min() - 2, cells["lon"].max() + 2

    regions = []  # (province, country, [rings])
    for iso, cc in COUNTRY.items():
        for f in download(iso)["features"]:
            rs = [r for r in rings(f["geometry"])
                  if r[:, 1].max() >= lat0 and r[:, 1].min() <= lat1 and r[:, 0].max() >= lon0 and r[:, 0].min() <= lon1]
            if not rs:
                continue
            name = "Brunei" if iso == "BRN" else NAMES.get(f["properties"]["shapeName"], f["properties"]["shapeName"])
            regions.append((name, cc, rs))
    print("regions near the grid:", sorted({r[0] for r in regions}))

    out = []
    for c in cells.itertuples(index=False):
        hit = None
        for name, cc, rs in regions:
            if any(Path(r).contains_point((c.lon, c.lat)) for r in rs):
                hit = (name, cc, "inside")
                break
        if hit is None:  # centre in the sea: nearest province by distance to its boundary vertices
            best = min(regions, key=lambda reg: min(km(c.lat, c.lon, r[:, 1], r[:, 0]).min() for r in reg[2]))
            hit = (best[0], best[1], "nearest")
        out.append({"cell_id": c.cell_id, "province": hit[0], "country": hit[1], "match": hit[2]})

    df = pd.DataFrame(out).sort_values("cell_id")
    os.makedirs(os.path.dirname(os.path.join(ROOT, REGION_FILE)), exist_ok=True)
    df.to_csv(os.path.join(ROOT, REGION_FILE), index=False)
    print(df.groupby(["country", "province"]).size().to_string())
    print("centres in the sea (nearest province):", int((df["match"] == "nearest").sum()))
    print("saved", REGION_FILE)


if __name__ == "__main__":
    main()
