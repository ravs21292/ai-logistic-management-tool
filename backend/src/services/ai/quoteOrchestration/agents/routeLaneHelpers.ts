import { geocodePlaceQuery } from "../../../addressGeocode.service.js";
import { getMapboxRoutePreview } from "../../../mapboxDirections.service.js";
import type { QuoteDraftState } from "../types.js";

function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export { geocodePlaceQuery };

/** Prefer city-level results for NA lane extraction (Toronto, Dallas, etc.). */
export async function geocodeLaneCity(
  city: string,
  side: "origin" | "destination"
): Promise<{ lat: number; lng: number; label: string } | null> {
  const name = city.trim();
  if (!name) return null;

  const tries =
    side === "origin"
      ? [`${name}, Ontario, Canada`, `${name}, Canada`, name]
      : [
          `${name}, Texas, United States`,
          `${name}, Texas, USA`,
          `${name}, USA`,
          `${name}, United States`,
          name,
        ];

  for (const q of tries) {
    const hit = await geocodePlaceQuery(q);
    if (!hit) continue;
    const labelLc = hit.label.toLowerCase();
    const cityLc = name.toLowerCase();
    if (labelLc.includes(cityLc)) return hit;
  }
  return geocodePlaceQuery(tries[tries.length - 1]!);
}

export function collectMissingLaneFields(draft: QuoteDraftState): string[] {
  const missing: string[] = [];
  if (!draft.pickup || !draft.pickupArea?.trim()) missing.push("complete pickup address");
  if (!draft.delivery || !draft.deliveryArea?.trim()) missing.push("complete delivery address");
  if (!draft.pickupAt) missing.push("pickup date and time");
  if (!draft.deliveryAt) missing.push("delivery date and time");
  return missing;
}

export async function applyRouteDistanceAndDeliveryEta(draft: QuoteDraftState): Promise<QuoteDraftState> {
  if (!draft.pickup || !draft.delivery) return draft;

  const pickupAtIso = draft.pickupAt ?? null;

  try {
    const route = await getMapboxRoutePreview(draft.pickup, draft.delivery, { departAtIso: pickupAtIso });
    const next: QuoteDraftState = {
      ...draft,
      roadDistanceMeters: route.distanceMeters,
    };
    if (pickupAtIso && route.durationSeconds > 0) {
      const pickupMs = new Date(pickupAtIso).getTime();
      if (!Number.isNaN(pickupMs)) {
        next.deliveryAt = new Date(pickupMs + route.durationSeconds * 1000).toISOString();
      }
    } else if (route.etaIso) {
      next.deliveryAt = route.etaIso;
    }
    return next;
  } catch {
    const km = haversineKm(draft.pickup, draft.delivery);
    const meters = Math.round(km * 1000);
    const driveHours = Math.max(24, km / 55);
    const next: QuoteDraftState = { ...draft, roadDistanceMeters: meters };
    if (pickupAtIso) {
      const pickupMs = new Date(pickupAtIso).getTime();
      if (!Number.isNaN(pickupMs)) {
        next.deliveryAt = new Date(pickupMs + driveHours * 3600_000).toISOString();
      }
    }
    return next;
  }
}
