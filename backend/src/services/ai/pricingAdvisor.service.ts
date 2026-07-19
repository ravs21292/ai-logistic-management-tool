import { Types } from "mongoose";
import { env } from "../../config/env.js";
import { Quote } from "../../models/Quote.js";
import { QuoteDealRequest, QuoteDealRequestStatus } from "../../models/QuoteDealRequest.js";
import { CarrierProfile } from "../../models/CarrierProfile.js";
import { ApiError } from "../../utils/ApiError.js";
import { haversineKm, type LatLng } from "../../utils/haversineKm.js";
import * as pricingEngineClient from "./pricingEngineClient.js";
import { aggregateCarrierRatingsByCarrierIds } from "../admin/profileRatingAggregates.js";
import { findNearbyCarriers, type NearbyCarrierCandidate } from "../customerPortal/carrierMatch.service.js";

type QuoteRecommendationInput = {
  pickup: LatLng;
  delivery: LatLng;
  pickupArea: string;
  deliveryArea: string;
  amount: number;
  currency: string;
  weightKg: number;
  shipmentType: string;
  vehicleType: string;
  urgencyLevel: "low" | "normal" | "high" | "critical";
  /** When present, treated as Mapbox (or other) planned route length in meters. */
  roadDistanceMeters?: number;
};

export type QuoteRecommendationResult = {
  recommendedAmount: number;
  minAmount: number;
  maxAmount: number;
  confidence: "low" | "medium" | "high";
  rationale: string[];
  source: "model" | "lane_history" | "openai_summary";
  modelVersion?: string;
  datasetVersion?: string;
  metricsTest?: { mae: number; rmse: number; r2: number } | null;
  /** Km value used for the model and narrative (road when provided, else great-circle). */
  distanceKm?: number;
  distanceSource?: "road_routing" | "haversine";
};

export type DealEvaluationResult = {
  decisionScore: number;
  recommendation: "approve" | "review" | "reject";
  rationale: string[];
  source: "model" | "lane_history" | "openai_summary";
  modelVersion?: string;
  datasetVersion?: string;
  /** Average 1–5 stars from past shipments where this shipper rated this carrier (Mongo aggregate). */
  carrierRating: { average: number; count: number } | null;
};

/** One row after comparing all pending bids on a single quote (shipper view). */
export type BidComparisonRow = {
  requestId: string;
  carrierProfileId: string;
  carrierCompanyName: string;
  agreedPrice: number;
  currency: string;
  decisionScore: number;
  recommendation: "approve" | "review" | "reject";
  source: DealEvaluationResult["source"];
  carrierRatingAverage: number | null;
  carrierRatingCount: number | null;
};

export type BidsComparisonResult = {
  quoteId: string;
  quoteAmount: number;
  currency: string;
  rankedBids: BidComparisonRow[];
  topPickRequestId: string | null;
  summaryBullets: string[];
};

export type QuoteMatchingAssistResult = {
  recommendedAmount: number;
  minAmount: number;
  maxAmount: number;
  confidence: "low" | "medium" | "high";
  rationale: string[];
  topCarrierCount: number;
  candidateCarrierCount: number;
  topCarriers: NearbyCarrierCandidate[];
  message: string;
};

