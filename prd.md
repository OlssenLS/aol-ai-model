# PRD: Website Deteksi Potensi Kebakaran Hutan (Peat Fire Early-Warning)

**Course:** Artificial Intelligence, LA83, 2026/2027, BINUS University **Team:** Olssen Lorand Sujati, Chelsea Nathasya, Belinda Hendriyanto, Clarissa Linoh, Dhafin Ahmad Athalla **SDG:** 13, Climate Action **Status:** Draft v2 | **Deadline:** end of December 2026 | **Data constraint:** 100% free sources, no paid access

---

## 1. Overview

### 1.1 Problem

Forest and peatland fires (karhutla) in Kalimantan are handled reactively: crews move after satellite hotspots appear or smoke is already thick. Peat fires burn slowly underground and are very hard to extinguish once started. The window for cheap, effective prevention (rewetting, canal blocking) is the drying phase *before* ignition.

### 1.2 Solution

A web platform with a from-scratch AI model that reads open weather and environmental data, then:

1. Scores fire vulnerability per grid cell per day,
2. Estimates the probability of a hotspot within the next 3 to 5 days,
3. Forecasts key dryness indicators ahead of time,

and shows the results on a map dashboard with early-warning notifications that point to preventive actions.

### 1.3 Goals

- G1: Flag high-risk areas 3 to 5 days before hotspots appear.
- G2: Use only open data (BMKG, NASA, ERA5, etc.), with no custom sensors or cameras.
- G3: Deliver a usable, deployed web app that non-technical officers can read at a glance.

### 1.4 Non-goals

- Real-time fire *detection* from imagery or smoke.
- Fire-spread simulation.
- Dispatching or coordinating firefighting crews.
- Native mobile apps.

### 1.5 Success metrics

| Metric | Target (MVP) |
| --- | --- |
| Model 1 (risk class) macro-F1 on held-out time period | ≥ 0.70 |
| Model 2 (hotspot ≤5 days) PR-AUC | clearly above the climatology baseline; recall at High/Critical ≥ 0.70 |
| Model 3 (dryness forecast) MAE | beats the persistence baseline |
| Dashboard load time (map + risk layer) | \< 3 s |
| Daily pipeline success rate | ≥ 95% |

> Targets are starting hypotheses. Fix them after the first baseline run on real data.

---

## 2. Users

| Persona | Need | Key feature |
| --- | --- | --- |
| **Field/regional officer** (BPBD, Manggala Agni, concession staff) | Know where to rewet this week | Risk map, alert list, recommended action |
| **Analyst / researcher** | Understand the drivers and trends | Region detail, time series, feature contributions, data export |
| **Lecturer / evaluator** | See the AI working and evaluated | Model page: metrics, methodology, limitations |

---

## 3. Scope and phases

The model outputs are built **easiest first**, and each phase ends in a working demo.

| Phase | Model / feature | Region |
| --- | --- | --- |
| **P1** | **Model 1:** daily risk level (Low / Medium / High / Critical) | Kalimantan |
| **P2** | **Model 2:** hotspot probability in the next 3 to 5 days | Kalimantan |
| **P3** | **Model 3:** time-series forecast of dryness indicators, feeding risk level | Kalimantan |
| **P4** | Scale-out: extend to Indonesia-wide (Sumatra, Papua, etc.) | Indonesia |

**Time reality check:** with a deadline at the end of December 2026 (about 12 weeks from now), **P1 to P3 are the committed scope**. P4 is a stretch goal: because NASA POWER is global, the realistic P4 deliverable is a zero-shot transfer test on one other region plus a documented extension path, not a full Indonesia-wide retrain.

Rationale: Model 1 can be trained on labels derived from drought and fire-weather indices, so it needs no hotspot labels and gives the web team a working endpoint early. Model 2 needs a clean hotspot label set. Model 3 is the hardest (sequence forecasting) and most valuable for the 3 to 5 day lead time.

---

## 4. Data

**Constraint: every source must be free to use. None may require payment.** "Free" here still includes sources that need a free account or key. Those are flagged below.

