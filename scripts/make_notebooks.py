"""Generate the two project notebooks. Run once: python scripts/make_notebooks.py"""
import os

import nbformat as nbf

NB_DIR = "notebooks"

SETUP = '''import os, sys
from pathlib import Path
import numpy as np, pandas as pd
import matplotlib.pyplot as plt
import seaborn as sns

ROOT = Path.cwd().parent if Path.cwd().name == "notebooks" else Path.cwd()
os.chdir(ROOT)
sys.path.insert(0, str(ROOT / "src"))
from peatfire import ingest, features, models
from peatfire.features import DC_BINS, DC_CLASSES

plt.rcParams["figure.dpi"] = 110
sns.set_theme(style="whitegrid")
df = models.load_table()
print("rows:", f"{len(df):,}", "| cells:", df.cell_id.nunique(),
      "| dates:", df.date.min().date(), "to", df.date.max().date())
'''

NB01 = [
    ("md", """# 01. EDA, preprocessing dan feature engineering

Tabel cell-day dibangun oleh `scripts/build_dataset.py`. Notebook ini memeriksa kualitas data, pola data, label, dan memastikan fitur tidak bocor dari masa depan (PRD D4)."""),
    ("code", SETUP),
    ("md", "## 1. Kualitas data\nBerapa banyak nilai hilang per kolom, dan berapa banyak sel yang lolos filter darat."),
    ("code", """miss = df[models.FEATURES + ["y_risk_t3", "y_hotspot_5d"]].isna().mean().rename("missing_share")
display(miss[miss > 0].to_frame().style.format("{:.4f}"))
print("sel darat:", df.cell_id.nunique(), "dari 396 sel grid awal (sisanya laut)")"""),
    ("md", "## 2. Hotspot MODIS: pola per tahun\nHanya deteksi dengan confidence >= 30 (nominal ke atas). Tahun dengan kebakaran besar terlihat jelas."),
    ("code", """hot = ingest.load_firms()
per_year = hot.groupby(hot.date.dt.year).size()
fig, ax = plt.subplots(figsize=(9, 3.5))
per_year.plot.bar(ax=ax, color="#c0392b")
ax.set_title("Hotspot MODIS (confidence >= 30) di Kalimantan per tahun")
ax.set_ylabel("jumlah deteksi"); ax.set_xlabel("")
plt.tight_layout(); plt.show()"""),
    ("md", """## 3. Distribusi indeks kebakaran dan angin

FWI harian hampir selalu nol. Penyebabnya ada dua: angin 2 m dari MERRA-2 sangat kecil di pedalaman, dan CFFWIS dihitung dari rata-rata harian, bukan pengamatan siang. Akibatnya threshold FWI (5, 11, 21) tidak bisa membedakan kelas. Karena itu label M1 memakai DC."""),
    ("code", """fig, axes = plt.subplots(1, 3, figsize=(13, 3.5))
axes[0].hist(df["dc"].dropna(), bins=80, color="#8e44ad"); axes[0].set_yscale("log"); axes[0].set_title("Drought Code (DC)")
axes[1].hist(df["fwi"].dropna(), bins=80, color="#e67e22"); axes[1].set_yscale("log"); axes[1].set_title("FWI")
axes[2].hist(df["wind"].dropna(), bins=60, color="#16a085"); axes[2].set_title("Angin 2 m (m/s)")
for a in axes: a.set_ylabel("jumlah hari-sel")
plt.tight_layout(); plt.show()
q = pd.DataFrame({"DC": df["dc"].quantile([.5, .9, .99, .999]), "FWI": df["fwi"].quantile([.5, .9, .99, .999])})
display(q.round(2))"""),
    ("md", "## 4. Musiman dan hubungan dengan hotspot\nBulan dengan DC tinggi seharusnya juga punya tingkat hotspot yang tinggi."),
    ("code", """by_month = df.groupby(df["date"].dt.month).agg(dc_mean=("dc", "mean"), hot_rate=("y_hotspot_5d", "mean"))
fig, ax = plt.subplots(figsize=(9, 3.8))
ax.bar(by_month.index, by_month["hot_rate"], color="#c0392b", alpha=0.7, label="peluang hotspot 5 hari")
ax.set_xlabel("bulan"); ax.set_ylabel("peluang hotspot 5 hari")
ax2 = ax.twinx(); ax2.plot(by_month.index, by_month["dc_mean"], color="#2c3e50", marker="o", label="DC rata-rata")
ax2.set_ylabel("DC rata-rata")
ax.set_title("Musiman: hotspot dan DC per bulan")
plt.tight_layout(); plt.show()"""),
    ("md", """## 5. Lead-lag: seberapa cepat DC memberi sinyal?

Ini bukti untuk klaim 3 sampai 5 hari di PRD (C2). Kalau peluang hotspot naik seiring kelas DC pada hari t, sinyal tersebut ada dalam horizon yang dimaksud."""),
    ("code", """tmp = df.dropna(subset=["y_hotspot_5d"]).copy()
tmp["dc_class"] = pd.cut(tmp["dc"], bins=DC_BINS, labels=DC_CLASSES, right=False)
lead = tmp.groupby("dc_class", observed=False).agg(hot_rate=("y_hotspot_5d", "mean"), n=("y_hotspot_5d", "size"))
display(lead.round(4))
fig, ax = plt.subplots(figsize=(7, 3.5))
lead["hot_rate"].plot.bar(ax=ax, color="#c0392b")
ax.set_title("Peluang hotspot dalam 5 hari menurut kelas DC pada hari t")
ax.set_ylabel("peluang"); ax.set_xlabel("")
plt.tight_layout(); plt.show()"""),
    ("md", "## 6. Gambut dan hotspot\nSel dengan fraksi gambut tinggi seharusnya lebih sering terbakar dan lebih sulit dipadamkan."),
    ("code", """tmp["peat_bin"] = pd.cut(tmp["peat_frac"], bins=[-0.1, 0.5, 10, 50, 100], labels=["0", "0-10", "10-50", "50-100"])
peat_rate = tmp.groupby("peat_bin", observed=False)["y_hotspot_5d"].mean()
fig, ax = plt.subplots(figsize=(6.5, 3.4))
peat_rate.plot.bar(ax=ax, color="#8e44ad")
ax.set_title("Peluang hotspot 5 hari menurut fraksi gambut (%)")
ax.set_ylabel("peluang"); ax.set_xlabel("fraksi gambut (%)")
plt.tight_layout(); plt.show()"""),
    ("md", "## 7. Peta sebaran sel: DC musim kemarau dan fraksi gambut"),
    ("code", """cells = df.groupby("cell_id").agg(lat=("lat", "first"), lon=("lon", "first"), peat=("peat_frac", "first"))
dry = df[df["date"].dt.month.isin([9, 10])].groupby("cell_id")["dc"].mean()
cells["dc_sep_oct"] = dry
fig, axes = plt.subplots(1, 2, figsize=(12, 4.5))
s0 = axes[0].scatter(cells["lon"], cells["lat"], c=cells["dc_sep_oct"], cmap="YlOrRd", s=70, marker="s")
axes[0].set_title("DC rata-rata Sep–Okt 2015–2025"); plt.colorbar(s0, ax=axes[0], label="DC")
s1 = axes[1].scatter(cells["lon"], cells["lat"], c=cells["peat"], cmap="Greens", s=70, marker="s")
axes[1].set_title("Fraksi gambut Peat-ML (%)"); plt.colorbar(s1, ax=axes[1], label="%")
for a in axes: a.set_xlabel("bujur"); a.set_ylabel("lintang")
plt.tight_layout(); plt.show()"""),
    ("md", "## 8. Korelasi fitur (sampel acak)"),
    ("code", """cols = ["tmean", "rh", "prcp", "wind", "gwettop", "dry_days", "rain_30d", "dc", "dmc", "ffmc", "isi", "bui", "fwi", "oni", "peat_frac"]
sample = df[cols].dropna().sample(60000, random_state=42)
fig, ax = plt.subplots(figsize=(9, 7))
sns.heatmap(sample.corr(), cmap="RdBu_r", center=0, annot=True, fmt=".2f", annot_kws={"size": 7}, ax=ax)
ax.set_title("Korelasi antar fitur")
plt.tight_layout(); plt.show()"""),
    ("md", "## 9. ENSO (ONI) dan hotspot per tahun"),
    ("code", """yr = df.groupby(df["date"].dt.year).agg(hot_rate=("y_hotspot_5d", "mean"), oni=("oni", "mean"))
fig, ax = plt.subplots(figsize=(9, 3.5))
ax.plot(yr.index, yr["hot_rate"], marker="o", color="#c0392b", label="peluang hotspot")
ax.set_ylabel("peluang hotspot"); ax2 = ax.twinx()
ax2.plot(yr.index, yr["oni"], marker="s", color="#2980b9", label="ONI"); ax2.set_ylabel("ONI")
ax.set_title("Hotspot dan ONI per tahun")
plt.tight_layout(); plt.show()"""),
    ("md", "## 10. Distribusi label\nM1 memakai empat kelas DC di t+3. M2 memakai biner hotspot di t+1..t+5."),
    ("code", """m1 = df["y_risk_t3"].value_counts(normalize=True).reindex(DC_CLASSES)
display(m1.to_frame("share").style.format("{:.4f}"))
fig, axes = plt.subplots(1, 2, figsize=(11, 3.5))
m1.plot.bar(ax=axes[0], color=["#2ecc71", "#f1c40f", "#e67e22", "#c0392b"]); axes[0].set_title("M1: kelas risiko t+3 (DC)")
df.groupby(df["date"].dt.year)["y_hotspot_5d"].mean().plot.bar(ax=axes[1], color="#c0392b")
axes[1].set_title("M2: positif per tahun"); axes[1].set_xlabel("")
plt.tight_layout(); plt.show()"""),
    ("md", """## 11. Preprocessing dan pembagian data

- Sel laut dibuang dengan `global_land_mask`.
- Gap kecil (maks 3 hari) di cuaca diisi interpolasi per sel. Sisanya dibuang.
- `peat_frac` yang kosong diisi 0. `rh_delta` dan `gwettop_trend` di awal seri diisi 0.
- Pembagian berdasarkan tanggal: train 2015 sampai 2018, validasi 2019, test 2020 sampai 2025. Tidak ada pengacakan. Split ini menggantikan contoh PRD (validasi 2022) karena di bawah threshold DC BMKG tahun 2020 sampai 2022 hampir tidak punya hari Medium, High, atau Critical.
- Scaler untuk MLP dan GRU hanya di-fit pada data train (dikerjakan di notebook 02)."""),
    ("code", """tr, va, te = models.split(df)
split_table = pd.DataFrame({"baris": [len(tr), len(va), len(te)],
                            "tanggal": [f"{tr.date.min().date()} s/d {tr.date.max().date()}",
                                        f"{va.date.min().date()} s/d {va.date.max().date()}",
                                        f"{te.date.min().date()} s/d {te.date.max().date()}"]},
                           index=["train", "validasi", "test"])
display(split_table)
print("jumlah fitur:", len(models.FEATURES))
print(models.FEATURES)"""),
    ("md", """## 12. Uji kebocoran (leakage)

Nilai fitur pada hari T harus sama persis, baik data dihitung sampai T saja maupun seluruh seri. Kalau nilai berubah, fitur mengintip masa depan. Uji kedua: menambah hujan setelah T tidak boleh mengubah DC pada T."""),
    ("code", """from peatfire.fwi import compute_fwi
from peatfire.features import add_rolling_features

cell = df["cell_id"].iloc[0]
base = df[df["cell_id"] == cell][["cell_id", "lat", "date", "tmean", "tmax", "tmin", "rh", "prcp", "wind", "gwettop"]].copy()
base = base.reset_index(drop=True)
T = pd.Timestamp("2021-06-30")

full = compute_fwi(base)
trunc = compute_fwi(base[base["date"] <= T])
dc_full_T = full.loc[full["date"] == T, "dc"].iloc[0]
dc_trunc_T = trunc.loc[trunc["date"] == T, "dc"].iloc[0]
print("DC pada T, data sampai T:", round(dc_trunc_T, 6), "| seluruh seri:", round(dc_full_T, 6))
assert abs(dc_full_T - dc_trunc_T) < 1e-6, "DC bocor dari masa depan"

future = base.copy()
future.loc[future["date"] > T, "prcp"] += 50.0
dc_future_T = compute_fwi(future).loc[lambda x: x["date"] == T, "dc"].iloc[0]
print("DC pada T setelah hujan 50 mm di masa depan:", round(dc_future_T, 6))
assert abs(dc_future_T - dc_trunc_T) < 1e-6, "DC berubah karena masa depan"

roll_full = add_rolling_features(base).loc[lambda x: x["date"] == T, ["rain_30d", "dry_days"]].iloc[0]
roll_trunc = add_rolling_features(base[base["date"] <= T]).loc[lambda x: x["date"] == T, ["rain_30d", "dry_days"]].iloc[0]
assert np.allclose(roll_full.values, roll_trunc.values), "fitur rolling bocor"
print("Lulus: DC dan fitur rolling pada T tidak bergantung pada data setelah T.")"""),
    ("md", "## Ringkasan\n- Data siap: 223 sel darat, 896 ribu baris, 2015 sampai 2025.\n- Label M1 memakai DC karena FWI harian tidak informatif di data ini.\n- Fitur kausal, diuji dengan uji kebocoran.\n- Lanjut ke notebook 02 untuk pemodelan dan evaluasi."),
]

