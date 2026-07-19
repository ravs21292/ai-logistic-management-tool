"""Map API strings to training integer encodings."""

from __future__ import annotations

import re

from schema_constants import SHIPMENT_TYPE_MAP, URGENCY_MAP, VEHICLE_TYPE_MAP


def _norm(s: str) -> str:
    t = s.strip().lower()
    t = re.sub(r"[^a-z0-9]+", "_", t).strip("_")
    return t


def encode_urgency(value: str | None) -> int:
    if not value:
        return 1
    key = _norm(value)
    if key in URGENCY_MAP:
        return URGENCY_MAP[key]
    return 1


def encode_shipment_type(value: str | None) -> int:
    if not value:
        return 0
    key = _norm(value)
    for k, v in SHIPMENT_TYPE_MAP.items():
        if k in key or key in k:
            return v
    if "ltl" in key:
        return 1
    if "reefer" in key:
        return 2
    if "parcel" in key or "package" in key:
        return 3
    if "ftl" in key or "full" in key:
        return 0
    return 3


def encode_vehicle_type(value: str | None) -> int:
    if not value:
        return 0
    key = _norm(value)
    for k, v in VEHICLE_TYPE_MAP.items():
        if k in key or key in k:
            return v
    if "flat" in key:
        return 1
    if "reefer" in key:
        return 2
    if "box" in key:
        return 3
    return 3