| Source | Use | Access / notes |
| --- | --- | --- |
| **NASA POWER** (daily API) | **Primary training weather:** temperature (mean/max/min), relative humidity, precipitation, wind; check the parameter list for soil-wetness variables | Free, **no API key**, global, daily. Coarse grid (about 0.5°). Fits both Kalimantan and later Indonesia-wide. |
| **NASA FIRMS** (VIIRS/MODIS hotspots) | **Hotspot labels (ground truth)** | Free. The archive download and API need a free registration or map key. Verify the current process. |
| **BMKG open data API** | **Live forecast inputs and demo data** | Free, but forecast-oriented with little history, so not used for training. Acknowledge BMKG as the intended source in the report. |
| **NOAA ONI** (ENSO index) | El Niño/La Niña feature | Free plain-text file |
| **Peatland map** (for example from Wetlands International, KLHK geoportal, or the Global Peatlands Initiative) | Peat mask | Free sources exist, but **verify access and license**. If none is usable in time, drop the peat flag from the MVP and state it as a limitation. |
| **ERA5-Land** and **CHIRPS** (optional) | Higher-quality soil moisture and rainfall | ERA5 is free but needs a free CDS account. CHIRPS is a free direct download. Only if time allows. |

**What this means for the model:** NASA POWER replaces BMKG as the *historical* training source, because BMKG's historical series is not freely downloadable on demand. BMKG feeds the live dashboard. See the train/serve-skew risk in section 16.

### 4.1 Feature engineering

- Consecutive dry days (rain \< 1 mm)
- Rolling rainfall sums (7, 14, 30 days)
- Humidity drop (Δ over 3 and 7 days), rolling mean humidity
- Temperature, wind speed rolling stats
- Soil moisture and its trend
- **Canadian Fire Weather Index components** (FFMC, DMC, DC, FWI), which can be computed from temperature, humidity, wind and rain. The Drought Code (DC) is especially relevant to peat.
- Peat flag, land cover, month/seasonality (El Niño years matter, so consider an ENSO index as a feature)

### 4.2 Labels

- **Model 1:** class derived from DC/FWI thresholds, optionally refined by historical hotspot density. Document the threshold logic clearly.
- **Model 2:** binary, 1 if ≥1 hotspot (confidence-filtered) falls in the cell within days t+1…t+5, else 0.
- **Model 3:** future values of rainfall-driven dryness indicators (for example DC, soil moisture) at t+1…t+5.

### 4.3 Grid

Because NASA POWER's native resolution is about 0.5°, use a **0.5° grid** (roughly 200 to 250 land cells over Kalimantan). Each cell gets a stable `cell_id`. Over about 10 years of daily data this gives roughly 0.8 to 0.9 million rows, which trains comfortably on a laptop. The dashboard is therefore regional rather than village-level, so state that resolution clearly in the UI and the report.

---

## 5. Model requirements

**Library policy (lecturer has not been asked yet, so plan for the strict case):**

| Level | What it means | Plan |
| --- | --- | --- |
| **Safe default** | No pretrained or fine-tuned models. You implement the architectures, loss functions and training loop yourselves in PyTorch tensors (autograd allowed). scikit-learn only for metrics, scalers and baselines. | Use this unless told otherwise. |
| **Strict** | Pure NumPy with manual backpropagation | M1 MLP is feasible in NumPy. For M2/M3, replace the GRU/LSTM with an MLP over a flattened window (M2) and an autoregressive MLP (M3). Keep the GRU as an optional extra. |
| **Loose** | Libraries and off-the-shelf architectures allowed | Add a gradient-boosting reference model and use `nn.GRU` directly. |

**Action this week:** send your lecturer one message: *"For 'train from scratch', may we use PyTorch (autograd, tensors) and scikit-learn for baselines and metrics, or must the model be pure NumPy with manual backpropagation?"*

| Model | Task | Baseline | Main model |
| --- | --- | --- | --- |
| **M1** | 4-class classification | Rule-based DC/FWI thresholds; logistic regression | MLP implemented in PyTorch (or NumPy for the course demo) |
| **M2** | Binary classification, heavy class imbalance | Climatology (historical hotspot frequency); logistic regression | MLP, then GRU/LSTM over a 14 to 30 day window |
| **M3** | Multi-step sequence forecasting (t+1…t+5) | Persistence (tomorrow = today) | GRU/LSTM seq2seq or direct multi-output |

**Training rules**

- **Split by time**, not randomly (for example train 2015 to 2021, validate 2022, test 2023 to 2025). Random splits leak and will inflate scores.
- Also test **spatial generalization**: hold out some regions to check the model transfers before claiming Indonesia-wide.
- Handle imbalance with class weights, focal loss, or negative undersampling. Report PR-AUC, recall, precision and F1, never accuracy alone.
- Calibrate probabilities (for example Platt/isotonic) for M2, because the dashboard shows percentages.
- Fix random seeds, log experiments, and version datasets and models.
- Provide an **explanation** per prediction (top contributing features, such as "14 dry days, humidity −22% in 7 days") to build officer trust.

