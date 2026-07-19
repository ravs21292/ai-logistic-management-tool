import { runExtractShipmentAgent } from "./extractShipment.js";
import { resolveLaneCaptureMode } from "./parseShipmentIntent.js";
import { applyRouteDistanceAndDeliveryEta, geocodePlaceQuery } from "./routeLaneHelpers.js";
import type { QuoteDraftState } from "../types.js";

function geoPromptForMode(mode: QuoteDraftState["laneCaptureMode"], hinted: QuoteDraftState): string {
  switch (mode) {
    case "lane_time":
      return `Lane ${hinted.pickupArea ?? hinted.originText} → ${hinted.deliveryArea ?? hinted.destinationText} on ${hinted.pickupDateOnly ?? "your date"} is noted. Confirm addresses on the map and enter pickup time.`;
    case "lane_datetime":
      return `Lane ${hinted.pickupArea ?? hinted.originText} → ${hinted.deliveryArea ?? hinted.destinationText} is on the map. Confirm pins and enter pickup date & time.`;
    case "lane_with_date":
      return `Shipment date ${hinted.pickupDateOnly ?? ""} is noted. Set pickup & delivery on the map and enter pickup time.`;
    default:
      return "Set pickup and delivery on the map (or type addresses), then enter pickup date & time.";
  }
}

/** Parse message for hints; always pause for shipper to confirm full lane details. */
export async function runGeoAgentPrepare(
  rawUserMessage: string,
  draft: QuoteDraftState | undefined
): Promise<{
  draft: QuoteDraftState;
  outputSummary: string;
}> {
  const { draft: hinted } = await runExtractShipmentAgent(rawUserMessage, draft);
  const mode = resolveLaneCaptureMode(hinted);
  hinted.laneCaptureMode = mode;

  return { draft: hinted, outputSummary: geoPromptForMode(mode, hinted) };
}

export async function finalizeGeoAgentFromLaneInput(input: {
  pickupArea: string;
  deliveryArea: string;
  pickupAt: string;
  pickup?: { lat: number; lng: number } | null;
  delivery?: { lat: number; lng: number } | null;
  priorDraft?: QuoteDraftState;
}): Promise<{ draft: QuoteDraftState; outputSummary: string }> {
  const pickupArea = input.pickupArea.trim();
  const deliveryArea = input.deliveryArea.trim();
  let pickupAt = new Date(input.pickupAt);
  if (!pickupArea || !deliveryArea) throw new Error("Pickup and delivery addresses are required.");
  if (Number.isNaN(pickupAt.getTime())) {
    const dateOnly = input.priorDraft?.pickupDateOnly;
    const timeOnly = /^\d{1,2}:\d{2}$/.test(input.pickupAt.trim());
    if (dateOnly && timeOnly) {
      pickupAt = new Date(`${dateOnly}T${input.pickupAt.trim()}:00`);
    }
  }
  if (Number.isNaN(pickupAt.getTime())) throw new Error("Valid pickup date and time are required.");

  let pickup = input.pickup ?? null;
  let delivery = input.delivery ?? null;

  if (!pickup) {
    const geo = await geocodePlaceQuery(pickupArea);
    if (!geo) throw new Error("Could not locate pickup address. Try a more complete address.");
    pickup = { lat: geo.lat, lng: geo.lng };
  }
  if (!delivery) {
    const geo = await geocodePlaceQuery(deliveryArea);
    if (!geo) throw new Error("Could not locate delivery address. Try a more complete address.");
    delivery = { lat: geo.lat, lng: geo.lng };
  }

  let draft: QuoteDraftState = {
    ...(input.priorDraft ?? {}),
    pickup,
    delivery,
    pickupArea,
    deliveryArea,
    pickupAt: pickupAt.toISOString(),
    currency: input.priorDraft?.currency ?? "USD",
  };

  draft = await applyRouteDistanceAndDeliveryEta(draft);

  const parts = [
    `Route: ${pickupArea} → ${deliveryArea}`,
    draft.roadDistanceMeters != null
      ? `Driving distance: ${Math.round(draft.roadDistanceMeters / 1000)} km`
      : null,
    draft.deliveryAt ? `Estimated delivery: ${new Date(draft.deliveryAt).toLocaleString()}` : null,
  ].filter(Boolean);

  return {
    draft,
    outputSummary: parts.join(". ") || "Lane confirmed.",
  };
}

export const GEO_AGENT_LABEL = "Geo agent";
