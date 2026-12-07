# Freight and Shipping Management — Case Study

**Project:** Role-based freight marketplace and shipment execution platform  
**Built as:** Full application from scratch (frontend, backend, AI pricing service, advisor, observability)  
**Roles:** Admin · Shipper (customer) · Carrier  

**Stack in this repo:** React (Vite, TypeScript, Redux) · Node.js/Express (TypeScript) · MongoDB (Mongoose, replica set) · Redis · Socket.IO · Python FastAPI + XGBoost pricing engine · OpenAI (embeddings, assistant, voice) · Mapbox/Nominatim · Prometheus, Grafana, Alertmanager  

---

## Problem this project solves

Shippers need to post freight loads, get price guidance, receive carrier bids, choose a carrier, and track the shipment. Carriers need to find open quotes, bid, run the trip with live location, and complete delivery. Admins need to onboard users, govern quote changes, and manage policy/FAQ content used by the advisor.

This project implements that flow in one system instead of separate tools for quoting, bidding, tracking, and help content.

---

## What is in the project

### 1. Admin portal
- Login with JWT; role-based access  
- Create / list / view / update / delete **customers (shippers)** and **carriers**  
- Manage carrier **trucks**  
- Set carrier **base location** on a map (lat/lng, capture from address or pin)  
- Dashboard KPIs (quotes, shipments, signups)  
- Review shipper **quote edit/delete requests** (approve / reject / apply)  
- View quotes and shipment tracking  
- **Knowledge library:** upload privacy/terms PDFs, save FAQs, list sources, delete sources, clear library  
- Notifications  

### 2. Shipper (customer) portal
- Profile and password change  
- Dashboard and **My quotes** lifecycle  
- Create quote (map pins, route preview, nearby carriers, cargo/weight/urgency)  
- **AI price recommendation** while creating a quote  
- Patch quote (self-edit window rules)  
- Request quote edit or delete (admin approval)  
- Quote **chat** with carriers  
- Pending **deal requests**: approve / reject; AI deal evaluation and pending-bids comparison  
- Confirm shipment completion; view invoices/PDF  
- Shipment **tracking** snapshot  
- Notifications  
- **Logistics advisor** (threaded chat + stream), FAQ page, **voice** (transcribe / speak)  
- Quote **orchestration** flow from the advisor (planner / lane / resume)  

### 3. Carrier portal
- Profile and password change  
- Browse eligible quotes; quote detail; route preview; **pricing insight**  
- Quote chat; submit **deal request** (bid)  
- Shipments: start, deliver, rate shipper / skip rating  
- Post **GPS location**; view tracking; fuel stations for a shipment  
- Invoices/PDF  
- Notifications  
- **Logistics advisor** (threads + stream), FAQ page  

### 4. AI pricing service (`ai_services/pricing_engine`)
- Separate Python FastAPI app on port 8001  
- Training data is **synthetic** (`synthetic_data.py`): features such as `distance_km`, `weight_kg`, `urgency`, `shipment_type_id`, `vehicle_type_id`, target `price`  
- Model: **XGBoost** regression (`train.py`); artifacts under `artifacts/` (dataset, model, metrics, registry, `LATEST.json`)  
- APIs: `POST /v1/predict-price`, `POST /v1/evaluate-bid`, health and model registry endpoints  
- Node backend calls this service for shipper price recommendation and deal-request evaluation  
- If the pricing service is unavailable, the backend falls back to lane-history / heuristics (no LLM inventing the price number)  

### 5. Logistics advisor and knowledge
- Admin stores privacy / terms / FAQ text as **embedding chunks** in MongoDB  
- Re-upload reuses embeddings when chunk text hash is unchanged; changed text is re-embedded; sources can be deleted  
- Shipper/carrier questions about policy/FAQ are answered from retrieved chunks (hybrid vector + BM25 when configured)  
- Business questions (counts, lists, pickup area, etc.) use a **query plan** over allowlisted quote/shipment/invoice fields, scoped to the signed-in user’s profile; the model phrases only those rows  
- Out-of-scope questions get a refusal message and suggestion tags  
- Shipper can create a quote from the advisor (wizard / orchestration); account and policy questions bypass the quote wizard  