**Alert rule (initial):** alert when M2 probability ≥ threshold *and* M1 class ≥ High *and* the cell is on peat (or buffered). Tune the threshold on validation data for the desired recall.

---

## 6. Functional requirements

Priority: **P0** = MVP must, **P1** = should, **P2** = nice.

### 6.1 Data pipeline

| ID | Requirement | Pri |
| --- | --- | --- |
| F-01 | Scheduled daily ingestion of weather data and hotspots into storage | P0 |
| F-02 | Compute features and indices (FWI/DC, dry-day counters) per cell | P0 |
| F-03 | Data-quality checks (missing values, stale source) with fallback to a secondary source | P1 |
| F-04 | Backfill script for historical training data | P0 |

### 6.2 Prediction

| ID | Requirement | Pri |
| --- | --- | --- |
| F-10 | Daily batch inference writing risk class, probability and forecast per cell | P0 |
| F-11 | Prediction API (`GET` by cell, bbox, or region) | P0 |
| F-12 | Per-prediction explanation (top drivers) | P1 |
| F-13 | Store prediction history to evaluate against actual hotspots | P1 |

### 6.3 Dashboard

| ID | Requirement | Pri |
| --- | --- | --- |
| F-20 | Interactive map of Kalimantan with a color-coded risk layer and peat overlay | P0 |
| F-21 | Click a cell or region: current risk, 5-day outlook, drivers, recommended action | P0 |
| F-22 | Date selector and a 5-day forecast slider | P1 |
| F-23 | Hotspot overlay (recent actual hotspots) for a visual sanity check | P1 |
| F-24 | Regional ranking table (top-N highest-risk districts) | P1 |
| F-25 | Trend charts (rainfall, humidity, dry days) for a selected area | P1 |
| F-26 | CSV/GeoJSON export | P2 |
| F-27 | Model transparency page: methodology, metrics, limitations | P0 |
| F-28 | **Bilingual UI (Bahasa Indonesia and English)** with a language toggle; all strings externalized | P0 |

### 6.4 Alerts

| ID | Requirement | Pri |
| --- | --- | --- |
| F-30 | Alert generation from the rule in section 5 | P0 |
| F-31 | In-app alert feed with severity and the preventive action (rewetting, canal-block closure) | P0 |
| F-32 | **Simulated notification demo:** when an alert fires, show an email/message preview (and a "notification sent" log) in the UI. No real sending in the MVP. | P1 |
| F-33 | Alert deduplication and cooldown to avoid spam | P1 |

### 6.5 Accounts (optional)

| ID | Requirement | Pri |
| --- | --- | --- |
| F-40 | Public read-only dashboard, no login required | P0 |
| F-41 | Login for alert subscriptions and admin | P2 |

---

## 7. Non-functional requirements

- **Performance:** map tiles and risk layer load \< 3 s; API p95 \< 500 ms (predictions are precomputed).
- **Reliability:** daily job retries, and the dashboard shows "last updated" plus a stale-data warning.
- **Reproducibility:** pinned dependencies, seeded training, versioned artifacts.
- **Usability:** fully bilingual (ID default, EN toggle) with all UI text and recommended-action copy translated; readable on mobile browsers; color-blind-safe risk palette.
- **Cost:** free-tier friendly; no paid data APIs.
- **Security:** no secrets in the repo, and rate limiting on public endpoints.

---

## 8. System architecture

```
[BMKG / ERA5 / FIRMS]
        │  (scheduled ingestion, cron / APScheduler)
        ▼
 [Raw storage] → [Feature pipeline] → [Feature store (PostgreSQL + PostGIS)]
                                              │
                      ┌───────────────────────┴───────────────┐
                      ▼                                       ▼
              [Training (offline)]                  [Daily batch inference]
              PyTorch, experiments                          │
                      │ model artifacts                     ▼
                      └──────────────► [FastAPI service] ◄─ [Predictions table]
                                              │
                                              ▼
                                  [Web frontend: map dashboard]
                                              │
                                      [Alert worker → alert feed + simulated notifications]
```

**Recommended stack (you delegated this, so here is the proposal)**

