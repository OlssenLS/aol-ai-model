"""Download NASA POWER daily point data for a 0.5 degree grid over Kalimantan.

Idempotent: cells whose CSV already exists are skipped.
Standard library only, so it runs with any Python 3.
"""
import os
import time
import urllib.parse
import urllib.request

OUT_DIR = os.path.join("data", "raw", "nasa_power")
START, END = "20150101", "20251231"
PARAMS = "T2M,T2M_MAX,T2M_MIN,RH2M,PRECTOTCORR,WS2M,GWETTOP,GWETROOT"
BASE = "https://power.larc.nasa.gov/api/temporal/daily/point"

# Approximate Kalimantan bounding box, cell centres every 0.5 degrees.
LON_CENTRES = [108.75 + 0.5 * i for i in range(22)]  # 108.75 .. 119.25
LAT_CENTRES = [-4.25 + 0.5 * j for j in range(18)]   # -4.25 .. 4.25


def fetch(lon, lat, retries=3):
    query = urllib.parse.urlencode({
        "parameters": PARAMS,
        "community": "AG",
        "longitude": f"{lon:.2f}",
        "latitude": f"{lat:.2f}",
        "start": START,
        "end": END,
        "format": "CSV",
    })
    url = f"{BASE}?{query}"
    last_err = None
    for attempt in range(1, retries + 1):
        try:
            with urllib.request.urlopen(url, timeout=180) as resp:
                return resp.read().decode("utf-8")
        except Exception as err:  # network or HTTP error
            last_err = err
            time.sleep(5 * attempt)
    raise RuntimeError(f"failed lon={lon} lat={lat}: {last_err}")


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    total = len(LON_CENTRES) * len(LAT_CENTRES)
    done = failed = skipped = 0
    for lat in LAT_CENTRES:
        for lon in LON_CENTRES:
            cell_id = f"lat{lat:+.2f}_lon{lon:.2f}"
            path = os.path.join(OUT_DIR, f"{cell_id}.csv")
            if os.path.exists(path) and os.path.getsize(path) > 0:
                skipped += 1
                continue
            try:
                text = fetch(lon, lat)
                with open(path, "w", encoding="utf-8", newline="") as fh:
                    fh.write(text)
                done += 1
            except RuntimeError as err:
                failed += 1
                print(f"[FAIL] {err}", flush=True)
            time.sleep(1)  # be polite to the API
            print(f"progress: {done + skipped + failed}/{total}", flush=True)
    print(f"finished: downloaded={done} skipped={skipped} failed={failed}", flush=True)


if __name__ == "__main__":
    main()
