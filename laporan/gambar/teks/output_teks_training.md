# Output teks hasil training dan evaluasi (dari notebook yang sudah dijalankan)

### 01_eda_preprocessing_fe.ipynb | sel 1 | 01. EDA, preprocessing dan feature engineering
rows: 896,014 | cells: 223 | dates: 2015-01-01 to 2025-12-31

### 01_eda_preprocessing_fe.ipynb | sel 3 | 1. Kualitas data
sel darat: 223 dari 396 sel grid awal (sisanya laut)

### 01_eda_preprocessing_fe.ipynb | sel 23 | 11. Preprocessing dan pembagian data
jumlah fitur: 28
['tmean', 'tmax', 'tmin', 'rh', 'prcp', 'wind', 'gwettop', 'dry_days', 'rain_7d', 'rain_14d', 'rain_30d', 'rh_delta_3d', 'rh_delta_7d', 'rh_mean_7d', 'tmean_7d', 'wind_7d', 'gwettop_7d', 'gwettop_trend_7d', 'doy_sin', 'doy_cos', 'dc', 'dmc', 'ffmc', 'isi', 'bui', 'fwi', 'oni', 'peat_frac']

### 01_eda_preprocessing_fe.ipynb | sel 25 | 12. Uji kebocoran (leakage)
DC pada T, data sampai T: 21.642408 | seluruh seri: 21.642408

### 01_eda_preprocessing_fe.ipynb | sel 25 | 12. Uji kebocoran (leakage)
DC pada T setelah hujan 50 mm di masa depan: 21.642408
Lulus: DC dan fitur rolling pada T tidak bergantung pada data setelah T.

### 02_modeling_evaluation.ipynb | sel 1 | 02. Pemodelan dan evaluasi M1, M2, M3
rows: 896,014 | cells: 223 | dates: 2015-01-01 to 2025-12-31

### 02_modeling_evaluation.ipynb | sel 2 | 02. Pemodelan dan evaluasi M1, M2, M3
M1 train/val/test: 325803 81395 488147
M2 train/val/test: 325803 81395 487701 | positif test: 0.1042

### 02_modeling_evaluation.ipynb | sel 4 | M1: klasifikasi risiko (4 kelas)
persistence val macro-F1: 0.8556 | test: 0.8429

### 02_modeling_evaluation.ipynb | sel 6 | Baseline 2: logistic regression
D:\AOLAi\aol-ai-model\.venv\Lib\site-packages\sklearn\linear_model\_logistic.py:599: ConvergenceWarning: lbfgs failed to converge after 500 iteration(s) (status=1):
STOP: TOTAL NO. OF ITERATIONS REACHED LIMIT

Increase the number of iterations to improve the convergence (max_iter=500).
You might also want to scale the data as shown in:
    https://scikit-learn.org/stable/modules/preprocessing.html
