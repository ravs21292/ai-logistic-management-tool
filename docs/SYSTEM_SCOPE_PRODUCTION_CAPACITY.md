# Freight & Shipping Platform
## System Scope, Production Readiness, and Capacity Planning

**Version:** 1.0 (Draft)  
**Date:** 2026-04-24

---

## 1) System Design Overview (Backend + AI Services)

### Core Components

- **Frontend Portals**
  - Shipper Portal (React)
  - Carrier Portal (React)
  - Admin Portal (React)
- **Node.js Backend API Cluster**
  - REST APIs (quotes, deals, shipments, profiles, notifications)
  - Socket.IO real-time events (tracking/chat/notifications)
  - AI orchestration (pricing engine + fallback logic)
  - Routing integration (route preview + ETA)
- **Data Layer**
  - MongoDB Atlas (primary transactional store)
  - Redis (recommended for cache, rate limits, socket pub/sub, hot tracking state)
- **AI Layer**
  - Python FastAPI Pricing Engine
  - Model artifacts (joblib + training manifests)
- **Async/Background**
  - Queue/worker processes for notification fanout and non-blocking tasks
- **Observability**
  - logs, metrics, traces, alerting

### Pricing Request Flow

1. Frontend requests recommendation from Node backend.
2. Backend calls Python pricing engine.
3. If Python is unavailable, backend tries lane-history fallback from Mongo.
4. If fallback data is insufficient, backend returns clear advisory-unavailable message.

### Live Tracking Flow

1. Carrier sends GPS updates (`POST /carrier/shipments/:id/location`).
2. Backend validates, filters noise, stores ping, updates `lastKnownLocation`.
3. Backend emits updates via Socket.IO shipment room.
4. Shipper/Carrier/Admin clients subscribed to room receive real-time updates.

---

## 2) Scope Document (Covered Functional Requirements)

### 2.1 Identity and Access

- Role-based access:
  - Admin
  - Customer (Shipper)
  - Carrier
- Secure login/session/token workflow
- Profile self-management

### 2.2 Quote Lifecycle

- Shipper quote creation with map pins, route preview, ETA, cargo data
- Quote status lifecycle (draft/submitted/accepted/completed/etc.)
- Self-edit window and admin request workflows

### 2.3 Carrier Operations

- Quote browsing and detail visibility
- Deal request submission (price, truck, driver, route summary)
- Shipment start/deliver actions

### 2.4 Shipment Tracking

- Live GPS sharing by carrier
- Real-time location updates to shipper and carrier
- Truck marker, ETA, remaining distance, route deviation (when valid)

### 2.5 Collaboration and Alerts

- Quote chat (shipper <-> carrier)
- Notification center with role-specific events
- Presence-aware behavior for chat/tracking

### 2.6 AI Pricing

- Model-based pricing recommendation via Python service
- Mongo lane-history fallback when model unavailable
- Graceful degradation with explicit message when both are unavailable

### 2.7 Admin Governance

- Manage carriers/customers/trucks
- Quote and shipment operational visibility
- Dashboard metrics foundation

---

## 3) Production Readiness Checklist

### 3.1 Security & Secrets

- [ ] Move secrets from `.env` to a secrets manager
- [ ] Rotate any exposed API keys/secrets immediately
- [ ] Enforce TLS everywhere (frontend, API, internal service links)
- [ ] Restrict CORS to approved production origins
- [ ] Enable WAF protections and request filtering

### 3.2 Deployment & Runtime

- [ ] Containerize backend and AI services
- [ ] Deploy multiple stateless replicas
- [ ] Configure readiness/liveness probes
- [ ] Use rolling deployments with rollback strategy
- [ ] Validate zero-downtime upgrade flow

### 3.3 Data Reliability

- [ ] Use production Atlas tier with backups enabled
- [ ] Add/verify indexes for quote, deal, and tracking queries
- [ ] Define retention/TTL policy for historical tracking pings
- [ ] Test backup/restore runbooks

### 3.4 Performance & Resilience

