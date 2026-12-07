export interface AuthUser {
  id: string;
  email: string;
  role: "admin" | "customer" | "carrier";
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
  user: AuthUser;
}

export interface Paginated<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface Customer {
  id: string;
  userId: string;
  email: string;
  profileEmail: string;
  isActive: boolean;
  role: string;
  companyName: string;
  contactName: string;
  phone: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  stateOrRegion: string;
  postalCode: string;
  country: string;
  taxId?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  /** Average of carrier→shipper ratings (completed shipments); null if none */
  ratingAverage: number | null;
  ratingCount: number | null;
}

export interface Carrier {
  id: string;
  userId: string;
  email: string;
  profileEmail: string;
  isActive: boolean;
  role: string;
  companyName: string;
  contactName: string;
  phone: string;
  dotNumber?: string;
  mcNumber?: string;
  insuranceProvider?: string;
  insurancePolicyNumber?: string;
  insuranceExpiryDate?: string | null;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  stateOrRegion: string;
  postalCode: string;
  country: string;
  baseLocation?: QuoteLatLng | null;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  /** Average of shipper→carrier ratings; null if none */
  ratingAverage: number | null;
  ratingCount: number | null;
}

export interface DashboardSummary {
  totalCustomers: number;
  totalCarriers: number;
  totalRevenue: number;
  completedShipments: number;
  inProgressShipments: number;
}

export interface AdminOpsStats {
  quotesCreated: number;
  quotesInCommunication: number;
  quotesApprovedForShipment: number;
  quotesShipmentOnWay: number;
  quotesCompleted: number;
}

export interface QuoteTrendPoint {
  date: string;
  quotesReceived: number;
}

export interface QuoteTrend {
  period: string;
  startDate: string;
  endDate: string;
  /** Quotes with `receivedAt` in the range (all statuses); equals sum of `series[].quotesReceived`. */
  quotesInPeriod: number;
  series: QuoteTrendPoint[];
}

export type PortalSignupGranularity = "day" | "week" | "month" | "year";

export interface PortalSignupTrendPoint {
  label: string;
  shippersJoined: number;
  carriersJoined: number;
}

export interface PortalSignupTrend {
  granularity: PortalSignupGranularity;
  startDate: string;
  endDate: string;
  series: PortalSignupTrendPoint[];
}

export interface ShipmentOutcomes {
  completedShipments: number;
  lostLeads: number;
  segments: { label: string; value: number }[];
}

