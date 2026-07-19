import { haversineKm, type LatLng } from "../../utils/haversineKm.js";
import { env } from "../../config/env.js";
import { getMapboxRoutePreview } from "../mapboxDirections.service.js";
import * as pricingEngineClient from "./pricingEngineClient.js";
import { lanePriceBand, loadLaneDealPrices } from "./pricingAdvisor.service.js";

export type CarrierPricingInsight = {
  status: "model" | "lane_history" | "unavailable";
  reason?: string;
  predicted_price?: number;
  min_price?: number;
  max_price?: number;
  model_version?: string;
  dataset_version?: string;
  metrics_test?: { mae: number; rmse: number; r2: number } | null;
  distance_km?: number;
  /** Matches shipper route preview when Mapbox driving distance is used. */
  distance_source?: "road_routing" | "haversine";
};

type QuoteLike = {
  pickup: { lat: number; lng: number } | null;
  delivery: { lat: number; lng: number } | null;
  /** Used with Mapbox for the same depart-at behavior as customer route preview. */
  pickupAt?: string | null;
  weightKg: number | null;
  shipmentType: string | null;
  vehicleType: string | null;
  urgencyLevel: string | null;
  pickupArea?: string | null;
  deliveryArea?: string | null;
  currency?: string | null;
};

async function resolveDistanceKmForCarrierPricing(
  pickup: LatLng,
  delivery: LatLng,
  pickupAtIso?: string | null
): Promise<{ distanceKm: number; source: "road_routing" | "haversine" }> {
  const crow = haversineKm(pickup, delivery);
  if (!env.MAPBOX_DIRECTIONS_ENABLED || !env.MAPBOX_ACCESS_TOKEN?.trim()) {
    return { distanceKm: crow, source: "haversine" };
  }
  try {
    const route = await getMapboxRoutePreview(pickup, delivery, {
      departAtIso: pickupAtIso?.trim() ? pickupAtIso : null,
    });
    if (route.distanceMeters > 0 && Number.isFinite(route.distanceMeters)) {
      return { distanceKm: route.distanceMeters / 1000, source: "road_routing" };
    }
  } catch {
    /* Mapbox disabled, timeout, or no route — keep crow-flight for model input */
  }
  return { distanceKm: crow, source: "haversine" };
}

/**
 * Fair price insight for carriers using the same ML service as shippers.
 * No invented defaults — if cargo fields are missing on the quote, returns unavailable.
 */
export async function computeCarrierPriceInsight(quote: QuoteLike): Promise<CarrierPricingInsight> {
  if (!quote.pickup || !quote.delivery) {
    return { status: "unavailable", reason: "This quote has no pickup/delivery map coordinates." };
  }
  if (
    quote.weightKg == null ||
    !Number.isFinite(quote.weightKg) ||
    quote.weightKg <= 0 ||
    !quote.shipmentType?.trim() ||
    !quote.vehicleType?.trim() ||
    !quote.urgencyLevel?.trim()
  ) {
    return {
      status: "unavailable",
      reason:
        "This quote is missing shipper cargo fields (weight, shipment type, vehicle, urgency) required for model-based pricing.",
    };
  }

  const { distanceKm, source: distanceSource } = await resolveDistanceKmForCarrierPricing(
    quote.pickup,
    quote.delivery,
    quote.pickupAt ?? null
  );
  const remote = await pricingEngineClient.predictPriceRemote({
    distance_km: distanceKm,
    weight_kg: quote.weightKg,
    urgency_level: quote.urgencyLevel,
    shipment_type: quote.shipmentType.trim(),
    vehicle_type: quote.vehicleType.trim(),
  });

  if (!remote) {
    const pa = quote.pickupArea?.trim();
    const da = quote.deliveryArea?.trim();
    const cur = (quote.currency ?? "USD").trim().toUpperCase();
    if (pa && da) {
      const history = await loadLaneDealPrices(pa, da, cur);
      const band = lanePriceBand(history);
      if (band) {
        return {
          status: "lane_history",
          predicted_price: band.p50,
          min_price: band.p25,
          max_price: band.p75,
          distance_km: distanceKm,
          distance_source: distanceSource,
        };
      }
    }
    return {
      status: "unavailable",
      reason:
        "Pricing engine is not reachable and fewer than three approved deals exist on this lane for a Mongo-based band. Set PRICING_ENGINE_BASE_URL and run the pricing service, or export/train on more deal history.",
      distance_km: distanceKm,
      distance_source: distanceSource,
    };
  }

  return {
    status: "model",
    predicted_price: remote.predicted_price,
    min_price: remote.min_price,
    max_price: remote.max_price,
    model_version: remote.model_version,
    dataset_version: remote.dataset_version,
    metrics_test: remote.metrics_test ?? null,
    distance_km: distanceKm,
    distance_source: distanceSource,
  };
}
