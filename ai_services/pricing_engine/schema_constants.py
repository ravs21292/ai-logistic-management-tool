"""
Feature schema aligned with app concepts (shipper quote + carrier context).

Urgency: low=0, normal=1, high=2, critical=3
Shipment type ids: 0=FTL, 1=LTL, 2=Reefer, 3=Parcel/other
Vehicle type ids: 0=Dry van, 1=Flatbed, 2=Reefer truck, 3=Box/other
"""

URGENCY_MAP = {"low": 0, "normal": 1, "high": 2, "critical": 3}
SHIPMENT_TYPE_MAP = {"ftl": 0, "ltl": 1, "reefer": 2, "parcel": 3, "other": 3}
VEHICLE_TYPE_MAP = {"dry_van": 0, "flatbed": 1, "reefer": 2, "box": 3, "other": 3}

FEATURE_COLUMNS = [
    "distance_km",
    "weight_kg",
    "urgency",
    "shipment_type_id",
    "vehicle_type_id",
]