const MIN_LANE_DEALS = 3;

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function percentileSorted(sortedAsc: number[], p: number): number {
  if (sortedAsc.length === 0) return NaN;
  if (sortedAsc.length === 1) return sortedAsc[0];
  const idx = (p / 100) * (sortedAsc.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedAsc[lo];
  return sortedAsc[lo] + (sortedAsc[hi] - sortedAsc[lo]) * (idx - lo);
}

/** Inter-quartile band from real agreed prices on this lane (Mongo). */
export function lanePriceBand(prices: number[]): { p25: number; p50: number; p75: number } | null {
  if (prices.length < MIN_LANE_DEALS) return null;
  const s = [...prices].sort((a, b) => a - b);
  return {
    p25: Math.round(percentileSorted(s, 25)),
    p50: Math.round(percentileSorted(s, 50)),
    p75: Math.round(percentileSorted(s, 75)),
  };
}

/**
 * Compare bid to lane median using robust spread from the lane's own price distribution
 * (median absolute deviation scaled; thresholds = percentiles of in-lane deviations).
 */
function dealAdvisoryFromLane(dealAmount: number, history: number[]): { score: number; recommendation: "approve" | "review" | "reject" } | null {
  if (history.length < MIN_LANE_DEALS) return null;
  const med = median(history);
  if (med == null) return null;
  const mad = median(history.map((p) => Math.abs(p - med))) ?? 0;
  const scale = Math.max(mad, 1);
  const zSelf = Math.abs(dealAmount - med) / scale;
  const zs = history
    .map((p) => Math.abs(p - med) / scale)
    .sort((a, b) => a - b);
  const tApr = percentileSorted(zs, 50);
  const tRev = percentileSorted(zs, 85);
  let recommendation: "approve" | "review" | "reject";
  if (zSelf <= tApr) recommendation = "approve";
  else if (zSelf <= tRev) recommendation = "review";
  else recommendation = "reject";
  const score = Math.max(0, Math.min(1, 1 - Math.min(1, zSelf / Math.max(tRev, 1e-6))));
  return { score, recommendation };
}

export async function loadLaneDealPrices(
  pickupArea: string,
  deliveryArea: string,
  currency: string,
  excludeQuoteId?: Types.ObjectId
): Promise<number[]> {
  const quotes = await Quote.find({
    pickupArea: pickupArea.trim(),
    deliveryArea: deliveryArea.trim(),
    ...(excludeQuoteId ? { _id: { $ne: excludeQuoteId } } : {}),
  })
    .select("_id")
    .lean()
    .limit(800)
    .exec();
  if (quotes.length === 0) return [];
  const quoteIds = quotes.map((q) => q._id);
  const deals = await QuoteDealRequest.find({
    quoteId: { $in: quoteIds },
    status: QuoteDealRequestStatus.APPROVED,
    currency: currency.toUpperCase(),
  })
    .select("agreedPrice")
    .lean()
    .limit(1200)
    .exec();
  return deals.map((d) => d.agreedPrice).filter((v) => Number.isFinite(v) && v >= 0);
}

async function askOpenAiRationaleOnly(userPrompt: string): Promise<string[] | null> {
  if (!env.OPENAI_API_KEY) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), env.OPENAI_TIMEOUT_MS);
  try {
    const resp = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: env.OPENAI_MODEL,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You write concise bullet points for logistics decision-makers. Use plain English. Do not invent facts not present in the JSON context. The distanceKm and distanceSource fields are authoritative: if distanceSource is road_routing, describe that value as the planned driving distance in km and do not substitute crow-flight or other estimates. Do NOT restate numeric scores or prices as new calculations—only interpret what is given. Return at most 3 items in the bullets array; each bullet at most 120 characters; no markdown.",
          },
          { role: "user", content: userPrompt },
        ],
      }),
      signal: ctrl.signal,
    });
    if (!resp.ok) return null;
    const raw = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const text = raw.choices?.[0]?.message?.content;
    if (!text) return null;
    const parsed = JSON.parse(text) as { bullets?: string[] };
    if (!parsed.bullets?.length) return null;
    return parsed.bullets
      .map((b) => String(b).trim())
      .filter(Boolean)
      .map((b) => (b.length > 120 ? `${b.slice(0, 117)}…` : b))
      .slice(0, 3);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function resolveDistanceKmForQuote(input: QuoteRecommendationInput): {
  distanceKm: number;
  distanceSource: "road_routing" | "haversine";
} {
  const roadM = input.roadDistanceMeters;
  if (roadM != null && Number.isFinite(roadM) && roadM > 0) {
    return { distanceKm: roadM / 1000, distanceSource: "road_routing" };
  }
  return { distanceKm: haversineKm(input.pickup, input.delivery), distanceSource: "haversine" };
}

