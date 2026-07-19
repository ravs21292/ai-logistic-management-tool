import { Types } from "mongoose";
import { createHash } from "node:crypto";
import { ApiError } from "../../utils/ApiError.js";
import { QuoteAssistantSession } from "../../models/QuoteAssistantSession.js";
import { recommendQuotePrice, type QuoteRecommendationResult } from "./pricingAdvisor.service.js";
import { findNearbyCarriers, type NearbyCarrierCandidate } from "../customerPortal/carrierMatch.service.js";
import { createMyQuote } from "../customerPortal/quote.service.js";

type RunInput = {
  pickup: { lat: number; lng: number };
  delivery: { lat: number; lng: number };
  pickupArea: string;
  deliveryArea: string;
  originSummary?: string;
  destinationSummary?: string;
  cargoDescription: string;
  pickupAt: Date;
  deliveryAt: Date;
  amount: number;
  currency: string;
  weightKg: number;
  shipmentType: string;
  vehicleType: string;
  urgencyLevel: "low" | "normal" | "high" | "critical";
  roadDistanceMeters?: number;
  topCarrierCount?: number;
};

type ApproveOverrides = Partial<{
  pickup: { lat: number; lng: number };
  delivery: { lat: number; lng: number };
  pickupAt: Date;
  deliveryAt: Date;
  pickupArea: string;
  deliveryArea: string;
  originSummary: string;
  destinationSummary: string;
  cargoDescription: string;
  weightKg: number;
  shipmentType: string;
  vehicleType: string;
  urgencyLevel: "low" | "normal" | "high" | "critical";
  amount: number;
  currency: string;
  notifyCarrierProfileIds: string[];
}>;

type ModelRunRecord = {
  step: string;
  modelType: "pricing_engine" | "carrier_matching" | "dispatch_orchestrator";
  modelName: string;
  modelVersion?: string | null;
  status: "success" | "error";
  startedAt: Date;
  finishedAt: Date;
  latencyMs: number;
  inputHash: string;
  outputHash?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
};

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

function sha256(value: unknown): string {
  return createHash("sha256").update(stableStringify(value)).digest("hex");
}

function toApiError(err: unknown): { code: string; message: string } {
  if (err instanceof ApiError) {
    return { code: err.code ?? "API_ERROR", message: err.message };
  }
  if (err instanceof Error) {
    return { code: "INTERNAL_ERROR", message: err.message };
  }
  return { code: "INTERNAL_ERROR", message: "Unknown error" };
}

async function captureModelRun<T>(
  modelRuns: ModelRunRecord[],
  cfg: {
    step: string;
    modelType: "pricing_engine" | "carrier_matching" | "dispatch_orchestrator";
    modelName: string;
    modelVersion?: string | null;
    inputPayload: unknown;
    outputPayloadForHash?: (result: T) => unknown;
  },
  work: () => Promise<T>
): Promise<T> {
  const startedAt = new Date();
  const startedMs = Date.now();
  const inputHash = sha256(cfg.inputPayload);
  try {
    const out = await work();
    const finishedAt = new Date();
    modelRuns.push({
      step: cfg.step,
      modelType: cfg.modelType,
      modelName: cfg.modelName,
      modelVersion: cfg.modelVersion ?? null,
      status: "success",
      startedAt,
      finishedAt,
      latencyMs: Math.max(0, Date.now() - startedMs),
      inputHash,
      outputHash: sha256(cfg.outputPayloadForHash ? cfg.outputPayloadForHash(out) : out),
      errorCode: null,
      errorMessage: null,
    });
    return out;
  } catch (err) {
    const finishedAt = new Date();
    const info = toApiError(err);
    modelRuns.push({
      step: cfg.step,
      modelType: cfg.modelType,
      modelName: cfg.modelName,
      modelVersion: cfg.modelVersion ?? null,
      status: "error",
      startedAt,
      finishedAt,
      latencyMs: Math.max(0, Date.now() - startedMs),
      inputHash,
      outputHash: null,
      errorCode: info.code,
      errorMessage: info.message,
    });
    throw err;
  }
}

