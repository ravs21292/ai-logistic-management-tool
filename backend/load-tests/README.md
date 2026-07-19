# Tracking Phase-1 Load Test (k6)

This profile is tuned for your requested baseline:

- **1000 total virtual users**
- **250 active tracking writers** (carrier location updates)
- **750 tracking viewers** (tracking snapshot reads)

## 1) Install k6

Install k6 locally (Windows):

- [https://k6.io/docs/get-started/installation/](https://k6.io/docs/get-started/installation/)

## 2) Prepare test data

Create a JSON array with carrier auth token + shipment id pairs.

Example:

```json
[
  { "token": "eyJhbGciOi...", "shipmentId": "66123abc123abc123abc1234", "baseLat": 43.70, "baseLng": -79.40 },
  { "token": "eyJhbGciOi...", "shipmentId": "66123abc123abc123abc5678", "baseLat": 43.72, "baseLng": -79.42 }
]
```

> `baseLat/baseLng` are optional and only used to generate realistic movement drift.

## 3) Run test (PowerShell)

```powershell
$env:BASE_URL="http://127.0.0.1:4000"
$env:TRACKERS="250"
$env:VIEWERS="750"
$env:DURATION="5m"
$env:TRACKING_PAIRS_JSON = Get-Content -Raw ".\pairs.json"
k6 run .\tracking_phase1.k6.js
```

Optional dedicated viewer token + shipment set:

```powershell
$env:VIEWER_TOKEN="eyJhbGciOi..."
$env:VIEWER_SHIPMENT_IDS="66123abc123abc123abc1234,66123abc123abc123abc5678"
$env:VIEWER_ENDPOINT_TEMPLATE="/api/v1/admin/shipments/{id}/tracking"
```

## 4) What this test does

- `tracking_writers` scenario:
  - POST `/api/v1/carrier/shipments/:id/location`
- `tracking_viewers` scenario:
  - GET `/api/v1/customer/shipments/:id/tracking`

## 5) Pass/Fail thresholds

- `http_req_failed < 5%`
- `p95 < 900ms`
- `p99 < 1500ms`

Adjust thresholds after first baseline run in your environment.
