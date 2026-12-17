# Panduan Berbagi Proyek lewat GitHub

Panduan ini menjelaskan apa yang harus dilakukan pemilik repo sebelum push, dan apa yang harus dilakukan teman setelah `git pull`, agar server dan tampilan bisa berjalan. Perintah ditulis untuk **PowerShell di Windows**.

## Hal terpenting

Setelah `git pull`, teman **belum bisa** langsung menjalankan server. Kodenya ikut ter-push, tetapi data tidak.

| Ikut ke GitHub | Tidak ikut (masuk `.gitignore`) |
|---|---|
| Kode (`src/`, `scripts/`, `tests/`, `docs/`) | `.venv/` |
| Model `artifacts/v1/` (sekitar 15 MB) | `data/raw/` |
| `data/reference/` | `data/processed/` |
| Dashboard `aol-ai-interface/public/` | `data/predictions/` |
| | `data/live/` |
| | `data/notify/` (berisi chat ID Telegram pribadi) |
| | `.env`, `*.log` |

Saat start, server membaca:
- `data/predictions/` (`meta.json`, `cells.parquet`, `daily.parquet`, `hotspots.parquet`), wajib.
- `data/processed/cell_day.parquet`, wajib.
- `data/live/features.parquet`, opsional (dibaca jika ada).

Karena itu data olahan harus dibagikan lewat jalur lain.

---

## A. Bagian pemilik repo (sebelum push)

### 1. Commit dan push kode

```powershell
git status
git add src/peatfire/server.py src/peatfire/service.py src/peatfire/api.py tests/test_site.py aol-ai-interface/public/heatmap-demo.html docs/API.md README.md CARA_MENJALANKAN.md
git commit -m "Tambah endpoint heatmap dan server Python tunggal"
git push
```

Di `git status` **tidak boleh** ada file dari folder `data/`. Jika ada, periksa `.gitignore`.

### 2. Bagikan data hasil olahan (di luar git)

Jangan commit data ke repo. GitHub menolak file di atas 100 MB, dan `cell_day.parquet` kemungkinan besar melewati batas itu (ukuran aslinya belum dicek).

Kemas data:

```powershell
Compress-Archive -Path data\processed, data\predictions, data\live -DestinationPath data-siap-pakai.zip
```

Unggah `data-siap-pakai.zip` ke **Google Drive** atau **GitHub Release** (batas 2 GB per file), lalu kirim tautannya ke teman.

Jangan dibagikan:
- `data\notify\` (chat ID Telegram pribadi)
- `.env`
- FIRMS key milik Anda

---

## B. Bagian teman (setelah pull)

### 1. Ambil kode

```powershell
git clone <url-repo>      # atau: git pull jika repo sudah ada
cd aol-ai-model
```

### 2. Siapkan Python

Butuh Python 3.12. Instalasi memakan beberapa menit karena ada torch.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Jika `Activate.ps1` ditolak, jalankan sekali:
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`

### 3. Pasang data

Unduh `data-siap-pakai.zip`, lalu ekstrak ke **root repo** (folder yang berisi `src`, `scripts`, `artifacts`). Cek hasilnya:

```powershell
Test-Path data\processed\cell_day.parquet
Test-Path data\predictions\meta.json
```

Keduanya harus `True`.

### 4. Jalankan server

```powershell
uvicorn peatfire.server:app --app-dir src --host 0.0.0.0 --port 8000
```

Tunggu pesan `Application startup complete`.

Jika `uvicorn` tidak dikenali, venv belum aktif. Ulangi `.\.venv\Scripts\Activate.ps1`, atau pakai:

```powershell
.\.venv\Scripts\python.exe -m uvicorn peatfire.server:app --app-dir src --host 0.0.0.0 --port 8000
```

### 5. Buka di browser

| Alamat | Isinya |
|---|---|
| `http://127.0.0.1:8000/` | Dashboard SiagaGambut |
| `http://127.0.0.1:8000/heatmap-demo.html` | Contoh peta panas dengan persentase |
| `http://127.0.0.1:8000/api/v1/heatmap` | JSON heatmap untuk frontend |
| `http://127.0.0.1:8000/docs` | Dokumentasi API interaktif |

---

## C. Memperbarui data (opsional)

Data di zip adalah foto pada tanggal pembuatannya. Untuk cuaca terbaru:

```powershell
python scripts\update_live.py
```

Lalu restart server. Skrip ini butuh internet dan folder `data\processed\` yang sama. Data NASA POWER biasanya tertinggal 2 sampai 5 hari, dan dashboard menampilkan "data usang" jika lebih dari 7 hari.

---

## D. Alternatif: teman membangun data sendiri

Tidak perlu zip data, tetapi lama dan butuh sumber data sendiri:
- 396 file NASA POWER (`scripts\download_power.py`)
- FIRMS key milik sendiri (`scripts\download_firms.py`)
- File Peat-ML (Zenodo, `10.5281/zenodo.7352284`)
- File ONI (`data\raw\oni\oni.ascii.txt`)

Lalu jalankan `build_dataset.py` dan `batch_predict.py`. Detail lengkap ada di bagian 3 sampai 5 `CARA_MENJALANKAN.md`.

---

## E. Masalah yang sering muncul

| Gejala | Penyebab dan solusi |
|---|---|
| `uvicorn` tidak dikenali | venv belum aktif. Aktifkan lagi atau pakai `.\.venv\Scripts\python.exe -m uvicorn ...` |
| Error 503 `prediction store missing` | `data\predictions\` belum ada. Ekstrak zip data ke root repo |
| Server gagal start atau `FileNotFoundError ... cell_day.parquet` | `data\processed\cell_day.parquet` belum ada. Ekstrak zip data |
| `No module named ...` | Dependensi belum terpasang. Jalankan `pip install -r requirements.txt` di venv aktif |
| Folder data salah tempat | `data\` harus sejajar dengan `src\`. Jangan di dalam `aol-ai-interface\` dan jangan ada `aol-ai-model\aol-ai-model\` bersarang |
| Port 8000 dipakai | Ganti `--port 8001` |
| Push ditolak karena file besar | Ada file data lebih dari 100 MB ikut ter-stage. Keluarkan dengan `git rm --cached <file>` |

---

## Checklist cepat

**Pemilik repo**
- [ ] File backend baru dan yang diubah sudah di-commit
- [ ] `git status` bersih dari folder `data/`
- [ ] `data-siap-pakai.zip` dibuat tanpa `data\notify\`
- [ ] Zip diunggah dan tautannya dikirim ke teman

**Teman**
- [ ] `git clone` atau `git pull`
- [ ] venv dibuat dan `pip install -r requirements.txt` berhasil
- [ ] Zip data diekstrak ke root repo, dua `Test-Path` bernilai `True`
- [ ] `uvicorn ...` jalan dan `http://127.0.0.1:8000/` terbuka