export async function runQuoteAssistant(customerProfileId: string, input: RunInput) {
  const topCarrierCount = Math.max(1, Math.min(input.topCarrierCount ?? 5, 10));
  const modelRuns: ModelRunRecord[] = [];
  const pricingInput = {
    pickup: input.pickup,
    delivery: input.delivery,
    pickupArea: input.pickupArea,
    deliveryArea: input.deliveryArea,
    amount: input.amount,
    currency: input.currency,
    weightKg: input.weightKg,
    shipmentType: input.shipmentType,
    vehicleType: input.vehicleType,
    urgencyLevel: input.urgencyLevel,
    roadDistanceMeters: input.roadDistanceMeters,
  };
  const pricing = await captureModelRun<QuoteRecommendationResult>(
    modelRuns,
    {
      step: "price_recommendation",
      modelType: "pricing_engine",
      modelName: "pricingAdvisor.recommendQuotePrice",
      modelVersion: null,
      inputPayload: pricingInput,
      outputPayloadForHash: (out) => ({
        recommendedAmount: out.recommendedAmount,
        minAmount: out.minAmount,
        maxAmount: out.maxAmount,
        confidence: out.confidence,
        source: out.source,
        modelVersion: out.modelVersion ?? null,
        datasetVersion: out.datasetVersion ?? null,
      }),
    },
    () => recommendQuotePrice(pricingInput)
  );
  const candidates = await captureModelRun<NearbyCarrierCandidate[]>(
    modelRuns,
    {
      step: "carrier_match_and_rank",
      modelType: "carrier_matching",
      modelName: "carrierMatch.findNearbyCarriers",
      modelVersion: null,
      inputPayload: { pickup: input.pickup, limit: 10 },
      outputPayloadForHash: (out) =>
        out.map((c) => ({
          carrierProfileId: c.carrierProfileId,
          ratingAverage: c.ratingAverage,
          ratingCount: c.ratingCount,
          distanceMeters: c.distanceMeters,
        })),
    },
    () => findNearbyCarriers(input.pickup, { limit: 10 })
  );
  const topCarriers = candidates.slice(0, topCarrierCount);
  const chosenAmount = Number.isFinite(input.amount) && input.amount > 0 ? input.amount : pricing.recommendedAmount;
  const events = [
    {
      step: "analyze_quote",
      message: "I analyzed your quote details and route requirements.",
      createdAt: new Date(),
    },
    {
      step: "match_carriers",
      message: `I found ${candidates.length} suitable carriers near ${input.pickupArea}.`,
      createdAt: new Date(),
    },
    {
      step: "rank_carriers",
      message: `I analyzed and shortlisted the top ${topCarriers.length} carrier matches for this quote.`,
      createdAt: new Date(),
    },
    {
      step: "ready_for_approval",
      message: "Do you want me to send this quote request to these carriers now?",
      createdAt: new Date(),
    },
  ];
  const session = await QuoteAssistantSession.create({
    customerProfileId: new Types.ObjectId(customerProfileId),
    quoteDraft: {
      pickup: input.pickup,
      delivery: input.delivery,
      pickupAt: input.pickupAt,
      deliveryAt: input.deliveryAt,
      pickupArea: input.pickupArea.trim(),
      deliveryArea: input.deliveryArea.trim(),
      originSummary: (input.originSummary ?? "").trim(),
      destinationSummary: (input.destinationSummary ?? "").trim(),
      cargoDescription: input.cargoDescription.trim(),
      weightKg: input.weightKg,
      shipmentType: input.shipmentType.trim(),
      vehicleType: input.vehicleType.trim(),
      urgencyLevel: input.urgencyLevel,
      amount: chosenAmount,
      currency: input.currency.toUpperCase(),
      status: "submitted",
    },
    recommendation: {
      recommendedAmount: pricing.recommendedAmount,
      minAmount: pricing.minAmount,
      maxAmount: pricing.maxAmount,
      confidence: pricing.confidence,
      rationale: pricing.rationale,
    },
    matchedCarriers: topCarriers.map((c) => ({
      carrierProfileId: new Types.ObjectId(c.carrierProfileId),
      userId: new Types.ObjectId(c.userId),
      companyName: c.companyName,
      contactName: c.contactName,
      vehicleHint: c.vehicleHint ?? null,
      distanceMeters: c.distanceMeters,
      ratingAverage: c.ratingAverage ?? null,
      ratingCount: c.ratingCount ?? null,
      address: {
        addressLine1: c.address.addressLine1,
        addressLine2: c.address.addressLine2 ?? null,
        city: c.address.city,
        stateOrRegion: c.address.stateOrRegion,
        postalCode: c.address.postalCode,
        country: c.address.country,
      },
      location: {
        lat: c.location.lat,
        lng: c.location.lng,
      },
    })),
    selectedCarrierProfileIds: topCarriers.map((c) => new Types.ObjectId(c.carrierProfileId)),
    status: "ready_for_approval",
    events,
    modelRuns,
    dispatchedQuoteId: null,
  });

  return {
    sessionId: String(session._id),
    recommendation: session.recommendation,
    matchedCarriers: session.matchedCarriers.map((c) => ({
      carrierProfileId: String(c.carrierProfileId),
      userId: String(c.userId),
      companyName: c.companyName,
      contactName: c.contactName,
      vehicleHint: c.vehicleHint ?? null,
      distanceMeters: c.distanceMeters,
      ratingAverage: c.ratingAverage ?? null,
      ratingCount: c.ratingCount ?? null,
      address: {
        addressLine1: c.address.addressLine1,
        addressLine2: c.address.addressLine2 ?? null,
        city: c.address.city,
        stateOrRegion: c.address.stateOrRegion,
        postalCode: c.address.postalCode,
        country: c.address.country,
      },
      location: {
        lat: c.location.lat,
        lng: c.location.lng,
      },
    })),
    events: session.events.map((e) => ({
      step: e.step,
      message: e.message,
      createdAt: e.createdAt.toISOString(),
    })),
  };
}

