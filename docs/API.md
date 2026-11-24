# Peat fire early warning API (v1)

Untuk backend Python. Tidak perlu notebook.

## Menjalankan

Dari folder project, dengan venv aktif:

```powershell
uvicorn peatfire.api:app --app-dir src --host 0.0.0.0 --port 8000
```

Cek hidup:

```
GET /health
-> {"status": "ok", "model_loaded": true}
```

Dokumentasi interaktif: `http://localhost:8000/docs`

## Endpoint

| Method | Path | Fungsi |
|---|---|---|
| GET | `/health` | Status server dan model |
| GET | `/api/v1/model/info` | Metrik, threshold, aturan alert, dan caveat |
| POST | `/api/v1/predict` | Prediksi M1, M2, dan M3 untuk daftar sel |

## Prakiraan BMKG untuk tampilan: `GET /api/v1/bmkg/forecast?adm4=31.71.03.1001`

Prakiraan per desa dari BMKG (suhu, kelembapan, hujan, angin, tutupan awan, cuaca). Hanya untuk tampilan. **Bukan input model**, karena prakiraan tidak punya riwayat. Respons selalu memuat `attribution`, dan BMKG wajib dicantumkan sebagai sumber di tampilan. Hasil di-cache 1 jam di server.

Kode `adm4` mengikuti kode wilayah BMKG (contoh: 31.71.03.1001 = Kemayoran, Jakarta Pusat). Cara cari kode desa ada di data.bmkg.go.id.

## Input: `POST /api/v1/predict`

```json
{
  "cells": [
    {
      "cell_id": "lat-2.25_lon113.25",
      "lat": -2.25,
      "lon": 113.25,
      "peat_frac": 40.0,
      "history": [
        {"date": "2025-06-01", "tmean": 26.4, "tmax": 31.2, "tmin": 22.8,
         "rh": 84.0, "prcp": 3.1, "wind": 1.2, "gwettop": 0.91},
        {"date": "2025-06-02", "...": "..."}
      ]
    }
  ]
}
```

Aturan input:

- `history` harian, berurutan, tanpa lubang lebih dari 3 hari. Celah kecil diisi interpolasi.
- Kirim minimal **90 hari** (dianjurkan 365). Dengan kurang dari 90 hari, hasil tetap dikembalikan tapi diberi `warnings`.
- Satuan: suhu °C, `rh` %, `prcp` mm/hari, `wind` m/s (2 m), `gwettop` 0 sampai 1.
- `peat_frac`: fraksi gambut Peat-ML dalam persen (0 sampai 100). Kalau tidak dikirim, dianggap 0.
- Maksimal 500 sel per permintaan.

Sumber data yang cocok dengan model: NASA POWER (harian, per titik sel 0.5 derajat). Lihat [README.md](../README.md).

## Output

```json
{
  "model_version": "v1",
  "predictions": [
    {
      "cell_id": "lat-2.25_lon113.25",
      "as_of": "2025-10-31",
      "risk_class_t_plus_3": "Low",
      "risk_probs_t_plus_3": {"Low": 0.99, "Medium": 0.008, "High": 0.001, "Critical": 0.001},
      "p_hotspot_5d": 0.1523,
      "alert": false,
      "top_drivers": [
        {"feature": "dc", "effect": "raises", "shap": 0.12}
      ],
      "forecast": [
        {"day": 1, "date": "2025-11-01", "dc": 24.45, "gwettop": 0.9129}
      ],
      "warnings": []
    }
  ]
}
```

Arti field:

- `risk_class_t_plus_3`: kelas risiko DC pada t+3. Ambang mengikuti kategori DC BMKG: DC 0 sampai 140 Low (basah), 141 sampai 260 Medium (lembap), 261 sampai 350 High (kering), di atas 350 Critical (sangat kering).
- `risk_level`: label untuk tampilan petugas. Low menjadi "Rendah", Medium "Sedang", dan High atau Critical menjadi "Tinggi".
- `p_hotspot_5d`: peluang adanya hotspot MODIS (confidence >= 30) di sel dalam 1 sampai 5 hari ke depan, sudah dikalibrasi.
- `alert`: `true` jika `p_hotspot_5d` >= threshold alert (lihat `/api/v1/model/info`).
- `top_drivers`: tiga fitur dengan pengaruh terbesar pada `p_hotspot_5d` (SHAP). `effect` menunjukkan arah.
- `forecast`: DC dan kelembapan permukaan untuk hari t+1 sampai t+5.
- `as_of`: tanggal hari terakhir di `history`.

## Contoh pemanggilan dari Python

```python
import requests

API = "http://localhost:8000"

def build_cell(cell_id, lat, lon, peat_frac, daily_rows):
    """daily_rows: list of dicts with date, tmean, tmax, tmin, rh, prcp, wind, gwettop."""
    return {"cell_id": cell_id, "lat": lat, "lon": lon, "peat_frac": peat_frac, "history": daily_rows}

body = {"cells": [build_cell("lat-2.25_lon113.25", -2.25, 113.25, 40.0, rows)]}
resp = requests.post(f"{API}/api/v1/predict", json=body, timeout=120)
resp.raise_for_status()
for p in resp.json()["predictions"]:
    print(p["cell_id"], p["risk_class_t_plus_3"], p["p_hotspot_5d"], p["alert"])
```

## Batasan yang harus disampaikan ke pengguna

- Resolusi 0.5 derajat (sekitar 55 km). Ini triase regional, bukan peringatan desa.
- Input harian: CFFWIS asli memakai pengamatan siang. Di sini dipakai rata-rata harian.
- Angin 2 m di pedalaman sangat kecil di MERRA-2, sehingga ISI dan FWI cenderung rendah. Itu alasan label M1 memakai DC.
- Di validasi, M1 tidak mengalahkan baseline persistence. Lihat `artifacts/v1/metrics.json`.
- Alert hanya memakai M2 dengan threshold anggaran 10% sel-hari. Aturan gerbang M1 dan gambut diuji dan tidak dipakai (lihat notebook 02).
