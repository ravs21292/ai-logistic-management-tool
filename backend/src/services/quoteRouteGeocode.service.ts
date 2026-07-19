import { Types } from "mongoose";
import { env } from "../config/env.js";
import { Quote } from "../models/Quote.js";

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/reverse";

/** In-process cache: rounded coord key → resolved place label. */
const labelByCoordKey = new Map<string, string>();

let lastNominatimRequestAt = 0;

function coordKey(lat: number, lng: number): string {
  return `${lat.toFixed(4)},${lng.toFixed(4)}`;
}

function getGeoPoint(geo: unknown): { lat: number; lng: number } | null {
  if (!geo || typeof geo !== "object") return null;
  const g = geo as { lat?: unknown; lng?: unknown };
  if (typeof g.lat !== "number" || typeof g.lng !== "number") return null;
  if (!Number.isFinite(g.lat) || !Number.isFinite(g.lng)) return null;
  return { lat: g.lat, lng: g.lng };
}

function truncate(s: string, max: number): string {
  const t = s.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 3)}...`;
}

function placeLabelFromNominatimBody(body: {
  display_name?: string;
  address?: Record<string, string>;
}): string {
  const a = body.address ?? {};
  const locality =
    a.city ||
    a.town ||
    a.village ||
    a.hamlet ||
    a.municipality ||
    a.suburb ||
    a.neighbourhood ||
    a.quarter;
  const region = a.state || a.region || a.county;
  const parts = [locality, region].filter((x) => typeof x === "string" && x.trim().length > 0);
  if (parts.length) {
    return truncate(parts.join(", "), 200);
  }
  if (body.display_name && body.display_name.trim()) {
    return truncate(body.display_name.split(",").slice(0, 4).join(",").trim(), 200);
  }
  return "";
}

async function sleep(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

async function nominatimReverse(lat: number, lng: number): Promise<string> {
  const minGapMs = 1100;
  const now = Date.now();
  const wait = lastNominatimRequestAt + minGapMs - now;
  if (wait > 0 && lastNominatimRequestAt > 0) {
    await sleep(wait);
  }

  const params = new URLSearchParams({
    lat: String(lat),
    lon: String(lng),
    format: "json",
    "accept-language": "en",
  });
  const url = `${NOMINATIM_URL}?${params.toString()}`;
  const ac = new AbortController();
  const to = setTimeout(() => ac.abort(), 12_000);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": env.NOMINATIM_USER_AGENT,
      },
      signal: ac.signal,
    });
    lastNominatimRequestAt = Date.now();
    if (!res.ok) {
      return "";
    }
    const json = (await res.json()) as { display_name?: string; address?: Record<string, string> };
    return placeLabelFromNominatimBody(json);
  } catch {
    lastNominatimRequestAt = Date.now();
    return "";
  } finally {
    clearTimeout(to);
  }
}

async function resolveCoordLabel(lat: number, lng: number): Promise<string> {
  const key = coordKey(lat, lng);
  const cached = labelByCoordKey.get(key);
  if (cached) return cached;
  const label = await nominatimReverse(lat, lng);
  if (label) {
    labelByCoordKey.set(key, label);
  }
  return label;
}

/** Single-point reverse geocode (e.g. when a shipper sets a map pin). Shares cache and Nominatim throttle with list enrichment. */
export async function reverseGeocodePlaceLabel(lat: number, lng: number): Promise<string | null> {
  if (!env.NOMINATIM_REVERSE_ENABLED) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const s = (await resolveCoordLabel(lat, lng)).trim();
  return s.length > 0 ? s : null;
}

/**
 * Fills empty `pickupArea` / `deliveryArea` from pins via OSM Nominatim (reverse geocode),
 * mutates the lean rows for this response, and persists labels with `bulkWrite`.
 * Respects `budgetMs` so list endpoints stay responsive; unique coordinates are deduped.
 */
export async function enrichLeanQuoteRows(
  rows: Array<Record<string, unknown>>,
  options?: { budgetMs?: number }
): Promise<void> {
  if (!env.NOMINATIM_REVERSE_ENABLED || rows.length === 0) {
    return;
  }
  const budgetMs = options?.budgetMs ?? env.NOMINATIM_REVERSE_BUDGET_MS;
  const deadline = Date.now() + budgetMs;

  const keysToFetch = new Set<string>();
  const keyToLatLng = new Map<string, { lat: number; lng: number }>();

  for (const row of rows) {
    const pa = String(row.pickupArea ?? "").trim();
    const da = String(row.deliveryArea ?? "").trim();
    const pk = getGeoPoint(row.pickupGeo);
    const dl = getGeoPoint(row.deliveryGeo);
    if (!pa && pk) {
      const k = coordKey(pk.lat, pk.lng);
      keysToFetch.add(k);
      keyToLatLng.set(k, pk);
    }
    if (!da && dl) {
      const k = coordKey(dl.lat, dl.lng);
      keysToFetch.add(k);
      keyToLatLng.set(k, dl);
    }
  }

  const sortedKeys = [...keysToFetch].sort();
  for (const key of sortedKeys) {
    if (Date.now() > deadline) break;
    if (labelByCoordKey.has(key)) continue;
    const ll = keyToLatLng.get(key);
    if (!ll) continue;
    await resolveCoordLabel(ll.lat, ll.lng);
  }

  const bulkOps: Array<{
    updateOne: {
      filter: { _id: Types.ObjectId };
      update: { $set: { pickupArea?: string; deliveryArea?: string } };
    };
  }> = [];

  for (const row of rows) {
    const idRaw = row._id;
    if (!idRaw) continue;
    const oid =
      idRaw instanceof Types.ObjectId ? idRaw : new Types.ObjectId(String(idRaw as { toString(): string }));

    const pk = getGeoPoint(row.pickupGeo);
    const dl = getGeoPoint(row.deliveryGeo);
    const pa = String(row.pickupArea ?? "").trim();
    const da = String(row.deliveryArea ?? "").trim();
    const set: { pickupArea?: string; deliveryArea?: string } = {};

    if (!pa && pk) {
      const label = labelByCoordKey.get(coordKey(pk.lat, pk.lng));
      if (label) {
        row.pickupArea = label;
        set.pickupArea = label;
      }
    }
    if (!da && dl) {
      const label = labelByCoordKey.get(coordKey(dl.lat, dl.lng));
      if (label) {
        row.deliveryArea = label;
        set.deliveryArea = label;
      }
    }
    if (Object.keys(set).length > 0) {
      bulkOps.push({ updateOne: { filter: { _id: oid }, update: { $set: set } } });
    }
  }

  if (bulkOps.length > 0) {
    await Quote.bulkWrite(bulkOps, { ordered: false });
  }
}