export async function approveQuoteAssistantSession(customerProfileId: string, sessionId: string, overrides: ApproveOverrides = {}) {
  if (!Types.ObjectId.isValid(sessionId)) {
    throw ApiError.badRequest("Invalid session id");
  }
  const session = await QuoteAssistantSession.findOne({
    _id: new Types.ObjectId(sessionId),
    customerProfileId: new Types.ObjectId(customerProfileId),
  }).exec();
  if (!session) {
    throw ApiError.notFound("AI assistant session not found");
  }
  if (session.status === "dispatched" && session.dispatchedQuoteId) {
    return { quoteId: String(session.dispatchedQuoteId), alreadyDispatched: true };
  }
  if (session.status !== "ready_for_approval") {
    throw ApiError.conflict("This session is not ready for approval.");
  }

  if (overrides.pickup) session.quoteDraft.pickup = overrides.pickup;
  if (overrides.delivery) session.quoteDraft.delivery = overrides.delivery;
  if (overrides.pickupAt) session.quoteDraft.pickupAt = overrides.pickupAt;
  if (overrides.deliveryAt) session.quoteDraft.deliveryAt = overrides.deliveryAt;
  if (typeof overrides.pickupArea === "string") session.quoteDraft.pickupArea = overrides.pickupArea.trim();
  if (typeof overrides.deliveryArea === "string") session.quoteDraft.deliveryArea = overrides.deliveryArea.trim();
  if (typeof overrides.originSummary === "string") session.quoteDraft.originSummary = overrides.originSummary.trim();
  if (typeof overrides.destinationSummary === "string") session.quoteDraft.destinationSummary = overrides.destinationSummary.trim();
  if (typeof overrides.cargoDescription === "string") session.quoteDraft.cargoDescription = overrides.cargoDescription.trim();
  if (typeof overrides.weightKg === "number" && Number.isFinite(overrides.weightKg)) session.quoteDraft.weightKg = overrides.weightKg;
  if (typeof overrides.shipmentType === "string") session.quoteDraft.shipmentType = overrides.shipmentType.trim();
  if (typeof overrides.vehicleType === "string") session.quoteDraft.vehicleType = overrides.vehicleType.trim();
  if (overrides.urgencyLevel) session.quoteDraft.urgencyLevel = overrides.urgencyLevel;
  if (typeof overrides.amount === "number" && Number.isFinite(overrides.amount)) session.quoteDraft.amount = overrides.amount;
  if (typeof overrides.currency === "string" && overrides.currency.trim()) session.quoteDraft.currency = overrides.currency.trim().toUpperCase();
  if (Array.isArray(overrides.notifyCarrierProfileIds)) {
    session.selectedCarrierProfileIds = overrides.notifyCarrierProfileIds
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
  }

  session.events.push({
    step: "dispatch_prepare",
    message: "I am preparing to send this quote to selected carriers. They will contact you shortly.",
    createdAt: new Date(),
  });

  const dispatchInput = {
    pickup: session.quoteDraft.pickup,
    delivery: session.quoteDraft.delivery,
    pickupAt: session.quoteDraft.pickupAt,
    deliveryAt: session.quoteDraft.deliveryAt,
    pickupArea: session.quoteDraft.pickupArea,
    deliveryArea: session.quoteDraft.deliveryArea,
    originSummary: session.quoteDraft.originSummary,
    destinationSummary: session.quoteDraft.destinationSummary,
    cargoDescription: session.quoteDraft.cargoDescription,
    weightKg: session.quoteDraft.weightKg,
    shipmentType: session.quoteDraft.shipmentType,
    vehicleType: session.quoteDraft.vehicleType,
    urgencyLevel: session.quoteDraft.urgencyLevel,
    amount: session.quoteDraft.amount,
    currency: session.quoteDraft.currency,
    status: "submitted" as const,
    notifyCarrierProfileIds: session.selectedCarrierProfileIds.map((id) => String(id)),
  };
  const modelRuns = session.modelRuns ?? [];
  const quote = await captureModelRun<{ id: string }>(
    modelRuns,
    {
      step: "dispatch_quote_create",
      modelType: "dispatch_orchestrator",
      modelName: "customerPortal.createMyQuote",
      modelVersion: null,
      inputPayload: dispatchInput,
      outputPayloadForHash: (out) => ({ quoteId: out.id }),
    },
    async () => {
      const out = await createMyQuote(customerProfileId, dispatchInput);
      return { id: out.id };
    }
  );
  session.modelRuns = modelRuns;

  session.status = "dispatched";
  session.dispatchedQuoteId = new Types.ObjectId(quote.id);
  session.events.push({
    step: "dispatch_complete",
    message: "Your quote is submitted successfully. Notifications were sent to selected carriers.",
    createdAt: new Date(),
  });
  await session.save();

  return { quoteId: quote.id, alreadyDispatched: false };
}

