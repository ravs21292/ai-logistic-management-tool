import { ApiError } from "../utils/ApiError.js";
import { haversineMeters } from "../utils/geo.js";

export type FuelStation = {
  osmType: "node" | "way" | "relation";
  osmId: number;
  lat: number;
  lng: number;
  name: string | null;
  brand: string | null;
  address: string | null;
};

type CacheEntry = { expiresAt: number; items: FuelStation[] };
const cache = new Map<string, CacheEntry>();

function nowMs() {
  return Date.now();
}

function cacheGet(key: string): FuelStation[] | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= nowMs()) {
    cache.delete(key);
    return null;
  }
  return hit.items;
}

function cacheSet(key: string, items: FuelStation[], ttlMs: number) {
  cache.set(key, { items, expiresAt: nowMs() + ttlMs });
}

function pickSamplePoints(route: Array<{ lat: number; lng: number }>, spacingMeters: number): Array<{ lat: number; lng: number }> {
  if (route.length === 0) return [];
  if (route.length === 1) return [route[0]];
  const pts: Array<{ lat: number; lng: number }> = [route[0]];
  let acc = 0;
  let last = route[0];
  for (let i = 1; i < route.length; i++) {
    const cur = route[i];
    const d = haversineMeters(last.lat, last.lng, cur.lat, cur.lng);
    acc += d;
    if (acc >= spacingMeters) {
      pts.push(cur);
      acc = 0;
    }
    last = cur;
  }
  const end = route[route.length - 1];
  const prev = pts[pts.length - 1];
  if (prev && haversineMeters(prev.lat, prev.lng, end.lat, end.lng) > Math.min(2500, spacingMeters / 2)) {
    pts.push(end);
  }
  return pts;
}

function formatAddress(tags: Record<string, string | undefined>): string | null {
  const house = tags["addr:housenumber"];
  const street = tags["addr:street"];
  const city = tags["addr:city"];
  const state = tags["addr:state"];
  const postcode = tags["addr:postcode"];
  const country = tags["addr:country"];
  const line1 = [house, street].filter(Boolean).join(" ").trim();
  const line2 = [city, state, postcode].filter(Boolean).join(", ").trim();
  const out = [line1, line2, country].filter((s) => s && s.length > 0).join(", ");
  return out.length > 0 ? out : null;
}

async function overpassQuery(query: string, timeoutMs: number): Promise<any> {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const endpoints = [
      "https://overpass-api.de/api/interpreter",
      "https://overpass.kumi.systems/api/interpreter",
      "https://overpass.nchc.org.tw/api/interpreter",
    ];
    let lastErr: unknown = null;
    for (const url of endpoints) {
      try {
        const resp = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
            Accept: "application/json",
            // Some Overpass instances throttle/deny requests without a UA.
            "User-Agent": "freight-shipping-manage/1.0 (POC; contact: local-dev)",
          },
          body: new URLSearchParams({ data: query }).toString(),
          signal: ctrl.signal,
        });
        if (!resp.ok) {
          lastErr = new Error(`Overpass error (${resp.status}) @ ${url}`);
          continue;
        }
        return await resp.json();
      } catch (e) {
        lastErr = e;
        continue;
      }
    }
    throw lastErr ?? new Error("Overpass request failed");
  } finally {
    clearTimeout(id);
  }
}

export async function findFuelStationsNearRoute(params: {
  route: Array<{ lat: number; lng: number }>;
  radiusMeters?: number;
  sampleSpacingMeters?: number;
  /** Keep results stable and cheap for a POC. */
  maxStations?: number;
  cacheKey: string;
}): Promise<{ items: FuelStation[]; cached: boolean }> {
  const radius = Math.max(300, Math.min(5000, Math.floor(params.radiusMeters ?? 2500)));
  const spacing = Math.max(3000, Math.min(40000, Math.floor(params.sampleSpacingMeters ?? 15000)));
  const maxStations = Math.max(10, Math.min(250, Math.floor(params.maxStations ?? 120)));

  const cached = cacheGet(params.cacheKey);
  if (cached) {
    return { items: cached, cached: true };
  }

  if (!params.route || params.route.length < 2) {
    return { items: [], cached: false };
  }

  const samplePts = pickSamplePoints(params.route, spacing).slice(0, 30);
  if (samplePts.length === 0) return { items: [], cached: false };

  // Batch all sample points into one Overpass query to reduce calls.
  const blocks = samplePts
    .map((p) => {
      const lat = p.lat.toFixed(6);
      const lng = p.lng.toFixed(6);
      return `
        node(around:${radius},${lat},${lng})["amenity"="fuel"];
        way(around:${radius},${lat},${lng})["amenity"="fuel"];
        relation(around:${radius},${lat},${lng})["amenity"="fuel"];
      `;
    })
    .join("\n");

  const q = `[out:json][timeout:25];
  (
    ${blocks}
  );
  out center tags;`;

  let json: any;
  try {
    json = await overpassQuery(q, 30_000);
  } catch (e) {
    // Overpass is best-effort; don't break tracking UX.
    throw ApiError.serviceUnavailable("Fuel stations are temporarily unavailable. Please try again shortly.", {
      reason: e instanceof Error ? e.message : String(e),
    });
  }

  const elems: any[] = Array.isArray(json?.elements) ? json.elements : [];
  const uniq = new Map<string, FuelStation>();
  for (const el of elems) {
    const osmType = String(el?.type) as FuelStation["osmType"];
    const osmId = Number(el?.id);
    if (!osmType || !Number.isFinite(osmId)) continue;
    const lat = typeof el?.lat === "number" ? el.lat : typeof el?.center?.lat === "number" ? el.center.lat : null;
    const lng = typeof el?.lon === "number" ? el.lon : typeof el?.center?.lon === "number" ? el.center.lon : null;
    if (lat == null || lng == null) continue;
    const tags = (el?.tags ?? {}) as Record<string, string | undefined>;
    const name = typeof tags.name === "string" ? tags.name.trim() || null : null;
    const brand = typeof tags.brand === "string" ? tags.brand.trim() || null : null;
    const address = formatAddress(tags);
    const key = `${osmType}:${osmId}`;
    uniq.set(key, { osmType, osmId, lat, lng, name, brand, address });
  }

  // Cap + store
  const items = Array.from(uniq.values()).slice(0, maxStations);
  cacheSet(params.cacheKey, items, 30 * 60 * 1000);
  return { items, cached: false };
}

