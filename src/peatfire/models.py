"""Training, evaluation and artifact helpers for M1 (risk class), M2 (hotspot probability), M3 (dryness forecast).

Splits are strictly by date. Train 2015-2018, validation 2019, test 2020-2025.
The PRD example (train to 2021, validate 2022) was replaced: under BMKG DC thresholds 2020-2022 have almost
no Medium/High/Critical days, so a 2022 validation year cannot select an M1 model. See README.
"""
import json
import os

import numpy as np
import pandas as pd
from sklearn.metrics import (average_precision_score, brier_score_loss, confusion_matrix,
                             f1_score, precision_recall_curve, roc_auc_score)
from sklearn.preprocessing import StandardScaler
from sklearn.utils.class_weight import compute_sample_weight

from .features import DC_CLASSES

TRAIN_END = pd.Timestamp("2018-12-31")
VAL_END = pd.Timestamp("2019-12-31")
SEED = 42

# Features known at day t. cell_id, lat and lon are excluded: they would let the model
# memorise cells and fail the spatial holdout check (PRD 5). gwetroot is excluded because
# it is missing at sea-adjacent cells.
FEATURES = [
    "tmean", "tmax", "tmin", "rh", "prcp", "wind", "gwettop",
    "dry_days", "rain_7d", "rain_14d", "rain_30d",
    "rh_delta_3d", "rh_delta_7d", "rh_mean_7d", "tmean_7d", "wind_7d",
    "gwettop_7d", "gwettop_trend_7d", "doy_sin", "doy_cos",
    "dc", "dmc", "ffmc", "isi", "bui", "fwi", "oni", "peat_frac",
]
M3_TARGETS = ["dc", "gwettop"]
M3_HORIZON = 5
M3_WINDOW = 30


def load_table(path=os.path.join("data", "processed", "cell_day.parquet")):
    df = pd.read_parquet(path).sort_values(["cell_id", "date"]).reset_index(drop=True)
    df["peat_frac"] = df["peat_frac"].fillna(0.0)
    for c in ["rh_delta_3d", "rh_delta_7d", "gwettop_trend_7d"]:
        df[c] = df[c].fillna(0.0)
    return df


def split(df):
    tr = df[df["date"] <= TRAIN_END]
    va = df[(df["date"] > TRAIN_END) & (df["date"] <= VAL_END)]
    te = df[df["date"] > VAL_END]
    return tr, va, te


def xy_m1(df):
    sub = df.dropna(subset=FEATURES + ["y_risk_t3"])
    y = sub["y_risk_t3"].cat.codes.to_numpy()
    return sub, sub[FEATURES].to_numpy(np.float32), y


def xy_m2(df):
    sub = df.dropna(subset=FEATURES + ["y_hotspot_5d"])
    return sub, sub[FEATURES].to_numpy(np.float32), sub["y_hotspot_5d"].to_numpy().astype(int)


# ----- metrics -----

def eval_multiclass(y_true, y_pred):
    return {
        "macro_f1": float(f1_score(y_true, y_pred, average="macro", labels=range(4), zero_division=0)),
        "f1_per_class": {c: float(v) for c, v in zip(DC_CLASSES, f1_score(y_true, y_pred, average=None, labels=range(4), zero_division=0))},
        "confusion": confusion_matrix(y_true, y_pred, labels=range(4)).tolist(),
    }


def eval_binary(y_true, p, threshold=None):
    out = {
        "pr_auc": float(average_precision_score(y_true, p)),
        "roc_auc": float(roc_auc_score(y_true, p)),
        "brier": float(brier_score_loss(y_true, p)),
        "base_rate": float(np.mean(y_true)),
    }
    if threshold is not None:
        pred = p >= threshold
        tp = np.sum(pred & (y_true == 1))
        out["recall"] = float(tp / max(1, np.sum(y_true == 1)))
        out["precision"] = float(tp / max(1, np.sum(pred)))
        out["alert_rate"] = float(np.mean(pred))
    return out


def threshold_for_recall(y_true, p, target_recall=0.70):
    """Highest threshold that still reaches the target recall on the given (validation) set."""
    prec, rec, thr = precision_recall_curve(y_true, p)
    ok = np.where(rec[:-1] >= target_recall)[0]
    if len(ok) == 0:
        return float(np.min(p))
    return float(thr[ok[-1]])


# ----- models -----