| Layer | Choice | Why |
| --- | --- | --- |
| Model | Python, PyTorch, pandas, scikit-learn (metrics only) | Standard for from-scratch training |
| API | **FastAPI** | Your preference; async, auto docs |
| DB | PostgreSQL + PostGIS | Spatial queries per cell and region |
| Scheduler | APScheduler or cron (upgrade to Prefect/Airflow only if needed) | Keep it simple |
| Frontend | Next.js (React) + MapLibre GL JS (or Leaflet) + Recharts | Fits your full-stack background; free map tiles |
| Deploy | Docker Compose, then a VPS or Railway/Render/Fly.io | Simple and cheap |

---

## 9. API sketch

| Endpoint | Purpose |
| --- | --- |
| `GET /api/v1/risk?date=&bbox=` | Risk class and probability for cells in a bounding box |
| `GET /api/v1/cells/{cell_id}` | Detail: current risk, 5-day outlook, drivers |
| `GET /api/v1/regions/{id}/summary` | District/province aggregate and ranking |
| `GET /api/v1/hotspots?from=&to=` | Recent actual hotspots |
| `GET /api/v1/alerts?region=` | Active alerts |
| `POST /api/v1/subscriptions` | Subscribe to alerts (P1/P2) |
| `GET /api/v1/model/info` | Model version, metrics, last run |
| `GET /health` | Service and data freshness |

---

## 10. Data model (core tables)

- `cells(cell_id, geom, province, kabupaten, is_peat, land_cover)`
- `weather_daily(cell_id, date, temp, rh, rain, wind, soil_moisture, source)`
- `features_daily(cell_id, date, dry_days, rain_7d, rain_14d, rh_delta_7d, ffmc, dmc, dc, fwi, …)`
- `hotspots(id, date, lat, lon, confidence, sensor, cell_id)`
- `predictions(cell_id, date, horizon, risk_class, p_hotspot, dc_forecast, model_version, top_drivers_json)`
- `alerts(id, cell_id, created_at, severity, message, action, status)`
- `models(version, trained_at, metrics_json, data_range)`

---

## 11. UX screens

1. **Dashboard (home):** full-screen map, risk legend, date and horizon slider, "last updated" badge, and top-5 risky districts side panel.
2. **Area detail drawer:** risk badge, 5-day timeline, drivers, recommended action, trend charts.
3. **Alerts:** a filterable list by province, severity and date.
4. **Model & Methodology:** data sources, architecture, metrics, limitations, and the SDG 13 context.
5. **About / Team.**

**Recommended actions shown per severity** (to be validated with a domain source): Medium means monitor, High means prioritize rewetting and check canal blocks, Critical means immediate rewetting and ground verification.

---

## 12. Evaluation plan

- Offline: metrics from section 1.5 on the temporal test set plus the spatial holdout.
- **Lead-time analysis:** for historical fires, how many days before the first hotspot did the alert fire? This is the key metric for the 3 to 5 day claim.
- **False alarm rate:** alerts per region per week, so the system stays usable.
- Case study: replay the 2015 and 2019 fire seasons and show what the system would have flagged.
- Online (after deploy): compare daily predictions with the hotspots that actually appear.

---

## 13. Milestones (12 weeks, 5 Oct to 31 Dec 2026)

| Week | Dates | Model track | Website track |
| --- | --- | --- | --- |
| **1** | 5 to 11 Oct | Ask lecturer about libraries; set up repo; download NASA POWER, FIRMS, ONI and the peat map; define 0.5° grid | Wireframes; repo, Docker and DB setup; freeze `predictions` schema; mock API |
| **2** | 12 to 18 Oct | Clean and aggregate to cell-day tables; QC report | Design system; API skeleton; map with mock risk layer |
| **3** | 19 to 25 Oct | EDA and lead-lag analysis; features including FWI; M1 labels | Dashboard controls (date, legend, overlays); i18n scaffolding |
| **4** | 26 Oct to 1 Nov | Baselines; **M1 trained** | **P1 demo:** real M1 on the map |
| **5** | 2 to 8 Nov | M1 tuning and evaluation; build M2 labels and dataset | Area detail drawer; trend charts; ID/EN translations |
| **6** | 9 to 15 Nov | **M2 trained**; calibration and threshold | Alert rule; alerts page; simulated notification demo |
| **7** | 16 to 22 Nov | **P2 demo.** Start M3 dataset and training | Model and Methodology page; staging deployment |
| **8** | 23 to 29 Nov | M3 trained; explainability module | Drivers panel; top-N ranking; performance work |
| **9** | 30 Nov to 6 Dec | Combine M1, M2 and M3; lead-time analysis; case-study replay | **P3 demo.** Integrate M3 forecast and drivers |
| **10** | 7 to 13 Dec | Ablations; error analysis; final model freeze | Testing (API, E2E, UAT); accessibility; bug fixes |
| **11** | 14 to 20 Dec | Model card; retraining doc | Production deploy; **feature freeze 18 Dec**; demo script |
| **12** | 21 to 31 Dec | Final report and presentation. P4 zero-shot transfer test only if on schedule | Buffer, polish, final submission |

