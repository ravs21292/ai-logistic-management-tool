# Run and Debug Commands (PowerShell)

Use this file as your personal command cheat-sheet for local run, containers, and diagnostics.

---

## 0) Project Paths

```powershell
# Repo root
cd "D:\Ravinder_Data\Projects\node\freight_and_shipping_manage"
```

---

## 1) Start Core App (Frontend + Backend)

### Terminal A - Backend
```powershell
cd "D:\Ravinder_Data\Projects\node\freight_and_shipping_manage\backend"
npm install
npm run dev
```

### Terminal B - Frontend
```powershell
cd "D:\Ravinder_Data\Projects\node\freight_and_shipping_manage\Frontend"
npm install
npm run dev
```

### Health check backend
```powershell
python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:4000/health', timeout=5).read().decode())"
```

---

## 2) Start Redis Container (Phase-1 scaling)

```powershell
cd "D:\Ravinder_Data\Projects\node\freight_and_shipping_manage\backend"
docker compose up -d redis
docker compose ps
docker exec freight_redis redis-cli ping
```

Expected Redis ping: `PONG`

### Stop Redis
```powershell
docker compose stop redis
```

### Remove Redis container
```powershell
docker compose rm -f redis
```

---

## 3) Backend .env for Redis integration

Ensure in `backend/.env`:

```env
REDIS_URL=redis://127.0.0.1:6379
REDIS_KEY_PREFIX=fsm:
TRACKING_PING_RETENTION_DAYS=7
```

After updating env, restart backend:
```powershell
# In backend terminal: Ctrl + C, then
npm run dev
```

---

## 4) Redis Key/Value Debug Commands

### Enter Redis CLI
```powershell
docker exec -it freight_redis redis-cli
```

Inside CLI:
```redis
PING
INFO server
INFO memory
DBSIZE
QUIT
```

### List app keys
```powershell
docker exec freight_redis redis-cli --scan --pattern "fsm:*"
docker exec freight_redis redis-cli --scan --pattern "fsm:rl:*"
docker exec freight_redis redis-cli --scan --pattern "fsm:socket:*"
```

### Inspect specific key
```powershell
docker exec freight_redis redis-cli TYPE "PASTE_KEY_HERE"
docker exec freight_redis redis-cli TTL "PASTE_KEY_HERE"
docker exec freight_redis redis-cli GET "PASTE_KEY_HERE"
docker exec freight_redis redis-cli HGETALL "PASTE_KEY_HERE"
docker exec freight_redis redis-cli LRANGE "PASTE_KEY_HERE" 0 -1
```

Use command by `TYPE` result:
- `string` -> `GET`
- `hash` -> `HGETALL`
- `list` -> `LRANGE`

### Live command stream (advanced)
```powershell
docker exec -it freight_redis redis-cli MONITOR
```
Stop monitor: `Ctrl + C`

---

## 5) Start AI Pricing Service

### Terminal C - pricing engine
```powershell
cd "D:\Ravinder_Data\Projects\node\freight_and_shipping_manage\ai_services\pricing_engine"
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app:app --host 127.0.0.1 --port 8001
```

### AI service health
```powershell
python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:8001/health', timeout=5).read().decode())"
```

---

## 6) Start Observability Stack (Prometheus + Grafana + Alertmanager)

> This uses repo-root `docker-compose.yml` (observability stack).
> Keep backend running on host first.

```powershell
cd "D:\Ravinder_Data\Projects\node\freight_and_shipping_manage"
docker compose up -d
docker compose ps
```

### URLs
- Prometheus: http://localhost:9090
- Grafana: http://localhost:3000 (admin/admin)
- Alertmanager: http://localhost:9093

### Tail logs
```powershell
docker compose logs -f prometheus
docker compose logs -f grafana
docker compose logs -f alertmanager
```

### Stop observability stack
```powershell
docker compose down
```

---

## 7) Container Debug Basics

### See all running containers
```powershell
docker ps
```

### See all (including stopped)
```powershell
docker ps -a
```

### View container logs
```powershell
docker logs --tail 200 freight_redis
docker logs --tail 200 <container_name>
```

### Follow logs live
```powershell
docker logs -f freight_redis
```

### Inspect container details
```powershell
docker inspect freight_redis
```

### Restart container
```powershell
docker restart freight_redis
```

---

## 8) Useful API Smoke Checks

```powershell
# Backend health
python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:4000/health', timeout=5).status)"

# Backend metrics endpoint
python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:4000/metrics', timeout=5).status)"
```

---

## 9) Common Issues and Quick Fixes

### Error: port already in use
```powershell
netstat -ano | findstr :4000
taskkill /PID <pid> /F
```

### Redis not reachable
- Ensure container is up: `docker ps`
- Check ping: `docker exec freight_redis redis-cli ping`
- Check backend `.env` URL: `REDIS_URL=redis://127.0.0.1:6379`
- Restart backend after env change

### Pricing advisory unavailable
- Ensure pricing engine running on `127.0.0.1:8001`
- Verify `/health`
- Ensure backend `.env` has `PRICING_ENGINE_BASE_URL=http://127.0.0.1:8001`

### No live tracking updates
- Carrier shipment must be `in_progress`
- Carrier must enable GPS sharing
- Check socket connectivity and backend logs

---

## 10) Optional: k6 Load Test (later)

See:
- `backend/load-tests/SETUP_AND_RUN.md`
- `backend/load-tests/tracking_phase1.k6.js`