export async function recommendQuotePrice(input: QuoteRecommendationInput): Promise<QuoteRecommendationResult> {
  const { distanceKm, distanceSource } = resolveDistanceKmForQuote(input);
  const laneHistory = await loadLaneDealPrices(input.pickupArea, input.deliveryArea, input.currency);
  const laneMedian = median(laneHistory);

  const remote = await pricingEngineClient.predictPriceRemote({
    distance_km: distanceKm,
    weight_kg: input.weightKg,
    urgency_level: input.urgencyLevel,
    shipment_type: input.shipmentType.trim(),
    vehicle_type: input.vehicleType.trim(),
  });

  if (remote) {
    const suggested = Math.round(remote.predicted_price);
    const low = Math.round(remote.min_price);
    const high = Math.round(remote.max_price);
    const r2 = remote.metrics_test?.r2;
    const confidence: "low" | "medium" | "high" =
      r2 != null && r2 >= 0.75 ? "high" : r2 != null && r2 >= 0.45 ? "medium" : laneHistory.length >= 6 ? "medium" : "low";

    const distLabel = distanceSource === "road_routing" ? "planned road" : "great-circle (crow-flight)";
    const baseRationale = [
      `Model (${remote.model_version}): ${distanceKm.toFixed(1)} km (${distLabel}), cargo weight ${input.weightKg} kg.`,
      laneMedian != null
        ? `Mongo lane median (approved deals): ${laneMedian.toFixed(0)} ${input.currency.toUpperCase()}.`
        : "No approved-deal median yet for this exact lane pair in Mongo.",
      `Your entered amount: ${input.amount} ${input.currency.toUpperCase()} (for comparison).`,
    ];

    const llmSummary = await askOpenAiRationaleOnly(
      JSON.stringify({
        task: "summarize_for_shipper",
        bullets_schema: { bullets: ["string"] },
        context: {
          model: { dataset_version: remote.dataset_version, model_version: remote.model_version, metrics_test: remote.metrics_test },
          lane: { pickupArea: input.pickupArea, deliveryArea: input.deliveryArea },
          distanceKm,
          distanceSource,
          cargo: {
            weightKg: input.weightKg,
            shipmentType: input.shipmentType,
            vehicleType: input.vehicleType,
            urgency: input.urgencyLevel,
          },
          recommendation: { suggested, min: low, max: high },
        },
      })
    );

    return {
      recommendedAmount: suggested,
      minAmount: low,
      maxAmount: high,
      confidence,
      rationale: llmSummary ?? baseRationale,
      source: llmSummary ? "openai_summary" : "model",
      modelVersion: remote.model_version,
      datasetVersion: remote.dataset_version,
      metricsTest: remote.metrics_test ?? null,
      distanceKm,
      distanceSource,
    };
  }

  const band = lanePriceBand(laneHistory);
  if (!band) {
    throw ApiError.serviceUnavailable(
      "Price advisory is unavailable: the pricing engine did not respond and fewer than three approved deals exist for this lane in the database. Train a model on exported Mongo data and run the pricing service, or add more completed deals on this lane."
    );
  }

  const baseRationale = [
    `Pricing engine unreachable — using ${laneHistory.length} approved deal(s) on this lane from Mongo (no distance formula).`,
    `Lane inter-quartile band: ${band.p25} – ${band.p75} ${input.currency.toUpperCase()} (median ${band.p50}).`,
    `Your entered amount: ${input.amount} ${input.currency.toUpperCase()} (for comparison).`,
  ];

  const llmSummary = await askOpenAiRationaleOnly(
    JSON.stringify({
      task: "summarize_for_shipper",
      bullets_schema: { bullets: ["string"] },
      context: {
        mode: "lane_history",
        lane: { pickupArea: input.pickupArea, deliveryArea: input.deliveryArea },
        distanceKm,
        distanceSource,
        band,
      },
    })
  );

  return {
    recommendedAmount: band.p50,
    minAmount: band.p25,
    maxAmount: band.p75,
    confidence: laneHistory.length >= 20 ? "high" : laneHistory.length >= 8 ? "medium" : "low",
    rationale: llmSummary ?? baseRationale,
    source: llmSummary ? "openai_summary" : "lane_history",
    distanceKm,
    distanceSource,
  };
}

function quoteHasModelCargo(quote: {
  weightKg?: number | null;
  shipmentType?: string | null;
  vehicleType?: string | null;
  urgencyLevel?: string | null;
  pickupGeo?: unknown;
  deliveryGeo?: unknown;
}): quote is {
  weightKg: number;
  shipmentType: string;
  vehicleType: string;
  urgencyLevel: string;
  pickupGeo: LatLng;
  deliveryGeo: LatLng;
} {
  const w = quote.weightKg;
  if (w == null || !Number.isFinite(w) || w <= 0) return false;
  if (!quote.shipmentType?.trim() || !quote.vehicleType?.trim() || !quote.urgencyLevel?.trim()) return false;
  const pk = quote.pickupGeo as LatLng | null | undefined;
  const dl = quote.deliveryGeo as LatLng | null | undefined;
  if (!pk || !dl) return false;
  return true;
}

type QuoteLeanForDealEval = {
  _id: Types.ObjectId;
  amount: number;
  currency: string;
  pickupArea: string;
  deliveryArea: string;
  weightKg?: number | null;
  shipmentType?: string | null;
  vehicleType?: string | null;
  urgencyLevel?: string | null;
  pickupGeo?: unknown;
  deliveryGeo?: unknown;
};

