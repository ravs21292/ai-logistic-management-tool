import { z } from "zod";
import { passwordSchema } from "./adminSchemas.js";

export const carrierSelfProfileSchema = z.object({
  companyName: z.string().trim().min(1).max(200).optional(),
  contactName: z.string().trim().min(1).max(200).optional(),
  phone: z.string().trim().min(5).max(40).optional(),
  email: z.string().email().max(320).optional(),
  dotNumber: z.string().trim().max(32).optional(),
  mcNumber: z.string().trim().max(32).optional(),
  insuranceProvider: z.string().trim().max(200).optional(),
  insurancePolicyNumber: z.string().trim().max(120).optional(),
  insuranceExpiryDate: z.coerce.date().optional(),
  addressLine1: z.string().trim().min(1).max(200).optional(),
  addressLine2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1).max(100).optional(),
  stateOrRegion: z.string().trim().min(1).max(100).optional(),
  postalCode: z.string().trim().min(1).max(20).optional(),
  country: z.string().trim().min(1).max(100).optional(),
  notes: z.string().trim().max(4000).optional(),
});

export const carrierChangePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: passwordSchema,
});

export const carrierQuoteSearchSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  /** Single text search across route labels and cargo (only within quotes already visible to this carrier). */
  search: z.string().trim().max(200).optional(),
  origin: z.string().trim().max(200).optional(),
  destination: z.string().trim().max(200).optional(),
  minAmount: z.coerce.number().nonnegative().optional(),
  maxAmount: z.coerce.number().nonnegative().optional(),
});

export const quoteChatSendSchema = z.object({
  message: z.string().trim().min(1).max(4000),
});

export const createDealRequestSchema = z.object({
  agreedPrice: z.coerce.number().nonnegative(),
  currency: z.string().trim().min(3).max(8).default("USD"),
  routeSummary: z.string().trim().min(1).max(1000),
  truckNumberPlate: z.string().trim().min(1).max(64),
  driverName: z.string().trim().min(1).max(200),
});

export const customerDealDecisionSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  note: z.string().trim().max(2000).optional(),
});

export const carrierRateShipperBodySchema = z.object({
  stars: z.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).optional(),
});

export const carrierRoutePreviewQuerySchema = z
  .object({
    pickupLat: z.coerce.number().finite().gte(-90).lte(90),
    pickupLng: z.coerce.number().finite().gte(-180).lte(180),
    deliveryLat: z.coerce.number().finite().gte(-90).lte(90),
    deliveryLng: z.coerce.number().finite().gte(-180).lte(180),
    pickupAt: z.string().trim().datetime().optional(),
  })
  .strict();

export const carrierShipmentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(200).optional(),
});
