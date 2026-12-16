"""Inference for the API: raw daily weather in, M1 / M2 / M3 outputs out.

Feature construction is identical to the training pipeline (scripts/build_dataset.py), so the
history a caller sends must be the same kind of data NASA POWER provides: daily tmean, tmax,
tmin, rh (%), prcp (mm/day), wind (m/s), gwettop (0 to 1).

The models served are exactly the ones the modelling notebook selected on validation
(see artifacts/v1/metrics.json and config.json).
"""
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import torch
import torch.nn as nn

from .features import DC_CLASSES, add_oni, add_rolling_features
from .fwi import compute_fwi
from .models import FEATURES, M3_HORIZON, M3_TARGETS, M3_WINDOW

CORE = ["tmean", "tmax", "tmin", "rh", "prcp", "wind", "gwettop"]
# Display levels for officers: High and Critical are merged because Critical is rare
# (under 0.5% of days). The model still outputs four classes.
DISPLAY_LEVEL = {"Low": "Rendah", "Medium": "Sedang", "High": "Tinggi", "Critical": "Tinggi"}
MIN_HISTORY_DAYS = 90      # fire-weather codes need a spin-up period
RECOMMENDED_DAYS = 365     # below this, DC/DMC are less stable (warning only)


class GRUForecaster(nn.Module):
    """Same layout as models.fit_gru so the saved state dict loads without changes."""

    def __init__(self, n_features, hidden=64):
        super().__init__()
        self.gru = nn.GRU(n_features, hidden, batch_first=True)
        self.head = nn.Linear(hidden, M3_HORIZON * len(M3_TARGETS))

    def forward(self, x):
        _, h = self.gru(x)
        return self.head(h[-1]).view(-1, M3_HORIZON, len(M3_TARGETS))


def mlp_for(n_features, n_out=4):
    """Same layout as models.fit_mlp."""
    return nn.Sequential(
        nn.Linear(n_features, 128), nn.ReLU(), nn.Dropout(0.2),
        nn.Linear(128, 64), nn.ReLU(), nn.Dropout(0.2),
        nn.Linear(64, n_out),
    )


