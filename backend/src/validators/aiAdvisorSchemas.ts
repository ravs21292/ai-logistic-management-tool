import { z } from "zod";

const quoteLatLngPointSchema = z.object({
  lat: z.number().gte(-90).lte(90),
  lng: z.number().gte(-180).lte(180),
});

export const aiQuoteRecommendationSchema = z.object({
  pickup: quoteLatLngPointSchema,
  delivery: quoteLatLngPointSchema,
  pickupArea: z.string().trim().min(1).max(200),
  deliveryArea: z.string().trim().min(1).max(200),
  amount: z.coerce.number().nonnegative(),
  currency: z.string().trim().min(3).max(8).default("USD"),
  weightKg: z.coerce.number().positive().max(100_000),
  shipmentType: z.string().trim().min(1).max(120),
  vehicleType: z.string().trim().min(1).max(120),
  urgencyLevel: z.enum(["low", "normal", "high", "critical"]),
  /** Planned road distance from the client’s routing preview (e.g. Mapbox), in meters. When set, AI uses this instead of great-circle distance. */
  roadDistanceMeters: z.coerce.number().positive().max(2_000_000).optional(),
});

export const aiQuoteMatchingAssistSchema = aiQuoteRecommendationSchema.extend({
  topCarrierCount: z.coerce.number().int().min(1).max(10).default(5),
});

export const aiQuoteAssistantRunSchema = aiQuoteMatchingAssistSchema.extend({
  originSummary: z.string().trim().max(500).default(""),
  destinationSummary: z.string().trim().max(500).default(""),
  cargoDescription: z.string().trim().min(1).max(2000),
  pickupAt: z.coerce.date(),
  deliveryAt: z.coerce.date(),
});

export const aiQuoteAssistantSessionParamsSchema = z.object({
  sessionId: z.string().trim().length(24),
});

export const aiQuoteAssistantApproveSchema = z
  .object({
    pickup: quoteLatLngPointSchema.optional(),
    delivery: quoteLatLngPointSchema.optional(),
    pickupAt: z.coerce.date().optional(),
    deliveryAt: z.coerce.date().optional(),
    pickupArea: z.string().trim().min(1).max(200).optional(),
    deliveryArea: z.string().trim().min(1).max(200).optional(),
    originSummary: z.string().trim().max(500).optional(),
    destinationSummary: z.string().trim().max(500).optional(),
    cargoDescription: z.string().trim().min(1).max(2000).optional(),
    weightKg: z.coerce.number().positive().max(100_000).optional(),
    shipmentType: z.string().trim().min(1).max(120).optional(),
    vehicleType: z.string().trim().min(1).max(120).optional(),
    urgencyLevel: z.enum(["low", "normal", "high", "critical"]).optional(),
    amount: z.coerce.number().nonnegative().optional(),
    currency: z.string().trim().min(3).max(8).optional(),
    notifyCarrierProfileIds: z.array(z.string().length(24)).max(100).optional(),
  })
  .strict();

export const aiDealEvaluationParamsSchema = z.object({
  requestId: z.string().trim().min(1),
});

export const aiQuoteBidsComparisonParamsSchema = z.object({
  quoteId: z.string().trim().min(1),
});

