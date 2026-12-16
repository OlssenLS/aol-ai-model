# Cara Menjalankan Backend Peta Risiko Kebakaran Gambut

Panduan ini merangkum semua langkah dari nol sampai peta panas (heatmap) tampil di browser. Perintah ditulis untuk **PowerShell di Windows** dan dijalankan dari **root repo** (folder yang berisi `src`, `scripts`, `artifacts`).

## Gambaran singkat

```
Data mentah  ->  build_dataset.py  ->  batch_predict.py  ->  uvicorn (server)  ->  browser / website
(POWER, ONI,     data/processed/       data/predictions/     API + dashboard       peta panas + persen
 Peat-ML, FIRMS) cell_day.parquet
```

Server hanya bisa menampilkan peta setelah folder `data\predictions\` terbentuk. Model sudah ada di `artifacts\v1\`, jadi **tidak perlu** melatih ulang atau menjalankan notebook.

---

## 1. Siapkan lingkungan Python

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Jika PowerShell menolak mengaktifkan venv, jalankan sekali:
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`

---

## 2. Pasang file backend baru

File backend dikirim terpisah dalam dua bagian.

**a. File baru** (`backend-file-baru.zip`): ekstrak ke root repo. Isinya tidak menimpa apa pun.
- `src\peatfire\server.py`
- `tests\test_site.py`
- `aol-ai-interface\public\heatmap-demo.html`

**b. Perubahan pada file asli**, pilih salah satu cara:
- **Timpa file**: ekstrak `file-asli-yang-diubah.zip` ke root repo, pilih "Replace" untuk `service.py`, `api.py`, `API.md`, `README.md`. Gunakan cara ini hanya jika Anda belum mengubah keempat file itu.
- **Pakai patch**: taruh `perubahan-file-asli.patch` di root repo, lalu jalankan
  `git apply --ignore-whitespace perubahan-file-asli.patch`
  atau (tanpa git) `patch -p1 --binary < perubahan-file-asli.patch`.

Perubahan pada file asli murni tambahan, tidak ada baris yang dihapus.

**Cek berhasil:**
```powershell
Select-String heatmap src\peatfire\api.py      # harus ada hasilnya
python -m pytest -q tests\test_site.py         # diharapkan 26 lulus
```

---

## 3. Siapkan data mentah di `data\raw\`

Folder `data\raw\` tidak ikut di zip proyek (masuk `.gitignore`), jadi harus diisi sendiri.

| Data | Lokasi | Cara mendapatkan |
|---|---|---|
| Cuaca NASA POWER | `data\raw\nasa_power\*.csv` | `python scripts\download_power.py` (tanpa key). Harus ada **396 file** |
| ONI (indeks ENSO) | `data\raw\oni\oni.ascii.txt` | Lihat 3b |
| Fraksi gambut Peat-ML | `data\raw\peat\Peat-ML_global_peatland_extent.nc` | Lihat 3c |
| Hotspot MODIS (FIRMS) | `data\raw\firms\modis_sp_*.csv` | Lihat 3d |

### 3a. NASA POWER
```powershell
python scripts\download_power.py
```
Cek jumlah file (harus 396):
```powershell
(Get-ChildItem data\raw\nasa_power -Filter *.csv).Count
```
Jika unduhan terhenti di tengah jalan, jalankan ulang perintahnya dan cek lagi jumlahnya. Tanpa data lengkap, sel di sebagian wilayah tidak ikut diprediksi.

### 3b. ONI
Buat folder `data\raw\oni\` lalu taruh `oni.ascii.txt` di dalamnya. File yang sudah saya buat berasal dari `artifacts\v1\oni.csv` (format `SEAS  YR  ANOM`). Alternatif resmi: unduh `oni.ascii.txt` dari NOAA CPC (`https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt`).

Catatan: kode sengaja memakai ONI **2 bulan sebelumnya** (`ONI_LAG_MONTHS = 2`), jadi nilai ONI pada bulan Mar 2015 diambil dari Jan 2015. Ini perilaku normal.

### 3c. Peat-ML (fraksi gambut)
1. Unduh dari Zenodo: `https://zenodo.org/records/7352284` (DOI `10.5281/zenodo.7352284`, versi 1.0, lisensi CC-BY 4.0). Berkasnya `Peat-ML_global_peatland_extent.zip` (sekitar 72 MB) berisi versi netCDF dan GeoTIFF.
2. Ekstrak dan ambil file **netCDF (`.nc`)**, bukan GeoTIFF.
3. Simpan sebagai `data\raw\peat\Peat-ML_global_peatland_extent.nc` (ganti nama jika berbeda).

