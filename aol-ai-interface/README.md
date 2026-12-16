# aol-ai-interface (SiagaGambut dashboard)

User-facing web dashboard for the Kalimantan peat-fire early warning system (PRD section 11), served by a zero-dependency Node.js server that also proxies the `aol-ai-model` API.

| Page | URL | What it does |
|---|---|---|
| Map | `/#/peta` | One round marker per 0.5° cell on a street, satellite or plain basemap. Three layers: M1 risk level, M2 5-day hotspot probability, and M3 DC with a +0..+5 day slider. Active alerts get a pulsing red ring. Low values are small dots, and the 0.5° square shows on hover or with the grid toggle. Also: peat overlay, actual hotspots, summary tiles, top-10 areas, province table, and CSV/GeoJSON export. |
| Area detail | click a cell | Risk badge, probability, alert flag, recommended action, 5-day drought outlook, class probabilities, SHAP drivers in plain language, 60-day trend charts, indicators, and hotspot verification. |
| Alerts | `/#/peringatan` | Alert episodes with filters (window, province, min level) and 3-day cooldown dedup. Includes a simulated notification preview and send log, plus simulated subscriptions (browser localStorage only). |
| Model | `/#/model` | Metrics against baselines, pipeline, limitations, SDG 13. |
| About | `/#/tentang` | Team, data credits, disclaimer. |
| Dev console | `/dev.html` | The old raw-JSON test console (NASA POWER / synthetic payloads, `POST /predict`, BMKG). |

Other notes:
- The date picker covers the whole archive (2015 onward) and the live data.
- The dashboard is in Indonesian by default; use the ID/EN toggle to switch language.
- URLs are shareable, for example `/#/peta?d=2019-09-15&c=lat-2.25_lon113.75`.
- The dashboard needs the prediction store. Run `python scripts/batch_predict.py` (or `scripts/update_live.py` for current data) in `aol-ai-model` first.
- Leaflet 1.9.4 and Chart.js 4.4.1 load from cdnjs, and the basemaps are Esri World Street Map, World Imagery and Light Gray (no API key), so the browser needs internet access.
- "Open in Google Maps" in the area detail and in notifications is a plain Maps URL with a pin at the cell centre. No Google API key is needed.

---

## Prerequisites

- **Node.js** `>= 20` (tested on `v22.22.2`; uses built-in `http` and `fetch`, so no `npm install` is needed)
- **Python** `3.12` with `aol-ai-model` cloned alongside this repo (e.g. `..\aol-ai-model`)

If `aol-ai-model\.venv` has not been set up yet:

```powershell
cd ..\aol-ai-model
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

---

## Quick Start (Windows)

From this folder, run:

```powershell
.\start.ps1
```

The launcher starts the FastAPI model from the sibling `aol-ai-model` project, waits for `/health`, and then starts the Node proxy and HTML frontend. Open `http://127.0.0.1:3000`. Press `Ctrl+C` to stop; a model API that was already running is left alone.

The launcher expects the model environment at `..\.venv`. To create it for the first time, run the setup commands below from the parent `aol-ai-model` folder.

## Running Locally

Open **2 terminals**:

### Terminal 1 — Start the AI Model API (`aol-ai-model`)

```powershell
cd ..
.\.venv\Scripts\Activate.ps1
uvicorn peatfire.api:app --app-dir src --host 127.0.0.1 --port 8000
```

Wait until Uvicorn prints that startup is complete (Swagger docs are also available at `http://127.0.0.1:8000/docs`).

### Terminal 2 — Start the Test Interface (`aol-ai-interface`)

```powershell
cd aol-ai-interface
npm start
```

Open **`http://127.0.0.1:3000`** in your browser.

---

## How to Test with the Dev Console (`/dev.html`)

### 1. Check Server & Model Status
1. On page load, `GET /api/health` runs automatically. Confirm it shows:
   - `OK (HTTP 200) — model_loaded: true`
2. Click **`Fetch /api/model/info`** to inspect model version (`v1`), validation/test metrics, the active alert rule (`p_hotspot_5d >= 0.3324`), and known caveats.

### 2. Test Prediction with Real Weather Data (NASA POWER)
1. Pick a **Preset** (e.g., `Palangka Raya`, `Sampit`, `Kapuas`, `Sintang`) or enter custom `Lat`, `Lon`, and `Peat %`.
2. Keep **`Days`** at `365` (recommended by the model; `< 90` days triggers an unreliability warning, `90–364` days triggers a stability warning).
3. Choose an **`End Date`**:
   - **`Today`**: pulls recent weather (during wet season, predictions will typically be `Low`).
   - **`2023-09-30 (El Nino)`** or **`2019-09-20 (El Nino)`**: pulls real historical dry-season NASA POWER data so you can verify how the model flags elevated risk and alerts on real fire-season conditions.
4. Click:
   - **`Load Live NASA POWER (1 Cell)`** to fetch 1 cell, or
   - **`Load All 4 Presets (NASA POWER)`** to fetch all 4 Kalimantan presets at once (batch test).
5. The JSON payload appears in the **Step B** `<textarea>` (you can inspect or edit values manually).
6. Click **`Run Predict (POST /api/predict)`**.

