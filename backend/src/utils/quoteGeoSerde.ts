/** Serialize stored quote pickup/delivery subdocs for JSON APIs. */
export function quoteLatLngOut(geo: unknown): { lat: number; lng: number } | null {
  if (!geo || typeof geo !== "object") {
    return null;
  }
  const o = geo as { lat?: unknown; lng?: unknown };
  if (typeof o.lat !== "number" || typeof o.lng !== "number") {
    return null;
  }
  if (!Number.isFinite(o.lat) || !Number.isFinite(o.lng)) {
    return null;
  }
  return { lat: o.lat, lng: o.lng };
}
