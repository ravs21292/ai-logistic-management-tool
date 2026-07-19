import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";

type LatLng = { lat: number; lng: number };

type RoutePreview = {
  geometry: Array<{ lat: number; lng: number }>;
  distanceMeters: number;
  durationSeconds: number;
  etaIso: string | null;
  provider: "mapbox";
};

const routeCache = new Map<string, { value: RoutePreview; expiresAt: number }>();
const ROUTE_CACHE_TTL_MS = 5 * 60_000;

function normalizeKey(pickup: LatLng, delivery: LatLng, departAtIso?: string | null): string {
  const departPart = departAtIso ? new Date(departAtIso).toISOString() : "";
  return [
    pickup.lat.toFixed(5),
    pickup.lng.toFixed(5),
    delivery.lat.toFixed(5),
    delivery.lng.toFixed(5),
    departPart,
  ].join("|");
}

function assertMapboxEnabled(): void {
  if (!env.MAPBOX_DIRECTIONS_ENABLED || !env.MAPBOX_ACCESS_TOKEN) {
    throw ApiError.serviceUnavailable("Route preview is unavailable right now.");
  }
}

function buildEtaIso(durationSeconds: number, departAtIso?: string | null): string | null {
  if (!Number.isFinite(durationSeconds) || durationSeconds < 0) return null;
  const base = departAtIso ? new Date(departAtIso) : new Date();
  if (Number.isNaN(base.getTime())) return null;
  return new Date(base.getTime() + durationSeconds * 1000).toISOString();
}

export async function getMapboxRoutePreview(
  pickup: LatLng,
  delivery: LatLng,
  options?: { departAtIso?: string | null }
): Promise<RoutePreview> {
  assertMapboxEnabled();
  const accessToken = env.MAPBOX_ACCESS_TOKEN as string;
  const cacheKey = normalizeKey(pickup, delivery, options?.departAtIso);
  const cached = routeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const profile = env.MAPBOX_DIRECTIONS_PROFILE;
  const coords = `${pickup.lng},${pickup.lat};${delivery.lng},${delivery.lat}`;
  const params = new URLSearchParams({
    geometries: "geojson",
    overview: "full",
    alternatives: "false",
    steps: "false",
    access_token: accessToken,
  });
  const url = `https://api.mapbox.com/directions/v5/mapbox/${profile}/${coords}?${params.toString()}`;
  const ac = new AbortController();
  const timeout = setTimeout(() => ac.abort(), env.MAPBOX_TIMEOUT_MS);
  try {
    const res = await fetch(url, { method: "GET", signal: ac.signal });
    if (!res.ok) {
      throw ApiError.serviceUnavailable("Could not get driving route.");
    }
    const json = (await res.json()) as {
      routes?: Array<{
        geometry?: { coordinates?: number[][] };
        distance?: number;
        duration?: number;
      }>;
    };
    const route = json.routes?.[0];
    const coordsRaw = route?.geometry?.coordinates ?? [];
    if (!route || !Array.isArray(coordsRaw) || coordsRaw.length < 2) {
      throw ApiError.serviceUnavailable("No route found for this lane.");
    }

    const geometry = coordsRaw
      .filter((pair) => Array.isArray(pair) && pair.length >= 2)
      .map((pair) => ({ lat: Number(pair[1]), lng: Number(pair[0]) }))
      .filter((pt) => Number.isFinite(pt.lat) && Number.isFinite(pt.lng));
    if (geometry.length < 2) {
      throw ApiError.serviceUnavailable("No route found for this lane.");
    }
    const durationSeconds = Number.isFinite(route.duration) ? Math.round(route.duration as number) : 0;
    const distanceMeters = Number.isFinite(route.distance) ? Math.round(route.distance as number) : 0;
    const result: RoutePreview = {
      geometry,
      distanceMeters,
      durationSeconds,
      etaIso: buildEtaIso(durationSeconds, options?.departAtIso),
      provider: "mapbox",
    };
    routeCache.set(cacheKey, { value: result, expiresAt: Date.now() + ROUTE_CACHE_TTL_MS });
    return result;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    throw ApiError.serviceUnavailable("Could not get route preview.");
  } finally {
    clearTimeout(timeout);
  }
}