### 6. Realtime and maps
- Socket.IO: notifications, quote chat, shipment tracking rooms (auth required)  
- Mapbox / Nominatim for geocoding and route preview  
- Redis used for rate limiting (and socket adapter when configured)  

### 7. Observability
- Backend `/metrics` for Prometheus  
- Docker Compose stack: Prometheus, Grafana, Alertmanager  
- Alerts in-repo for API target down, high 5xx rate, high p95 latency  

---

## Use cases (as implemented)

### Use case A — Admin onboards a carrier and shipper
1. Admin logs in.  
2. Creates shipper and carrier accounts/profiles.  
3. Optionally sets carrier base latitude/longitude on the map (or capture from address).  
4. Carrier/shipper can log in with their roles.  

### Use case B — Shipper creates a quote with price recommendation
1. Shipper opens **New quote**, sets pickup/delivery on the map, cargo, weight, urgency, vehicle type.  
2. Frontend/backend call the pricing engine `predict-price` (model trained on **synthetic** data).  
3. Shipper sees a suggested price range and submits the quote.  
4. If the pricing service is down, backend uses its configured fallback (lane history / unavailable)—not an LLM-made-up amount.  

### Use case C — Carriers bid; shipper awards one
1. Carrier opens eligible quotes and may view pricing insight / route preview.  
2. Carrier submits a deal request (bid).  
3. Shipper sees pending deal requests; can load AI evaluation / pending-bids comparison.  
4. Shipper approves one request → shipment is created and invoice path starts; other pending requests are closed for that award path.  
5. Shipper and carrier can chat on the quote.  

### Use case D — Carrier runs the trip with live location
1. Carrier starts the shipment.  
2. Carrier posts location updates; tracking snapshot is available to carrier/shipper/admin.  
3. Updates go out over Socket.IO to the shipment room.  
4. Carrier can mark delivered; shipper confirms completion; ratings can be submitted.  

### Use case E — Admin knowledge library + advisor answers
1. Admin uploads a privacy or terms PDF and/or saves FAQ question/answer into the knowledge library.  
2. Shipper or carrier asks a policy/FAQ question in the advisor → answer from embeddings.  
3. Shipper asks a business question (e.g. pickup area, quote counts, failed/rejected-style filters as planned by the advisor) → Mongo read scoped to that shipper → answer from returned data.  
4. Unrelated questions → “I don't have information…” plus suggestion tags.  
5. Shipper can start **create quote** from the advisor.  

### Use case F — Quote change governance
1. Shipper requests edit or delete on a quote.  
2. Admin reviews on **Shipper requests** and approves/rejects/applies.  

### Use case G — Ops monitoring
1. Backend exposes metrics.  
2. Prometheus scrapes the API; Grafana dashboards; Alertmanager rules for down / 5xx / latency.  

---

## Main data flow

```
Admin creates Shipper & Carrier
            │
Shipper creates Quote ──▶ Pricing engine (XGBoost on synthetic training data)
            │                 predict-price
            ▼
Carriers submit Deal Requests
            │
Shipper accepts one bid ──▶ Shipment + invoice path
            │
Carrier starts trip ──▶ GPS pings ──▶ Socket.IO tracking
            │
Delivered / completed / ratings

Advisor (parallel):
  Policy/FAQ ──▶ Knowledge chunks (Mongo embeddings)
  Account Qs ──▶ Scoped Mongo reads (quotes / shipments / invoices)
```

---

## Module layout in the repo

| Path | Role |
|------|------|
| `Frontend/` | Admin, shipper, carrier UI |
| `backend/` | REST API, auth, domain services, Socket.IO, advisor, knowledge ingest |
| `ai_services/pricing_engine/` | Synthetic data generation, XGBoost train, FastAPI inference |
| `observability/` | Prometheus, Grafana, Alertmanager config |
| Docker Compose | Mongo/Redis (backend compose) and observability stack (root compose) |

---

## Short summary for a portfolio card

Freight and shipping management app with admin, shipper, and carrier portals: quotes and bidding, shipment tracking over Socket.IO, a Python XGBoost price recommender trained on synthetic data, MongoDB embedding knowledge for policy/FAQ, and an advisor that answers account questions from the user’s database—plus Prometheus/Grafana for API metrics.
