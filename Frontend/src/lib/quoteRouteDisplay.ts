import type { QuoteLatLng } from "@/api/types";

export type QuoteRouteDisplayInput = {
  pickupArea?: string | null;
  deliveryArea?: string | null;
  originSummary?: string | null;
  destinationSummary?: string | null;
  pickup?: QuoteLatLng | null;
  delivery?: QuoteLatLng | null;
};

/**
 * Primary line for quote tables (carrier/admin/shipper lists): lane label from
 * pickup/delivery areas, not optional site notes.
 */
export function quoteListingRouteTitle(q: QuoteRouteDisplayInput): string {
  const pa = (q.pickupArea ?? "").trim();
  const da = (q.deliveryArea ?? "").trim();
  if (pa && da) {
    return `${pa} → ${da}`;
  }
  if (q.pickup && q.delivery) {
    /** Backend reverse-geocode usually fills areas; this avoids raw coordinates if it has not yet. */
    return "Pickup location → Delivery location";
  }
  const o = (q.originSummary ?? "").trim();
  const d = (q.destinationSummary ?? "").trim();
  if (o && d) {
    return `${o} → ${d}`;
  }
  return "—";
}
