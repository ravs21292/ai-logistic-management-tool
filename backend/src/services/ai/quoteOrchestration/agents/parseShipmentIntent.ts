import { parseDate } from "chrono-node";
import type { QuoteDraftState } from "../types.js";

export type LaneCaptureMode = "full" | "lane_datetime" | "lane_time" | "lane_with_date";

export type ParsedShipmentIntent = {
  draft: QuoteDraftState;
  laneCaptureMode: LaneCaptureMode;
  plannerBullets: string[];
};

function hasTimeInMessage(message: string): boolean {
  return (
    /\b\d{1,2}:\d{2}\b/i.test(message) ||
    /\b\d{1,2}\s*(am|pm)\b/i.test(message) ||
    /\bat\s+\d{1,2}/i.test(message) ||
    /\b\d{1,2}\s*o['']?clock\b/i.test(message)
  );
}

function parseCities(message: string): { origin: string; destination: string } | null {
  const m = message.match(/\bfrom\s+([^,]+?)\s+to\s+([^,.]+(?:\s+[^,.]+)?)/i);
  if (m) {
    return {
      origin: m[1].trim(),
      destination: m[2].trim().replace(/\s+by\s+.*$/i, "").trim(),
    };
  }
  const m2 = message.match(
    /\b(?:move|ship|haul|transport|deliver)\b[^.]*?\b([A-Za-z][A-Za-z\s.'-]{1,40}?)\s+to\s+([A-Za-z][A-Za-z\s.'-]{1,40}?)(?:\s+by|\s+under|\s+on|\s+for|,|\.|$)/i
  );
  if (m2) {
    return { origin: m2[1].trim(), destination: m2[2].trim() };
  }
  const m3 = message.match(/([A-Za-z][A-Za-z\s.'-]{2,30}?)\s+to\s+([A-Za-z][A-Za-z\s.'-]{2,30}?)(?:\s+by|\s+under|$)/i);
  if (m3) {
    return { origin: m3[1].trim(), destination: m3[2].trim() };
  }
  return null;
}

function parseBudget(message: string): number | null {
  const m = message.match(/(?:under|below|max|budget)\s*\$?\s*([\d,]+(?:\.\d+)?)/i);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parsePickupDateOnly(message: string): string | null {
  const d = parseDate(message, new Date(), { forwardDate: true });
  if (!d || Number.isNaN(d.getTime())) return null;
  if (d.getTime() < Date.now() + 60_000) return null;
  if (hasTimeInMessage(message)) return null;
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${mo}-${day}`;
}

function parseFullPickupAt(message: string): Date | null {
  if (!hasTimeInMessage(message)) return null;
  const d = parseDate(message, new Date(), { forwardDate: true });
  if (!d || Number.isNaN(d.getTime())) return null;
  if (d.getTime() < Date.now() + 60_000) return null;
  return d;
}

function inferEquipment(message: string): { shipmentType: string; vehicleType: string; cargo: string } {
  const lc = message.toLowerCase();
  if (/(refrigerat|reefer|cold|frozen|temp)/i.test(lc)) {
    return {
      shipmentType: "Reefer",
      vehicleType: "Refrigerated trailer",
      cargo: "Temperature-controlled freight",
    };
  }
  if (/\bftl\b/i.test(lc)) {
    return { shipmentType: "FTL", vehicleType: "Dry Van", cargo: "General freight" };
  }
  return { shipmentType: "General", vehicleType: "Dry Van", cargo: "General freight" };
}

export function resolveLaneCaptureMode(draft: QuoteDraftState): LaneCaptureMode {
  const hasLane =
    Boolean(draft.pickup && draft.delivery) &&
    Boolean(draft.pickupArea?.trim() && draft.deliveryArea?.trim());
  const hasDateOnly = Boolean(draft.pickupDateOnly);
  const hasPickupAt = Boolean(draft.pickupAt);

  if (hasLane && hasDateOnly && !hasPickupAt) return "lane_time";
  if (hasLane && !hasDateOnly && !hasPickupAt) return "lane_datetime";
  if (hasDateOnly && !hasLane) return "lane_with_date";
  return "full";
}

export function buildPlannerBullets(draft: QuoteDraftState, rawMessage: string): string[] {
  const bullets: string[] = [];
  if (draft.originText && draft.destinationText) {
    bullets.push(`Lane: ${draft.originText} → ${draft.destinationText}`);
  }
  if (draft.pickupDateOnly) {
    bullets.push(`Target date: ${draft.pickupDateOnly}`);
  }
  if (draft.pickupAt) {
    bullets.push(`Pickup: ${new Date(draft.pickupAt).toLocaleString()}`);
  }
  if (draft.budgetMax) bullets.push(`Budget cap: $${draft.budgetMax}`);
  if (draft.shipmentType) bullets.push(`Equipment: ${draft.shipmentType}`);
  if (bullets.length === 0) {
    bullets.push(`Request: ${rawMessage.slice(0, 120)}${rawMessage.length > 120 ? "…" : ""}`);
  }
  return bullets;
}

/** Parse shipper NL text into draft hints for planner + downstream agents. */
export function parseShipmentIntent(
  rawUserMessage: string,
  base: QuoteDraftState | undefined
): ParsedShipmentIntent {
  const message = rawUserMessage.trim();
  const cities = parseCities(message);
  const budget = parseBudget(message);
  const pickupDateOnly = parsePickupDateOnly(message);
  const fullPickupAt = parseFullPickupAt(message);
  const equipment = inferEquipment(message);

  let draft: QuoteDraftState = {
    ...(base ?? {}),
    originText: cities?.origin ?? base?.originText ?? null,
    destinationText: cities?.destination ?? base?.destinationText ?? null,
    budgetMax: budget ?? base?.budgetMax ?? null,
    currency: base?.currency ?? "USD",
    shipmentType: equipment.shipmentType,
    vehicleType: equipment.vehicleType,
    cargoDescription: equipment.cargo,
    weightKg: base?.weightKg ?? 1000,
    pickupDateOnly: pickupDateOnly ?? base?.pickupDateOnly ?? null,
    pickupAt: fullPickupAt ? fullPickupAt.toISOString() : base?.pickupAt ?? null,
    urgencyLevel:
      fullPickupAt && fullPickupAt.getTime() - Date.now() < 72 * 3600_000
        ? "high"
        : base?.urgencyLevel ?? "normal",
  };

  if (/(urgent|rush|asap|immediately)/i.test(message)) {
    draft.urgencyLevel = "high";
  }

  const laneCaptureMode = resolveLaneCaptureMode(draft);
  draft.laneCaptureMode = laneCaptureMode;

  return {
    draft,
    laneCaptureMode,
    plannerBullets: buildPlannerBullets(draft, message),
  };
}
