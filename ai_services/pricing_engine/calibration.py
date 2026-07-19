"""Holdout-derived calibration: price bands and bid thresholds (no fixed ±10% heuristics)."""

from __future__ import annotations

import numpy as np


def compute_calibration(pred_test: np.ndarray, y_test: np.ndarray, mae: float) -> dict[str, float]:
    pred_test = np.asarray(pred_test, dtype=float).ravel()
    y_test = np.asarray(y_test, dtype=float).ravel()
    mae_f = max(float(mae), 1e-9)

    y_safe = np.maximum(y_test, 1.0)
    ratios = pred_test / y_safe
    ratios = ratios[np.isfinite(ratios)]
    p05 = float(np.percentile(ratios, 5)) if ratios.size else 0.92
    p95 = float(np.percentile(ratios, 95)) if ratios.size else 1.08
    p05 = max(0.55, min(p05, 0.995))
    p95 = max(1.005, min(p95, 1.85))

    z = np.abs(pred_test - y_test) / mae_f
    z = z[np.isfinite(z)]

    def pct(arr: np.ndarray, q: float, default: float) -> float:
        if arr.size == 0:
            return default
        return float(np.percentile(arr, q))

    return {
        "price_band_low_ratio": p05,
        "price_band_high_ratio": p95,
        "bid_err_over_mae_p50": pct(z, 50, 1.0),
        "bid_err_over_mae_p85": pct(z, 85, 2.5),
        "bid_err_over_mae_p95": pct(z, 95, 4.0),
    }