> Check this against your actual exam and submission dates. If your lecturer sets earlier checkpoints, compress weeks 10 to 12 first and keep the buffer.

---

## 14. AI Model Development: Detailed Task List

Work runs in stages A to J. Every task has a concrete output, and a stage is done when all its outputs exist and are reviewed. Stages A to F feed P1; G to I deliver M1 to M3 across P1 to P3; J is P4.

### Stage A: Setup and data access

| ID | Task | Output |
| --- | --- | --- |
| A1 | Create the repo layout: `data/`, `notebooks/`, `src/{ingest,features,labels,models,eval}`, `configs/`, `artifacts/`, `tests/`. Pin dependencies, set up experiment logging (MLflow, W&B or a CSV log) and data versioning (DVC or dated folders). | Reproducible project skeleton |
| A2 | Define the study area (Kalimantan bounding box), generate the grid, assign a stable `cell_id`, and join province/kabupaten and the peat mask. | `cells` table + map check |
| A3 | Obtain data, all free: pull NASA POWER daily data for every grid cell, register for FIRMS and download the hotspot archive, download the ONI file, and find and verify a free peatland layer. Optional: ERA5-Land or CHIRPS. | Raw data on disk, source log |
| A4 | Write a data dictionary: variable, unit, source, resolution, timezone, known gaps. | `DATA_DICTIONARY.md` |

### Stage B: Ingestion and cleaning

| ID | Task | Output |
| --- | --- | --- |
| B1 | Write one ingestion script per source with retries and idempotent output. | `src/ingest/*` |
| B2 | Aggregate or regrid every source to cell-day (daily mean/min/max/sum as appropriate). | `weather_daily` |
| B3 | Normalize units and timezones (WIB/WITA vs UTC; FIRMS is UTC). Handle missing values with a capped interpolation limit and a `was_imputed` flag. | Clean tables |
| B4 | Clean hotspots: keep confidence-filtered detections, drop duplicates (same pixel, overlapping passes), assign `cell_id`. | `hotspots` |
| B5 | Quality checks: range checks, outlier review, coverage report by year and region. | QC report |

### Stage C: Exploratory analysis

| ID | Task | Output |
| --- | --- | --- |
| C1 | Study seasonality, El Niño/La Niña years, and peat vs non-peat behavior. | EDA notebook |
| C2 | **Lead-lag analysis:** how many dry days and how much humidity drop typically precede hotspots? This is the evidence for the 3 to 5 day claim. | Lead-lag plots |
| C3 | Quantify class balance, feature correlations, and choose the input window length (for example 14 vs 30 days). | Decisions log |

### Stage D: Feature engineering

| ID | Task | Output |
| --- | --- | --- |
| D1 | Compute consecutive dry days, rolling rainfall sums (7/14/30 d), humidity and temperature deltas and rolling stats. | `features_daily` |
| D2 | Implement the Canadian FWI system (FFMC, DMC, DC, ISI, BUI, FWI). Unit-test it against published reference values. Document any adaptation when only daily aggregates are available. | `src/features/fwi.py` + tests |
| D3 | Add static features (peat flag, land cover) and seasonal encoding (sin/cos of day of year), plus an ENSO index. | Extended feature table |
| D4 | **Leakage audit:** every feature at day *t* uses data from *t* and earlier only. Write a test that enforces it. | Passing leakage test |
| D5 | Fit scalers on the training period only; save scaler parameters. | `scaler.json` |

### Stage E: Labels and splits