type DealLeanForEval = {
  agreedPrice: number;
  currency: string;
  carrierProfileId: Types.ObjectId;
};

async function loadCarrierShipperRating(carrierProfileId: Types.ObjectId): Promise<{ average: number; count: number } | null> {
  const m = await aggregateCarrierRatingsByCarrierIds([carrierProfileId]);
  const r = m.get(String(carrierProfileId));
  if (!r || r.count <= 0) return null;
  return { average: r.average, count: r.count };
}

async function resolveCarrierShipperRating(
  deal: DealLeanForEval,
  ratingByCarrier?: Map<string, { average: number; count: number }>
): Promise<{ average: number; count: number } | null> {
  if (ratingByCarrier) {
    const r = ratingByCarrier.get(String(deal.carrierProfileId));
    if (!r || r.count <= 0) return null;
    return { average: r.average, count: r.count };
  }
  return loadCarrierShipperRating(deal.carrierProfileId);
}

type DealEvalOptions = {
  /** When set (e.g. multi-bid compare), avoids one aggregate query per bid. */
  ratingByCarrier?: Map<string, { average: number; count: number }>;
};

/**
 * Score one pending bid against its quote (model path, else lane history). Used for single-bid API and multi-bid compare.
 * Scores come from the pricing engine (trained bundle / Python) or lane-history heuristics—not from the LLM.
 * The LLM only rewrites rationale bullets when enabled.
 */
async function evaluatePendingDealCore(
  quote: QuoteLeanForDealEval,
  deal: DealLeanForEval,
  options?: DealEvalOptions
): Promise<DealEvaluationResult> {
  const quotedAmount = Number(quote.amount);
  const dealAmount = Number(deal.agreedPrice);
  const carrierRating = await resolveCarrierShipperRating(deal, options?.ratingByCarrier);
  const ratingContext = carrierRating
    ? { average_stars: carrierRating.average, shipment_count: carrierRating.count }
    : { average_stars: null as number | null, shipment_count: 0 };

  if (quoteHasModelCargo(quote)) {
    const distanceKm = haversineKm(quote.pickupGeo as LatLng, quote.deliveryGeo as LatLng);
    const remote = await pricingEngineClient.evaluateBidRemote({
      distance_km: distanceKm,
      weight_kg: quote.weightKg,
      urgency_level: quote.urgencyLevel,
      shipment_type: quote.shipmentType.trim(),
      vehicle_type: quote.vehicleType.trim(),
      quote_amount: quotedAmount,
      bid_amount: dealAmount,
    });

    if (remote) {
      const baseRationale = [
        `Fair range vs model: about ${remote.predicted_fair_price.toFixed(0)} ${deal.currency}.`,
        `Bid is ${((dealAmount / Math.max(quotedAmount, 1) - 1) * 100).toFixed(1)}% vs your listed quote.`,
        ...(carrierRating
          ? [`This carrier’s past shipper ratings: ${carrierRating.average.toFixed(1)}/5 (${carrierRating.count} rated shipment${carrierRating.count === 1 ? "" : "s"}).`]
          : []),
        "Advisory only—you decide whether to approve.",
      ].slice(0, 4);
      const llmSummary = await askOpenAiRationaleOnly(
        JSON.stringify({
          task: "summarize_bid_evaluation",
          bullets_schema: { bullets: ["string"] },
          context: {
            model: { dataset_version: remote.dataset_version, model_version: remote.model_version },
            scores: { decision_score: remote.decision_score, recommendation: remote.recommendation },
            quote: { amount: quotedAmount, currency: quote.currency },
            bid: { agreedPrice: dealAmount, currency: deal.currency },
            carrier_past_shipper_ratings: ratingContext,
          },
        })
      );
      return {
        decisionScore: remote.decision_score,
        recommendation: remote.recommendation,
        rationale: llmSummary ?? baseRationale,
        source: llmSummary ? "openai_summary" : "model",
        modelVersion: remote.model_version,
        datasetVersion: remote.dataset_version,
        carrierRating,
      };
    }
  }

  const history = await loadLaneDealPrices(quote.pickupArea, quote.deliveryArea, deal.currency, quote._id as Types.ObjectId);
  const lane = dealAdvisoryFromLane(dealAmount, history);
  if (!lane) {
    const missing = !quoteHasModelCargo(quote);
    throw ApiError.unprocessableEntity(
      missing
        ? "Bid advisory unavailable: this quote is missing cargo fields or map pins required for the model, and fewer than three approved deals exist on this lane for a history-only comparison."
        : "Bid advisory unavailable: the pricing engine did not respond and fewer than three approved deals exist on this lane for a history-only comparison."
    );
  }

  const laneMedian = median(history);
  const deltaPct = quotedAmount > 0 ? ((dealAmount - quotedAmount) / quotedAmount) * 100 : 0;
  const missingCargo = !quoteHasModelCargo(quote);
  const baseRationale = [
    missingCargo
      ? "Compared to recent approved deals on this lane (model inputs incomplete on the quote)."
      : "Compared to recent approved deals on this lane (pricing engine unavailable).",
    `Bid vs your quote: ${deltaPct.toFixed(1)}%.`,
    laneMedian != null ? `Lane median (approved deals): ${laneMedian.toFixed(0)} ${deal.currency}.` : "",
    ...(carrierRating
      ? [`This carrier’s past shipper ratings: ${carrierRating.average.toFixed(1)}/5 (${carrierRating.count} rated shipment${carrierRating.count === 1 ? "" : "s"}).`]
      : []),
  ].filter(Boolean);

  const llmSummary = await askOpenAiRationaleOnly(
    JSON.stringify({
      task: "summarize_bid_evaluation",
      bullets_schema: { bullets: ["string"] },
      context: {
        mode: "lane_history",
        decision_score: lane.score,
        recommendation: lane.recommendation,
        carrier_past_shipper_ratings: ratingContext,
      },
    })
  );

  return {
    decisionScore: Number(lane.score.toFixed(2)),
    recommendation: lane.recommendation,
    rationale: llmSummary ?? baseRationale,
    source: llmSummary ? "openai_summary" : "lane_history",
    carrierRating,
  };
}