def fit_lgbm(X, y, Xv, yv, multiclass, seed=SEED):
    import lightgbm as lgb
    params = dict(n_estimators=2000, learning_rate=0.05, num_leaves=63, subsample=0.8,
                  subsample_freq=1, colsample_bytree=0.8, random_state=seed, verbose=-1)
    if multiclass:
        clf = lgb.LGBMClassifier(class_weight="balanced", **params)
    else:
        clf = lgb.LGBMClassifier(**params)
        params_pos = (len(y) - y.sum()) / max(1, y.sum())
        clf.set_params(scale_pos_weight=params_pos)
    clf.fit(X, y, eval_set=[(Xv, yv)], callbacks=[lgb.early_stopping(100, verbose=False)])
    return clf


def fit_xgb(X, y, Xv, yv, multiclass, seed=SEED):
    import xgboost as xgb
    kw = dict(n_estimators=2000, learning_rate=0.05, max_depth=6, subsample=0.8,
              colsample_bytree=0.8, tree_method="hist", early_stopping_rounds=100,
              random_state=seed, n_jobs=-1)
    if multiclass:
        clf = xgb.XGBClassifier(objective="multi:softprob", eval_metric="mlogloss", **kw)
        sw = compute_sample_weight("balanced", y)
        clf.fit(X, y, sample_weight=sw, eval_set=[(Xv, yv)], verbose=False)
    else:
        clf = xgb.XGBClassifier(objective="binary:logistic", eval_metric="aucpr",
                                scale_pos_weight=(len(y) - y.sum()) / max(1, y.sum()), **kw)
        clf.fit(X, y, eval_set=[(Xv, yv)], verbose=False)
    return clf


def fit_catboost(X, y, Xv, yv, multiclass, seed=SEED):
    from catboost import CatBoostClassifier
    kw = dict(iterations=2000, learning_rate=0.05, depth=6, random_seed=seed,
              early_stopping_rounds=100, verbose=0, thread_count=-1)
    if multiclass:
        clf = CatBoostClassifier(loss_function="MultiClass", auto_class_weights="Balanced", **kw)
    else:
        clf = CatBoostClassifier(loss_function="Logloss", scale_pos_weight=(len(y) - y.sum()) / max(1, y.sum()), **kw)
    clf.fit(X, y, eval_set=(Xv, yv))
    return clf


def predict_proba(clf, X):
    return clf.predict_proba(X)


# ----- MLP (PyTorch, from scratch layers, no pretrained weights) -----

def fit_mlp(X, y, Xv, yv, n_out, multiclass, epochs=30, seed=SEED, patience=5):
    import torch
    import torch.nn as nn
    torch.manual_seed(seed)
    np.random.seed(seed)
    scaler = StandardScaler().fit(X)
    Xt = torch.tensor(scaler.transform(X), dtype=torch.float32)
    Xvt = torch.tensor(scaler.transform(Xv), dtype=torch.float32)
    yt = torch.tensor(y, dtype=torch.long if multiclass else torch.float32)

    model = nn.Sequential(
        nn.Linear(X.shape[1], 128), nn.ReLU(), nn.Dropout(0.2),
        nn.Linear(128, 64), nn.ReLU(), nn.Dropout(0.2),
        nn.Linear(64, n_out if multiclass else 1),
    )
    if multiclass:
        counts = np.bincount(y, minlength=n_out).astype(float)
        w = torch.tensor(len(y) / (n_out * np.maximum(counts, 1)), dtype=torch.float32)
        loss_fn = nn.CrossEntropyLoss(weight=w)
    else:
        pos_w = torch.tensor((len(y) - y.sum()) / max(1, y.sum()), dtype=torch.float32)
        loss_fn = nn.BCEWithLogitsLoss(pos_weight=pos_w)

    opt = torch.optim.Adam(model.parameters(), lr=1e-3)
    best, best_state, bad = np.inf, None, 0
    g = torch.Generator().manual_seed(seed)
    for ep in range(epochs):
        model.train()
        perm = torch.randperm(len(Xt), generator=g)
        for i in range(0, len(Xt), 2048):
            idx = perm[i:i + 2048]
            opt.zero_grad()
            out = model(Xt[idx])
            loss = loss_fn(out if multiclass else out.squeeze(1), yt[idx])
            loss.backward()
            opt.step()
        model.eval()
        with torch.no_grad():
            vout = model(Xvt)
            vloss = loss_fn(vout if multiclass else vout.squeeze(1),
                            torch.tensor(yv, dtype=torch.long if multiclass else torch.float32)).item()
        if vloss < best - 1e-4:
            best, bad = vloss, 0
            best_state = {k: v.clone() for k, v in model.state_dict().items()}
        else:
            bad += 1
            if bad >= patience:
                break
    model.load_state_dict(best_state)
    model.eval()
    return model, scaler