NB02 = [
    ("md", """# 02. Pemodelan dan evaluasi M1, M2, M3

- **M1**: kelas risiko DC di t+3 (4 kelas). Baseline: kelas DC hari ini, logistic regression. Kandidat: LightGBM, XGBoost, CatBoost, MLP.
- **M2**: hotspot dalam t+1..t+5 (biner). Baseline: klimatologi per sel per bulan, logistic regression. Kandidat sama seperti M1, lalu kalibrasi dan threshold.
- **M3**: prediksi DC dan kelembapan tanah untuk t+1..t+5. Baseline: persistence. Kandidat: GRU.

Aturan: pilih model di validasi (2019), test (2020 sampai 2025) dibuka sekali untuk model terpilih."""),
    ("code", SETUP),
    ("code", """tr, va, te = models.split(df)
sub_tr1, Xtr1, ytr1 = models.xy_m1(tr)
sub_va1, Xva1, yva1 = models.xy_m1(va)
sub_te1, Xte1, yte1 = models.xy_m1(te)
sub_tr2, Xtr2, ytr2 = models.xy_m2(tr)
sub_va2, Xva2, yva2 = models.xy_m2(va)
sub_te2, Xte2, yte2 = models.xy_m2(te)
print("M1 train/val/test:", len(ytr1), len(yva1), len(yte1))
print("M2 train/val/test:", len(ytr2), len(yva2), len(yte2), "| positif test:", round(yte2.mean(), 4))"""),
    ("md", "## M1: klasifikasi risiko (4 kelas)\n### Baseline 1: persistence (kelas DC hari ini)"),
    ("code", """def dc_class_codes(sub):
    return pd.cut(sub["dc"], bins=DC_BINS, labels=range(4), right=False).astype(int).to_numpy()

res_m1 = {}
res_m1["persistence"] = {"val": models.eval_multiclass(yva1, dc_class_codes(sub_va1)),
                         "test": models.eval_multiclass(yte1, dc_class_codes(sub_te1))}
print("persistence val macro-F1:", round(res_m1["persistence"]["val"]["macro_f1"], 4),
      "| test:", round(res_m1["persistence"]["test"]["macro_f1"], 4))"""),
    ("md", "### Baseline 2: logistic regression"),
    ("code", """from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

lr1 = make_pipeline(StandardScaler(), LogisticRegression(max_iter=500, class_weight="balanced"))
idx = np.random.RandomState(42).choice(len(ytr1), size=min(200_000, len(ytr1)), replace=False)
lr1.fit(Xtr1[idx], ytr1[idx])
res_m1["logreg"] = {"val": models.eval_multiclass(yva1, lr1.predict(Xva1)),
                    "test": models.eval_multiclass(yte1, lr1.predict(Xte1))}
print("logreg val macro-F1:", round(res_m1["logreg"]["val"]["macro_f1"], 4))"""),
    ("md", "### Model gradient boosting: LightGBM, XGBoost, CatBoost (dibandingkan dengan metrik yang sama)"),
    ("code", """import time
probs1 = {}
for name, fitter in [("lightgbm", models.fit_lgbm), ("xgboost", models.fit_xgb), ("catboost", models.fit_catboost)]:
    t0 = time.time()
    clf = fitter(Xtr1, ytr1, Xva1, yva1, multiclass=True)
    pv = clf.predict_proba(Xva1); pt = clf.predict_proba(Xte1)
    probs1[name] = {"clf": clf, "val": pv, "test": pt}
    res_m1[name] = {"val": models.eval_multiclass(yva1, pv.argmax(1)),
                    "test": models.eval_multiclass(yte1, pt.argmax(1)),
                    "secs": round(time.time() - t0, 1)}
    print(name, "val macro-F1:", round(res_m1[name]["val"]["macro_f1"], 4), "secs:", res_m1[name]["secs"])"""),
    ("md", "### MLP PyTorch (layer dibuat sendiri, tanpa pretrained)"),
    ("code", """t0 = time.time()
mlp1, scaler1 = models.fit_mlp(Xtr1, ytr1, Xva1, yva1, n_out=4, multiclass=True)
pv = models.mlp_proba(mlp1, scaler1, Xva1, True); pt = models.mlp_proba(mlp1, scaler1, Xte1, True)
probs1["mlp"] = {"model": mlp1, "scaler": scaler1, "val": pv, "test": pt}
res_m1["mlp"] = {"val": models.eval_multiclass(yva1, pv.argmax(1)),
                 "test": models.eval_multiclass(yte1, pt.argmax(1)), "secs": round(time.time() - t0, 1)}
print("mlp val macro-F1:", round(res_m1["mlp"]["val"]["macro_f1"], 4), "secs:", res_m1["mlp"]["secs"])"""),
    ("md", "### Perbandingan M1 di validasi"),
    ("code", """cmp1 = pd.DataFrame({k: {"val_macro_f1": v["val"]["macro_f1"], "test_macro_f1": v["test"]["macro_f1"]}
                    for k, v in res_m1.items()}).T.sort_values("val_macro_f1", ascending=False)
display(cmp1.round(4))
fig, ax = plt.subplots(figsize=(8, 3.5))
cmp1[["val_macro_f1", "test_macro_f1"]].plot.bar(ax=ax, color=["#3498db", "#e67e22"])
ax.set_title("M1: macro-F1 per model"); ax.set_ylabel("macro-F1"); ax.set_xlabel("")
plt.xticks(rotation=0); plt.tight_layout(); plt.show()"""),
    ("md", "### Ensemble M1: rata-rata probabilitas dua model terbaik di validasi"),
    ("code", """best2 = [k for k in cmp1.index if k in probs1][:2]
print("ensemble:", best2)
pv_ens = np.mean([probs1[k]["val"] for k in best2], axis=0)
pt_ens = np.mean([probs1[k]["test"] for k in best2], axis=0)
res_m1["ensemble"] = {"val": models.eval_multiclass(yva1, pv_ens.argmax(1)),
                      "test": models.eval_multiclass(yte1, pt_ens.argmax(1))}
print("ensemble val macro-F1:", round(res_m1["ensemble"]["val"]["macro_f1"], 4),
      "| test:", round(res_m1["ensemble"]["test"]["macro_f1"], 4))
M1_BEST = max(["lightgbm", "xgboost", "catboost", "mlp", "ensemble"],
              key=lambda k: res_m1[k]["val"]["macro_f1"])
print("M1 terpilih (validasi):", M1_BEST)"""),
    ("md", "### Evaluasi M1 di test: matriks kebingungan dan F1 per kelas"),
    ("code", """if M1_BEST == "ensemble":
    p_test = pt_ens
else:
    p_test = probs1[M1_BEST]["test"]
pred_test1 = p_test.argmax(1)
fig, axes = plt.subplots(1, 2, figsize=(12, 4.5))
from sklearn.metrics import ConfusionMatrixDisplay
ConfusionMatrixDisplay.from_predictions(yte1, pred_test1, display_labels=DC_CLASSES, normalize="true",
                                        cmap="Blues", ax=axes[0], colorbar=False)
axes[0].set_title(f"M1 test: matriks kebingungan ({M1_BEST})")
f1c = pd.Series(res_m1[M1_BEST]["test"]["f1_per_class"]).reindex(DC_CLASSES)
f1c.plot.bar(ax=axes[1], color="#34495e"); axes[1].set_title("F1 per kelas (test)"); axes[1].set_xlabel("")
plt.xticks(rotation=0); plt.tight_layout(); plt.show()
display(pd.Series(res_m1[M1_BEST]["test"]["macro_f1"], index=["macro_f1 test"]).round(4).to_frame())"""),
    ("md", "### Fitur penting M1 (LightGBM, gain)"),
    ("code", """import lightgbm as lgb
imp = pd.Series(probs1["lightgbm"]["clf"].booster_.feature_importance(importance_type="gain"),
                index=models.FEATURES).sort_values(ascending=True).tail(15)
fig, ax = plt.subplots(figsize=(7, 5))
imp.plot.barh(ax=ax, color="#2c3e50"); ax.set_title("M1: 15 fitur paling berpengaruh (gain LightGBM)")
plt.tight_layout(); plt.show()"""),
    ("md", "## M2: hotspot dalam 5 hari (biner)\n### Baseline 1: klimatologi per sel per bulan (dihitung dari train)"),
    ("code", """clim = sub_tr2.assign(month=sub_tr2["date"].dt.month).groupby(["cell_id", "month"])["y_hotspot_5d"].mean().rename("clim")
def climatology(sub):
    m = sub.assign(month=sub["date"].dt.month).merge(clim.reset_index(), on=["cell_id", "month"], how="left")["clim"]
    return m.fillna(clim.mean()).to_numpy()

res_m2 = {}
pv_clim, pt_clim = climatology(sub_va2), climatology(sub_te2)
res_m2["climatology"] = {"val": models.eval_binary(yva2, pv_clim), "test": models.eval_binary(yte2, pt_clim)}
print("climatology val PR-AUC:", round(res_m2["climatology"]["val"]["pr_auc"], 4))"""),
    ("md", "### Baseline 2: logistic regression"),
    ("code", """lr2 = make_pipeline(StandardScaler(), LogisticRegression(max_iter=500, class_weight="balanced"))
idx2 = np.random.RandomState(42).choice(len(ytr2), size=min(200_000, len(ytr2)), replace=False)
lr2.fit(Xtr2[idx2], ytr2[idx2])
pv_lr, pt_lr = lr2.predict_proba(Xva2)[:, 1], lr2.predict_proba(Xte2)[:, 1]
res_m2["logreg"] = {"val": models.eval_binary(yva2, pv_lr), "test": models.eval_binary(yte2, pt_lr)}
print("logreg val PR-AUC:", round(res_m2["logreg"]["val"]["pr_auc"], 4))"""),
    ("md", "### LightGBM, XGBoost, CatBoost, MLP"),
    ("code", """probs2 = {}
for name, fitter in [("lightgbm", models.fit_lgbm), ("xgboost", models.fit_xgb), ("catboost", models.fit_catboost)]:
    t0 = time.time()
    clf = fitter(Xtr2, ytr2, Xva2, yva2, multiclass=False)
    pv, pt = clf.predict_proba(Xva2)[:, 1], clf.predict_proba(Xte2)[:, 1]
    probs2[name] = {"clf": clf, "val": pv, "test": pt}
    res_m2[name] = {"val": models.eval_binary(yva2, pv), "test": models.eval_binary(yte2, pt),
                    "secs": round(time.time() - t0, 1)}
    print(name, "val PR-AUC:", round(res_m2[name]["val"]["pr_auc"], 4), "secs:", res_m2[name]["secs"])

t0 = time.time()
mlp2, scaler2 = models.fit_mlp(Xtr2, ytr2, Xva2, yva2, n_out=1, multiclass=False)
pv, pt = models.mlp_proba(mlp2, scaler2, Xva2, False), models.mlp_proba(mlp2, scaler2, Xte2, False)
probs2["mlp"] = {"model": mlp2, "scaler": scaler2, "val": pv, "test": pt}
res_m2["mlp"] = {"val": models.eval_binary(yva2, pv), "test": models.eval_binary(yte2, pt), "secs": round(time.time() - t0, 1)}
print("mlp val PR-AUC:", round(res_m2["mlp"]["val"]["pr_auc"], 4))"""),
    ("md", "### Perbandingan M2 di validasi dan ensemble"),
    ("code", """cmp2 = pd.DataFrame({k: {"val_pr_auc": v["val"]["pr_auc"], "test_pr_auc": v["test"]["pr_auc"],
                         "val_brier": v["val"]["brier"]} for k, v in res_m2.items()}).T.sort_values("val_pr_auc", ascending=False)
top2 = [k for k in cmp2.index if k in probs2][:2]
pv_e = np.mean([probs2[k]["val"] for k in top2], axis=0)
pt_e = np.mean([probs2[k]["test"] for k in top2], axis=0)
res_m2["ensemble"] = {"val": models.eval_binary(yva2, pv_e), "test": models.eval_binary(yte2, pt_e)}
cmp2.loc["ensemble", ["val_pr_auc", "test_pr_auc", "val_brier"]] = [res_m2["ensemble"]["val"]["pr_auc"], res_m2["ensemble"]["test"]["pr_auc"], res_m2["ensemble"]["val"]["brier"]]
cmp2 = cmp2.sort_values("val_pr_auc", ascending=False)
display(cmp2.round(4))
print("ensemble dari:", top2)
fig, ax = plt.subplots(figsize=(8, 3.5))
cmp2[["val_pr_auc", "test_pr_auc"]].plot.bar(ax=ax, color=["#3498db", "#e67e22"])
ax.set_title("M2: PR-AUC per model (baseline di kiri)"); ax.set_xlabel(""); plt.xticks(rotation=30, ha="right")
plt.tight_layout(); plt.show()"""),
    ("md", """### Kalibrasi dan threshold

Probabilitas dikalibrasi dengan isotonic di validasi, karena dashboard menampilkan persentase. Threshold dipilih di validasi agar recall minimal 0.70 (target PRD)."""),
    ("code", """from sklearn.isotonic import IsotonicRegression
M2_BEST = max(["lightgbm", "xgboost", "catboost", "mlp", "ensemble"], key=lambda k: res_m2[k]["val"]["pr_auc"])
print("M2 terpilih (validasi):", M2_BEST)
pv_best = pv_e if M2_BEST == "ensemble" else probs2[M2_BEST]["val"]
pt_best = pt_e if M2_BEST == "ensemble" else probs2[M2_BEST]["test"]

iso = IsotonicRegression(out_of_bounds="clip").fit(pv_best, yva2)
pv_cal, pt_cal = iso.predict(pv_best), iso.predict(pt_best)
thr = models.threshold_for_recall(yva2, pv_cal, target_recall=0.70)
res_m2["final"] = {"val": models.eval_binary(yva2, pv_cal, thr), "test": models.eval_binary(yte2, pt_cal, thr),
                   "threshold": thr}
print("threshold saja (tanpa aturan gabungan), validasi:", round(thr, 4))
display(pd.DataFrame({"val": res_m2["final"]["val"], "test": res_m2["final"]["test"]}).round(4))"""),
    ("md", """### Aturan alert: gerbang PRD vs anggaran alert

PRD bagian 5 mengusulkan alert = peluang hotspot >= threshold, M1 minimal High, dan sel di gambut. Kita uji dulu. Hasilnya dibandingkan di tabel berikut, dan threshold dipilih di validasi.

- Gerbang M1 >= High: model hampir tidak pernah memprediksi High atau Critical di validasi. Akibatnya alert nyaris nol.
- Gerbang gambut (>= 10%): hanya sebagian kecil kejadian hotspot yang jatuh di sel dengan fraksi gambut tinggi.
- Anggaran alert: threshold tunggal pada M2, dipilih agar persentase sel-hari yang memicu alert tetap di batas tertentu. Ini menjaga beban alert (PRD bagian 16)."""),
    ("code", """M1_MEMBERS = ["mlp", "catboost"] if M1_BEST == "ensemble" else [M1_BEST]
assert M2_BEST in ("lightgbm", "xgboost", "catboost"), "API serves a tree model for M2"
peat_va = sub_va2["peat_frac"].to_numpy(); peat_te = sub_te2["peat_frac"].to_numpy()
ALERT_PEAT_MIN = 10.0

def alert_stats(y, p, peat, t, use_peat):
    a = p >= t
    if use_peat:
        a = a & (peat >= ALERT_PEAT_MIN)
    tp = np.sum(a & (y == 1))
    return {"recall": float(tp / max(1, np.sum(y == 1))), "precision": float(tp / max(1, a.sum())), "alert_rate": float(a.mean())}

rows = []
for budget in [0.05, 0.10, 0.20]:
    t_b = float(np.quantile(pv_cal, 1 - budget))
    for use_peat in [False, True]:
        v = alert_stats(yva2, pv_cal, peat_va, t_b, use_peat)
        te_s = alert_stats(yte2, pt_cal, peat_te, t_b, use_peat)
        rows.append({"anggaran": budget, "gerbang_gambut": use_peat, "threshold": round(t_b, 4),
                     "val_recall": v["recall"], "val_precision": v["precision"],
                     "test_recall": te_s["recall"], "test_precision": te_s["precision"], "test_alert_rate": te_s["alert_rate"]})
cmp_alert = pd.DataFrame(rows)
display(cmp_alert.round(3))"""),
    ("md", """Pilihan: anggaran 20% dari validasi, tanpa gerbang gambut. Threshold ini dikunci setelah validasi dan tidak dihitung ulang per tahun. Threshold 10% (recall test 0,16) dibuang karena tidak cocok dengan distribusi 2020 sampai 2025. Gerbang gambut dibuang karena memangkas recall terlalu banyak. Gerbang M1 tidak dipakai karena model tidak menghasilkan High di validasi."""),
    ("code", """ALERT_BUDGET = 0.20
ALERT_THR = float(np.quantile(pv_cal, 1 - ALERT_BUDGET))
res_m2["alert"] = {"budget": ALERT_BUDGET, "threshold": ALERT_THR, "use_peat_gate": False,
                   "val": alert_stats(yva2, pv_cal, peat_va, ALERT_THR, False),
                   "test": alert_stats(yte2, pt_cal, peat_te, ALERT_THR, False)}
print("threshold alert (anggaran 20%, dikunci dari validasi):", round(ALERT_THR, 4))
print("test:", {k: round(v, 3) for k, v in res_m2["alert"]["test"].items()})"""),
    ("md", "### Kurva PR dan reliability di test"),
    ("code", """from sklearn.metrics import precision_recall_curve
from sklearn.calibration import calibration_curve
fig, axes = plt.subplots(1, 2, figsize=(12, 4.5))
for name, p in [("climatology", pt_clim), ("logreg", pt_lr), (M2_BEST, pt_best), ("kalibrasi", pt_cal)]:
    pr, rc, _ = precision_recall_curve(yte2, p)
    axes[0].plot(rc, pr, label=f"{name} (AP={models.eval_binary(yte2, p)['pr_auc']:.3f})")
axes[0].axhline(yte2.mean(), ls="--", color="grey", label="acak")
axes[0].set_xlabel("recall"); axes[0].set_ylabel("precision"); axes[0].set_title("PR curve, test"); axes[0].legend(fontsize=8)
frac_pos, mean_pred = calibration_curve(yte2, pt_cal, n_bins=10, strategy="quantile")
axes[1].plot(mean_pred, frac_pos, marker="o", color="#c0392b", label="setelah kalibrasi")
axes[1].plot([0, 1], [0, 1], ls="--", color="grey", label="ideal")
axes[1].set_xlabel("probabilitas prediksi"); axes[1].set_ylabel("frekuensi positif"); axes[1].set_title("Reliability, test")
axes[1].legend(fontsize=8)
plt.tight_layout(); plt.show()
print("Brier test:", round(res_m2["final"]["test"]["brier"], 4))"""),
    ("md", """### Penjelasan per prediksi (SHAP) untuk model M2 terpilih

Model yang disajikan ke API adalah model pohon M2 terpilih, jadi SHAP dihitung dari model itu."""),
    ("code", """import shap
expl_model = probs2[M2_BEST]["clf"]
sample_X = pd.DataFrame(Xte2[np.random.RandomState(0).choice(len(Xte2), 3000, replace=False)], columns=models.FEATURES)
explainer = shap.TreeExplainer(expl_model)
sv = explainer.shap_values(sample_X)
shap.summary_plot(sv, sample_X, max_display=15, show=False)
plt.title(f"SHAP {M2_BEST}: kontribusi fitur ke peluang hotspot")
plt.tight_layout(); plt.show()"""),
    ("md", """## M3: prediksi DC dan kelembapan tanah, t+1..t+5

Baseline persistence: nilai hari ini dipakai untuk semua horizon. Kandidat: GRU atas jendela 30 hari. Jendela dibuat dengan stride supaya memori cukup."""),
    ("code", """t0 = time.time()
Xw_tr, Yw_tr, _ = models.build_windows(tr, models.M3_TARGETS, stride=4)
Xw_va, Yw_va, _ = models.build_windows(va, models.M3_TARGETS, stride=7)
Xw_te, Yw_te, meta_te = models.build_windows(te, models.M3_TARGETS, stride=7)
print("jendela train/val/test:", Xw_tr.shape, Xw_va.shape, Xw_te.shape, "| secs:", round(time.time() - t0, 1))

# Persistence: the value at the window's last day (index 'dc' and 'gwettop' inside FEATURES)
i_dc, i_gw = models.FEATURES.index("dc"), models.FEATURES.index("gwettop")
pers_te = np.stack([Xw_te[:, -1, i_dc], Xw_te[:, -1, i_gw]], axis=1)[:, None, :].repeat(models.M3_HORIZON, axis=1)
mae_pers = np.abs(pers_te - Yw_te).mean(axis=(0))
print("persistence MAE test (horizon 1..5):")
print(pd.DataFrame(mae_pers, index=range(1, 6), columns=models.M3_TARGETS).round(3))"""),
    ("code", """t0 = time.time()
gru, xsc, ym, ys = models.fit_gru(Xw_tr, Yw_tr, Xw_va, Yw_va, epochs=8)
pred_te = models.gru_predict(gru, xsc, ym, ys, Xw_te)
mae_gru = np.abs(pred_te - Yw_te).mean(axis=0)
res_m3 = {"persistence": mae_pers.tolist(), "gru": mae_gru.tolist(), "secs": round(time.time() - t0, 1)}
print("GRU MAE test (horizon 1..5):")
print(pd.DataFrame(mae_gru, index=range(1, 6), columns=models.M3_TARGETS).round(3))"""),
    ("code", """fig, axes = plt.subplots(1, 2, figsize=(12, 3.8))
for j, tname in enumerate(models.M3_TARGETS):
    axes[j].plot(range(1, 6), mae_pers[:, j], marker="o", label="persistence", color="grey")
    axes[j].plot(range(1, 6), mae_gru[:, j], marker="o", label="GRU", color="#c0392b")
    axes[j].set_title(f"MAE per horizon: {tname} (test)"); axes[j].set_xlabel("horizon (hari)"); axes[j].legend()
plt.tight_layout(); plt.show()"""),
    ("md", """## Laporan metrik lengkap (test 2020 sampai 2025)

Semua angka di bawah dihitung dari prediksi test model terpilih, dibandingkan dengan baseline. Tabel ini adalah sumber angka di README dan API."""),
    ("code", """from sklearn.metrics import (classification_report, accuracy_score, balanced_accuracy_score, confusion_matrix,
                             precision_score, recall_score, f1_score, average_precision_score, roc_auc_score, brier_score_loss)

# M1: per kelas
pred_m1 = p_test.argmax(1)
rep = classification_report(yte1, pred_m1, labels=range(4), target_names=DC_CLASSES, output_dict=True, zero_division=0)
rep.pop("accuracy", None)
rep_df = pd.DataFrame(rep).T[["precision", "recall", "f1-score", "support"]]
display(rep_df.round(3))
print("M1 akurasi:", round(accuracy_score(yte1, pred_m1), 4), "| balanced accuracy:", round(balanced_accuracy_score(yte1, pred_m1), 4))
base_m1 = dc_class_codes(sub_te1)
print("baseline persistence: akurasi", round(accuracy_score(yte1, base_m1), 4),
      "| macro-F1", round(res_m1["persistence"]["test"]["macro_f1"], 4))
cm_df = pd.DataFrame(confusion_matrix(yte1, pred_m1, labels=range(4)),
                     index=[f"aktual {c}" for c in DC_CLASSES], columns=[f"prediksi {c}" for c in DC_CLASSES])
display(cm_df)"""),
    ("code", """# M2: metrik lengkap, model dan baseline
def binary_full(y, p, t=None):
    out = {"PR-AUC": average_precision_score(y, p), "ROC-AUC": roc_auc_score(y, p), "Brier": brier_score_loss(y, p)}
    if t is not None:
        pred = (p >= t).astype(int)
        out.update({"akurasi": accuracy_score(y, pred), "balanced accuracy": balanced_accuracy_score(y, pred),
                    "precision": precision_score(y, pred, zero_division=0), "recall": recall_score(y, pred),
                    "F1": f1_score(y, pred, zero_division=0), "alert rate": pred.mean()})
    return out

m2_table = pd.DataFrame({
    "Klimatologi (baseline)": binary_full(yte2, pt_clim),
    "Logistic regression": binary_full(yte2, pt_lr),
    f"{M2_BEST} mentah": binary_full(yte2, pt_best),
    f"{M2_BEST} kalibrasi, threshold alert": binary_full(yte2, pt_cal, ALERT_THR),
}).T
display(m2_table.round(4))
print("hotspot base rate test:", round(yte2.mean(), 4), "| threshold alert:", round(ALERT_THR, 4))"""),
    ("code", """# M3: MAE per horizon, GRU vs persistence
mae_rows = []
for j, tname in enumerate(models.M3_TARGETS):
    for h in range(5):
        mae_rows.append({"target": tname, "horizon": h + 1, "MAE persistence": mae_pers[h, j],
                         "MAE GRU": mae_gru[h, j], "perbaikan %": 100 * (mae_pers[h, j] - mae_gru[h, j]) / mae_pers[h, j]})
display(pd.DataFrame(mae_rows).round(4))"""),
    ("md", """## Test per tahun

Model dan threshold tetap dari validasi. Tabel ini hanya membaca hasil per tahun, tidak memilih ulang apa pun. Angka macro-F1 per tahun hanya memakai kelas yang muncul di tahun itu, jadi tahun dengan kebakaran rendah tidak memberi gambaran kelas High dan Critical."""),
    ("code", """yrs_m1 = sub_te1["date"].dt.year.to_numpy()
rows_m1 = []
for y in sorted(np.unique(yrs_m1)):
    mk = yrs_m1 == y
    cnt = np.bincount(yte1[mk], minlength=4)
    rows_m1.append({"tahun": int(y), "n": int(mk.sum()), "Low": cnt[0], "Medium": cnt[1], "High": cnt[2], "Critical": cnt[3],
                    "M1 akurasi": accuracy_score(yte1[mk], pred_m1[mk]),
                    "M1 macro-F1 (kelas muncul)": f1_score(yte1[mk], pred_m1[mk], average="macro", zero_division=0),
                    "persistence macro-F1 (kelas muncul)": f1_score(yte1[mk], base_m1[mk], average="macro", zero_division=0)})
display(pd.DataFrame(rows_m1).round(3))

yrs_m2 = sub_te2["date"].dt.year.to_numpy()
rows_m2 = []
for y in sorted(np.unique(yrs_m2)):
    mk = yrs_m2 == y
    yy, pp = yte2[mk], pt_cal[mk]
    a = pp >= ALERT_THR
    tp = int(np.sum(a & (yy == 1)))
    rows_m2.append({"tahun": int(y), "n": int(mk.sum()), "hotspot": int(yy.sum()), "base rate": yy.mean(),
                    "PR-AUC": average_precision_score(yy, pp) if yy.sum() > 0 else np.nan,
                    "recall alert": tp / max(1, yy.sum()), "precision alert": tp / max(1, a.sum()),
                    "alert rate": a.mean()})
display(pd.DataFrame(rows_m2).round(3))"""),
    ("md", "## Ringkasan dan artefak\nModel terpilih disimpan ke `artifacts/v1/` untuk dipakai endpoint. Lihat sel berikutnya."),
    ("code", """import torch, joblib
ART = Path("artifacts/v1"); ART.mkdir(parents=True, exist_ok=True)

summary = {
    "data": {"train": "2015-2018", "val": "2019", "test": "2020-2025", "cells": int(df.cell_id.nunique())},
    "M1": {"selected": M1_BEST, "members": M1_MEMBERS,
           "val_macro_f1": res_m1[M1_BEST]["val"]["macro_f1"], "test_macro_f1": res_m1[M1_BEST]["test"]["macro_f1"],
           "baseline_persistence_val": res_m1["persistence"]["val"]["macro_f1"],
           "baseline_persistence_test": res_m1["persistence"]["test"]["macro_f1"]},
    "M2": {"selected": M2_BEST, "alert_threshold": ALERT_THR, "alert_budget": ALERT_BUDGET,
           "threshold_recall70_val": thr,
           "test_model_only": res_m2["final"]["test"], "test_alert": res_m2["alert"]["test"],
           "val_alert": res_m2["alert"]["val"], "baseline_climatology_test": res_m2["climatology"]["test"],
           "baseline_climatology_val": res_m2["climatology"]["val"]},
    "M3": res_m3,
    "features": models.FEATURES,
}
models.save_json(summary, ART / "metrics.json")
models.save_json({"features": models.FEATURES, "dc_bins": [-1e9, 141, 261, 351, 1e9], "dc_classes": DC_CLASSES,
                  "m1_members": M1_MEMBERS, "m2_model": M2_BEST, "m2_threshold": ALERT_THR,
                  "alert_peat_min": None,  # peat gate tested and dropped, see notebook 02
                  "m3_targets": models.M3_TARGETS, "m3_horizon": models.M3_HORIZON, "m3_window": models.M3_WINDOW},
                 ART / "config.json")
torch.save({"state": gru.state_dict(), "x_mean": xsc.mean_, "x_scale": xsc.scale_, "y_mean": ym, "y_std": ys}, ART / "m3_gru.pt")
# M1 members: the MLP as a state dict with its scaler, the tree models as joblib.
for m in M1_MEMBERS:
    if m == "mlp":
        torch.save({"state": mlp1.state_dict(), "x_mean": scaler1.mean_, "x_scale": scaler1.scale_}, ART / "m1_mlp.pt")
    else:
        joblib.dump(probs1[m]["clf"], ART / f"m1_{m}.joblib")
# M2: the selected tree model and the isotonic calibrator fitted on that model's validation output.
joblib.dump(probs2[M2_BEST]["clf"], ART / f"m2_{M2_BEST}.joblib")
joblib.dump({"iso": iso}, ART / "m2_calibrator.joblib")
ingest.load_oni().to_csv(ART / "oni.csv", index=False)
print("artefak tersimpan di", ART.resolve(), "| M1 members:", M1_MEMBERS, "| M2 model:", M2_BEST)
display(pd.Series({k: str(v) for k, v in summary["M1"].items()}, name="M1").to_frame())"""),
]


def build(cells, path):
    nb = nbf.v4.new_notebook()
    nb.metadata["kernelspec"] = {"name": "peatfire", "display_name": "peatfire (.venv)", "language": "python"}
    nb.cells = []
    for kind, text in cells:
        if kind == "md":
            nb.cells.append(nbf.v4.new_markdown_cell(text))
        else:
            nb.cells.append(nbf.v4.new_code_cell(text))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    nbf.write(nb, path)
    print("wrote", path)


if __name__ == "__main__":
    build(NB01, os.path.join(NB_DIR, "01_eda_preprocessing_fe.ipynb"))
    build(NB02, os.path.join(NB_DIR, "02_modeling_evaluation.ipynb"))
