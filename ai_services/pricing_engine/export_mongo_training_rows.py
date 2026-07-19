"""
Export training rows from MongoDB (Atlas or local) into a CSV the trainer accepts.

Each row is one approved deal joined to its quote, with label = agreedPrice (deal)
and features aligned with schema_constants.FEATURE_COLUMNS.

Prereq: pip install pymongo (see requirements.txt)

Typical flow (same DB URI as the Node backend):
  set MONGODB_URI=mongodb+srv://...   (PowerShell: $env:MONGODB_URI="...")
  python export_mongo_training_rows.py --out data/from_mongo.csv --currency USD
  python train.py --csv data/from_mongo.csv --dataset-source mongo_approved_deals

Collection names default to Mongoose defaults for this repo (quotes, quotedealrequests).
Override with --quotes-collection / --deals-collection if your DB differs.
"""

from __future__ import annotations

import argparse
import csv
import os
from pathlib import Path
from typing import Any

from bson import ObjectId
from pymongo import DESCENDING, MongoClient

from encoding import encode_shipment_type, encode_urgency, encode_vehicle_type
from geo import haversine_km
from schema_constants import FEATURE_COLUMNS


def _as_obj_id(v: Any) -> ObjectId | None:
    if isinstance(v, ObjectId):
        return v
    if isinstance(v, str) and ObjectId.is_valid(v):
        return ObjectId(v)
    return None


def main() -> None:
    p = argparse.ArgumentParser(description="Export quote+approved-deal rows for pricing model training.")
    p.add_argument("--out", type=str, required=True, help="Output CSV path")
    p.add_argument("--mongo-uri", type=str, default=os.environ.get("MONGODB_URI", "").strip(), help="Mongo URI (else env MONGODB_URI)")
    p.add_argument("--quotes-collection", type=str, default="quotes")
    p.add_argument("--deals-collection", type=str, default="quotedealrequests")
    p.add_argument("--currency", type=str, default="", help="If set, only rows where deal.currency matches (e.g. USD)")
    p.add_argument("--limit", type=int, default=50_000, help="Max exported rows after filters")
    p.add_argument(
        "--database",
        type=str,
        default="",
        help="Database name (if omitted, uses the DB from the URI path, e.g. .../mydb?...)",
    )
    args = p.parse_args()

    uri = (args.mongo_uri or "").strip()
    if not uri:
        raise SystemExit("Missing Mongo URI: pass --mongo-uri or set MONGODB_URI")

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    client = MongoClient(uri, serverSelectionTimeoutMS=12_000)
    client.admin.command("ping")

    db_name = (args.database or "").strip()
    db = client[db_name] if db_name else client.get_default_database()

    deals = db[args.deals_collection]
    quotes = db[args.quotes_collection]

    match: dict[str, Any] = {"status": "approved"}
    if args.currency.strip():
        match["currency"] = args.currency.strip().upper()

    rows_out: list[dict[str, Any]] = []
    seen_quote: set[str] = set()
    for deal in deals.find(match).sort([("reviewedAt", DESCENDING), ("updatedAt", DESCENDING)]).limit(args.limit * 5):
        qid = _as_obj_id(deal.get("quoteId"))
        if not qid:
            continue
        qkey = str(qid)
        if qkey in seen_quote:
            continue
        q = quotes.find_one({"_id": qid})
        if not q:
            continue

        pk = q.get("pickupGeo") or {}
        dl = q.get("deliveryGeo") or {}
        try:
            lat1 = float(pk["lat"])
            lng1 = float(pk["lng"])
            lat2 = float(dl["lat"])
            lng2 = float(dl["lng"])
        except (TypeError, KeyError, ValueError):
            continue

        w = q.get("weightKg")
        st = (q.get("shipmentType") or "").strip()
        vt = (q.get("vehicleType") or "").strip()
        ur = (q.get("urgencyLevel") or "").strip()
        if w is None or not isinstance(w, (int, float)) or float(w) <= 0:
            continue
        if not st or not vt or not ur:
            continue

        price = deal.get("agreedPrice")
        if price is None or not isinstance(price, (int, float)) or float(price) < 0:
            continue

        distance_km = haversine_km(lat1, lng1, lat2, lng2)
        if not (distance_km > 0):
            continue

        row = {
            "distance_km": round(distance_km, 4),
            "weight_kg": float(w),
            "urgency": float(encode_urgency(ur)),
            "shipment_type_id": float(encode_shipment_type(st)),
            "vehicle_type_id": float(encode_vehicle_type(vt)),
            "price": float(price),
            "currency": str(deal.get("currency") or q.get("currency") or "").upper(),
            "quote_id": str(qid),
            "deal_id": str(deal.get("_id", "")),
        }
        seen_quote.add(qkey)
        rows_out.append(row)
        if len(rows_out) >= int(args.limit):
            break

    if not rows_out:
        raise SystemExit("No rows exported. Check collection names, filters, and that approved deals join to quotes with geo + cargo fields.")

    fieldnames = [*FEATURE_COLUMNS, "price", "currency", "quote_id", "deal_id"]
    with out_path.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames, extrasaction="ignore")
        w.writeheader()
        for r in rows_out:
            w.writerow(r)

    print(f"Wrote {len(rows_out)} rows to {out_path.resolve()}")


if __name__ == "__main__":
    main()
