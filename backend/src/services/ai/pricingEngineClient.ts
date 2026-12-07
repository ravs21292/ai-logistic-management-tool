import { env } from "../../config/env.js";

export type PricingEnginePredictResponse = {
  predicted_price: number;
  min_price: number;
  max_price: number;
  model_version: string;
  dataset_version: string;
  metrics_test?: { mae: number; rmse: number; r2: number } | null;
  source?: string;
};

export type PricingEngineEvaluateBidResponse = {
  predicted_fair_price: number;
  decision_score: number;
  recommendation: "approve" | "review" | "reject";
  model_version: string;
  dataset_version: string;
};

function baseUrl(): string | null {
  const u = env.PRICING_ENGINE_BASE_URL?.trim();
  if (!u) return null;
  return u.replace(/\/$/, "");
}

/** Callers fall back silently on null, so the reason has to be logged here or it is lost. */
function warnUnavailable(route: string, reason: string): void {
  console.warn(`[pricingEngine] ${route} unavailable — ${reason}`);
}

export async function predictPriceRemote(body: {
  distance_km: number;
  weight_kg: number;
  urgency_level: string;
  shipment_type: string;
  vehicle_type: string;
}): Promise<PricingEnginePredictResponse | null> {
  const root = baseUrl();
  if (!root) {
    warnUnavailable("predict-price", "PRICING_ENGINE_BASE_URL is not set (restart the API after editing .env)");
    return null;
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), env.PRICING_ENGINE_TIMEOUT_MS);
  try {
    const res = await fetch(`${root}/v1/predict-price`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        distance_km: body.distance_km,
        weight_kg: body.weight_kg,
        urgency_level: body.urgency_level,
        shipment_type: body.shipment_type,
        vehicle_type: body.vehicle_type,
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      warnUnavailable("predict-price", `${root} returned ${res.status} ${detail.slice(0, 400)}`);
      return null;
    }
    return (await res.json()) as PricingEnginePredictResponse;
  } catch (err) {
    warnUnavailable("predict-price", `${root} request failed: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  } finally {
    clearTimeout(t);
  }
}

export async function evaluateBidRemote(body: {
  distance_km: number;
  weight_kg: number;
  urgency_level: string;
  shipment_type: string;
  vehicle_type: string;
  quote_amount: number;
  bid_amount: number;
}): Promise<PricingEngineEvaluateBidResponse | null> {
  const root = baseUrl();
  if (!root) {
    warnUnavailable("evaluate-bid", "PRICING_ENGINE_BASE_URL is not set (restart the API after editing .env)");
    return null;
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), env.PRICING_ENGINE_TIMEOUT_MS);
  try {
    const res = await fetch(`${root}/v1/evaluate-bid`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        distance_km: body.distance_km,
        weight_kg: body.weight_kg,
        urgency_level: body.urgency_level,
        shipment_type: body.shipment_type,
        vehicle_type: body.vehicle_type,
        quote_amount: body.quote_amount,
        bid_amount: body.bid_amount,
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      warnUnavailable("evaluate-bid", `${root} returned ${res.status} ${detail.slice(0, 400)}`);
      return null;
    }
    return (await res.json()) as PricingEngineEvaluateBidResponse;
  } catch (err) {
    warnUnavailable("evaluate-bid", `${root} request failed: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  } finally {
    clearTimeout(t);
  }
}