def mlp_proba(model, scaler, X, multiclass):
    import torch
    with torch.no_grad():
        out = model(torch.tensor(scaler.transform(X), dtype=torch.float32))
    if multiclass:
        return torch.softmax(out, dim=1).numpy()
    return torch.sigmoid(out.squeeze(1)).numpy()


# ----- M3: GRU sequence forecaster -----

def build_windows(df, targets, window=M3_WINDOW, horizon=M3_HORIZON, stride=1):
    """Return X (n, window, F), Y (n, horizon, T) and the scaler-ready raw arrays, per cell."""
    feats = FEATURES
    Xs, Ys, meta = [], [], []
    for cell, g in df.groupby("cell_id", sort=False):
        g = g.sort_values("date")
        F = g[feats].to_numpy(np.float32)
        T = g[targets].to_numpy(np.float32)
        n = len(g)
        for end in range(window - 1, n - horizon, stride):
            x = F[end - window + 1: end + 1]
            y = T[end + 1: end + 1 + horizon]
            if np.isnan(y).any() or np.isnan(x).any():
                continue
            Xs.append(x)
            Ys.append(y)
            meta.append((cell, g["date"].iloc[end]))
    return np.stack(Xs), np.stack(Ys), meta


def fit_gru(Xtr, Ytr, Xva, Yva, epochs=8, seed=SEED, hidden=64):
    import torch
    import torch.nn as nn
    torch.manual_seed(seed)
    n, w, f = Xtr.shape
    x_scaler = StandardScaler().fit(Xtr.reshape(-1, f))
    y_mean, y_std = Ytr.reshape(-1, Ytr.shape[-1]).mean(0), Ytr.reshape(-1, Ytr.shape[-1]).std(0) + 1e-6

    def prep(X, Y=None):
        Xn = x_scaler.transform(X.reshape(-1, f)).reshape(X.shape).astype(np.float32)
        Xt = torch.tensor(Xn)
        if Y is None:
            return Xt
        Yn = ((Y - y_mean) / y_std).astype(np.float32)
        return Xt, torch.tensor(Yn)

    Xt, Yt = prep(Xtr, Ytr)
    Xvt, Yvt = prep(Xva, Yva)

    class GRUForecaster(nn.Module):
        def __init__(self):
            super().__init__()
            self.gru = nn.GRU(f, hidden, batch_first=True)
            self.head = nn.Linear(hidden, M3_HORIZON * len(M3_TARGETS))

        def forward(self, x):
            _, h = self.gru(x)
            return self.head(h[-1]).view(-1, M3_HORIZON, len(M3_TARGETS))

    model = GRUForecaster()
    opt = torch.optim.Adam(model.parameters(), lr=1e-3)
    loss_fn = nn.L1Loss()
    best, best_state = np.inf, None
    g = torch.Generator().manual_seed(seed)
    for ep in range(epochs):
        model.train()
        perm = torch.randperm(len(Xt), generator=g)
        for i in range(0, len(Xt), 512):
            idx = perm[i:i + 512]
            opt.zero_grad()
            loss = loss_fn(model(Xt[idx]), Yt[idx])
            loss.backward()
            opt.step()
        model.eval()
        with torch.no_grad():
            vloss = loss_fn(model(Xvt), Yvt).item()
        if vloss < best:
            best, best_state = vloss, {k: v.clone() for k, v in model.state_dict().items()}
    model.load_state_dict(best_state)
    model.eval()
    return model, x_scaler, y_mean, y_std


def gru_predict(model, x_scaler, y_mean, y_std, X):
    import torch
    f = X.shape[-1]
    Xn = x_scaler.transform(X.reshape(-1, f)).reshape(X.shape).astype(np.float32)
    with torch.no_grad():
        out = model(torch.tensor(Xn)).numpy()
    return out * y_std + y_mean


# ----- artifacts -----

def save_json(obj, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(obj, fh, indent=2, default=float)