File ini tidak bisa dibuat dari data cuaca. Itu peta global hasil model peneliti lain, dan fraksi gambut adalah fitur penting model.

### 3d. FIRMS (label hotspot)
Daftar gratis di NASA FIRMS untuk mendapat `MAP_KEY`, lalu:
```powershell
$env:FIRMS_MAP_KEY = "isi_key_anda"
python scripts\download_firms.py
```

---

## 4. Bangun tabel historis

```powershell
python scripts\build_dataset.py
```

Urutan yang dijalankan skrip: baca POWER, filter sel darat (223 sel), fitur bergulir, FWI, ONI dan gambut, lalu label hotspot. Hasilnya `data\processed\cell_day.parquet`.

Jika berhenti dengan `FileNotFoundError`, lihat nama file di pesan error dan cocokkan dengan tabel di langkah 3.

---

## 5. Buat data prediksi

```powershell
python scripts\batch_predict.py
```
Sekitar 10 detik. Hasilnya di `data\predictions\`: `daily.parquet`, `cells.parquet`, `hotspots.parquet`, `meta.json`.

**Opsional, tambahkan cuaca terbaru** (butuh internet, tanpa key, sekitar 2 menit):
```powershell
python scripts\update_live.py
```
Skrip ini mengunduh cuaca terbaru dari NASA POWER, menghitung fitur, lalu menjalankan `batch_predict.py` otomatis. Data POWER biasanya tertinggal 2 sampai 5 hari. Jika data lebih tua dari 7 hari, dashboard menampilkan peringatan "data usang".

---

## 6. Jalankan server

```powershell
uvicorn peatfire.server:app --app-dir src --host 0.0.0.0 --port 8000
```

Tunggu pesan `Application startup complete`. **Restart server setelah menjalankan `update_live.py`** agar data baru terbaca.

Satu proses ini menyajikan API, dashboard, dan layer peta panas. Node tidak diperlukan (server Node di `aol-ai-interface\` tetap bisa dipakai jika mau).

| Alamat | Isinya |
|---|---|
| `http://127.0.0.1:8000/` | Dashboard bawaan |
| `http://127.0.0.1:8000/heatmap-demo.html` | Contoh peta panas dengan persentase dan legenda |
| `http://127.0.0.1:8000/api/v1/heatmap` | JSON heatmap untuk frontend Anda |
| `http://127.0.0.1:8000/docs` | Dokumentasi API interaktif |
| `http://127.0.0.1:8000/api/health` | Cek server hidup |

---

## 7. Endpoint heatmap untuk frontend

`GET /api/v1/heatmap?date=YYYY-MM-DD` (tanggal opsional, default terbaru).

Responsnya GeoJSON dengan satu persegi 0,5 derajat per sel. Properti penting tiap fitur:

| Field | Arti |
|---|---|
| `probability_pct` | Peluang hotspot dalam 1 sampai 5 hari, dalam persen |
| `color` | Warna siap pakai. Makin merah gelap, makin besar peluangnya |
| `intensity` | 0 sampai 1, untuk pustaka heatmap titik seperti leaflet.heat |
| `alert` | `true` jika peluang di atas threshold alert model (sekitar 33%) |
| `risk_level` | Tingkat risiko kekeringan dari model M1 |

Di luar `features` ada `legend`, `meta`, dan `disclaimer`. Contoh Leaflet minimal:

```js
const data = await (await fetch("/api/v1/heatmap")).json();
L.geoJSON(data, {
  style: f => ({ fillColor: f.properties.color, fillOpacity: 0.7, weight: 0.4, color: "#fff" }),
  onEachFeature: (f, layer) =>
    layer.bindTooltip(`${f.properties.town}: ${f.properties.probability_pct}%`),
}).addTo(map);
```

**Cara membaca persentase.** Angka itu adalah peluang ada minimal satu hotspot di dalam sel seluas sekitar 55 km dalam 1 sampai 5 hari, bukan peluang kebakaran di satu desa. Di data uji 2020 sampai 2025, alert hanya menangkap sekitar 36% kejadian, jadi persentase rendah bukan berarti aman. Tampilkan `disclaimer` di halaman. Pembagian warna adalah pilihan tampilan, kecuali batas merah yang dimulai tepat di threshold alert model.

---

## 8. Menghubungkan website lain

Jika website Anda beda alamat dengan API, browser akan memblokir panggilan (CORS). Set sebelum menjalankan server:

```powershell
$env:PEATFIRE_CORS_ORIGINS = "https://website-anda.com"
```

