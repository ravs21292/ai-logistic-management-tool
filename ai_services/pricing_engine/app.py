"""
FastAPI inference service for freight price prediction (local development).

Run:
  cd ai_services/pricing_engine
  pip install -r requirements.txt
  python train.py --csv <mongo_export.csv>   # production
  uvicorn app:app --host 127.0.0.1 --port 8001
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from encoding import encode_shipment_type, encode_urgency, encode_vehicle_type
from model_loader import load_bundle
from synthetic_data import default_artifacts_root

app = FastAPI(title="Freight Pricing Engine", version="1.0.0")


class PredictPriceRequest(BaseModel):
    distance_km: float = Field(..., gt=0, le=20_000)
    weight_kg: float = Field(..., gt=0, le=100_000)
    urgency_level: str = Field(..., min_length=1, max_length=32)
    shipment_type: str = Field(..., min_length=1, max_length=120)
    vehicle_type: str = Field(..., min_length=1, max_length=120)


class PredictPriceResponse(BaseModel):
    predicted_price: float
    min_price: float
    max_price: float
    model_version: str
    dataset_version: str
    metrics_test: dict | None
    source: str = "xgboost"


class EvaluateBidRequest(BaseModel):
    distance_km: float = Field(..., gt=0, le=20_000)
    weight_kg: float = Field(..., gt=0, le=100_000)
    urgency_level: str = Field(..., min_length=1, max_length=32)
    shipment_type: str = Field(..., min_length=1, max_length=120)
    vehicle_type: str = Field(..., min_length=1, max_length=120)
    quote_amount: float = Field(..., ge=0)
    bid_amount: float = Field(..., ge=0)


class EvaluateBidResponse(BaseModel):
    predicted_fair_price: float
    decision_score: float
    recommendation: str
    model_version: str
    dataset_version: str
    source: str = "xgboost_rules"


def _feature_vector(body: PredictPriceRequest) -> np.ndarray:
    u = encode_urgency(body.urgency_level)
    s = encode_shipment_type(body.shipment_type)
    v = encode_vehicle_type(body.vehicle_type)
    return np.array(
        [[float(body.distance_km), float(body.weight_kg), float(u), float(s), float(v)]],
        dtype=float,
    )


def _predict_bundle(bundle: dict, X: np.ndarray) -> float:
    model = bundle["model"]
    pred = float(model.predict(X)[0])
    return max(0.0, pred)


def _price_band(fair: float, training_manifest: dict) -> tuple[float, float]:
    """Holdout ratio percentiles when available; else symmetric band from test MAE."""
    cal = training_manifest.get("calibration") or {}
    low_r = cal.get("price_band_low_ratio")
    high_r = cal.get("price_band_high_ratio")
    if isinstance(low_r, (int, float)) and isinstance(high_r, (int, float)) and 0 < float(low_r) < float(high_r):
        return fair * float(low_r), fair * float(high_r)
    mt = training_manifest.get("metrics_test") or {}
    mae = float(mt.get("mae") or 0)
    if mae > 0:
        return max(0.0, fair - mae), fair + mae
    return max(0.0, fair), fair


@app.get("/health")
def health() -> dict:
    bundle, _path = load_bundle()
    return {"status": "ok", "model_loaded": bundle is not None}


@app.get("/v1/models/current")
def models_current() -> dict:
    latest_path = default_artifacts_root() / "models" / "LATEST.json"
    if not latest_path.is_file():
        return {"active": None}
    return {"active": json.loads(latest_path.read_text(encoding="utf-8"))}


@app.get("/v1/registry/summary")
def registry_summary(limit: int = 20) -> dict:
    reg = default_artifacts_root() / "models" / "registry.jsonl"
    if not reg.is_file():
        return {"entries": []}
    lines = reg.read_text(encoding="utf-8").strip().splitlines()
    tail = lines[-limit:] if limit > 0 else lines
    entries = []
    for line in tail:
        try:
            entries.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return {"entries": entries, "total_lines": len(lines)}


@app.post("/v1/predict-price", response_model=PredictPriceResponse)
def predict_price(body: PredictPriceRequest) -> PredictPriceResponse:
    bundle, _path = load_bundle()
    if not bundle:
        raise HTTPException(
            status_code=503,
            detail="No trained model found. Run: python train.py",
        )
    X = _feature_vector(body)
    fair = _predict_bundle(bundle, X)
    tm = bundle.get("training_manifest") or {}
    metrics_test = tm.get("metrics_test")
    low, high = _price_band(fair, tm)
    return PredictPriceResponse(
        predicted_price=round(fair, 2),
        min_price=round(low, 2),
        max_price=round(high, 2),
        model_version=str(tm.get("model_version", "unknown")),
        dataset_version=str(tm.get("dataset_version", "unknown")),
        metrics_test=metrics_test,
    )


@app.post("/v1/evaluate-bid", response_model=EvaluateBidResponse)
def evaluate_bid(body: EvaluateBidRequest) -> EvaluateBidResponse:
    bundle, _path = load_bundle()
    if not bundle:
        raise HTTPException(
            status_code=503,
            detail="No trained model found. Run: python train.py",
        )
    X = _feature_vector(
        PredictPriceRequest(
            distance_km=body.distance_km,
            weight_kg=body.weight_kg,
            urgency_level=body.urgency_level,
            shipment_type=body.shipment_type,
            vehicle_type=body.vehicle_type,
        )
    )
    fair = _predict_bundle(bundle, X)
    tm = bundle.get("training_manifest") or {}

    bid = float(body.bid_amount)
    cal = tm.get("calibration") or {}
    mt = tm.get("metrics_test") or {}
    mae = max(float(mt.get("mae") or 0), 1e-9)
    z_fair = abs(bid - fair) / mae
    t_apr = float(cal.get("bid_err_over_mae_p50", 1.0))
    t_rev = float(cal.get("bid_err_over_mae_p90", 3.0))
    if z_fair <= t_apr:
        rec = "approve"
    elif z_fair <= t_rev:
        rec = "review"
    else:
        rec = "reject"
    score = float(max(0.0, min(1.0, 1.0 - min(1.0, z_fair / max(t_rev, 1e-6)))))

    return EvaluateBidResponse(
        predicted_fair_price=round(fair, 2),
        decision_score=round(score, 4),
        recommendation=rec,
        model_version=str(tm.get("model_version", "unknown")),
        dataset_version=str(tm.get("dataset_version", "unknown")),
    )
