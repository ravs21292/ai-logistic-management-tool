"""Load the active model bundle from disk."""

from __future__ import annotations

import json
import os
from pathlib import Path

import joblib

from synthetic_data import default_artifacts_root


def resolve_model_path() -> Path | None:
    explicit = os.environ.get("PRICING_MODEL_PATH", "").strip()
    if explicit:
        p = Path(explicit)
        return p if p.is_file() else None
    latest = default_artifacts_root() / "models" / "LATEST.json"
    if not latest.is_file():
        return None
    data = json.loads(latest.read_text(encoding="utf-8"))
    mp = data.get("active_model_path")
    if not mp:
        return None
    p = Path(mp)
    return p if p.is_file() else None


def load_bundle():
    path = resolve_model_path()
    if not path:
        return None, None
    bundle = joblib.load(path)
    return bundle, path