Beberapa alamat dipisah koma. Default hanya `http://127.0.0.1:3000` dan `http://localhost:3000`.

Variabel lain: `PEATFIRE_WEB_DIR` (folder dashboard), `PEATFIRE_ROOT` (folder yang berisi `data\`), `PEATFIRE_ARTIFACTS` (folder model).

**Keamanan untuk website publik.** Endpoint `/api/v1/notify/*` dan `/api/v1/area` tidak memakai autentikasi, sehingga siapa pun bisa memicu kiriman Telegram. Jalankan di belakang reverse proxy (nginx atau Caddy) dengan HTTPS dan blokir `/api/v1/notify/*` dari luar jika website hanya menampilkan peta.

---

## 9. Pembaruan harian

```powershell
python scripts\update_live.py
# lalu restart server (Ctrl+C, jalankan uvicorn lagi)
```

Untuk otomatis, jadwalkan kedua langkah itu sekali sehari dengan Task Scheduler (Windows) atau cron/systemd timer (Linux).

---

## 10. Struktur folder yang benar

```
aol-ai-model/                      <- jalankan semua perintah dari sini
├── .venv/
├── README.md  requirements.txt  CARA_MENJALANKAN.md
├── src/peatfire/                  api.py, service.py, server.py (baru), dan modul lain
├── artifacts/v1/                  model siap pakai (sudah ada)
├── scripts/                       download_*.py, build_dataset.py, batch_predict.py, update_live.py
├── aol-ai-interface/public/       dashboard + heatmap-demo.html (baru)
├── docs/API.md
├── tests/                         test_pipeline.py, test_site.py (baru)
└── data/
    ├── reference/cell_regions.csv
    ├── raw/
    │   ├── nasa_power/*.csv       396 file
    │   ├── oni/oni.ascii.txt
    │   ├── peat/Peat-ML_global_peatland_extent.nc
    │   └── firms/modis_sp_*.csv
    ├── processed/cell_day.parquet
    ├── live/                      dibuat otomatis oleh update_live.py
    └── predictions/               dibuat batch_predict.py, WAJIB ada agar peta muncul
```

Kesalahan yang sering terjadi:
- Mengekstrak zip satu tingkat terlalu dalam (`aol-ai-model\aol-ai-model\src`). Perintah `--app-dir src` hanya jalan jika `src` langsung ada di folder tempat Anda berada.
- Menaruh `data\` di dalam `aol-ai-interface\`. Folder `data\` harus sejajar dengan `src\`.

---

## 11. Pemecahan masalah

| Gejala | Penyebab dan solusi |
|---|---|
| `503 prediction store missing` | `data\predictions\` belum ada. Jalankan langkah 5, lalu cek `data\predictions\meta.json` |
| `FileNotFoundError ... oni.ascii.txt` | File ONI belum ditaruh. Lihat 3b |
| `FileNotFoundError ... Peat-ML_...nc` | File gambut belum ada atau namanya beda. Lihat 3c |
| `FileNotFoundError ... modis_sp_*.csv` | Data FIRMS belum diunduh. Lihat 3d |
| `FileNotFoundError ... cell_day.parquet` | `build_dataset.py` belum sukses. Ulangi langkah 4 |
| `update_live.py` gagal mengunduh | Periksa internet lalu ulangi. Hasil unduhan disimpan di `data\live\power\` |
| Port 8000 dipakai | Ganti `--port 8001` |
| Error CORS di browser | Set `PEATFIRE_CORS_ORIGINS` (langkah 8) |
| Peta hanya menutupi sebagian Kalimantan | Data POWER belum lengkap (kurang dari 396 file). Ulangi 3a |
| Dashboard menampilkan "data usang" | Data lebih tua dari 7 hari. Jalankan `update_live.py` lalu restart server |
| `tests\test_pipeline.py` gagal | Tes lama butuh model dan data asli. Jalankan setelah langkah 5 selesai |

---

## Ringkasan perintah (urutan cepat)

```powershell
# sekali saja
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# data (sekali saja, kecuali POWER/FIRMS diperbarui)
python scripts\download_power.py
$env:FIRMS_MAP_KEY = "isi_key_anda"
python scripts\download_firms.py
# taruh manual: data\raw\oni\oni.ascii.txt dan data\raw\peat\Peat-ML_global_peatland_extent.nc
python scripts\build_dataset.py

# prediksi dan server
python scripts\batch_predict.py
python scripts\update_live.py          # opsional, cuaca terbaru
uvicorn peatfire.server:app --app-dir src --host 0.0.0.0 --port 8000
```

Lalu buka `http://127.0.0.1:8000/heatmap-demo.html`.
