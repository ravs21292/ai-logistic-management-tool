import { recommendQuotePrice } from "../../pricingAdvisor.service.js";
import { findNearbyCarriers } from "../../../customerPortal/carrierMatch.service.js";
import type { QuoteDraftState } from "../types.js";
import { runExtractShipmentAgent } from "./extractShipment.js";

export async function runPriceLaneAgent(draft: QuoteDraftState): Promise<{ draft: QuoteDraftState; outputSummary: string }> {
  if (!draft.pickup || !draft.delivery || !draft.pickupArea || !draft.deliveryArea) {
    throw new Error("Route is required before pricing.");
  }
  const pricing = await recommendQuotePrice({
    pickup: draft.pickup,
    delivery: draft.delivery,
    pickupArea: draft.pickupArea,
    deliveryArea: draft.deliveryArea,
    amount: draft.recommendedAmount ?? draft.budgetMax ?? 0,
    currency: draft.currency ?? "USD",
    weightKg: draft.weightKg ?? 1000,
    shipmentType: draft.shipmentType ?? "General",
    vehicleType: draft.vehicleType ?? "Dry Van",
    urgencyLevel: draft.urgencyLevel ?? "normal",
    roadDistanceMeters: draft.roadDistanceMeters ?? undefined,
  });
  return {
    draft: {
      ...draft,
      recommendedAmount: pricing.recommendedAmount,
      minAmount: pricing.minAmount,
      maxAmount: pricing.maxAmount,
      confidence: pricing.confidence,
    },
    outputSummary: `Recommended $${pricing.recommendedAmount} ${draft.currency ?? "USD"} (range $${pricing.minAmount}–$${pricing.maxAmount}, confidence ${pricing.confidence}).`,
  };
}

export async function runEvaluateRiskAgent(draft: QuoteDraftState): Promise<{ draft: QuoteDraftState; outputSummary: string }> {
  const flags: string[] = [];
  let level: "low" | "medium" | "high" = "low";
  if (draft.budgetMax != null && draft.recommendedAmount != null && draft.recommendedAmount > draft.budgetMax) {
    flags.push("Recommended price exceeds stated budget");
    level = "high";
  }
  if (draft.urgencyLevel === "high" || draft.urgencyLevel === "critical") {
    flags.push("Tight timeline");
    if (level === "low") level = "medium";
  }
  if (!draft.pickup || !draft.delivery) {
    flags.push("Route coordinates not fully resolved");
    level = "high";
  }
  const summary = flags.length > 0 ? flags.join("; ") : "No major risk flags for this lane.";
  return {
    draft: { ...draft, riskLevel: level, riskSummary: summary },
    outputSummary: `Risk level: ${level}. ${summary}`,
  };
}

export async function runFindCarriersAgent(draft: QuoteDraftState): Promise<{ draft: QuoteDraftState; outputSummary: string }> {
  if (!draft.pickup) throw new Error("Pickup location required for carrier search.");
  const carriers = await findNearbyCarriers(draft.pickup, { limit: 10 });
  const top = carriers.slice(0, 5);
  return {
    draft: {
      ...draft,
      matchedCarrierProfileIds: top.map((c) => c.carrierProfileId),
    },
    outputSummary: `Shortlisted ${top.length} carriers near pickup (${carriers.length} candidates found).`,
  };
}

export async function runNegotiateAgent(draft: QuoteDraftState): Promise<{ draft: QuoteDraftState; outputSummary: string }> {
  const budget = draft.budgetMax;
  const rec = draft.recommendedAmount;
  let summary: string;
  if (budget == null || rec == null) {
    summary = "No budget constraint provided; using recommended lane price.";
  } else if (rec <= budget) {
    summary = `Recommended $${rec} is within your $${budget} budget.`;
  } else {
    summary = `Recommended $${rec} is above your $${budget} cap — review amount before submitting.`;
  }
  return { draft: { ...draft, negotiationSummary: summary }, outputSummary: summary };
}

export async function runWorkerTask(
  taskId: string,
  rawUserMessage: string,
  draft: QuoteDraftState
): Promise<{ draft: QuoteDraftState; outputSummary: string }> {
  switch (taskId) {
    case "extract_shipment":
      return runExtractShipmentAgent(rawUserMessage, draft);
    case "price_lane":
      return runPriceLaneAgent(draft);
    case "evaluate_risk":
      return runEvaluateRiskAgent(draft);
    case "find_carriers":
      return runFindCarriersAgent(draft);
    case "negotiate":
      return runNegotiateAgent(draft);
    default:
      throw new Error(`Unknown task: ${taskId}`);
  }
}
