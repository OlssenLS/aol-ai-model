# Peat fire early warning (Kalimantan)

Model dan API untuk prediksi risiko kebakaran gambut dan hotspot, sesuai `prd.md`.

- **M1**: kelas risiko DC pada t+3 (Low, Medium, High, Critical), mengikuti kategori DC BMKG.
- **M2**: peluang hotspot dalam 1 sampai 5 hari.
- **M3**: prediksi DC dan kelembapan permukaan untuk 1 sampai 5 hari ke depan.

Sumber data:

- Model: NASA POWER (cuaca harian), NASA FIRMS MODIS (label hotspot), NOAA ONI (ENSO), Peat-ML (fraksi gambut). Semua gratis.
- Tampilan saja: prakiraan desa dari BMKG (`/api/v1/bmkg/forecast`). Bukan input model, karena prakiraan tidak punya riwayat.

## Struktur

```
data/raw/            unduhan mentah (POWER, FIRMS, ONI, Peat-ML)
data/processed/      cell_day.parquet (dibangun oleh scripts/build_dataset.py)
notebooks/           01 EDA, preprocessing, FE  |  02 pemodelan dan evaluasi
src/peatfire/        ingest, features, fwi, models, infer, bmkg, api
artifacts/v1/        model terpilih, kalibrator, config, metrics
scripts/             unduhan dan pembangunan dataset
tests/               uji kausalitas, kontrak API, format adm4 BMKG
docs/API.md          dokumentasi API untuk backend
```

## Menjalankan dari awal

Python 3.12, venv di `.venv`:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Unduh data (butuh MAP_KEY FIRMS di variabel lingkungan `FIRMS_MAP_KEY`):

```powershell
python scripts\download_power.py      # NASA POWER, 396 titik grid
python scripts\download_firms.py      # MODIS hotspot 2015-2025
```

Bangun dataset dan jalankan notebook:

```powershell
python scripts\build_dataset.py       # menulis data\processed\cell_day.parquet
python -m jupyter nbconvert --to notebook --execute --inplace notebooks\01_eda_preprocessing_fe.ipynb
python -m jupyter nbconvert --to notebook --execute --inplace notebooks\02_modeling_evaluation.ipynb
```

Notebook 02 menulis artefak ke `artifacts/v1/` dan memakan sekitar 30 menit di CPU.

Jalankan tes dan API:

```powershell
python -m pytest -q
uvicorn peatfire.api:app --app-dir src --host 0.0.0.0 --port 8000
```

## Pembagian data

| Bagian | Periode | Catatan |
|---|---|---|
| Train | 2015 sampai 2018 | |
| Validasi | 2019 | Dipakai memilih model dan threshold |
| Test | 2020 sampai 2025 | Dibuka sekali untuk model terpilih |

Pembagian ini menggantikan contoh di PRD (train sampai 2021, validasi 2022). Dengan threshold DC BMKG, tahun 2020 sampai 2022 hampir tidak memiliki hari Medium, High, atau Critical, sehingga 2022 tidak bisa dipakai untuk memilih model M1.

## Hasil (test 2020 sampai 2025)

| Model | Metrik | Model | Baseline |
|---|---|---|---|
| M1 | macro-F1 | 0,858 (validasi 0,881) | persistence 0,843 (validasi 0,856) |
| M1 | akurasi | 99,5% | persistence 99,6% |
| M2 | PR-AUC | 0,355 | klimatologi 0,309 |
| M2 | ROC-AUC | 0,801 | klimatologi 0,797 |
| M2 | Brier | 0,081 | klimatologi 0,090 |
| M2 alert, threshold 0,332 (anggaran 20% dari validasi) | recall / precision | 0,36 / 0,39 (alert 9,5% sel-hari) | |
| M3 | MAE DC hari ke-5 | 10,39 | persistence 10,99 |
| M3 | MAE kelembapan permukaan hari ke-5 | 0,016 | persistence 0,017 |

Per kelas M1 di test: F1 Low 0,998, Medium 0,783, High 0,820, Critical 0,833.

Catatan membaca tabel:

- Akurasi M1 tidak berbeda dari persistence karena kelas Low mendominasi (99,5%). Macro-F1 dan F1 per kelas lebih informatif.
- M2 mengungguli klimatologi pada PR-AUC dan Brier, tapi hampir sama pada ROC-AUC.
- Threshold alert dikunci dari validasi 2019 dan tidak dihitung ulang per tahun. Target PRD recall >= 0,70 tidak tercapai. Recall 0,36 dengan alert 9,5% sel-hari adalah trade-off yang dipilih.
- Performa M2 sangat bergantung pada tahun. Tahun kebakaran tinggi (2023) PR-AUC 0,55, sedangkan 2020 sampai 2022 sekitar 0,18 sampai 0,22. Lihat tabel "Test per tahun" di notebook 02.

Detail lengkap di `artifacts/v1/metrics.json` dan notebook 02.

## Keputusan yang disetujui tim

1. **Label M1 memakai threshold DC BMKG** (0 sampai 140 Low, 141 sampai 260 Medium, 261 sampai 350 High, di atas 350 Critical). Kelas High (0,6%) dan Critical (0,45%) jarang. Model tetap empat kelas. Untuk tampilan petugas, High dan Critical digabung menjadi "Tinggi" (`risk_level` di API).
2. **Pembagian waktu diubah** ke train 2015 sampai 2018, validasi 2019, test 2020 sampai 2025. Hasil test juga dilaporkan per tahun, karena tahun 2020 sampai 2022 hampir tanpa kebakaran.
3. **Alert memakai M2 saja** dengan threshold 0,332 (dikunci dari validasi, anggaran 20%). Gerbang M1 >= High dan gerbang gambut diuji dan dibuang. Gerbang gambut membuang sekitar 75% kejadian hotspot.
4. **Prakiraan BMKG dipakai untuk tampilan saja.** Dokumentasi API BMKG belum resmi, jadi endpoint `api.bmkg.go.id` perlu dicek lagi sebelum produksi.
5. **Dataset Kaggle tidak dipakai** karena halamannya tidak bisa dibaca.
6. **Model yang disajikan:** M1 = rata-rata MLP dan CatBoost; M2 = CatBoost dengan kalibrasi isotonic; M3 = GRU.

## Keterbatasan

- Resolusi 0.5 derajat. Ini triase regional, bukan peringatan desa.
- CFFWIS dihitung dari rata-rata harian, bukan pengamatan siang. FWI harian hampir selalu nol di data ini, karena angin 2 m di pedalaman sangat kecil di MERRA-2. Itu alasan label M1 memakai DC.
- Peat-ML di titik pusat grid 0.5 derajat hanya memberi fraksi gambut kasar. Sekitar 3% sel tidak punya nilai dan diisi 0.
- Lead time (waktu tenggang 3 sampai 5 hari) belum dihitung.
