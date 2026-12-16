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
| GET | `/health` | Status server, model, dan kesegaran data |
| GET | `/api/v1/model/info` | Metrik, threshold, aturan alert, dan caveat |
| POST | `/api/v1/predict` | Prediksi M1, M2, dan M3 untuk daftar sel |
| GET | `/api/v1/meta` | Rentang tanggal, umur data, `stale`, threshold, daftar provinsi |
| GET | `/api/v1/risk?date=` | Layer peta: 223 sel untuk satu tanggal (kelas, p, alert, DC, prakiraan DC 5 hari) |
| GET | `/api/v1/heatmap?date=` | Layer peta panas untuk website: GeoJSON persegi 0,5° dengan `probability_pct`, warna siap pakai, legenda, dan disclaimer |
| GET | `/api/v1/cells/{cell_id}?date=` | Detail sel: peluang kelas, rekomendasi, 5 pendorong SHAP, prakiraan M3, tren 60 hari, verifikasi hotspot |
| GET | `/api/v1/alerts?date=&days=&province=&min_level=` | Episode peringatan (hari alert berjarak ≤3 hari digabung) |
| GET | `/api/v1/regions/summary?date=&top=` | Ringkasan per provinsi dan peringkat area (kota terdekat) |
| GET | `/api/v1/hotspots?start=&end=` | Titik hotspot FIRMS aktual (maks 31 hari) |
| GET | `/api/v1/export?date=&format=csv\|geojson` | Unduh layer risiko satu tanggal |
| GET | `/api/v1/scenario?date=&days=&rain=&temp=&rh=&wind=&oni=` | Simulasi what-if: M1 dan M2 dijalankan pada cuaca yang diubah (1 sampai 14 hari) |
| GET | `/api/v1/timeline?end=&days=` | Bingkai harian untuk pemutar time-lapse (p, kelas, alert, DC, hotspot aktual) |
| GET | `/api/v1/verification?end=&days=&province=` | Rapor akurasi: peringatan dalam jendela dicocokkan dengan hotspot yang benar terjadi |
| GET | `/api/v1/patrol/bases` | Daftar kota yang bisa dipilih sebagai pos patroli |
| GET | `/api/v1/patrol?date=&teams=&stops=&...` | Rencana patroli: sel prioritas dibagi per regu dan diurutkan rutenya |
| POST | `/api/v1/area` | Ringkasan area sendiri. Body `{geometry, date, days}`; geometry berupa GeoJSON Polygon/MultiPolygon/Feature(Collection). Error 400 berisi `{code, msg}` |
| GET | `/api/v1/analog?date=&province=&top=&horizon=30\|60\|90` | Tahun analog: tahun lain dengan keadaan kekeringan paling mirip, beserta hotspot sesudahnya |
| GET | `/api/v1/sitrep?date=&province=` | Data laporan situasi harian (angka kunci, peta, peringatan aktif, provinsi, analog, akurasi 30 hari) |
| GET | `/api/v1/notify/status?check=` | Mode notifikasi Telegram (live jika token ada), jumlah langganan, run terakhir |
| GET/POST | `/api/v1/notify/subscriptions` | Daftar / tambah langganan (provinsi, area, tingkat minimum, bahasa). Chat ID disamarkan di respons |
| DELETE | `/api/v1/notify/subscriptions/{id}` | Hapus langganan |
| POST | `/api/v1/notify/run` | Kirim peringatan baru. Body `{date, send, sub_id, cell_id}`; `send=false` = dry-run (pratinjau pesan) |
| POST | `/api/v1/notify/test/{id}` | Kirim pesan uji ke satu langganan |
| GET | `/api/v1/notify/chats` | Chat yang baru mengirim pesan ke bot (untuk mencari chat ID) |
| GET | `/api/v1/notify/log` | Riwayat pengiriman |

Endpoint `/api/v1/meta` sampai `/export` membaca `data/predictions/`, yang dibuat oleh `scripts/batch_predict.py` (atau `scripts/update_live.py`). Jika folder itu belum ada, endpoint tersebut mengembalikan 503. `date` berformat `YYYY-MM-DD`. Jika dikosongkan, dipakai tanggal terbaru. Tanggal di luar rentang mengembalikan 404.

Catatan:
- `risk_level` hanya tiga tingkat tampilan: Rendah, Sedang, Tinggi. High dan Critical digabung menjadi Tinggi.
- `action_level` adalah kelas M1. Jika alert aktif, nilainya dinaikkan minimal ke Medium.
- `province`/`town` berasal dari kota terdekat (perkiraan), bukan batas administrasi resmi.

## Heatmap untuk website: `GET /api/v1/heatmap?date=`

GeoJSON `FeatureCollection`, satu persegi 0,5° per sel. `date` (YYYY-MM-DD) boleh dikosongkan, dipakai tanggal terbaru. Tanggal di luar rentang mengembalikan 404 dan penyimpanan prediksi yang belum dibuat mengembalikan 503, sama seperti `/api/v1/risk`. Respons boleh di-cache browser 5 menit.

Properti tiap fitur (`features[].properties`):

