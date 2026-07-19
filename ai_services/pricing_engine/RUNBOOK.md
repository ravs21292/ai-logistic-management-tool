# Runbook: real data → train → serve → app recommendations

Production training uses **real agreed prices** (e.g. exported from MongoDB). Optional `--synthetic` exists **only** for pipeline smoke-tests — not market-calibrated.

## Prerequisites

- Python 3.10+  
- Node backend + MongoDB (Atlas or local)  

## 1) Create venv and install Python deps

```powershell
cd ai_services\pricing_engine
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
```

## 2) Train XGBoost on real CSV (production)

Export approved deals + quote features to CSV (same DB URI as Node):

```powershell
$env:MONGODB_URI="mongodb+srv://..."
python export_mongo_training_rows.py --out data\from_mongo.csv --currency USD --database YourDbName
python train.py --csv data\from_mongo.csv --dataset-source mongo_approved_deals --seed 42
```

Dev-only synthetic labels (optional):

```powershell
python train.py --synthetic --samples 8000 --seed 42
```

Artifacts under `artifacts/` (gitignored): versioned `datasets/`, `models/`, `LATEST.json`, `registry.jsonl`. Training adds **holdout-derived calibration** (price band ratios and bid MAE thresholds) — no fixed ±10% in inference.

Compare runs:

```powershell
python compare_metrics.py --last 15
```

## 3) Start the inference API

```powershell
uvicorn app:app --host 127.0.0.1 --port 8001
```

Check `http://127.0.0.1:8001/health` — `model_loaded` should be `true`.

## 4) Point the Node API at the pricing engine

In `backend/.env`:

```env
PRICING_ENGINE_BASE_URL=http://127.0.0.1:8001
```

Restart the backend. If unset or the engine is down, shipper **Get recommendation** uses **Mongo lane history** (median / IQR from approved deals) when at least three deals exist on that lane; otherwise it returns **503** with a clear message (no invented distance formula).

## 5) Use the frontend

**Shipper — new quote**

1. Fill cargo fields, pins, areas, amount.  
2. **Get recommendation** → model when the engine is up; else lane band from Mongo when enough deals exist.

**Carrier — quote detail**

Loads `GET /api/v1/carrier/quotes/:id/pricing-insight` — model band when engine is up; else the same lane-history band when data exists.

## Troubleshooting

| Symptom | What to check |
|--------|----------------|
| `503` from Python | Train a model: `python train.py --csv ...` or `--synthetic` for dev only. |
| `503` from Node (shipper AI) | Engine down **and** fewer than three approved deals on that lane — export more history or fix `PRICING_ENGINE_BASE_URL`. |
| Carrier insight unavailable | Missing cargo fields on quote, or engine down and insufficient lane deals. |
| `train.py` exits with “requires real price labels” | Pass `--csv` or `--synthetic`. |
