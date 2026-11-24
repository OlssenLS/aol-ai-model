"""Download MODIS standard-processing hotspots for Kalimantan from the FIRMS area API.

Reads the key from the FIRMS_MAP_KEY environment variable (never hard-code it).
Writes one CSV per year to data/raw/firms/. Idempotent: existing year files are skipped.
Standard library only.
"""
import datetime as dt
import os
import sys
import time
import urllib.request

SOURCE = "MODIS_SP"
# West, south, east, north. Approximate Kalimantan bounding box.
AREA = "108,-4.5,119.5,4.5"
DAY_RANGE = 5  # API maximum per request
START = dt.date(2015, 1, 1)
END = dt.date(2025, 12, 31)
OUT_DIR = os.path.join("data", "raw", "firms")
BASE = "https://firms.modaps.eosdis.nasa.gov/api/area/csv"


def fetch(key, date, retries=3):
    url = f"{BASE}/{key}/{SOURCE}/{AREA}/{DAY_RANGE}/{date.isoformat()}"
    last_err = None
    for attempt in range(1, retries + 1):
        try:
            with urllib.request.urlopen(url, timeout=120) as resp:
                return resp.read().decode("utf-8")
        except Exception as err:
            last_err = err
            time.sleep(5 * attempt)
    raise RuntimeError(f"failed {date}: {last_err}")


def main():
    key = os.environ.get("FIRMS_MAP_KEY")
    if not key:
        sys.exit("FIRMS_MAP_KEY is not set")
    os.makedirs(OUT_DIR, exist_ok=True)

    for year in range(START.year, END.year + 1):
        path = os.path.join(OUT_DIR, f"modis_sp_{year}.csv")
        if os.path.exists(path) and os.path.getsize(path) > 0:
            print(f"skip {year} (exists)", flush=True)
            continue

        # Drop a partial file from an interrupted run so rows are not duplicated.
        if os.path.exists(path + ".part"):
            os.remove(path + ".part")

        year_start = max(START, dt.date(year, 1, 1))
        year_end = min(END, dt.date(year, 12, 31))
        header = None
        rows = 0
        failed = []
        date = year_start
        while date <= year_end:
            try:
                text = fetch(key, date)
                lines = [ln for ln in text.splitlines() if ln.strip()]
                if lines:
                    if header is None:
                        header = lines[0]
                    rows += len(lines) - 1
                    # Keep data lines only; the header is written once per file.
                    body = lines[1:]
                    if body:
                        with open(path + ".part", "a", encoding="utf-8") as fh:
                            fh.write("\n".join(body) + "\n")
            except RuntimeError as err:
                failed.append(str(date))
                print(f"[FAIL] {err}", flush=True)
            date += dt.timedelta(days=DAY_RANGE)
            time.sleep(0.3)

        # Write header then the collected body; remove the temp file.
        part = path + ".part"
        if header is not None and os.path.exists(part):
            with open(part, "r", encoding="utf-8") as src, open(path, "w", encoding="utf-8") as dst:
                dst.write(header + "\n")
                dst.write(src.read())
            os.remove(part)
        print(f"year {year}: rows={rows} failed_windows={len(failed)}", flush=True)
        if failed:
            print(f"  failed starts: {failed}", flush=True)

    print("finished", flush=True)


if __name__ == "__main__":
    main()
