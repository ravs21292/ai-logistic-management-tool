# Load Test Setup and Run Guide (Tracking Phase-1)

This file is a clean checklist for running tracking load tests later.

---

## 1) Required packages / tools

### Mandatory
- Docker Desktop (already used in this project)
- Redis container (`freight_redis`)
- Running backend API (`http://127.0.0.1:4000`)

### k6 (pick one method)

#### Option A: Chocolatey
```powershell
choco install k6 -y
k6 version
```

#### Option B: Scoop
```powershell
scoop install k6
k6 version
```

#### Option C: Binary download
1. Download Windows zip from: https://github.com/grafana/k6/releases  
2. Extract `k6.exe`  
3. Add folder to PATH  
4. Open new terminal and run:
```powershell
k6 version
```

#### Option D: Run k6 via Docker (no local install)
Use `grafana/k6` container.

---

## 2) Backend env prerequisites

In `backend/.env`, ensure:

```env
REDIS_URL=redis://127.0.0.1:6379
REDIS_KEY_PREFIX=fsm:
TRACKING_PING_RETENTION_DAYS=7
```

Then restart backend.

---

## 3) Start required services

From `backend/`:

```powershell
docker compose up -d redis
```

Verify:

```powershell
docker exec freight_redis redis-cli ping
```

Expected: `PONG`

Verify backend:

```powershell
python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:4000/health', timeout=5).read().decode())"
```

---

## 4) Prepare test data file

Create `backend/load-tests/pairs.json`:

```json
[
  {
    "token": "CARRIER_ACCESS_TOKEN_1",
    "shipmentId": "66aa11bb22cc33dd44ee55ff",
    "baseLat": 43.7001,
    "baseLng": -79.4012
  },
  {
    "token": "CARRIER_ACCESS_TOKEN_2",
    "shipmentId": "66aa11bb22cc33dd44ee6600",
    "baseLat": 43.7201,
    "baseLng": -79.4212
  }
]
```

Notes:
- `token` must be valid carrier JWT for that shipment.
- `shipmentId` should be in-progress and owned by that carrier.
- Add enough rows to spread write load.

---

## 5) Run smoke test first (1 minute)

From `backend/load-tests/`:

```powershell
$env:BASE_URL="http://127.0.0.1:4000"
$env:TRACKERS="250"
$env:VIEWERS="750"
$env:DURATION="1m"
$env:TRACKING_PAIRS_JSON = Get-Content -Raw ".\pairs.json"
k6 run .\tracking_phase1.k6.js
```

---

## 6) Run full test (5 minutes)

```powershell
$env:BASE_URL="http://127.0.0.1:4000"
$env:TRACKERS="250"
$env:VIEWERS="750"
$env:DURATION="5m"
$env:TRACKING_PAIRS_JSON = Get-Content -Raw ".\pairs.json"
k6 run .\tracking_phase1.k6.js
```

---

## 7) Docker-based k6 command (alternative)

From `backend/`:

```powershell
docker run --rm -i `
  -v "${PWD}\load-tests:/scripts" `
  -e BASE_URL="http://host.docker.internal:4000" `
  -e TRACKERS="250" `
  -e VIEWERS="750" `
  -e DURATION="1m" `
  -e TRACKING_PAIRS_JSON="$(Get-Content -Raw .\load-tests\pairs.json)" `
  grafana/k6 run /scripts/tracking_phase1.k6.js
```

---

## 8) Basic success criteria (Phase-1)

- `http_req_failed < 5%`
- `p95 < 900ms`
- `p99 < 1500ms`
- No sustained backend 5xx spikes
- Redis remains healthy (no command timeouts)

---

## 9) Troubleshooting quick notes

- `k6 not recognized`: install via one of methods above or use Docker method.
- Many `401/403`: tokens invalid or wrong shipment ownership.
- Many `429`: rate-limiter is active; confirm expected behavior vs test objectives.
- No tracking updates: ensure shipments are in progress and tokens have proper role.
- High latency: reduce duration for smoke, inspect backend logs, Mongo indexes, Redis health.

