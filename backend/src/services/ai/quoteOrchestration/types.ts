import type { OrchestrationTaskId } from "../../../models/QuoteOrchestrationRun.js";

export type OrchestrationStepRecord = {
  taskId: OrchestrationTaskId | "planner" | "assemble_review" | "human_review" | "finalize_chat";
  agentName: string;
  status: "queued" | "running" | "done" | "failed" | "skipped";
  inputSummary?: string | null;
  outputSummary?: string | null;
  error?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
};

export type QuoteDraftState = {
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
  riskLevel?: "low" | "medium" | "high" | null;
  riskSummary?: string | null;
  negotiationSummary?: string | null;
  roadDistanceMeters?: number | null;
  /** YYYY-MM-DD when shipper gave a date without time. */
  pickupDateOnly?: string | null;
  /** What the Geo step should ask the shipper to confirm. */
  laneCaptureMode?: "full" | "lane_datetime" | "lane_time" | "lane_with_date" | null;
  /** Short bullets shown on the planner card. */
  plannerSummary?: string | null;
};

export type QuoteOrchestrationGraphState = {
  runId: string;
  threadId: string;
  customerProfileId: string;
  ownerUserId: string;
  rawUserMessage: string;
  plan: { tasks: OrchestrationTaskId[]; reasoning: string } | null;
  draft: QuoteDraftState;
  steps: OrchestrationStepRecord[];
  taskIndex: number;
  status:
    | "planning"
    | "running"
    | "awaiting_planner_input"
    | "awaiting_lane_input"
    | "awaiting_human"
    | "completed"
    | "cancelled"
    | "failed";
  humanResume?: { action: "approve" | "cancel"; overrides?: Record<string, unknown> } | null;
  dispatchedQuoteId?: string | null;
  terminalChatMessage?: string | null;
  errorMessage?: string | null;
};

export const WORKER_TASK_IDS: OrchestrationTaskId[] = [
  "extract_shipment",
  "price_lane",
  "evaluate_risk",
  "find_carriers",
  "negotiate",
];

export const AGENT_LABELS: Record<string, string> = {
  planner: "Planner agent",
  extract_shipment: "Shipment extraction agent",
  price_lane: "Pricing agent",
  evaluate_risk: "Risk agent",
  find_carriers: "Carrier matching agent",
  negotiate: "Budget negotiation agent",
  assemble_review: "Review assembly",
  human_review: "Human review",
  submit_quote: "Dispatch agent",
  finalize_chat: "Advisor notify agent",
};