class Predictor:
    def __init__(self, art_dir="artifacts/v1"):
        art = Path(art_dir)
        self.art = art
        self.config = json.loads((art / "config.json").read_text(encoding="utf-8"))
        self.metrics = json.loads((art / "metrics.json").read_text(encoding="utf-8"))
        self.features = self.config["features"]
        assert self.features == FEATURES, "feature list changed since training; retrain before serving"
        self.threshold = float(self.config["m2_threshold"])
        # None means no peat gate (tested in notebook 02 and dropped).
        peat_min = self.config.get("alert_peat_min")
        self.alert_peat_min = None if peat_min is None else float(peat_min)

        # M1: validation-selected members, averaged.
        self.m1_members = []
        for m in self.config["m1_members"]:
            if m == "mlp":
                ck = torch.load(art / "m1_mlp.pt", map_location="cpu", weights_only=False)
                net = mlp_for(len(self.features))
                net.load_state_dict(ck["state"])
                net.eval()
                self.m1_members.append(("mlp", net, np.asarray(ck["x_mean"], np.float32), np.asarray(ck["x_scale"], np.float32)))
            else:
                self.m1_members.append((m, joblib.load(art / f"m1_{m}.joblib"), None, None))

        # M2: validation-selected tree model and its isotonic calibrator.
        self.m2_name = self.config["m2_model"]
        self.m2 = joblib.load(art / f"m2_{self.m2_name}.joblib")
        self.m2_iso = joblib.load(art / "m2_calibrator.joblib")["iso"]

        # M3: GRU forecaster.
        ck = torch.load(art / "m3_gru.pt", map_location="cpu", weights_only=False)
        self.m3 = GRUForecaster(len(self.features))
        self.m3.load_state_dict(ck["state"])
        self.m3.eval()
        self.m3_x_mean = np.asarray(ck["x_mean"], dtype=np.float32)
        self.m3_x_scale = np.asarray(ck["x_scale"], dtype=np.float32)
        self.m3_y_mean = np.asarray(ck["y_mean"], dtype=np.float32)
        self.m3_y_std = np.asarray(ck["y_std"], dtype=np.float32)

        self.oni = pd.read_csv(art / "oni.csv")

        import shap
        self.explainer = shap.TreeExplainer(self.m2)

    # ----- features -----

    def _history_frame(self, cells):
        rows = []
        for c in cells:
            h = pd.DataFrame(c["history"])
            h["date"] = pd.to_datetime(h["date"])
            h["cell_id"] = c["cell_id"]
            h["lat"] = float(c["lat"])
            h["peat_frac"] = float(c.get("peat_frac") or 0.0)
            rows.append(h)
        df = pd.concat(rows, ignore_index=True).sort_values(["cell_id", "date"]).reset_index(drop=True)
        for col in CORE:
            df[col] = df.groupby("cell_id")[col].transform(lambda s: s.interpolate(limit=3))
        return df

    def features_for(self, cells):
        df = self._history_frame(cells).dropna(subset=CORE)
        feat = add_rolling_features(df)
        feat = compute_fwi(feat)
        feat = add_oni(feat, self.oni)
        feat["peat_frac"] = feat["peat_frac"].fillna(0.0)
        for c in ["rh_delta_3d", "rh_delta_7d", "gwettop_trend_7d"]:
            feat[c] = feat[c].fillna(0.0)
        feat["oni"] = feat["oni"].fillna(0.0)
        return feat.sort_values(["cell_id", "date"])

    # ----- models (public, also used by batch prediction and the dashboard service) -----

    def m1_proba(self, X):
        """M1 class probabilities (n, 4), averaged over the selected members."""
        parts = []
        for name, model, mean, scale in self.m1_members:
            if name == "mlp":
                Xn = ((X - mean) / scale).astype(np.float32)
                with torch.no_grad():
                    parts.append(torch.softmax(model(torch.tensor(Xn)), dim=1).numpy())
            else:
                parts.append(model.predict_proba(X))
        return np.mean(parts, axis=0)

    _m1_proba = m1_proba  # old name, kept for callers

    def alert_mask(self, p_hot, peat):
        """Alert rule from config: M2 probability >= threshold, plus the peat gate only if configured."""
        alert = np.asarray(p_hot) >= self.threshold
        if self.alert_peat_min is not None:
            alert &= np.asarray(peat) >= self.alert_peat_min
        return alert

    def m2_proba(self, X):
        """Calibrated hotspot probability for t+1..t+5."""
        return self.m2_iso.predict(self.m2.predict_proba(X)[:, 1])

    def m3_forecast(self, Xw):
        """GRU forecast. Xw: (n, M3_WINDOW, n_features) -> (n, M3_HORIZON, 2) with dc and gwettop."""
        Xw = np.asarray(Xw, dtype=np.float32)
        Xn = ((Xw.reshape(-1, Xw.shape[-1]) - self.m3_x_mean) / self.m3_x_scale).reshape(Xw.shape).astype(np.float32)
        with torch.no_grad():
            return self.m3(torch.tensor(Xn)).numpy() * self.m3_y_std + self.m3_y_mean

    def shap_values(self, X):
        """SHAP values of the M2 model for each row of X (n, n_features)."""
        sv = self.explainer.shap_values(pd.DataFrame(X, columns=self.features))
        if isinstance(sv, list):
            sv = sv[1]
        return np.asarray(sv)

    def _forecast(self, feat, ids):
        res = {}
        Xw, meta = [], []
        grouped = {cid: g for cid, g in feat.groupby("cell_id", sort=False)}
        for cell_id in ids:
            g = grouped[cell_id].tail(M3_WINDOW)
            if len(g) < M3_WINDOW:
                continue
            Xw.append(g[self.features].to_numpy(dtype=np.float32))
            meta.append((cell_id, g["date"].iloc[-1]))
        if not Xw:
            return res
        pred = self.m3_forecast(np.stack(Xw))
        for (cell_id, last_date), p in zip(meta, pred):
            res[cell_id] = [
                {"day": k + 1, "date": (last_date + pd.Timedelta(days=k + 1)).date().isoformat(),
                 "dc": round(float(p[k, 0]), 2), "gwettop": round(float(p[k, 1]), 4)}
                for k in range(M3_HORIZON)
            ]
        return res

    # ----- predict -----

    def predict(self, cells):
        feat = self.features_for(cells)
        hist_days = feat.groupby("cell_id")["date"].agg(lambda s: (s.max() - s.min()).days + 1)

        last = feat.groupby("cell_id", sort=False).tail(1).set_index("cell_id")
        X = last[self.features].to_numpy(dtype=np.float32)
        ids = last.index.tolist()

        m1_proba = self.m1_proba(X)
        m1_class = m1_proba.argmax(axis=1)
        p_hot = self.m2_proba(X)
        peat = last["peat_frac"].to_numpy()
        alert = self.alert_mask(p_hot, peat)

        shap_vals = self.shap_values(X)

        forecast = self._forecast(feat, ids)

        out = []
        for i, cell_id in enumerate(ids):
            days = int(hist_days.loc[cell_id])
            warnings = []
            if days < MIN_HISTORY_DAYS:
                warnings.append(f"history {days} days; at least {MIN_HISTORY_DAYS} needed, results unreliable")
            elif days < RECOMMENDED_DAYS:
                warnings.append(f"history {days} days; {RECOMMENDED_DAYS} recommended for stable DC/DMC")
            top = np.argsort(-np.abs(shap_vals[i]))[:3]
            drivers = [{"feature": self.features[j], "effect": "raises" if shap_vals[i][j] > 0 else "lowers",
                        "shap": round(float(shap_vals[i][j]), 4)} for j in top]
            out.append({
                "cell_id": cell_id,
                "as_of": last.loc[cell_id, "date"].date().isoformat(),
                "risk_class_t_plus_3": DC_CLASSES[int(m1_class[i])],
                "risk_level": DISPLAY_LEVEL[DC_CLASSES[int(m1_class[i])]],
                "risk_probs_t_plus_3": {c: round(float(p), 4) for c, p in zip(DC_CLASSES, m1_proba[i])},
                "p_hotspot_5d": round(float(p_hot[i]), 4),
                "alert": bool(alert[i]),
                "top_drivers": drivers,
                "forecast": forecast.get(cell_id, []),
                "warnings": warnings,
            })
        return out
