# Freight and Shipping Management - System Design

## 1) Project Overview

This platform is a role-based freight marketplace and execution system with:

- Admin operations for onboarding and governance
- Shipper (customer) quote and decision workflow
- Carrier bidding and shipment execution workflow
- Real-time notifications/chat/tracking
- AI-assisted pricing and knowledge assistant

Primary implementation stack observed:

- Frontend: React + Vite + TypeScript + Redux
- Backend: Node.js + Express + TypeScript
- Database: MongoDB (Mongoose)
- Realtime: Socket.IO (optional Redis adapter for horizontal scaling)
- AI: OpenAI APIs + separate Python pricing microservice
- Observability: Prometheus + Grafana + Alertmanager

## 2) Functional Requirements

### 2.1 Authentication and Authorization

- Users can login, refresh token, logout, and fetch current session profile.
- Role-based access control must enforce strict boundaries for:
  - `admin`
  - `customer` (shipper)
  - `carrier`
- Protected routes must reject unauthorized role access.

### 2.2 Admin Functional Requirements

- Admin can manage customers:
  - Create, list, view, update, delete customer accounts/profiles.
- Admin can manage carriers:
  - Create, list, view, update, delete carrier accounts/profiles.
- Admin can manage carrier trucks:
  - Create, list, update, delete trucks under a carrier.
- Admin can monitor business dashboards:
  - Summary KPIs
  - Quote trend
  - Shipment outcomes
  - Portal signup trend
- Admin can review quote change requests:
  - Approve/reject delete requests
  - Apply/reject edit requests
- Admin can create shipment records and view shipment tracking.
- Admin can manage AI knowledge base:
  - Upload PDF knowledge
  - List/delete knowledge sources
  - Clear knowledge library
- Admin can view notification feed and counts.

### 2.3 Shipper (Customer) Functional Requirements

- Customer can manage profile and change password.
- Customer can view dashboard and own quote lifecycle.
- Customer can:
  - Create quote
  - List/view quote
  - Patch quote (bounded by self-edit rules/window)
  - Request quote delete
  - Request quote edit
- Customer can collaborate with carriers via quote chat:
  - Read chat history
  - Send message
  - Clear chat from their view
- Customer can handle deal workflow:
  - View pending deal requests
  - Approve/reject deal requests
- Customer can complete shipment lifecycle:
  - Confirm quote/shipment completion
  - View shipment tracking snapshot
- Customer can use AI features:
  - Price recommendation
  - Deal evaluation
  - Pending bids comparison
  - FAQ assistant
  - Threaded assistant chat (including stream endpoint)
- Customer can manage notifications:
  - Count/list notifications
  - Mark single/read-all

### 2.4 Carrier Functional Requirements

- Carrier can manage profile and change password.
- Carrier can access eligible quotes and quote details.
- Carrier can request routing preview and pricing insight.
- Carrier can collaborate with shipper via quote chat.
- Carrier can submit deal requests on quotes.
- Carrier can execute shipment lifecycle:
  - List shipments
  - Start shipment
  - Mark delivered
  - Rate shipper or skip rating
- Carrier can publish shipment location updates.
- Carrier can view shipment tracking data.
- Carrier can use AI FAQ and threaded assistant.
- Carrier can manage notifications:
  - Count/list notifications
  - Mark single/read-all

### 2.5 Realtime Functional Requirements

- System must push role/user scoped notifications through sockets.
- System must support chat presence signaling for quote rooms.
- System must support shipment tracking subscriptions and unsubscriptions.
- System must enforce authorization before joining shipment rooms.

### 2.6 Geo and Routing Functional Requirements

- System supports reverse geocoding for pickup/delivery context.
- System supports route preview for planning and estimation.
- System supports nearby carrier discovery for quote matching.

### 2.7 AI Functional Requirements

- AI pricing advisory should support:
  - Price prediction
  - Bid evaluation