export async function evaluatePendingDealRequest(
  customerProfileId: string,
  requestId: string
): Promise<DealEvaluationResult> {
  if (!Types.ObjectId.isValid(requestId)) throw ApiError.badRequest("Invalid request id");
  const deal = await QuoteDealRequest.findById(new Types.ObjectId(requestId)).lean().exec();
  if (!deal || String(deal.customerProfileId) !== customerProfileId || deal.status !== QuoteDealRequestStatus.PENDING) {
    throw ApiError.notFound("Pending deal request not found");
  }
  const quote = await Quote.findById(deal.quoteId).lean().exec();
  if (!quote) throw ApiError.notFound("Quote not found");
  return evaluatePendingDealCore(
    quote as QuoteLeanForDealEval,
    {
      agreedPrice: deal.agreedPrice,
      currency: deal.currency,
      carrierProfileId: deal.carrierProfileId as Types.ObjectId,
    },
    undefined
  );
}

/**
 * Rank all pending bids on one quote for the shipper. Uses the same scoring as single-bid evaluation (price vs model / lane).
 * Ranking uses pricing score first, then past shipper→carrier star average (Mongo), then lower bid as a final tie-break.
 */
export async function comparePendingBidsForQuote(customerProfileId: string, quoteId: string): Promise<BidsComparisonResult> {
  if (!Types.ObjectId.isValid(quoteId)) throw ApiError.badRequest("Invalid quote id");
  const qid = new Types.ObjectId(quoteId);
  const pid = new Types.ObjectId(customerProfileId);
  const quote = await Quote.findOne({ _id: qid, customerProfileId: pid }).lean().exec();
  if (!quote) throw ApiError.notFound("Quote not found");

  const deals = await QuoteDealRequest.find({
    quoteId: qid,
    customerProfileId: pid,
    status: QuoteDealRequestStatus.PENDING,
  })
    .sort({ agreedPrice: 1 })
    .lean()
    .exec();

  if (deals.length === 0) {
    return {
      quoteId: String(quote._id),
      quoteAmount: Number(quote.amount),
      currency: String(quote.currency),
      rankedBids: [],
      topPickRequestId: null,
      summaryBullets: ["There are no pending bids on this quote right now."],
    };
  }

  const carrierIds = deals.map((d) => d.carrierProfileId);
  const profiles = await CarrierProfile.find({ _id: { $in: carrierIds } })
    .select("_id companyName")
    .lean()
    .exec();
  const nameBy = new Map(profiles.map((p) => [String(p._id), (p.companyName ?? "").trim() || "Carrier"]));
  const ratingMap = await aggregateCarrierRatingsByCarrierIds(carrierIds);

  const rankedBids: BidComparisonRow[] = [];
  for (const d of deals) {
    try {
      const ev = await evaluatePendingDealCore(
        quote as QuoteLeanForDealEval,
        {
          agreedPrice: d.agreedPrice,
          currency: d.currency,
          carrierProfileId: d.carrierProfileId as Types.ObjectId,
        },
        { ratingByCarrier: ratingMap }
      );
      rankedBids.push({
        requestId: String(d._id),
        carrierProfileId: String(d.carrierProfileId),
        carrierCompanyName: nameBy.get(String(d.carrierProfileId)) ?? "Carrier",
        agreedPrice: d.agreedPrice,
        currency: d.currency,
        decisionScore: ev.decisionScore,
        recommendation: ev.recommendation,
        source: ev.source,
        carrierRatingAverage: ev.carrierRating?.average ?? null,
        carrierRatingCount: ev.carrierRating?.count ?? null,
      });
    } catch {
      // omit bids that cannot be scored
    }
  }

  rankedBids.sort((a, b) => {
    if (b.decisionScore !== a.decisionScore) return b.decisionScore - a.decisionScore;
    const avgA = a.carrierRatingAverage ?? -1;
    const avgB = b.carrierRatingAverage ?? -1;
    if (avgB !== avgA) return avgB - avgA;
    return a.agreedPrice - b.agreedPrice;
  });

  const topPickRequestId = rankedBids[0]?.requestId ?? null;

  let summaryBullets: string[];
  if (rankedBids.length === 0) {
    summaryBullets = ["None of the pending bids could be scored with the current lane or model data."];
  } else if (rankedBids.length === 1) {
    summaryBullets = [
      `One pending offer from ${rankedBids[0].carrierCompanyName}.`,
      "Open the card below for the detailed advisory. You still choose approve or decline.",
    ];
  } else {
    const llm = await askOpenAiRationaleOnly(
      JSON.stringify({
        task: "summarize_multi_bid_ranking",
        bullets_schema: { bullets: ["string"] },
        context: {
          shipper_quote: { amount: quote.amount, currency: quote.currency },
          total_ranked_bids: rankedBids.length,
          ranked_bids: rankedBids.slice(0, 25).map((r, idx) => ({
            rank: idx + 1,
            carrier: r.carrierCompanyName,
            bid_amount: r.agreedPrice,
            advisory_label: r.recommendation,
            past_shipper_ratings:
              r.carrierRatingAverage != null && r.carrierRatingCount != null
                ? { average_1_to_5: r.carrierRatingAverage, rated_shipments: r.carrierRatingCount }
                : null,
          })),
          note:
            "Use only the numbers provided. Past shipper ratings are averages from completed shipments. If total_ranked_bids exceeds ranked_bids length, only the top rows were listed for summarization—the shipper still sees the full ranked list in the app. Do not invent data.",
        },
      })
    );
    summaryBullets =
      llm ??
      [
        `Top-ranked by pricing signal: ${rankedBids[0].carrierCompanyName}.`,
        "When scores tie, a lower bid amount is listed first.",
        "This is decision support only—the shipper approves or declines each request.",
      ];
  }

  return {
    quoteId: String(quote._id),
    quoteAmount: Number(quote.amount),
    currency: String(quote.currency),
    rankedBids,
    topPickRequestId,
    summaryBullets: summaryBullets.slice(0, 3),
  };
}

export async function buildQuoteMatchingAssist(input: QuoteRecommendationInput & { topCarrierCount?: number }): Promise<QuoteMatchingAssistResult> {
  const [pricing, candidates] = await Promise.all([
    recommendQuotePrice(input),
    findNearbyCarriers(input.pickup, { limit: 10 }),
  ]);
  const topCarrierCount = Math.max(1, Math.min(input.topCarrierCount ?? 5, 10));
  const topCarriers = candidates.slice(0, topCarrierCount);
  const message = `I found ${candidates.length} suitable carriers near ${input.pickupArea}. Based on route distance and shipment details, the recommended quote price is ${pricing.recommendedAmount} ${input.currency.toUpperCase()}. Do you want to send this request to the top ${topCarriers.length} carriers?`;
  return {
    recommendedAmount: pricing.recommendedAmount,
    minAmount: pricing.minAmount,
    maxAmount: pricing.maxAmount,
    confidence: pricing.confidence,
    rationale: pricing.rationale,
    topCarrierCount: topCarriers.length,
    candidateCarrierCount: candidates.length,
    topCarriers,
    message,
  };
}
