import type { QuoteDraftState } from "../types.js";
import {
  applyRouteDistanceAndDeliveryEta,
  collectMissingLaneFields,
  geocodeLaneCity,
} from "./routeLaneHelpers.js";
import { parseShipmentIntent } from "./parseShipmentIntent.js";

export async function runExtractShipmentAgent(
  rawUserMessage: string,
  draft: QuoteDraftState | undefined
): Promise<{ draft: QuoteDraftState; outputSummary: string }> {
  const parsed = parseShipmentIntent(rawUserMessage, draft);
  let next: QuoteDraftState = { ...parsed.draft };

  if (next.originText) {
    const geo = await geocodeLaneCity(next.originText, "origin");
    if (geo) {
      next.pickup = { lat: geo.lat, lng: geo.lng };
      next.pickupArea = geo.label;
    }
  }
  if (next.destinationText) {
    const geo = await geocodeLaneCity(next.destinationText, "destination");
    if (geo) {
      next.delivery = { lat: geo.lat, lng: geo.lng };
      next.deliveryArea = geo.label;
    }
  }

  next.laneCaptureMode = parsed.laneCaptureMode;

  if (next.pickup && next.delivery) {
    next = await applyRouteDistanceAndDeliveryEta(next);
  }

  const missing = collectMissingLaneFields(next);
  const parts: string[] = [];
  if (next.pickupArea && next.deliveryArea) {
    parts.push(`Route: ${next.pickupArea} → ${next.deliveryArea}`);
  }
  if (next.roadDistanceMeters != null) {
    parts.push(`Driving distance: ${Math.round(next.roadDistanceMeters / 1000)} km`);
  }
  if (next.pickupAt) {
    parts.push(`Pickup: ${new Date(next.pickupAt).toLocaleString()}`);
  }
  if (next.deliveryAt) {
    parts.push(`Estimated delivery: ${new Date(next.deliveryAt).toLocaleString()}`);
  }
  if (next.budgetMax) parts.push(`Budget cap: $${next.budgetMax}`);

  let outputSummary: string;
  if (missing.length > 0) {
    outputSummary = `Please confirm on the review form: ${missing.join("; ")}.`;
    if (parts.length > 0) outputSummary = `${parts.join(". ")}. ${outputSummary}`;
  } else {
    outputSummary = parts.length > 0 ? parts.join(". ") : "Extracted shipment details from your request.";
  }

  return { draft: next, outputSummary };
}
