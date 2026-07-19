"""
Print a simple comparison table from artifacts/models/registry.jsonl.

Usage:
  python compare_metrics.py
  python compare_metrics.py --last 10
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from synthetic_data import default_artifacts_root


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--last", type=int, default=15, help="How many recent registry entries to show")
    args = p.parse_args()

    reg = default_artifacts_root() / "models" / "registry.jsonl"
    if not reg.is_file():
        print("No registry found. Run: python train.py")
        return

    lines = [ln for ln in reg.read_text(encoding="utf-8").splitlines() if ln.strip()]
    tail = lines[-args.last :] if args.last > 0 else lines

    print(f"{'dataset':<22} {'model':<22} {'test MAE':>10} {'test RMSE':>11} {'test R2':>9}")
    for line in tail:
        row = json.loads(line)
        mt = row.get("metrics_test") or {}
        ds = str(row.get("dataset_version", "?"))[:20]
        mv = str(row.get("active_model_version", "?"))[:20]
        print(
            f"{ds:<22} {mv:<22} {mt.get('mae', 0):10.2f} {mt.get('rmse', 0):11.2f} {mt.get('r2', 0):9.4f}"
        )


if __name__ == "__main__":
    main()
