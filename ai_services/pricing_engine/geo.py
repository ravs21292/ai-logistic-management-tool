"""Great-circle distance (km) between WGS84 points — matches backend haversineKm."""

from __future__ import annotations

import math


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    to_rad = math.radians
    d_lat = to_rad(lat2 - lat1)
    d_lng = to_rad(lng2 - lng1)
    a1 = to_rad(lat1)
    a2 = to_rad(lat2)
    x = math.sin(d_lat / 2) ** 2 + math.cos(a1) * math.cos(a2) * math.sin(d_lng / 2) ** 2
    return 2 * r * math.asin(math.sqrt(min(1.0, max(0.0, x))))