### 3. Test Prediction Offline / Edge Cases (Synthetic)
If NASA POWER is slow/offline, or you want to test extreme scenarios:
1. Select a **Synthetic Scenario**:
   - `normal` — typical baseline Kalimantan weather
   - `dry` — progressive 45-day drought / El Niño drying (triggers `Critical` / `alert: true`)
   - `wet` — heavy rainfall / high soil moisture
2. Click **`Generate Synthetic (1 Cell)`** or **`Generate All 4 Presets (Synthetic)`**.
3. Click **`Run Predict (POST /api/predict)`**.

### 4. Reading the Prediction Output
For each cell in `predictions`:
- **`risk_class_t_plus_3` (M1)**: Drought Code risk class at `t+3` (`Low`, `Medium`, `High`, `Critical`).
- **`risk_level`**: Officer display label (`Rendah`, `Sedang`, `Tinggi` — `High` and `Critical` are merged into `Tinggi`).
- **`p_hotspot_5d` (M2)**: Calibrated probability (`0`–`1`) of a MODIS hotspot (confidence `>= 30`) in the next 1–5 days.
- **`alert`**: `true` when `p_hotspot_5d >= 0.3324`.
- **`top_drivers`**: Top 3 SHAP features influencing `p_hotspot_5d` (`raises` or `lowers`).
- **`forecast` (M3)**: 5-day predicted `dc` (Drought Code) and `gwettop` (surface soil wetness `0`–`1`).
- **`warnings`**: Non-empty if history is `< 365` days.

### 5. Test BMKG Village Forecast (Display Only)
1. Enter a BMKG village code (`adm4`, format `XX.XX.XX.XXXX`), for example:
   - `62.71.01.1001` (Pahandut, Palangka Raya)
   - `31.71.03.1001` (Kemayoran, Jakarta Pusat)
2. Click **`Fetch BMKG Forecast`** to verify the 3-hourly forecast table and BMKG attribution text.
   - Note: BMKG forecast is for **display only** and is never sent into `/api/predict`.

---

## Testing via CLI (`PowerShell` / `curl`)

With both servers running:

```powershell
# 1. Health check
Invoke-RestMethod http://127.0.0.1:3000/api/health

# 2. Fetch 365 days of 2023 El Nino NASA POWER data and run prediction
$data = Invoke-RestMethod "http://127.0.0.1:3000/api/test-data/nasa-power?lat=-2.25&lon=113.75&peat_frac=65&days=365&end=2023-09-30"
$body = @{ cells = @($data.cell) } | ConvertTo-Json -Depth 6
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:3000/api/predict" -ContentType "application/json" -Body $body | ConvertTo-Json -Depth 6

# 3. Test offline dry synthetic scenario
$synth = Invoke-RestMethod "http://127.0.0.1:3000/api/test-data/synthetic?lat=-2.25&lon=113.75&peat_frac=65&days=365&scenario=dry"
$synthBody = @{ cells = @($synth.cell) } | ConvertTo-Json -Depth 6
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:3000/api/predict" -ContentType "application/json" -Body $synthBody | ConvertTo-Json -Depth 6
```

---

## API Reference (`aol-ai-interface`)

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/` and static files | Dashboard ([public/index.html](public/index.html), [public/assets/](public/assets/)); dev console at `/dev.html` |
| `GET` | `/api/v1/*` | Pass-through proxy to the model API (meta, risk, cells, alerts, regions, hotspots, export) |
| `GET` | `/api/health` | Interface status + proxies `GET /health` from `aol-ai-model` |
| `GET` | `/api/model/info` | Proxies `GET /api/v1/model/info` |
| `GET` | `/api/bmkg/forecast?adm4=...` | Validates `adm4` and proxies `GET /api/v1/bmkg/forecast` |
| `GET` | `/api/test-data/nasa-power` | Query: `lat`, `lon`, `peat_frac`, `days` (`30`–`400`), `end` (`YYYY-MM-DD`) |
| `GET` | `/api/test-data/synthetic` | Query: `lat`, `lon`, `peat_frac`, `days`, `scenario` (`normal`\|`dry`\|`wet`), `end` |
| `POST` | `/api/predict` | Proxies `POST /api/v1/predict` (up to `500` cells) |

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | Port for `aol-ai-interface` |
| `HOST` | `127.0.0.1` | Bind address for `aol-ai-interface` |
| `MODEL_API_URL` | `http://127.0.0.1:8000` | Base URL of the running `aol-ai-model` FastAPI server |

## Troubleshooting

- **`Model API unreachable` (HTTP 502):** Make sure Terminal 1 (`uvicorn peatfire.api:app ...`) is running on `127.0.0.1:8000` before testing.
- **`history X days; 365 recommended` warning:** Increase `Days` to `365` before loading test data.
- **NASA POWER timeout or missing recent days:** NASA POWER lags by ~2–5 days; `server.js` automatically fetches a 14-day buffer and skips incomplete `-999` rows. If NASA POWER is temporarily unreachable, use **Generate Synthetic** to test offline.
- **BMKG returns `400` or `502`:** Verify the `adm4` code matches `XX.XX.XX.XXXX` (e.g., `31.71.03.1001`) and that `api.bmkg.go.id` is reachable from your network.