export interface CustomerPortalProfile {
  id: string;
  userId: string;
  email: string;
  profileEmail: string;
  companyName: string;
  contactName: string;
  phone: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  stateOrRegion: string;
  postalCode: string;
  country: string;
  taxId?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerDashboardStats {
  totalQuotes: number;
  inProgressQuotes: number;
  incompleteOrCancelledQuotes: number;
  completedQuotes: number;
  totalSpendings: number;
}

export interface CustomerQuoteCarrier {
  companyName?: string;
  contactName?: string;
  phone?: string;
  email?: string;
  dotNumber?: string | null;
  mcNumber?: string | null;
  addressLine1?: string;
  addressLine2?: string | null;
  city?: string;
  stateOrRegion?: string;
  postalCode?: string;
  country?: string;
}

export interface ShipmentRatingPublic {
  stars: number;
  comment?: string;
  ratedAt: string;
}

export interface CustomerQuoteShipment {
  id: string;
  referenceCode: string;
  status: string;
  startedAt: string | null;
  deliveredAt: string | null;
  completedAt: string | null;
  carrierToShipperRating: ShipmentRatingPublic | null;
  carrierToShipperSkippedAt: string | null;
  shipperToCarrierRating: ShipmentRatingPublic | null;
  shipperToCarrierSkippedAt: string | null;
  /** True when carrier may still rate/skip (delivered, quote accepted). */
  canCarrierRateShipper: boolean;
  /** ISO instant when blind ratings become visible even if one side skipped. */
  ratingRevealAt: string | null;
  /** True once both sides responded or reveal timeout elapsed. */
  ratingRevealed: boolean;
}

export interface ApprovedDealRequestSummary {
  shipmentType: string;
  agreedPrice: number;
  currency: string;
  routeSummary: string;
  truckNumberPlate: string;
  driverName: string;
  loadAt: string;
}

export interface QuoteLatLng {
  lat: number;
  lng: number;
}

export interface RoutePreview {
  geometry: QuoteLatLng[];
  distanceMeters: number;
  durationSeconds: number;
  etaIso: string | null;
  provider: "mapbox";
}

export interface NearbyCarrierCandidate {
  carrierProfileId: string;
  userId: string;
  companyName: string;
  contactName: string;
  vehicleHint: string | null;
  ratingAverage: number | null;
  ratingCount: number | null;
  address: {
    addressLine1: string;
    addressLine2: string | null;
    city: string;
    stateOrRegion: string;
    postalCode: string;
    country: string;
  };
  distanceMeters: number;
  location: QuoteLatLng;
}

export interface CustomerQuote {
  id: string;
  customerProfileId: string;
  carrierProfileId: string | null;
  pickup: QuoteLatLng | null;
  delivery: QuoteLatLng | null;
  /** ISO — shipper-requested pickup window */
  pickupAt: string | null;
  /** ISO — shipper-requested delivery window */
  deliveryAt: string | null;
  /** Lane label for lists, e.g. "Brampton, ON" */
  pickupArea: string;
  /** Lane label for lists, e.g. "Toronto, ON" */
  deliveryArea: string;
  originSummary: string;
  destinationSummary: string;
  cargoDescription: string;
  /** Kilograms — required on new quotes for pricing ML */
  weightKg: number | null;
  shipmentType: string | null;
  vehicleType: string | null;
  urgencyLevel: string | null;
  amount: number;
  currency: string;
  status: string;
  /** Carrier portal: when the quote is accepted but awarded to another carrier, use for badges instead of `accepted`. */
  displayStatus?: string | null;
  receivedAt: string;
  customerSelfEditUsed: boolean;
  customerEditWindowEndsAt: string;
  canSelfEdit: boolean;
  pendingDeleteRequest: boolean;
  pendingEditRequest: boolean;
  createdAt: string;
  updatedAt: string;
  customer?: { companyName?: string; contactName?: string } | null;
  carrier?: CustomerQuoteCarrier | null;
  shipment?: CustomerQuoteShipment | null;
  approvedDealRequest?: ApprovedDealRequestSummary | null;
  /** Carrier portal: this carrier's latest deal-request state for this quote (e.g. pending). */
  myDealRequestStatus?: string | null;
}

export interface AdminQuoteListItem {
  id: string;
  customerProfileId: string;
  customer: { companyName?: string; contactName?: string; email?: string } | null;
  pickupArea: string;
  deliveryArea: string;
  originSummary: string;
  destinationSummary: string;
  status: string;
  amount: number;
  currency: string;
  receivedAt: string;
  createdAt: string;
}

export interface AdminQuoteShipmentSummary {
  id: string;
  referenceCode: string;
  status: string;
  deliveredAt: string | null;
  completedAt: string | null;
  carrierToShipperRating: ShipmentRatingPublic | null;
  carrierToShipperSkippedAt: string | null;
  shipperToCarrierRating: ShipmentRatingPublic | null;
  shipperToCarrierSkippedAt: string | null;
}

export interface AdminQuoteDetail {
  id: string;
  customerProfileId: string;
  carrierProfileId: string | null;
  customer: unknown;
  carrier: unknown;
  pickup: QuoteLatLng | null;
  delivery: QuoteLatLng | null;
  pickupAt: string | null;
  deliveryAt: string | null;
  pickupArea: string;
  deliveryArea: string;
  originSummary: string;
  destinationSummary: string;
  cargoDescription: string;
  amount: number;
  currency: string;
  status: string;
  receivedAt: string;
  createdAt: string;
  updatedAt: string;
  customerSelfEditUsed: boolean;
  customerEditWindowEndsAt: string | null;
  shipment: AdminQuoteShipmentSummary | null;
  pendingDeleteRequest: { id: string; reason: string; createdAt: string } | null;
  pendingEditRequest: {
    id: string;
    reason: string;
    requestedChanges: Record<string, unknown> | null;
    createdAt: string;
  } | null;
}

export interface QuoteRequestRow {
  id: string;
  quoteId: string;
  quote: { id: string; originSummary?: string; destinationSummary?: string; status?: string } | null;
  customerProfileId: string;
  customer: { companyName?: string; contactName?: string; email?: string } | null;
  reason: string;
  createdAt: string;
  requestedChanges?: Record<string, unknown> | null;
}

export interface PendingQuoteRequests {
  deleteRequests: QuoteRequestRow[];
  editRequests: (QuoteRequestRow & { requestedChanges: Record<string, unknown> | null })[];
}

export interface PortalNotification {
  id: string;
  category: string;
  title: string;
  body: string | null;
  quoteId: string;
  quoteRequestId: string;
  requestKind: string;
  outcome: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationListResponse {
  items: PortalNotification[];
  total: number;
}

export interface ChatMessage {
  id: string;
  quoteId: string;
  senderUserId: string;
  senderRole: string;
  recipientUserId: string;
  recipientRole: string;
  body: string;
  createdAt: string;
}

export interface CustomerQuoteChatThread {
  carrierProfileId: string;
  carrierUserId: string;
  companyName: string;
  contactName: string;
  lastMessageAt: string;
  lastMessagePreview: string;
}

export interface DealRequest {
  id: string;
  quoteId: string;
  carrierProfileId: string;
  /** Carrier company name (for shipper list UI). */
  carrierCompanyName?: string;
  shipmentType: string;
  agreedPrice: number;
  currency: string;
  /** Carrier’s own route / offer line (may differ per bid). */
  routeSummary: string;
  /** Shipper quote route from the quote record (origin → destination or areas)—use under “Quote”, not routeSummary. */
  quoteRouteSummary?: string;
  truckNumberPlate: string;
  driverName: string;
  loadAt: string;
  createdAt: string;
}

/** Ranked pending bids on one quote (shipper decision support). */
export interface BidComparisonRow {
  requestId: string;
  carrierProfileId: string;
  carrierCompanyName: string;
  agreedPrice: number;
  currency: string;
  decisionScore: number;
  recommendation: "approve" | "review" | "reject";
  source: "model" | "lane_history" | "openai_summary";
  /** Average shipper stars (1–5) from completed rated shipments; null if none. */
  carrierRatingAverage: number | null;
  carrierRatingCount: number | null;
}

export interface BidsComparisonResult {
  quoteId: string;
  quoteAmount: number;
  currency: string;
  rankedBids: BidComparisonRow[];
  topPickRequestId: string | null;
  summaryBullets: string[];
}

export interface AiPriceRecommendation {
  recommendedAmount: number;
  minAmount: number;
  maxAmount: number;
  confidence: "low" | "medium" | "high";
  rationale: string[];
  /** model = ML service; lane_history = Mongo approved deals on lane; openai_summary = LLM bullets only */
  source: "model" | "lane_history" | "openai_summary";
  modelVersion?: string;
  datasetVersion?: string;
  metricsTest?: { mae: number; rmse: number; r2: number } | null;
  /** Km value used for the model and narrative (from map route when `roadDistanceMeters` was sent). */
  distanceKm?: number;
  distanceSource?: "road_routing" | "haversine";
}

export interface AiQuoteMatchingAssist {
  recommendedAmount: number;
  minAmount: number;
  maxAmount: number;
  confidence: "low" | "medium" | "high";
  rationale: string[];
  topCarrierCount: number;
  candidateCarrierCount: number;
  topCarriers: NearbyCarrierCandidate[];
  message: string;
}

export interface AiAssistantEvent {
  step: string;
  message: string;
  createdAt: string;
}

export interface AiQuoteAssistantSessionResult {
  sessionId: string;
  recommendation: {
    recommendedAmount: number;
    minAmount: number;
    maxAmount: number;
    confidence: "low" | "medium" | "high";
    rationale: string[];
  };
  matchedCarriers: NearbyCarrierCandidate[];
  events: AiAssistantEvent[];
}

export interface AiBidEvaluation {
  decisionScore: number;
  recommendation: "approve" | "review" | "reject";
  rationale: string[];
  source: "model" | "lane_history" | "openai_summary";
  modelVersion?: string;
  datasetVersion?: string;
  /** Past shipper→carrier ratings from completed shipments (Mongo aggregate). */
  carrierRating?: { average: number; count: number } | null;
}

export interface AssistantThread {
  id: string;
  title: string;
  lastMessageAt: string;
  createdAt: string;
}

export interface AssistantMessage {
  id: string;
  role: "user" | "assistant" | "system";
  body: string;
  citations: Array<{ sourceId: string; title: string; score: number }>;
  suggestions?: string[];
  actions?: Array<{
    type: "open_route_picker" | "open_quote_form" | "open_quote_orchestration" | "voice_control";
    label: string;
    payload?: {
      source: "advisor";
      threadId: string;
      rawMessage?: string;
      /** Voice mode: create quote fully server-side (no orchestration UI). */
      autoCreate?: boolean;
      /** Voice: stay silent and keep listening. */
      silent?: boolean;
      readyPrompt?: string;
      extendedSilenceMs?: number;
      prefill?: {
        pickup: { lat: number; lng: number };
        delivery: { lat: number; lng: number };
        pickupArea: string;
        deliveryArea: string;
        pickupAt: string;
        cargoDescription: string;
        weightKg: number;
        urgencyLevel: "low" | "normal" | "high" | "critical";
        shipmentType: string;
        vehicleType: string;
      };
      autoRunAiAgent?: boolean;
      advisorFullAutomate?: boolean;
    };
  }>;
  createdAt: string;
}

export type QuoteOrchestrationRunStatus =
  | "planning"
  | "running"
  | "awaiting_planner_input"
  | "awaiting_lane_input"
  | "awaiting_human"
  | "completed"
  | "cancelled"
  | "failed";

export interface QuoteOrchestrationStep {
  taskId: string;
  agentName: string;
  status: "queued" | "running" | "done" | "failed" | "skipped";
  inputSummary?: string | null;
  outputSummary?: string | null;
  error?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
}

export interface QuoteOrchestrationRun {
  id: string;
  threadId: string;
  status: QuoteOrchestrationRunStatus;
  rawUserMessage: string;
  plan?: { tasks: string[]; reasoning?: string | null } | null;
  draft: {
    originText?: string | null;
    destinationText?: string | null;
    pickup?: { lat: number; lng: number } | null;
    delivery?: { lat: number; lng: number } | null;
    pickupArea?: string | null;
    deliveryArea?: string | null;
    pickupAt?: string | null;
    deliveryAt?: string | null;
    cargoDescription?: string | null;
    weightKg?: number | null;
    shipmentType?: string | null;
    vehicleType?: string | null;
    urgencyLevel?: "low" | "normal" | "high" | "critical" | null;
    budgetMax?: number | null;
    currency?: string | null;
    recommendedAmount?: number | null;
    minAmount?: number | null;
    maxAmount?: number | null;
    confidence?: string | null;
    matchedCarrierProfileIds?: string[];
    riskLevel?: string | null;
    riskSummary?: string | null;
    negotiationSummary?: string | null;
    roadDistanceMeters?: number | null;
    pickupDateOnly?: string | null;
    laneCaptureMode?: "full" | "lane_datetime" | "lane_time" | "lane_with_date" | null;
    plannerSummary?: string | null;
  };
  steps: QuoteOrchestrationStep[];
  taskIndex: number;
  dispatchedQuoteId?: string | null;
  terminalChatMessage?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceSummary {
  id: string;
  invoiceNumber: string;
  quoteId: string;
  shipmentId: string;
  dealRequestId: string | null;
  paymentStatus: "pending" | "paid";
  issuedForEvent: "deal_approved" | "shipment_completed";
  amount: number;
  currency: string;
  issuedAt: string;
  paidAt: string | null;
  supersedesInvoiceId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminKnowledgeSource {
  sourceKey: string;
  sourceType: string;
  documentKind: "privacy" | "terms" | "faq" | null;
  audience: "shared" | "customer" | "carrier";
  chunks: number;
  title: string;
  updatedAt: string;
}

/** GET /api/v1/carrier/quotes/:id/pricing-insight */
export interface CarrierPricingInsight {
  status: "model" | "lane_history" | "unavailable";
  reason?: string;
  predicted_price?: number;
  min_price?: number;
  max_price?: number;
  model_version?: string;
  dataset_version?: string;
  metrics_test?: { mae: number; rmse: number; r2: number } | null;
  distance_km?: number;
  /** Planned driving distance from Mapbox when available; otherwise great-circle. */
  distance_source?: "road_routing" | "haversine";
}

export interface ShipmentTrackingPing {
  lat: number;
  lng: number;
  recordedAt: string;
  source: "gps" | "manual";
  accuracy: number | null;
}

export interface ShipmentTrackingSnapshot {
  shipmentId: string;
  quoteId: string | null;
  referenceCode: string;
  status: string;
  startedAt: string | null;
  deliveredAt: string | null;
  completedAt: string | null;
  pathMetersTotal: number;
  /** Great-circle distance between quote pickup and delivery pins (when both exist). */
  plannedCorridorMeters: number | null;
  /** Routing provider road route between current position (or pickup) and delivery. */
  plannedRoadRoute: {
    geometry: QuoteLatLng[];
    distanceMeters: number;
    durationSeconds: number;
  } | null;
  /** Estimated arrival from latest position to delivery. */
  etaToDeliveryIso: string | null;
  /** Remaining road distance to delivery from latest position. */
  remainingDistanceMeters: number | null;
  /** Distance between latest truck position and nearest route point. */
  offRouteDistanceMeters: number | null;
  vehicle: {
    truckNumberPlate: string | null;
    driverName: string | null;
  } | null;
  pings: ShipmentTrackingPing[];
  lastKnown: ShipmentTrackingPing | null;
  /** Shipper-chosen route from quote (straight line on map, not road routing). */
  plannedRoute: { pickup: QuoteLatLng; delivery: QuoteLatLng } | null;
  /** Pickup address/area label from the quote (when present). */
  pickupArea?: string | null;
  /** Delivery address/area label from the quote (when present). */
  deliveryArea?: string | null;
}

export interface FuelStation {
  osmType: "node" | "way" | "relation";
  osmId: number;
  lat: number;
  lng: number;
  name: string | null;
  brand: string | null;
  address: string | null;
}

export interface FuelStationsResponse {
  items: FuelStation[];
  cached: boolean;
}

export interface CarrierShipment {
  id: string;
  quoteId: string | null;
  referenceCode: string;
  status: string;
  revenue: number;
  currency: string;
  startedAt: string | null;
  deliveredAt: string | null;
  completedAt: string | null;
  createdAt: string;
  canRateShipper: boolean;
  carrierToShipperRating: ShipmentRatingPublic | null;
  carrierToShipperSkippedAt: string | null;
  shipperToCarrierRating: ShipmentRatingPublic | null;
  shipperToCarrierSkippedAt: string | null;
  ratingRevealAt: string | null;
  ratingRevealed: boolean;
}
