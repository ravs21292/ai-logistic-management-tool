# Freight and Shipping Management

Local startup for the shipper, carrier, and admin portals, plus Redis and the Python price-recommendation service.

Use four terminals after the one-time setup. Start Docker services first, then the API, then the pricing service, then the frontend.

## Run local MongoDB, Redis, and the backend

Start Docker Desktop first. Open PowerShell in the `backend` folder.

### Every later start (containers already created)

```powershell
cd backend
docker start freight_mongodb
docker compose up -d redis
docker exec freight_redis redis-cli ping
npm run dev
```

`PONG` means Redis is up. The API listens at http://127.0.0.1:4000. Health check: http://127.0.0.1:4000/health.

### First time only: create the local MongoDB container

The API uses transactions, so MongoDB must be a replica set. This container keeps your data until you delete it with `docker rm`.

```powershell
cd backend
docker run -d --name freight_mongodb -p 27017:27017 mongo:7 --replSet rs0 --bind_ip_all
docker exec freight_mongodb mongosh --quiet --eval "rs.initiate({_id:'rs0', members:[{_id:0, host:'127.0.0.1:27017'}]})"
```

Set these two lines in `backend\.env` when you want local MongoDB instead of Atlas:

```env
MONGODB_URI=mongodb://127.0.0.1:27017/freight_shipping?replicaSet=rs0
REDIS_URL=redis://127.0.0.1:6379
```

Leave the old Atlas URI in a comment if you want to switch back later. Then create the admin user and start the API:

```powershell
npm install
npm run seed:admin
npm run dev
```

`npm run seed:admin` creates the admin from `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` in `backend\.env`. It also creates `shipper@example.com` (customer role) and `carrier@example.com` when those emails are missing. Both use `SEED_ADMIN_PASSWORD` unless `SEED_SHIPPER_PASSWORD` or `SEED_CARRIER_PASSWORD` is set. Existing emails are left unchanged.

### First time only: Redis container

```powershell
cd backend
docker compose up -d redis
docker exec freight_redis redis-cli ping
```

Expected result: `PONG`.

## Run the price recommendation service (`ai_services`)

This is a separate Python app. It is not started by `npm run dev`. It loads a trained XGBoost model and returns a fair price range from distance, weight, urgency, shipment type, and vehicle type.

The Node API calls `POST http://127.0.0.1:8001/v1/predict-price` while a shipper creates a quote. It calls `POST /v1/evaluate-bid` when a shipper reviews a carrier bid. If this service is stopped, the API uses past approved lane prices in MongoDB instead of inventing a price.

In `backend\.env`:

```env
PRICING_ENGINE_BASE_URL=http://127.0.0.1:8001
```

Restart the backend after changing that line.

### First time only

```powershell
cd ai_services\pricing_engine
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe train.py --samples 8000 --seed 42
.\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8001
```

`train.py` writes the model under `ai_services\pricing_engine\artifacts`. That folder is local and is not in git.

### Every later start

```powershell
cd ai_services\pricing_engine
.\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8001
```

Check http://127.0.0.1:8001/health. A healthy response is `{"status":"ok","model_loaded":true}`.

Leave this terminal open. More detail is in [ai_services/pricing_engine/README.md](ai_services/pricing_engine/README.md).

## What you need

- Node.js 22 or newer
- Python 3.11 or newer
- Docker Desktop, running

## 1. One-time setup

From the repository root:

```powershell
cd backend
copy .env.example .env
npm install

cd ..\Frontend
npm install

cd ..\ai_services\pricing_engine
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe train.py --samples 8000 --seed 42
```

Edit `backend\.env` before the first API start:

- Set `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` to long random strings.
- Set `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` (password must be at least 12 characters). The same password is used for the default shipper (`shipper@example.com`) and carrier (`carrier@example.com`) unless you set `SEED_SHIPPER_EMAIL`, `SEED_CARRIER_EMAIL`, `SEED_SHIPPER_PASSWORD`, or `SEED_CARRIER_PASSWORD`.
- Set `MONGODB_URI` using one of the database options below.
- Optional recommendation service: `PRICING_ENGINE_BASE_URL=http://127.0.0.1:8001`
- Optional Redis: `REDIS_URL=redis://127.0.0.1:6379`

