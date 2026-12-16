"""Place names for 0.5 degree cells.

Province / state: from official ADM1 boundaries (geoBoundaries, CC BY 4.0), precomputed per cell by
scripts/build_cell_regions.py into data/reference/cell_regions.csv. The cell centre decides.
Town: the nearest town from the list below inside that province, as an orientation aid for
officers (the UI calls it approximate). Coordinates are approximate town centres.

The grid is a box from 3.75 S to 4.25 N and 108.75 E to 119.25 E. Besides Kalimantan it touches
Sarawak, Sabah, Brunei and three cells on the west coast of Sulawesi (Sulawesi Barat).
Without the reference file, the province falls back to that of the nearest town.
"""
import math
import os

REGION_FILE = os.path.join("data", "reference", "cell_regions.csv")

# (town, province, country, lat, lon)
TOWNS = [
    # Kalimantan Barat
    ("Pontianak", "Kalimantan Barat", "ID", -0.03, 109.34),
    ("Singkawang", "Kalimantan Barat", "ID", 0.91, 108.98),
    ("Sambas", "Kalimantan Barat", "ID", 1.36, 109.30),
    ("Bengkayang", "Kalimantan Barat", "ID", 0.82, 109.48),
    ("Ngabang", "Kalimantan Barat", "ID", 0.38, 109.95),
    ("Sanggau", "Kalimantan Barat", "ID", 0.12, 110.59),
    ("Sekadau", "Kalimantan Barat", "ID", 0.03, 110.95),
    ("Sintang", "Kalimantan Barat", "ID", 0.07, 111.50),
    ("Nanga Pinoh", "Kalimantan Barat", "ID", -0.33, 111.74),
    ("Putussibau", "Kalimantan Barat", "ID", 0.84, 112.93),
    ("Sukadana", "Kalimantan Barat", "ID", -1.24, 109.96),
    ("Ketapang", "Kalimantan Barat", "ID", -1.85, 109.98),
    # Kalimantan Tengah
    ("Palangka Raya", "Kalimantan Tengah", "ID", -2.21, 113.92),
    ("Sampit", "Kalimantan Tengah", "ID", -2.54, 112.95),
    ("Pangkalan Bun", "Kalimantan Tengah", "ID", -2.68, 111.63),
    ("Sukamara", "Kalimantan Tengah", "ID", -2.63, 111.24),
    ("Nanga Bulik", "Kalimantan Tengah", "ID", -2.03, 111.18),
    ("Kuala Pembuang", "Kalimantan Tengah", "ID", -3.38, 112.55),
    ("Kasongan", "Kalimantan Tengah", "ID", -1.89, 113.40),
    ("Kuala Kurun", "Kalimantan Tengah", "ID", -1.11, 113.87),
    ("Pulang Pisau", "Kalimantan Tengah", "ID", -2.74, 114.25),
    ("Kuala Kapuas", "Kalimantan Tengah", "ID", -3.00, 114.39),
    ("Buntok", "Kalimantan Tengah", "ID", -1.71, 114.84),
    ("Muara Teweh", "Kalimantan Tengah", "ID", -0.95, 114.89),
    ("Puruk Cahu", "Kalimantan Tengah", "ID", -0.64, 114.57),
    ("Tamiang Layang", "Kalimantan Tengah", "ID", -2.05, 115.17),
    # Kalimantan Selatan
    ("Banjarmasin", "Kalimantan Selatan", "ID", -3.32, 114.59),
    ("Banjarbaru", "Kalimantan Selatan", "ID", -3.44, 114.83),
    ("Marabahan", "Kalimantan Selatan", "ID", -3.00, 114.75),
    ("Pelaihari", "Kalimantan Selatan", "ID", -3.80, 114.76),
    ("Kandangan", "Kalimantan Selatan", "ID", -2.78, 115.27),
    ("Barabai", "Kalimantan Selatan", "ID", -2.58, 115.38),
    ("Amuntai", "Kalimantan Selatan", "ID", -2.42, 115.25),
    ("Tanjung", "Kalimantan Selatan", "ID", -2.17, 115.38),
    ("Batulicin", "Kalimantan Selatan", "ID", -3.43, 116.00),
    ("Kotabaru", "Kalimantan Selatan", "ID", -3.24, 116.22),
    # Kalimantan Timur
    ("Tanah Grogot", "Kalimantan Timur", "ID", -1.91, 116.20),
    ("Balikpapan", "Kalimantan Timur", "ID", -1.27, 116.83),
    ("Samarinda", "Kalimantan Timur", "ID", -0.50, 117.15),
    ("Tenggarong", "Kalimantan Timur", "ID", -0.42, 116.99),
    ("Bontang", "Kalimantan Timur", "ID", 0.13, 117.50),
    ("Sangatta", "Kalimantan Timur", "ID", 0.50, 117.55),
    ("Sendawar", "Kalimantan Timur", "ID", -0.23, 115.70),
    ("Ujoh Bilang", "Kalimantan Timur", "ID", 0.75, 115.00),
    ("Tanjung Redeb", "Kalimantan Timur", "ID", 2.15, 117.49),
    # Kalimantan Utara
    ("Tanjung Selor", "Kalimantan Utara", "ID", 2.84, 117.37),
    ("Tarakan", "Kalimantan Utara", "ID", 3.30, 117.63),
    ("Malinau", "Kalimantan Utara", "ID", 3.58, 116.65),
    ("Nunukan", "Kalimantan Utara", "ID", 4.14, 117.66),
    ("Long Bawan", "Kalimantan Utara", "ID", 3.90, 115.70),
    ("Long Nawang", "Kalimantan Utara", "ID", 1.88, 114.88),
    # Sulawesi Barat (west coast of Sulawesi, inside the grid box)
    ("Mamuju", "Sulawesi Barat", "ID", -2.68, 118.89),
    ("Majene", "Sulawesi Barat", "ID", -3.54, 118.97),
    ("Pasangkayu", "Sulawesi Barat", "ID", -1.17, 119.37),
    # Malaysia and Brunei
    ("Kuching", "Sarawak", "MY", 1.55, 110.34),
    ("Sri Aman", "Sarawak", "MY", 1.24, 111.46),
    ("Sibu", "Sarawak", "MY", 2.29, 111.83),
    ("Kapit", "Sarawak", "MY", 2.02, 112.93),
    ("Belaga", "Sarawak", "MY", 2.70, 113.78),
    ("Bintulu", "Sarawak", "MY", 3.17, 113.04),
    ("Miri", "Sarawak", "MY", 4.40, 113.99),
    ("Marudi", "Sarawak", "MY", 4.18, 114.32),
    ("Lawas", "Sarawak", "MY", 4.85, 115.41),
    ("Tawau", "Sabah", "MY", 4.24, 117.89),
    ("Sipitang", "Sabah", "MY", 5.08, 115.55),
    ("Bandar Seri Begawan", "Brunei", "BN", 4.89, 114.94),
]


def _dist_km(lat1, lon1, lat2, lon2):
    """Great-circle distance in km (haversine)."""
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def place_for(lat, lon, province=None, country=None):
    """Town label for a cell. With a known province (from the boundary file) the nearest town in
    that province is used; otherwise the nearest town overall and its province."""
    pool = [t for t in TOWNS if t[1] == province] if province else []
    best = min(pool or TOWNS, key=lambda t: _dist_km(lat, lon, t[3], t[4]))
    return {
        "town": best[0],
        "province": province or best[1],
        "country": country or best[2],
        "town_km": round(_dist_km(lat, lon, best[3], best[4])),
    }
