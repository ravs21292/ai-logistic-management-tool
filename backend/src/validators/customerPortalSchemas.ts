import { z } from "zod";
import { passwordSchema } from "./adminSchemas.js";

const QUOTE_TIME_PAST_GRACE_MS = 60_000;

const quoteLatLngPointSchema = z.object({
  lat: z.number().gte(-90).lte(90),
  lng: z.number().gte(-180).lte(180),
});

/** Query params for GET …/geocode/reverse (map pin → city/region label). */
export const customerReverseGeocodeQuerySchema = z.object({
  lat: z.coerce.number().finite().gte(-90).lte(90),
  lng: z.coerce.number().finite().gte(-180).lte(180),
});

/** Query params for GET …/geocode/forward (address text → coordinates). */
export const customerForwardGeocodeQuerySchema = z.object({
  q: z.string().trim().min(2).max(240),
});

export const customerRoutePreviewQuerySchema = z
  .object({
    pickupLat: z.coerce.number().finite().gte(-90).lte(90),
    pickupLng: z.coerce.number().finite().gte(-180).lte(180),
    deliveryLat: z.coerce.number().finite().gte(-90).lte(90),
    deliveryLng: z.coerce.number().finite().gte(-180).lte(180),
    pickupAt: z.string().trim().datetime().optional(),
  })
  .strict();

export const customerNearbyCarriersQuerySchema = z
  .object({
    pickupLat: z.coerce.number().finite().gte(-90).lte(90),
    pickupLng: z.coerce.number().finite().gte(-180).lte(180),
    radiusKm: z.coerce.number().positive().max(500).optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
  })
  .strict();

export const customerSelfProfileSchema = z.object({
  companyName: z.string().trim().min(1).max(200).optional(),
  contactName: z.string().trim().min(1).max(200).optional(),
  phone: z.string().trim().min(5).max(40).optional(),
  email: z.string().email().max(320).optional(),
  addressLine1: z.string().trim().min(1).max(200).optional(),
  addressLine2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1).max(100).optional(),
  stateOrRegion: z.string().trim().min(1).max(100).optional(),
  postalCode: z.string().trim().min(1).max(20).optional(),
  country: z.string().trim().min(1).max(100).optional(),
  taxId: z.string().trim().max(64).optional(),
  notes: z.string().trim().max(4000).optional(),
});

export const customerChangePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: passwordSchema,
});

export const customerCreateQuoteSchema = z
  .object({
    pickup: quoteLatLngPointSchema,
    delivery: quoteLatLngPointSchema,
    pickupAt: z.coerce.date(),
    deliveryAt: z.coerce.date(),
    /** Where freight is picked up (shown in quote lists), e.g. "Brampton, ON". */
    pickupArea: z.string().trim().min(1).max(200),
    /** Where freight is delivered (shown in quote lists), e.g. "Toronto, ON". */
    deliveryArea: z.string().trim().min(1).max(200),
    /** Optional human-readable pickup notes (e.g. dock #). */
    originSummary: z.string().trim().max(500).default(""),
    /** Optional human-readable delivery notes. */
    destinationSummary: z.string().trim().max(500).default(""),
    cargoDescription: z.string().trim().min(1).max(2000),
    weightKg: z.coerce.number().positive().max(100_000),
    shipmentType: z.string().trim().min(1).max(120),
    vehicleType: z.string().trim().min(1).max(120),
    urgencyLevel: z.enum(["low", "normal", "high", "critical"]),
    amount: z.coerce.number().nonnegative(),
    currency: z.string().trim().min(3).max(8).default("USD"),
    status: z.enum(["draft", "submitted"]).optional(),
    notifyCarrierProfileIds: z.array(z.string().length(24)).max(100).optional(),
  })
  .refine((d) => d.pickupAt.getTime() >= Date.now() - QUOTE_TIME_PAST_GRACE_MS, {
    message: "Pickup must be a future date/time",
    path: ["pickupAt"],
  })
  .refine((d) => d.deliveryAt.getTime() >= Date.now() - QUOTE_TIME_PAST_GRACE_MS, {
    message: "Delivery must be a future date/time",
    path: ["deliveryAt"],
  })
  .refine((d) => d.deliveryAt.getTime() >= d.pickupAt.getTime(), {
    message: "Delivery must be on or after pickup",
    path: ["deliveryAt"],
  });

export const customerUpdateQuoteSchema = z
  .object({
    pickupArea: z.string().trim().min(1).max(200).optional(),
    deliveryArea: z.string().trim().min(1).max(200).optional(),
    originSummary: z.string().trim().max(500).optional(),
    destinationSummary: z.string().trim().max(500).optional(),
    pickup: quoteLatLngPointSchema.optional(),
    delivery: quoteLatLngPointSchema.optional(),
    pickupAt: z.coerce.date().optional(),
    deliveryAt: z.coerce.date().optional(),
    cargoDescription: z.string().trim().min(1).max(2000).optional(),
    weightKg: z.coerce.number().positive().max(100_000).optional(),
    shipmentType: z.string().trim().min(1).max(120).optional(),
    vehicleType: z.string().trim().min(1).max(120).optional(),
    urgencyLevel: z.enum(["low", "normal", "high", "critical"]).optional(),
    amount: z.coerce.number().nonnegative().optional(),
    currency: z.string().trim().min(3).max(8).optional(),
  })
  .superRefine((d, ctx) => {
    if (d.pickupAt && d.pickupAt.getTime() < Date.now() - QUOTE_TIME_PAST_GRACE_MS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Pickup must be a future date/time",
        path: ["pickupAt"],
      });
    }
    if (d.deliveryAt && d.deliveryAt.getTime() < Date.now() - QUOTE_TIME_PAST_GRACE_MS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Delivery must be a future date/time",
        path: ["deliveryAt"],
      });
    }
  });

export const quoteRequestReasonSchema = z.object({
  reason: z.string().trim().min(10).max(4000),
});

export const quoteEditRequestBodySchema = quoteRequestReasonSchema.extend({
  requestedChanges: z.record(z.string(), z.unknown()).optional(),
});

export const adminRejectRequestSchema = z.object({
  adminNote: z.string().trim().max(2000).optional(),
});

export const confirmQuoteCompleteBodySchema = z.object({
  rateCarrier: z
    .object({
      stars: z.number().int().min(1).max(5),
      comment: z.string().trim().max(2000).optional(),
    })
    .optional(),
});

export const adminApplyQuoteEditSchema = z.object({
  pickupArea: z.string().trim().max(200).optional(),
  deliveryArea: z.string().trim().max(200).optional(),
  originSummary: z.string().trim().min(1).max(500).optional(),
  destinationSummary: z.string().trim().min(1).max(500).optional(),
  cargoDescription: z.string().trim().min(1).max(2000).optional(),
  amount: z.coerce.number().nonnegative().optional(),
  currency: z.string().trim().min(3).max(8).optional(),
  status: z
    .enum(["draft", "submitted", "quoted", "accepted", "completed", "rejected", "expired", "cancelled"])
    .optional(),
  adminNote: z.string().trim().max(2000).optional(),
});