- [ ] Add Redis for cache/rate limit/socket scaling
- [ ] Add queue workers for async tasks
- [ ] Set dependency timeouts/retries/circuit breakers
- [ ] Tune rate limits by role and endpoint class

### 3.5 Observability

- [ ] Structured logs with correlation IDs
- [ ] Metrics: throughput, p95/p99 latency, error rate
- [ ] Tracing across API -> DB -> AI calls
- [ ] Alerting on latency/error/queue lag/resource saturation
- [ ] Incident response runbooks

### 3.6 Quality & Governance

- [ ] Load and soak testing before release
- [ ] Security scans in CI pipeline
- [ ] API contract validation
- [ ] Backward compatibility checks

---

## 4) Capacity Planning Sheet (Concrete Starting Numbers)

> These are practical starting baselines. Final sizing should be confirmed by load tests and observed traffic patterns.

### 4.1 Assumptions

- ~2,000 concurrent active users at peak
- ~300-600 active carriers sending tracking pings
- Effective ping cadence: ~10-20 seconds per active carrier

### 4.2 Compute (Node API)

| Item | Starting Recommendation |
|---|---|
| API replicas | 4 pods |
| Pod size | 1 vCPU / 2 GB RAM |
| Autoscaling range | 4 -> 20 pods |
| Scale signals | CPU, memory, p95 latency, request queueing |

### 4.3 Redis

| Item | Starting Recommendation |
|---|---|
| Redis memory | 2-6 GB |
| Uses | cache, rate limits, socket pub/sub, hot tracking state |
| Scale trigger | >70% memory, increasing command latency |

### 4.4 MongoDB Atlas

| Item | Starting Recommendation |
|---|---|
| Initial tier | M30-M40 |
| Storage | autoscaling enabled |
| Priority indexes | shipmentId+recordedAt, lane lookup fields, status/date filters |
| Growth path | read replicas, partitioning/sharding for high-volume tracking |

### 4.5 AI Service (FastAPI)

| Item | Starting Recommendation |
|---|---|
| Replicas | 2 |
| Pod size | 1 vCPU / 2 GB RAM |
| Timeout budget | 2-5s for user-facing recommendation calls |
| Note | Keep model loaded in memory; avoid cold-loading per request |

### 4.6 Tracking Throughput (Starter)

- 600 active carriers
- 1 ping every 15 sec average
- **~40 pings/sec average**
- burst target: **~120 pings/sec (3x)**

---

## 5) Scaling Strategy to Millions of Requests

### Phase A (Near-term hardening)

- Horizontal API autoscaling
- Redis socket adapter and cache
- Strict ping dedupe/noise filtering
- Historical ping retention/TTL policy

### Phase B (Mid-scale architecture)

- Introduce event stream for GPS ingestion (Kafka/Redis Streams)
- Separate ingest path from read API
- Keep hot tracking state in Redis
- Move long-tail history to time-series optimized storage pattern

### Phase C (High-scale architecture)

- Partition/shard tracking data by shipment/carrier/time
- Regional deployment for latency reduction
- Split tracking into dedicated service boundary
- Backpressure controls + adaptive sampling under spikes
- Enhanced geospatial indexing strategy

---

## 6) Terms Explained (Non-Technical)

### CDN

**Content Delivery Network**: serves frontend files from nearby global servers so pages load faster.

### WAF

**Web Application Firewall**: security filter in front of APIs/web apps that blocks malicious traffic patterns.

### SLO

**Service Level Objective**: internal reliability target for your system.

Example: “99.9% of tracking requests complete under 500ms per month.”

Related:
- **SLI**: what you measure (latency, errors, uptime)
- **SLA**: customer-facing commitment

---

## 7) Demo Talk Track (60 Seconds)

“Our platform uses a model-first pricing approach through the Python AI service.  
If that service is unavailable, backend falls back to real approved lane history in MongoDB.  
If both are insufficient, we return a transparent message instead of guessing.  
For live tracking, carrier GPS updates are validated, stored, and broadcast via real-time socket rooms so shipper and carrier maps remain synchronized.”