| ID | Task | Output |
| --- | --- | --- |
| E1 | **M1 label design (decision needed).** If labels come from DC/FWI thresholds and DC/FWI are also inputs, the model just re-learns the rule. Choose one: (a) predict the class at *t+3* from features at *t*, or (b) exclude label-source variables from the inputs. Recommended: (a). Document the thresholds. | Label spec + class distribution |
| E2 | M2 label: 1 if any confidence-filtered hotspot occurs in the cell during *t+1…t+5*. | Binary label set |
| E3 | M3 targets: DC/soil-moisture/rainfall-driven indicators at *t+1…t+5*. | Multi-step targets |
| E4 | Define splits: temporal (for example train 2015 to 2021, validation 2022, test 2023 to 2025) plus a spatial holdout of some regions. Freeze them in config. | `splits.yaml` |
| E5 | Build datasets: sliding windows for sequence models, negative sampling or weighting for M2. | Dataset loaders |

### Stage F: Baselines

| ID | Task | Output |
| --- | --- | --- |
| F1 | Rule-based DC/FWI classifier (M1), climatology (M2), persistence (M3). | Baseline metrics |
| F2 | Logistic regression (M1/M2) and linear/ridge regression (M3). | Baseline metrics |
| F3 | Optional: a gradient-boosting reference model, only if your lecturer allows libraries. | Reference metrics |

### Stage G: From-scratch model training

| ID | Task | Output |
| --- | --- | --- |
| G1 | Build a shared training harness: model/config classes, training loop, Adam, LR schedule, early stopping on validation, checkpointing, seeded runs. | `src/models/train.py` |
| G2 | **M1:** implement the MLP (layers, initialization, activations, dropout). Use class-weighted cross-entropy. Train, tune on validation, and save the best checkpoint. | M1 v1 |
| G3 | **M2:** train MLP first on window-summarized features, then GRU/LSTM over the 14 to 30 day window. Handle imbalance (weighted BCE or focal loss). Compare both. | M2 v1 |
| G4 | **M3:** implement a GRU/LSTM seq2seq or direct multi-output forecaster for *t+1…t+5*. Use scaled targets and a masked loss for missing days. | M3 v1 |
| G5 | Hyperparameter search (random search over learning rate, depth, width, dropout, window), on validation only. | Search log |
| G6 | Repeat the best configuration over 3 to 5 seeds and report mean and spread. | Variance table |
| G7 | Decide how M1, M2 and M3 combine into the final risk and alert logic (section 5). | Combination spec |

### Stage H: Evaluation and explainability

| ID | Task | Output |
| --- | --- | --- |
| H1 | Compute metrics on the test set against the baselines (macro-F1 and confusion matrix for M1, PR-AUC/recall/precision for M2, MAE per horizon for M3). | Metrics report |
| H2 | Calibrate M2 (Platt or isotonic), plot reliability curves, report Brier score, and tune the alert threshold on validation. | Calibrated M2 |
| H3 | **Lead-time analysis:** for historical fires, how many days before the first hotspot did the alert fire? | Lead-time histogram |
| H4 | Spatial-holdout test to estimate generalization. | Holdout metrics |
| H5 | Error analysis by region, season and ENSO year. | Error report |
| H6 | Ablations: with/without FWI features, MLP vs sequence model, window length. | Ablation table |
| H7 | Case-study replay of the 2015 and 2019 fire seasons. | Case-study figures |
| H8 | Explainability: permutation importance globally, plus a per-prediction "top drivers" method that the API can return. | Drivers module |

### Stage I: Packaging and integration

| ID | Task | Output |
| --- | --- | --- |
| I1 | Export artifacts: weights, scaler, feature list, config, and a short model card (data range, metrics, limitations). | `artifacts/vX/` |
| I2 | Write the inference module `predict(features) → risk_class, p_hotspot, forecast, drivers`. | `src/models/infer.py` |
| I3 | Write the daily batch job: read latest features, write the `predictions` table. | Batch job |
| I4 | Tests: output shapes, no NaN, deterministic output, schema match with the DB. | Test suite |
| I5 | Document the retraining procedure and model versioning. | `RETRAIN.md` |
| I6 | Drift and performance monitoring: compare predictions with actual hotspots after the fact. | Monitoring query/report |

**Hand-off contract to the web team:** the `predictions` table schema from section 10, plus a sample file of realistic predictions delivered in the first week of P1 so the website is not blocked waiting for the model.

### Stage J: Indonesia-wide extension (P4)

| ID | Task | Output |
| --- | --- | --- |
| J1 | Extend the grid, peat mask and data ingestion to Sumatra and the other target regions. | Extended `cells` |
| J2 | Test the Kalimantan-trained models on new regions without retraining. | Transfer metrics |
| J3 | Retrain on pooled data, optionally adding a region feature. Compare with J2. | Pooled models |
| J4 | Update the model card, dashboard coverage and documentation. | Updated docs |