- AI assistant should support:
  - Knowledge retrieval from ingested chunks
  - User-role scoped thread/message history
  - Citations for generated responses
- System should support fallback behavior when pricing engine is unavailable.

## 3) Non-Functional Requirements

### 3.1 Security

- JWT-based authentication with access + refresh token flow.
- Refresh token invalidation/versioning support.
- Passwords must be hashed with bcrypt.
- Role-based authorization enforced server-side.
- Input validation and schema constraints at API/domain levels.
- Security middleware baseline (helmet, CORS, rate-limiting).

### 3.2 Performance and Responsiveness

- API response should remain interactive for common CRUD and dashboard operations.
- Tracking APIs should bound response payloads (`TRACKING_MAX_PINGS_PER_RESPONSE`).
- Compression enabled for API responses.
- Route/AI integrations have configurable request timeouts.

### 3.3 Availability and Reliability

- Service health endpoint for readiness/liveness checks.
- Graceful shutdown on SIGINT/SIGTERM for HTTP + Socket + Redis clients.
- DB and Redis connection management with retry-safe patterns.
- Observability stack and alerting support operational reliability.

### 3.4 Scalability

- MongoDB connection pooling tuned (`maxPoolSize`, `minPoolSize`).
- Optional Redis supports distributed rate-limiter and Socket.IO multi-instance fanout.
- Location pings use TTL retention to control growth.
- Feature flags/env controls allow selective load shedding for expensive features.

### 3.5 Maintainability

- Layered backend organization (routes, controllers, services, models, middleware).
- OpenAPI exposure for API discoverability.
- Strong typing in TypeScript across frontend and backend.
- Config-driven behavior via validated environment schema.

### 3.6 Observability

- Metrics endpoint (`/metrics`) for Prometheus scraping.
- Dashboards and alert rules for platform visibility.
- Structured infra setup for Prometheus + Grafana + Alertmanager.

### 3.7 Data Integrity

- Mongoose schema validation and enums for key state fields.
- Unique constraints on critical identity references.
- Indexed query paths for operational filters.
- Request outcome and timeline fields for auditable state transitions.

## 4) Entity Schema (Logical Data Model)

## 4.1 Identity and Profiles

- `User`
  - Core: `email`, `passwordHash`, `role`, `isActive`
  - Session: `refreshTokenHash`, `refreshTokenExpiresAt`, `refreshTokenVersion`, `lastLoginAt`
  - Relations:
    - 1:1 with `CustomerProfile` or `CarrierProfile` (by role)

- `CustomerProfile`
  - Core: `userId`, company/contact/address attributes, `createdByAdminId`
  - Relation:
    - 1:N with `Quote`

- `CarrierProfile`
  - Core: `userId`, compliance + insurance + address, optional `baseLocation` (GeoJSON point)
  - Relation:
    - 1:N with `Truck`
    - 1:N with assigned `Shipment`
    - 1:N with `QuoteDealRequest`

- `Truck`
  - Core: `carrierProfileId`, `vin`, `licensePlate`, `truckType`, `capacityWeightKg`, `status`

### 4.2 Quote, Negotiation, and Chat

- `Quote`
  - Core: `customerProfileId`, optional awarded `carrierProfileId`
  - Route data: `pickupGeo`, `deliveryGeo`, `pickupArea`, `deliveryArea`
  - Shipment request data: cargo/weight/type/urgency/pickupAt/deliveryAt
  - Financial/state: `amount`, `currency`, `status`, `receivedAt`
  - Edit controls: `customerSelfEditUsed`, `customerEditWindowEndsAt`
  - Matching: `notifiedCarrierProfileIds`

- `QuoteDealRequest`
  - Core: `quoteId`, `customerProfileId`, `carrierProfileId`
  - Proposal data: shipment type, agreed price, route summary, truck plate, driver, load time
  - Lifecycle: `status`, decision note/reviewer/timestamps

