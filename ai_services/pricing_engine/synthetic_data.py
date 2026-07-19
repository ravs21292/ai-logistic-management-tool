"""
Generate synthetic training data matching the pricing feature schema (dev-only).

Target `price` follows a simple formula + noise — not calibrated to real markets.
Use `train.py --csv` with Mongo exports for production training.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

from schema_constants import FEATURE_COLUMNS

SCHEMA_VERSION = "1.0.0"


def _price_from_features(
    distance_km: np.ndarray,
    weight_kg: np.ndarray,
    urgency: np.ndarray,
    shipment_type_id: np.ndarray,
    vehicle_type_id: np.ndarray,
    rng: np.random.Generator,
) -> np.ndarray:
    """Ground-truth-ish synthetic formula + noise."""
    base = 85.0 + distance_km * 2.05 + weight_kg * 0.06
    urg_mult = np.where(urgency == 0, 0.94, np.where(urgency == 1, 1.0, np.where(urgency == 2, 1.11, 1.26)))
    ship_mult = np.where(shipment_type_id == 2, 1.18, np.where(shipment_type_id == 1, 0.96, 1.0))
    veh_mult = np.where(vehicle_type_id == 1, 1.05, np.where(vehicle_type_id == 2, 1.12, 1.0))
    noise = rng.normal(0.0, 95.0, size=distance_km.shape[0])
    price = base * urg_mult * ship_mult * veh_mult + noise
    return np.clip(price, 50.0, 2_500_000.0)


def generate_synthetic_dataset(
    n_samples: int,
    seed: int,
) -> tuple[pd.DataFrame, dict]:
    rng = np.random.default_rng(seed)
    distance_km = rng.uniform(25.0, 1400.0, n_samples)
    weight_kg = rng.uniform(50.0, 28_000.0, n_samples)
    urgency = rng.integers(0, 4, size=n_samples)
    shipment_type_id = rng.integers(0, 4, size=n_samples)
    vehicle_type_id = rng.integers(0, 4, size=n_samples)

    price = _price_from_features(
        distance_km.astype(float),
        weight_kg.astype(float),
        urgency,
        shipment_type_id,
        vehicle_type_id,
        rng,
    )

    df = pd.DataFrame(
        {
            "distance_km": distance_km,
            "weight_kg": weight_kg,
            "urgency": urgency,
            "shipment_type_id": shipment_type_id,
            "vehicle_type_id": vehicle_type_id,
            "price": price,
        }
    )

    now = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    dataset_version = f"ds_{now}"

    manifest = {
        "schema_version": SCHEMA_VERSION,
        "dataset_version": dataset_version,
        "created_at_utc": datetime.now(timezone.utc).isoformat(),
        "n_samples": int(n_samples),
        "seed": int(seed),
        "feature_columns": FEATURE_COLUMNS,
        "target_column": "price",
        "source": "synthetic_dev_only",
        "description": "Random synthetic labels for local pipeline tests only — not for production.",
    }

    return df, manifest


def write_dataset(
    out_dir: Path,
    df: pd.DataFrame,
    manifest: dict,
) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    csv_path = out_dir / "dataset.csv"
    df.to_csv(csv_path, index=False)
    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return csv_path


def default_artifacts_root() -> Path:
    """`artifacts/` next to this file (pricing_engine/artifacts)."""
    return Path(__file__).resolve().parent / "artifacts"