Leave `Frontend\.env` as `VITE_API_BASE_URL=` so the browser calls the Vite proxy, which forwards `/api` and `/socket.io` to `http://127.0.0.1:4000`.

## 2. MongoDB

The API uses MongoDB transactions, so a standalone database is not enough. Use a replica set.

### Local database

Start Docker Desktop, then from `backend`:

```powershell
docker run -d --name freight_mongodb -p 27017:27017 mongo:7 --replSet rs0 --bind_ip_all
docker exec freight_mongodb mongosh --quiet --eval "rs.initiate({_id:'rs0', members:[{_id:0, host:'127.0.0.1:27017'}]})"
```

In `backend\.env`:

```env
MONGODB_URI=mongodb://127.0.0.1:27017/freight_shipping?replicaSet=rs0
```

If the container already exists, start it with `docker start freight_mongodb`.

### Atlas

Put the database name in the URI path, for example `...mongodb.net/freight_shipping?...`. If Node reports `querySrv ENOTFOUND` or `querySrv ECONNREFUSED`, add this to `backend\.env` and restart the API:

```env
DNS_SERVERS=8.8.8.8,1.1.1.1
MONGODB_DNS_FAMILY=4
```

Also allow your current IP in the Atlas network access list.

## 3. Redis

From `backend`, with Docker Desktop running:

```powershell
docker compose up -d redis
docker exec freight_redis redis-cli ping
```

Expected result: `PONG`.

## 4. Backend

From `backend`:

```powershell
npm run seed:admin
npm run dev
```

The API and Socket.IO listen on http://127.0.0.1:4000. Check http://127.0.0.1:4000/health. It should return `{"status":"ok"}`.

`npm run seed:admin` creates the admin user from `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` when that user does not already exist. It also creates `shipper@example.com` and `carrier@example.com` with that same password when those accounts are missing.

## 5. Price recommendation service

From `ai_services\pricing_engine`:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8001
```

Check http://127.0.0.1:8001/health. A healthy response is `{"status":"ok","model_loaded":true}`.

The Node API calls this service for quote price recommendations. If it is stopped, the API falls back to historical lane prices in MongoDB when that data exists.

Training details are in [ai_services/pricing_engine/README.md](ai_services/pricing_engine/README.md).

## 6. Frontend

From `Frontend`:

```powershell
npm run dev
```

Open http://localhost:5173/. If that port is already in use, Vite prints the next port, usually http://localhost:5174/.

Log in with the admin email and password from `backend\.env`.

## Optional: observability

From the repository root, with the backend already running:

```powershell
docker compose up -d
```

- Prometheus: http://localhost:9090
- Grafana: http://localhost:3000 (`admin` / `admin`)
- Alertmanager: http://localhost:9093

## Startup order

1. Docker Desktop
2. MongoDB replica set
3. Redis
4. Backend (`npm run dev`)
5. Pricing service (`uvicorn` on port 8001)
6. Frontend (`npm run dev`)

## Common failures

| Error | Fix |
|---|---|
| `'tsx' is not recognized` | Run `npm install` inside `backend`. |
| `failed to connect to the docker API` | Start Docker Desktop and wait until `docker info` succeeds. |
| `querySrv ENOTFOUND` | Atlas hostname or DNS lookup failed. Use the DNS settings above, or switch to the local replica set. |
| `Transaction numbers are only allowed on a replica set` | Do not use a standalone MongoDB. Start it with `--replSet rs0` and run `rs.initiate`. |
| Redis `ECONNREFUSED 127.0.0.1:6379` | Run `docker compose up -d redis` from `backend`. |
| Frontend proxy `ECONNREFUSED 127.0.0.1:4000` | Start the backend before using the app. |
| Pricing health has `"model_loaded": false` | Run `python train.py --samples 8000 --seed 42` inside the pricing virtual environment. |