- `QuoteChatMessage`
  - Core: `quoteId`, sender/recipient user IDs and roles, message body
  - Soft visibility: `deletedByUserIds`

- `QuoteEditRequest`
  - Core: `quoteId`, `customerProfileId`, reason, optional `requestedChanges`
  - Admin review: `status`, `reviewedByAdminId`, `reviewedAt`, `adminNote`

- `QuoteDeleteRequest`
  - Core: `quoteId`, `customerProfileId`, reason
  - Admin review: `status`, `reviewedByAdminId`, `reviewedAt`, `adminNote`

### 4.3 Shipment and Tracking

- `Shipment`
  - Core refs: optional `quoteId`, `customerProfileId`, `carrierProfileId`
  - Business keys: `referenceCode`
  - Lifecycle: `status`, `startedAt`, `deliveredAt`, `completedAt`
  - Financial: `revenue`, `currency`
  - Tracking projection: `lastKnownLocation`
  - Ratings:
    - `carrierToShipperRating` / skipped timestamp
    - `shipperToCarrierRating` / skipped timestamp

- `ShipmentLocationPing`
  - Core: `shipmentId`, `carrierProfileId`, lat/lng/accuracy/source/recordedAt
  - Retention: TTL index driven by `TRACKING_PING_RETENTION_DAYS`

### 4.4 Notifications

- `Notification`
  - Core: `recipientUserId`, `category`, `title`, optional `body`
  - Context links: `quoteId`, `quoteRequestId`, `requestKind`, optional `outcome`
  - Read state: `readAt` (null when unread)

### 4.5 AI Knowledge and Conversation

- `KnowledgeChunk`
  - Source metadata: `sourceKey`, `sourceId`, `sourceType`, `audience`, `title`
  - Content: chunk text/hash/index/total
  - Vector metadata: `embedding`, `embeddingModel`, `version`

- `AssistantThread`
  - Core: `ownerUserId`, `ownerRole`, `audience`, `title`, `lastMessageAt`, `archivedAt`

- `AssistantMessage`
  - Core: `threadId`, `ownerUserId`, `ownerRole`, `role`, `body`
  - Explainability: `citations[]`, optional `tokenCount`

## 5) High-Level Design (HLD)

### 5.1 Logical Architecture

```mermaid
flowchart LR
  U[Web Users: Admin / Customer / Carrier] --> FE[Frontend SPA - React/Vite]
  FE -->|REST /api/v1| BE[Backend API - Express TS]
  FE -->|Socket.IO| RT[Realtime Gateway]
  BE --> DB[(MongoDB)]
  RT --> DB
  BE --> REDIS[(Redis - optional)]
  RT --> REDIS
  BE --> GEO[Mapbox + Nominatim]
  BE --> OA[OpenAI APIs]
  BE --> PE[Pricing Engine - FastAPI/XGBoost]
  BE --> METRICS[/metrics]
  METRICS --> PROM[Prometheus]
  PROM --> GRAF[Grafana]
  PROM --> ALERT[Alertmanager]
```

### 5.2 Backend Layering

- **Routes layer**: versioned role-specific endpoints (`auth`, `admin`, `customer`, `carrier`).
- **Middleware layer**: auth, role guards, profile attachment, rate limiters, error handling.
- **Controller layer**: request orchestration and response mapping.
- **Service layer**: domain logic (quote lifecycle, tracking, pricing AI, FAQ/assistant, geocoding, notifications).
- **Model layer**: Mongoose schemas + indexes + validation rules.
- **Realtime layer**: socket auth, room management, event fanout.

### 5.3 Key Runtime Flows

- **Auth flow**
  - Login issues access/refresh token pair.
  - Refresh endpoint rotates session validity.
  - Role-aware routing controls UI and API access.

- **Quote-to-deal flow**
  - Shipper creates quote.
  - Carriers discover quote and negotiate (chat + deal request).
  - Shipper approves/rejects deal.
  - Approved path binds quote to carrier and transitions toward shipment execution.

