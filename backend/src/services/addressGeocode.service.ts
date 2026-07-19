import { env } from "../config/env.js";

const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";

function buildAddressQuery(parts: Array<string | undefined | null>): string {
  return parts
    .map((p) => (typeof p === "string" ? p.trim() : ""))
    .filter((p) => p.length > 0)
    .join(", ");
}

/** Forward geocode a free-text place (e.g. "Toronto, Canada"). */
export async function geocodePlaceQuery(query: string): Promise<{ lat: number; lng: number; label: string } | null> {
  const q = query.trim();
  if (!q) return null;
  const params = new URLSearchParams({
    q,
    format: "jsonv2",
    limit: "1",
    addressdetails: "1",
  });
  const ac = new AbortController();
  const to = setTimeout(() => ac.abort(), 10_000);
  try {
    const res = await fetch(`${NOMINATIM_SEARCH_URL}?${params.toString()}`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": env.NOMINATIM_USER_AGENT,
      },
      signal: ac.signal,
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{
      lat?: string;
      lon?: string;
      display_name?: string;
    }>;
    const first = rows[0];
    if (!first) return null;
    const lat = Number(first.lat);
    const lng = Number(first.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const label = (first.display_name ?? q).trim().slice(0, 240);
    return { lat, lng, label };
  } catch {
    return null;
  } finally {
    clearTimeout(to);
  }
}

export async function geocodeBusinessAddress(input: {
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  stateOrRegion?: string;
  postalCode?: string;
  country?: string;
}): Promise<{ lat: number; lng: number } | null> {
  const q = buildAddressQuery([
    input.addressLine1,
    input.addressLine2,
    input.city,
    input.stateOrRegion,
    input.postalCode,
    input.country,
  ]);
  if (!q) {
    return null;
  }
  const params = new URLSearchParams({
    q,
    format: "jsonv2",
    limit: "1",
    addressdetails: "0",
  });
  const ac = new AbortController();
  const to = setTimeout(() => ac.abort(), 10_000);
  try {
    const res = await fetch(`${NOMINATIM_SEARCH_URL}?${params.toString()}`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": env.NOMINATIM_USER_AGENT,
      },
      signal: ac.signal,
    });
    if (!res.ok) {
      return null;
    }
    const rows = (await res.json()) as Array<{ lat?: string; lon?: string }>;
    const first = rows[0];
    if (!first) return null;
    const lat = Number(first.lat);
    const lng = Number(first.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return null;
    }
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return null;
    }
    return { lat, lng };
  } catch {
    return null;
  } finally {
    clearTimeout(to);
  }
}