| Field | Arti |
|---|---|
| `probability_pct` | Peluang hotspot dalam 1 sampai 5 hari (M2, terkalibrasi), dalam persen. Ini angka persentase yang ditampilkan |
| `color` | Warna siap pakai. Makin gelap merahnya, makin besar peluangnya |
| `band` | Nomor pita warna 0 sampai 4, indeks ke `legend` |
| `intensity` | 0 sampai 1 (`probability_pct` dibagi 55, maksimum 1). Untuk pustaka heatmap berbasis titik seperti leaflet.heat, bersama `lat` dan `lon` |
| `alert` | `true` jika peluang sama dengan atau di atas threshold alert |
| `risk_level`, `risk_class`, `action_level`, `dc` | Hasil M1 (kekeringan t+3), sama persis dengan `/api/v1/risk` |
| `cell_id`, `town`, `province`, `country`, `lat`, `lon`, `peat_frac` | Identitas sel. `town` dan `province` adalah perkiraan kota terdekat, bukan batas administrasi |

Di luar `features`: `date`, `sample` (`train`, `validation`, `test`, atau `live`), `meta` (jumlah sel, hitungan peringatan, persentase tertinggi dan rata-rata, `stale`, `data_age_days`), `legend` (5 pita: batas, warna, label, penanda peringatan), dan `disclaimer` (`id` dan `en`).

Pita warna adalah pilihan tampilan, bukan keluaran model, kecuali satu hal: pita merah dimulai tepat di threshold alert model (sekitar 33%), dan merah tua mulai 55%. Website boleh memakai warna sendiri dari `probability_pct`.

Tampilkan `disclaimer` di halaman. Persentase adalah peluang ada hotspot di dalam sel seluas sekitar 55 km, bukan peluang kebakaran di satu desa. Di data uji 2020 sampai 2025 alert menangkap sekitar 36% kejadian (lihat `/api/v1/model/info`), jadi persentase rendah bukan berarti aman.

Contoh Leaflet lengkap ada di `aol-ai-interface/public/heatmap-demo.html` (terbuka di `/heatmap-demo.html` saat server dijalankan). Intinya:

```js
const data = await (await fetch("/api/v1/heatmap")).json();
L.geoJSON(data, {
  style: f => ({ fillColor: f.properties.color, fillOpacity: 0.7, weight: 0.4, color: "#fff" }),
  onEachFeature: (f, layer) => layer.bindTooltip(`${f.properties.town}: ${f.properties.probability_pct}%`),
}).addTo(map);
```

## Server Python tunggal (tanpa Node)

```powershell
uvicorn peatfire.server:app --app-dir src --host 0.0.0.0 --port 8000
```

Satu proses menyajikan API (`/api/v1/*`), dashboard (`/`, dari `aol-ai-interface/public`), dan rute bantu lama milik server Node: `/api/health`, `/api/model/info`, `/api/predict`, `/api/bmkg/forecast`, `/api/test-data/nasa-power`, `/api/test-data/synthetic`. Node tidak diperlukan. `aol-ai-interface/server.js` dan `start.ps1` tetap ada dan tetap bisa dipakai. `uvicorn peatfire.api:app` tetap menjalankan API saja.

| Variabel | Fungsi |
|---|---|
| `PEATFIRE_CORS_ORIGINS` | Alamat website yang boleh memanggil API dari browser, dipisah koma. Default hanya `http://127.0.0.1:3000,http://localhost:3000`. Isi alamat website Anda jika berbeda dari alamat API. Dashboard bawaan satu alamat dengan API sehingga tidak butuh ini |
| `PEATFIRE_WEB_DIR` | Folder file dashboard (default `aol-ai-interface/public`). Jika folder tidak ada, hanya API yang disajikan |
| `PEATFIRE_ROOT` | Folder yang berisi `data/` (default folder kerja) |
| `PEATFIRE_ARTIFACTS` | Folder model (default `artifacts/v1`) |

Untuk website publik, jalankan di belakang reverse proxy (nginx, Caddy) dengan HTTPS. Endpoint `/api/v1/notify/*` dan `/api/v1/area` tidak memakai autentikasi (lihat bagian Notifikasi Telegram). Blokir `/api/v1/notify/*` dari luar jika website hanya menampilkan peta.

Data diperbarui dengan `python scripts\update_live.py`, lalu restart server agar data baru terbaca.

## Notifikasi Telegram

Konfigurasi lewat variabel lingkungan. Jangan tulis token ke file atau repo:

| Variabel | Fungsi |
|---|---|
| `TELEGRAM_BOT_TOKEN` | Token bot dari @BotFather. Tanpa token, notifikasi berjalan dalam mode dry-run (pesan hanya dipratinjau) |
| `TELEGRAM_API_BASE` | Alamat Bot API (default `https://api.telegram.org`; dipakai untuk uji dengan server palsu) |
| `PEATFIRE_NOTIFY_DIR` | Folder penyimpanan langganan dan log (default `data/notify/`, tidak masuk git karena berisi chat ID) |
| `PEATFIRE_PUBLIC_URL` | Alamat dashboard untuk tautan di pesan (default `http://127.0.0.1:3000`) |

Satu peringatan hanya dikirim sekali per langganan per episode. Episode yang masih berlanjut tidak dikirim ulang. Kirim harian otomatis: `python scripts\notify_daily.py --send` setelah `update_live.py` (tanpa `--send` = dry-run). Kode keluar: 2 jika `--send` tanpa token, 1 jika ada pengiriman yang gagal.

Endpoint `/api/v1/notify/*` tidak memakai autentikasi. Jangan buka ke internet tanpa proxy berautentikasi.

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
