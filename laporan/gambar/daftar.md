# Daftar gambar dan tabel untuk laporan

Semua gambar diambil dari output notebook yang sudah dijalankan (`notebooks/01_...` dan `02_...`). Tabel dirender dari output notebook, dan setiap tabel juga disimpan sebagai CSV.

## plot/

| Berkas | Isi |
|---|---|
| eda_hotspot_per_tahun.png | Hotspot MODIS per tahun |
| eda_distribusi_dc_fwi_angin.png | Distribusi indeks kebakaran dan angin |
| eda_musiman_hotspot.png | Pola musiman dan hubungan dengan hotspot |
| eda_lead_lag_dc.png | Lead-lag: seberapa cepat DC memberi sinyal |
| eda_gambut_hotspot.png | Gambut dan hotspot |
| eda_peta_dc_gambut.png | Peta sebaran sel: DC musim kemarau dan fraksi gambut |
| eda_korelasi_fitur.png | Korelasi fitur (sampel acak) |
| eda_enso_hotspot.png | ENSO (ONI) dan hotspot per tahun |
| eda_distribusi_label.png | Distribusi label kelas risiko |
| m1_perbandingan_macro_f1.png | Perbandingan macro-F1 M1 per model (validasi dan test) |
| m1_matriks_kebingungan_test.png | Matriks kebingungan M1 di test dan F1 per kelas |
| m1_fitur_penting_lightgbm.png | Fitur penting M1 (LightGBM, gain) |
| m2_perbandingan_pr_auc.png | Perbandingan PR-AUC M2 per model |
| m2_kurva_pr_reliability_test.png | Kurva PR dan reliability di test |
| m2_shap.png | SHAP untuk M2 terpilih |
| m3_mae_per_horizon.png | MAE M3 per horizon: GRU dan persistence |

## tabel/

| Berkas | Isi |
|---|---|
| eda_kualitas_data | Kualitas data |
| eda_persentil_dc_fwi | Persentil DC dan FWI |
| eda_laju_hotspot_per_kelas_dc | Laju hotspot per kelas DC (hot_rate) dan jumlah hari |
| eda_proporsi_label | Proporsi tiap kelas label |
| preprocessing_pembagian_data | Pembagian data train, validasi, test |
| m1_perbandingan_model | Macro-F1 M1 per model (validasi dan test) |
| m1_macro_f1_test | Macro-F1 M1 di test |
| m1_precision_recall_f1_per_kelas | Precision, recall, F1 per kelas M1 di test |
| m1_matriks_kebingungan_jumlah | Matriks kebingungan M1 di test (jumlah) |
| m1_per_tahun | Hasil M1 per tahun di test |
| m2_perbandingan_model | PR-AUC M2 per model (validasi dan test) |
| m2_kalibrasi_threshold | M2 terkalibrasi: validasi dan test |
| m2_aturan_alert | Perbandingan aturan alert (anggaran 5, 10, 20 persen) |
| m2_metrik_test | Metrik M2 di test: model dan baseline |
| m2_per_tahun | Hasil M2 per tahun di test (PR-AUC, recall, precision alert) |
| m3_mae_per_horizon | MAE M3 per horizon: GRU dibanding persistence |
| ringkasan_artefak_m1 | Ringkasan model M1 yang disimpan |

Catatan: tabel `m1_perbandingan_model` dan `m2_perbandingan_model` memuat model LightGBM, XGBoost, CatBoost, MLP, regresi logistik, klimatologi, dan ensemble. Tabel `ringkasan_artefak_m1` menampilkan anggota M1 yang tersimpan di artefak, dan belum sesuai dengan ensemble yang divalidasi (lihat catatan di percakapan).

## teks/

- output_teks_training.md: semua output teks (log training, jumlah baris, hasil uji kebocoran, akurasi M1 dan baseline) dari kedua notebook.