Please also refer to the documentation for alternative solver options:
    https://scikit-learn.org/stable/modules/linear_model.html#logistic-regression
  n_iter_i = _check_optimize_result(

### 02_modeling_evaluation.ipynb | sel 6 | Baseline 2: logistic regression
logreg val macro-F1: 0.8498

### 02_modeling_evaluation.ipynb | sel 8 | Model gradient boosting: LightGBM, XGBoost, CatBoost (dibandingkan dengan metrik yang sama)
D:\AOLAi\aol-ai-model\.venv\Lib\site-packages\lightgbm\sklearn.py:1106: LGBMDeprecationWarning: The argument 'eval_set' is deprecated, use 'eval_X' and 'eval_y' instead.
  eval_set = _validate_eval_set_Xy(eval_set=eval_set, eval_X=eval_X, eval_y=eval_y)

### 02_modeling_evaluation.ipynb | sel 8 | Model gradient boosting: LightGBM, XGBoost, CatBoost (dibandingkan dengan metrik yang sama)
lightgbm val macro-F1: 0.8413 secs: 61.9

### 02_modeling_evaluation.ipynb | sel 8 | Model gradient boosting: LightGBM, XGBoost, CatBoost (dibandingkan dengan metrik yang sama)
xgboost val macro-F1: 0.8768 secs: 131.2

### 02_modeling_evaluation.ipynb | sel 8 | Model gradient boosting: LightGBM, XGBoost, CatBoost (dibandingkan dengan metrik yang sama)
catboost val macro-F1: 0.8581 secs: 49.7

### 02_modeling_evaluation.ipynb | sel 10 | MLP PyTorch (layer dibuat sendiri, tanpa pretrained)
mlp val macro-F1: 0.8382 secs: 79.5

### 02_modeling_evaluation.ipynb | sel 14 | Ensemble M1: rata-rata probabilitas dua model terbaik di validasi
ensemble: ['xgboost', 'catboost']

### 02_modeling_evaluation.ipynb | sel 14 | Ensemble M1: rata-rata probabilitas dua model terbaik di validasi
ensemble val macro-F1: 0.8809 | test: 0.8583
M1 terpilih (validasi): ensemble

### 02_modeling_evaluation.ipynb | sel 20 | M2: hotspot dalam 5 hari (biner)
climatology val PR-AUC: 0.6378

### 02_modeling_evaluation.ipynb | sel 22 | Baseline 2: logistic regression
logreg val PR-AUC: 0.6033

### 02_modeling_evaluation.ipynb | sel 24 | LightGBM, XGBoost, CatBoost, MLP
D:\AOLAi\aol-ai-model\.venv\Lib\site-packages\lightgbm\sklearn.py:1106: LGBMDeprecationWarning: The argument 'eval_set' is deprecated, use 'eval_X' and 'eval_y' instead.
  eval_set = _validate_eval_set_Xy(eval_set=eval_set, eval_X=eval_X, eval_y=eval_y)

### 02_modeling_evaluation.ipynb | sel 24 | LightGBM, XGBoost, CatBoost, MLP
lightgbm val PR-AUC: 0.5879 secs: 8.7

### 02_modeling_evaluation.ipynb | sel 24 | LightGBM, XGBoost, CatBoost, MLP
xgboost val PR-AUC: 0.6204 secs: 12.8

### 02_modeling_evaluation.ipynb | sel 24 | LightGBM, XGBoost, CatBoost, MLP
catboost val PR-AUC: 0.6297 secs: 22.1

### 02_modeling_evaluation.ipynb | sel 24 | LightGBM, XGBoost, CatBoost, MLP
mlp val PR-AUC: 0.6147

### 02_modeling_evaluation.ipynb | sel 26 | Perbandingan M2 di validasi dan ensemble
ensemble dari: ['catboost', 'xgboost']

### 02_modeling_evaluation.ipynb | sel 28 | Kalibrasi dan threshold
M2 terpilih (validasi): catboost

### 02_modeling_evaluation.ipynb | sel 28 | Kalibrasi dan threshold
threshold saja (tanpa aturan gabungan), validasi: 0.2651

### 02_modeling_evaluation.ipynb | sel 32 | Aturan alert: gerbang PRD vs anggaran alert
threshold alert (anggaran 20%, dikunci dari validasi): 0.3324
test: {'recall': 0.359, 'precision': 0.392, 'alert_rate': 0.095}

### 02_modeling_evaluation.ipynb | sel 34 | Kurva PR dan reliability di test
Brier test: 0.0807

### 02_modeling_evaluation.ipynb | sel 36 | Penjelasan per prediksi (SHAP) untuk model M2 terpilih
C:\Users\Lenovo\AppData\Local\Temp\ipykernel_69284\3263527339.py:6: FutureWarning: The NumPy global RNG was seeded by calling `np.random.seed`. In a future version this function will no longer use the global RNG. Pass `rng` explicitly to opt-in to the new behaviour and silence this warning.
  shap.summary_plot(sv, sample_X, max_display=15, show=False)

### 02_modeling_evaluation.ipynb | sel 38 | M3: prediksi DC dan kelembapan tanah, t+1..t+5
jendela train/val/test: (79611, 30, 28) (10704, 30, 28) (68907, 30, 28) | secs: 28.5
persistence MAE test (horizon 1..5):
       dc  gwettop
1   4.129    0.009
2   6.802    0.013
3   8.605    0.015
4   9.917    0.016
5  10.990    0.017

### 02_modeling_evaluation.ipynb | sel 39 | M3: prediksi DC dan kelembapan tanah, t+1..t+5
GRU MAE test (horizon 1..5):

### 02_modeling_evaluation.ipynb | sel 39 | M3: prediksi DC dan kelembapan tanah, t+1..t+5
dc  gwettop
1   4.530    0.009
2   6.720    0.012
3   8.385    0.014
4   9.477    0.015
5  10.392    0.016

### 02_modeling_evaluation.ipynb | sel 42 | Laporan metrik lengkap (test 2020 sampai 2025)
M1 akurasi: 0.9954 | balanced accuracy: 0.922

### 02_modeling_evaluation.ipynb | sel 42 | Laporan metrik lengkap (test 2020 sampai 2025)
baseline persistence: akurasi 0.9957 | macro-F1 0.8429

### 02_modeling_evaluation.ipynb | sel 43 | Laporan metrik lengkap (test 2020 sampai 2025)
hotspot base rate test: 0.1042 | threshold alert: 0.3324

### 02_modeling_evaluation.ipynb | sel 48 | Ringkasan dan artefak
artefak tersimpan di D:\AOLAi\aol-ai-model\artifacts\v1 | M1 members: ['mlp', 'catboost'] | M2 model: catboost