- **Shipment tracking flow**
  - Carrier posts location pings.
  - API validates/rate-limits and persists (with retention policy).
  - Realtime subscription emits updates to authorized viewers.
  - Shipment `lastKnownLocation` optimized for quick reads.

- **AI advisory flow**
  - Pricing APIs call Python pricing engine (or fallback path).
  - FAQ/assistant retrieves from knowledge chunks + embeddings.
  - Assistant writes thread/message history and returns citations.

### 5.4 Deployment View (Current)

- Frontend and backend are independently deployable.
- MongoDB and Redis can run locally via backend compose.
- Root compose is focused on observability stack and scrapes host backend.
- Socket and REST are served from same backend HTTP server.

## 6) Scaling Approach

### 6.1 API Layer Scaling

- Run multiple backend instances behind a load balancer.
- Keep backend stateless for request handling (JWT auth supports this).
- Externalize any in-memory throttling logic if stricter cross-instance fairness is needed.
- Use Redis-backed adapter for Socket.IO fanout across instances.

### 6.2 Realtime Scaling

- Enable Redis Socket.IO adapter in all nodes for shared pub/sub transport.
- Use room naming conventions (`user:*`, `shipment:*`, `quote:*`) consistently across nodes.
- Add connection-level and event-level limits to control abuse.
- Prefer websocket transport in production, with polling fallback only where required.

### 6.3 Database Scaling

- Index for dominant query paths:
  - quote status/date filters
  - notification recipient/read filters
  - shipment status/timeline filters
  - tracking by shipment/time
- Keep TTL retention for location pings to bound hot collection size.
- Introduce archive strategy for completed shipments and historical chat if growth increases.
- For higher scale:
  - Move from single replica set to sharded strategy (candidate shard keys around time + tenant/role partitioning patterns).

### 6.4 AI and External Dependency Scaling

- Decouple AI-heavy calls from synchronous request path where possible.
- Add bounded queues + worker pools for expensive embeddings/ingestion.
- Cache deterministic outputs (e.g., geocoding/routing for repeated coordinates).
- Add circuit breaker + retry policies for OpenAI/Mapbox/pricing engine timeouts.
- Horizontally scale pricing engine independently from main backend.

### 6.5 Observability and SLO-Driven Scaling

- Track per-endpoint p95 latency, error rates, and saturation metrics.
- Define role/domain-level SLOs:
  - auth/login
  - quote lifecycle endpoints
  - tracking publish/read endpoints
  - AI advisory endpoints
- Scale based on:
  - socket connections per pod
  - request throughput and p95/p99 latency
  - Mongo query latency and connection pool pressure
  - Redis CPU/memory and pub/sub lag

## 7) Recommended Evolution Roadmap

### Phase 1 (Near-term hardening)

- Expand automated test coverage for:
  - auth/token lifecycle
  - quote/deal state transitions
  - shipment start/deliver/confirm constraints
  - notification generation/read semantics
- Complete OpenAPI coverage for customer/carrier/AI/tracking endpoints.
- Add explicit idempotency guards for state-changing endpoints.

### Phase 2 (Scale-readiness)

- Introduce async job queue for heavy AI ingestion/processing.
- Add caching layer for geocode/route and frequently requested dashboards.
- Define multi-region deployment plan if geographic footprint grows.

### Phase 3 (Enterprise reliability)

- Add DR strategy and backup/restore runbooks with RTO/RPO targets.
- Implement formal audit logging for compliance-sensitive actions.
- Add policy-based data retention by entity class and jurisdiction.

## 8) Assumptions and Boundaries

- This design is based on the implemented code structure and environment controls currently present.
- No payment gateway workflow is currently modeled in observed backend routes/services.
- No dedicated message broker is currently integrated (Redis is optional and primarily for rate-limit/socket adapter behavior).

