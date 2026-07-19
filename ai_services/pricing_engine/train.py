"""
Train XGBoost regressor on a versioned dataset; save versioned model + metrics.

Usage (production — real agreed prices from Mongo export):
  python train.py --csv data/from_mongo.csv --dataset-source mongo_approved_deals --seed 42

Dev-only synthetic labels (not market-calibrated):
  python train.py --synthetic --samples 8000 --seed 42

Outputs under artifacts/:
  datasets/<dataset_version>/dataset.csv, manifest.json
  models/<model_version>/model.joblib, metrics.json, training_manifest.json
  models/registry.jsonl  (append one line per train)
  models/LATEST.json     (pointer to active model for inference)
"""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.model_selection import train_test_split
from xgboost import XGBRegressor

from calibration import compute_calibration
from metrics_lib import regression_metrics
from schema_constants import FEATURE_COLUMNS
from synthetic_data import SCHEMA_VERSION, default_artifacts_root, generate_synthetic_dataset, write_dataset


def _append_registry(registry_path: Path, record: dict) -> None:
    registry_path.parent.mkdir(parents=True, exist_ok=True)
    line = json.dumps(record, ensure_ascii=False) + "\n"
    with registry_path.open("a", encoding="utf-8") as f:
        f.write(line)


def train_from_dataframe(df: pd.DataFrame, dataset_version: str, seed: int) -> tuple[dict, dict]:
    X = df[FEATURE_COLUMNS].values.astype(float)
    y = df["price"].values.astype(float)

    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=seed)

    model = XGBRegressor(
        n_estimators=300,
        max_depth=8,
        learning_rate=0.08,
        subsample=0.9,
        colsample_bytree=0.9,
        random_state=seed,
        n_jobs=-1,
    )
    model.fit(X_train, y_train)

    pred_train = model.predict(X_train)
    pred_test = model.predict(X_test)

    metrics_train = regression_metrics(y_train, pred_train)
    metrics_test = regression_metrics(y_test, pred_test)

    now = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    model_version = f"mdl_{now}"

    calibration = compute_calibration(pred_test, y_test, metrics_test["mae"])

    training_manifest = {
        "model_version": model_version,
        "dataset_version": dataset_version,
        "created_at_utc": datetime.now(timezone.utc).isoformat(),
        "seed": seed,
        "feature_columns": FEATURE_COLUMNS,
        "target_column": "price",
        "n_train": int(len(y_train)),
        "n_test": int(len(y_test)),
        "metrics_train": metrics_train,
        "metrics_test": metrics_test,
        "calibration": calibration,
        "model_library": "xgboost.XGBRegressor",
    }

    bundle = {
        "model": model,
        "feature_columns": FEATURE_COLUMNS,
        "training_manifest": training_manifest,
    }

    return training_manifest, bundle


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Train pricing XGBoost on real CSV (production) or optional --synthetic dev data."
    )
    parser.add_argument("--samples", "--sample", type=int, default=8000, help="With --synthetic: number of rows")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument(
        "--artifacts",
        type=str,
        default="",
        help="Artifacts root (default: pricing_engine/artifacts)",
    )
    parser.add_argument(
        "--csv",
        type=str,
        default="",
        help="Train from a CSV with columns distance_km,weight_kg,urgency,shipment_type_id,vehicle_type_id,price",
    )
    parser.add_argument(
        "--dataset-source",
        type=str,
        default="",
        help="Label stored in dataset manifest when using --csv (default: csv_file)",
    )
    parser.add_argument(
        "--synthetic",
        action="store_true",
        help="Dev-only: generate random synthetic labels (not real market prices). Prefer --csv for production.",
    )
    args = parser.parse_args()

    artifacts = Path(args.artifacts) if args.artifacts else default_artifacts_root()
    datasets_root = artifacts / "datasets"
    models_root = artifacts / "models"

    if args.csv.strip() and args.synthetic:
        raise SystemExit("Use either --csv <path> or --synthetic, not both.")

    if args.csv.strip():
        csv_path = Path(args.csv.strip())
        if not csv_path.is_file():
            raise SystemExit(f"CSV not found: {csv_path}")
        raw = pd.read_csv(csv_path)
        required = [*FEATURE_COLUMNS, "price"]
        missing = [c for c in required if c not in raw.columns]
        if missing:
            raise SystemExit(f"CSV missing columns {missing}; expected at least {required}")
        df = raw.dropna(subset=required).copy()
        for c in required:
            df[c] = pd.to_numeric(df[c], errors="coerce")
        df = df.dropna(subset=required)
        df = df[(df["distance_km"] > 0) & (df["weight_kg"] > 0) & (df["price"] >= 0)]
        if len(df) < 50:
            raise SystemExit(f"Too few rows after cleaning ({len(df)}); need at least 50 for train/test split.")
        now_ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        dataset_version = f"ds_csv_{now_ts}"
        source = args.dataset_source.strip() or "csv_file"
        ds_manifest = {
            "schema_version": SCHEMA_VERSION,
            "dataset_version": dataset_version,
            "created_at_utc": datetime.now(timezone.utc).isoformat(),
            "n_samples": int(len(df)),
            "seed": int(args.seed),
            "feature_columns": FEATURE_COLUMNS,
            "target_column": "price",
            "source": source,
            "csv_path": str(csv_path.resolve()),
            "description": "Training rows from CSV (e.g. MongoDB approved deals export).",
        }
        train_df = df[required].copy()
        ds_dir = datasets_root / dataset_version
        write_dataset(ds_dir, train_df, ds_manifest)
        df = train_df
    elif args.synthetic:
        df, ds_manifest = generate_synthetic_dataset(n_samples=args.samples, seed=args.seed)
        dataset_version = ds_manifest["dataset_version"]
        ds_dir = datasets_root / dataset_version
        write_dataset(ds_dir, df, ds_manifest)
    else:
        raise SystemExit(
            "Training requires real price labels.\n"
            "  Production: python train.py --csv <export.csv> [--dataset-source mongo_approved_deals]\n"
            "  (Export from Mongo: python export_mongo_training_rows.py ...)\n"
            "  Dev only:      python train.py --synthetic [--samples 8000]"
        )

    training_manifest, bundle = train_from_dataframe(df, dataset_version=dataset_version, seed=args.seed)
    model_version = training_manifest["model_version"]
    mdl_dir = models_root / model_version
    mdl_dir.mkdir(parents=True, exist_ok=True)

    joblib.dump(bundle, mdl_dir / "model.joblib")

    metrics_compare = {
        "model_version": model_version,
        "dataset_version": dataset_version,
        "metrics_train": training_manifest["metrics_train"],
        "metrics_test": training_manifest["metrics_test"],
    }
    (mdl_dir / "metrics.json").write_text(json.dumps(metrics_compare, indent=2), encoding="utf-8")
    (mdl_dir / "training_manifest.json").write_text(json.dumps(training_manifest, indent=2), encoding="utf-8")

    latest = {
        "active_model_version": model_version,
        "active_model_path": str((mdl_dir / "model.joblib").resolve()),
        "dataset_version": dataset_version,
        "updated_at_utc": datetime.now(timezone.utc).isoformat(),
    }
    (models_root / "LATEST.json").write_text(json.dumps(latest, indent=2), encoding="utf-8")

    registry_record = {
        **latest,
        "metrics_test": training_manifest["metrics_test"],
        "metrics_train": training_manifest["metrics_train"],
    }
    _append_registry(models_root / "registry.jsonl", registry_record)

    print(json.dumps({"ok": True, "dataset_dir": str(ds_dir), "model_dir": str(mdl_dir), "latest": latest}, indent=2))


if __name__ == "__main__":
    main()