---

## 15. Website Development: Detailed Task List

The website team starts in parallel with the model team by using mock predictions, then swaps in real model output.

### Stage W0: Product design

| ID | Task | Output |
| --- | --- | --- |
| W0.1 | Write user flows for the officer, analyst and evaluator personas. | Flow diagrams |
| W0.2 | Low-fidelity wireframes for the dashboard, area detail, alerts, model page. | Figma wireframes |
| W0.3 | Design system: color-blind-safe risk palette (4 levels), typography, spacing, components. | Style guide |
| W0.4 | Draft Bahasa Indonesia copy (labels, recommended actions, disclaimers). | Copy deck |

### Stage W1: Project setup

| ID | Task | Output |
| --- | --- | --- |
| W1.1 | Create the monorepo or two repos: `web/` (Next.js, TypeScript) and `api/` (FastAPI). | Repos |
| W1.2 | Linting, formatting, pre-commit, environment variable handling. | Tooling config |
| W1.3 | Docker Compose for local `db + api + web`. | `docker-compose.yml` |
| W1.4 | CI: run lint and tests on every pull request. | CI pipeline |

### Stage W2: Database and spatial data

| ID | Task | Output |
| --- | --- | --- |
| W2.1 | PostgreSQL + PostGIS setup, migrations (Alembic) for the tables in section 10. | Migrations |
| W2.2 | Seed `cells`, peat mask and region boundaries; load historical hotspots. | Seeded DB |
| W2.3 | Indexes: `(cell_id, date)` and a spatial GiST index. | Query plan check |

### Stage W3: Backend API (FastAPI)

| ID | Task | Output |
| --- | --- | --- |
| W3.1 | Project structure: routers, services, Pydantic schemas, settings. | Skeleton |
| W3.2 | Implement the endpoints from section 9, first against **mock predictions**, then real ones. | Working API |
| W3.3 | Region aggregation (kabupaten/province summary and top-N ranking). | Summary endpoints |
| W3.4 | Caching of precomputed responses, CORS, rate limiting, error handling. | Hardened API |
| W3.5 | Auto-generated OpenAPI docs and API tests. | Docs + test suite |
| W3.6 | `/health` with data-freshness status. | Health endpoint |

### Stage W4: Pipeline orchestration

| ID | Task | Output |
| --- | --- | --- |
| W4.1 | Scheduler jobs chaining ingestion → features → inference → alert generation. | Daily job |
| W4.2 | Make every job idempotent, with retries, logging and failure notification. | Reliable pipeline |
| W4.3 | Stale-data flag exposed to the API and UI. | Freshness field |

### Stage W5: Map dashboard (frontend)

| ID | Task | Output |
| --- | --- | --- |
| W5.1 | MapLibre GL map of Kalimantan with a grid risk layer colored by class. | Map layer |
| W5.2 | Legend, peat overlay toggle, recent-hotspot overlay toggle. | Overlays |
| W5.3 | Date picker and 1 to 5 day horizon slider. | Time controls |
| W5.4 | Side panel with top-N riskiest districts and a "last updated" badge. | Ranking panel |
| W5.5 | Hover tooltips, click to select, and URL-synced state so views are shareable. | Interaction |

### Stage W6: Detail views

| ID | Task | Output |
| --- | --- | --- |
| W6.1 | Area detail drawer: current risk, 5-day outlook, probability, recommended action. | Drawer |
| W6.2 | Drivers panel from the model's "top drivers" output. | Explanation UI |
| W6.3 | Trend charts (rainfall, humidity, dry days, DC) with Recharts. | Charts |

### Stage W7: Alerts

| ID | Task | Output |
| --- | --- | --- |
| W7.1 | Alert generation job implementing the rule in section 5, with dedupe and cooldown. | Alert logic |
| W7.2 | Alerts page: feed with filters by province, severity, date. | Alerts UI |
| W7.3 | **Simulated notification demo:** subscription form stores preferences, and a fired alert renders an email-style preview and a "sent" log entry. No real email or Telegram. | Notification demo |

### Stage W8: Content pages

| ID | Task | Output |
| --- | --- | --- |
| W8.1 | Model and Methodology page: data sources, architecture, metrics from H1, limitations. | Model page |
| W8.2 | About page, SDG 13 context, team. | About page |

### Stage W9: Quality

| ID | Task | Output |
| --- | --- | --- |
| W9.1 | Responsive layout and mobile map usability. | Mobile pass |
| W9.2 | Loading, empty and error states; stale-data banner. | State handling |
| W9.3 | Performance: simplify geometry, paginate or tile data, enable compression, check \< 3 s load. | Perf report |
| W9.4 | Accessibility basics (contrast, keyboard navigation, labels). | A11y checklist |
| W9.5 | **Bilingual UI (P0):** language toggle (ID/EN) with all labels, alerts, recommended actions and the methodology page translated. Use an i18n library such as next-intl from Week 1 so strings are never hard-coded. | i18n |

### Stage W10: Testing

| ID | Task | Output |
| --- | --- | --- |
| W10.1 | API unit and integration tests. | Backend tests |
| W10.2 | End-to-end tests (Playwright): load map, select area, open alerts. | E2E suite |
| W10.3 | Manual UAT checklist run by someone outside the team. | UAT notes |

### Stage W11: Deployment

| ID | Task | Output |
| --- | --- | --- |
| W11.1 | Production Docker images; choose host (VPS, Railway, Render or Fly.io). | Deployed stack |
| W11.2 | HTTPS, domain, environment secrets, CORS for production. | Secure config |
| W11.3 | Scheduler running in production; database backups. | Ops setup |
| W11.4 | Uptime monitoring and log access. | Monitoring |

### Stage W12: Documentation and demo

| ID | Task | Output |
| --- | --- | --- |
| W12.1 | README with setup, architecture diagram, and how to retrain or redeploy. | README |
| W12.2 | Demo script and screenshots for the report and presentation. | Demo kit |

### Integration checkpoints

1. **End of Wk 1:** `predictions` schema frozen; mock data live in the API.
2. **End of Wk 3 (P1):** M1 output replaces the mock for the risk layer.
3. **End of Wk 4 (P2):** M2 probability and the alert rule go live.
4. **End of Wk 5 (P3):** M3 forecast and drivers appear in the detail drawer.

---

## 16. Risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| BMKG historical data is not freely downloadable | Cannot train on BMKG | Train on NASA POWER (free, no key); use BMKG only for live display; mention it in the report |
| **Train/serve skew:** trained on NASA POWER, served partly with BMKG | Live predictions drift | Run live inference on NASA POWER where it is available, and treat BMKG as a display and demo source. Compare the two on overlapping days and report the gap. |
| Coarse 0.5° resolution | Regional, not local, warnings | State it clearly in the UI and report; position the tool as a regional triage layer |
| 12-week deadline | P3/P4 slip | Committed scope is P1 to P3, P4 is a stretch, feature freeze 18 Dec, and the buffer week is protected |
| Library rules unclear | Rework late in the project | Ask the lecturer in Week 1; the plan has a fallback for each policy level |
| **No ground truth for underground smoldering** | Cannot literally verify "smoldering fire" detection | Use hotspots as the proxy label and state this limitation explicitly in the docs |
| Heavy class imbalance | Misleading metrics | PR-AUC, recall focus, weighted loss, threshold tuning |
| Label or time leakage | Inflated results | Strict temporal splits; compute features only from data at or before t |
| Spatial coarse grid vs local conditions | Lower local accuracy | Be clear on resolution; refine the grid later |
| From-scratch deep models underperform simple baselines | Weak results | Keep baselines in the report; honest comparison is itself a finding |
| Alert fatigue | Users ignore warnings | Cooldown and dedup, and tune the false-alarm rate |
| Data source outage | Stale dashboard | Fallback source and a visible stale-data warning |

---

## 17. Decisions and open items

### Decided

| Topic | Decision |
| --- | --- |
| Deadline | End of December 2026, with a feature freeze on 18 Dec |
| Data | Free sources only: NASA POWER (primary), FIRMS, ONI, free peat map; BMKG for live display |
| Language | Bilingual UI (Bahasa Indonesia and English) |
| Notifications | Simulated demo only |
| Scope | Kalimantan first (P1 to P3); Indonesia-wide as a stretch (P4) |
| Backend | FastAPI, deployed later |

### Still open

1. **Library policy:** which level applies (see section 5)? Ask the lecturer in Week 1.
2. **Peat map:** confirm one free, usable source in Week 1. If none, drop the peat flag from the MVP.
3. **Exact course checkpoints and report format:** confirm dates and structure so the milestone plan can be aligned.
4. **FIRMS access:** confirm the free registration and download route works for the full historical range.