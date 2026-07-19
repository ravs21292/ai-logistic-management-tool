import { z } from "zod";
import { QuoteStatus } from "../models/Quote.js";
import { ShipmentStatus } from "../models/Shipment.js";
import { TruckStatus } from "../models/Truck.js";

const quoteStatusEnum = z.enum(
  Object.values(QuoteStatus) as [string, ...string[]]
);
const shipmentStatusEnum = z.enum(
  Object.values(ShipmentStatus) as [string, ...string[]]
);

export const passwordSchema = z
  .string()
  .min(12, "Password must be at least 12 characters")
  .max(128)
  .regex(/[A-Z]/, "Password must contain an uppercase letter")
  .regex(/[a-z]/, "Password must contain a lowercase letter")
  .regex(/[0-9]/, "Password must contain a digit")
  .regex(/[^A-Za-z0-9]/, "Password must contain a special character");

export const createCustomerBodySchema = z.object({
  email: z.string().email().max(320),
  password: passwordSchema,
  companyName: z.string().trim().min(1).max(200),
  contactName: z.string().trim().min(1).max(200),
  phone: z.string().trim().min(5).max(40),
  addressLine1: z.string().trim().min(1).max(200),
  addressLine2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1).max(100),
  stateOrRegion: z.string().trim().min(1).max(100),
  postalCode: z.string().trim().min(1).max(20),
  country: z.string().trim().min(1).max(100),
  taxId: z.string().trim().max(64).optional(),
  notes: z.string().trim().max(4000).optional(),
});

export const updateCustomerBodySchema = createCustomerBodySchema
  .partial()
  .extend({
    password: passwordSchema.optional(),
    isActive: z.boolean().optional(),
  });

export const createCarrierBodySchema = z.object({
  email: z.string().email().max(320),
  password: passwordSchema,
  companyName: z.string().trim().min(1).max(200),
  contactName: z.string().trim().min(1).max(200),
  phone: z.string().trim().min(5).max(40),
  dotNumber: z.string().trim().max(32).optional(),
  mcNumber: z.string().trim().max(32).optional(),
  insuranceProvider: z.string().trim().max(200).optional(),
  insurancePolicyNumber: z.string().trim().max(120).optional(),
  insuranceExpiryDate: z.coerce.date().optional(),
  addressLine1: z.string().trim().min(1).max(200),
  addressLine2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1).max(100),
  stateOrRegion: z.string().trim().min(1).max(100),
  postalCode: z.string().trim().min(1).max(20),
  country: z.string().trim().min(1).max(100),
  baseLocation: z
    .object({
      lat: z.number().gte(-90).lte(90),
      lng: z.number().gte(-180).lte(180),
    })
    .optional(),
  notes: z.string().trim().max(4000).optional(),
});

export const updateCarrierBodySchema = createCarrierBodySchema
  .partial()
  .extend({
    password: passwordSchema.optional(),
    isActive: z.boolean().optional(),
  });

export const carrierAddressGeocodeBodySchema = z.object({
  addressLine1: z.string().trim().min(1).max(200),
  addressLine2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1).max(100),
  stateOrRegion: z.string().trim().min(1).max(100),
  postalCode: z.string().trim().min(1).max(20),
  country: z.string().trim().min(1).max(100),
});

export const createTruckBodySchema = z.object({
  vin: z.string().trim().min(5).max(32),
  licensePlate: z.string().trim().min(2).max(24),
  truckType: z.string().trim().min(1).max(120),
  capacityWeightKg: z.coerce.number().nonnegative(),
  yearManufactured: z.coerce.number().int().min(1980).max(2100),
  status: z.enum([TruckStatus.ACTIVE, TruckStatus.MAINTENANCE, TruckStatus.INACTIVE]).optional(),
  notes: z.string().trim().max(2000).optional(),
});

export const updateTruckBodySchema = createTruckBodySchema.partial();

export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(200).optional(),
});

export const quoteTrendQuerySchema = z.object({
  period: z.enum(["week", "month", "year"]),
});

export const portalSignupTrendQuerySchema = z.object({
  granularity: z.enum(["day", "week", "month", "year"]),
});

const adminQuoteLatLngPointSchema = z.object({
  lat: z.number().gte(-90).lte(90),
  lng: z.number().gte(-180).lte(180),
});

export const createQuoteBodySchema = z.object({
  customerProfileId: z.string().length(24),
  carrierProfileId: z.string().length(24).optional(),
  pickup: adminQuoteLatLngPointSchema.optional(),
  delivery: adminQuoteLatLngPointSchema.optional(),
  pickupAt: z.coerce.date().optional(),
  deliveryAt: z.coerce.date().optional(),
  pickupArea: z.string().trim().max(200).optional(),
  deliveryArea: z.string().trim().max(200).optional(),
  originSummary: z.string().trim().max(500).default(""),
  destinationSummary: z.string().trim().max(500).default(""),
  cargoDescription: z.string().trim().min(1).max(2000),
  amount: z.coerce.number().nonnegative(),
  currency: z.string().trim().min(3).max(8).default("USD"),
  status: quoteStatusEnum.optional(),
  receivedAt: z.coerce.date().optional(),
}).superRefine((val, ctx) => {
  const hasPins = Boolean(val.pickup && val.delivery);
  const hasText = val.originSummary.trim().length > 0 && val.destinationSummary.trim().length > 0;
  if (!hasPins && !hasText) {
    ctx.addIssue({
      code: "custom",
      message: "Provide pickup+delivery map coordinates, or both origin and destination address summaries.",
      path: ["originSummary"],
    });
  }
});

export const createShipmentBodySchema = z.object({
  quoteId: z.string().length(24).optional(),
  customerProfileId: z.string().length(24),
  carrierProfileId: z.string().length(24),
  referenceCode: z.string().trim().min(4).max(64).optional(),
  status: shipmentStatusEnum.optional(),
  revenue: z.coerce.number().nonnegative(),
  currency: z.string().trim().min(3).max(8).default("USD"),
  startedAt: z.coerce.date().optional(),
  completedAt: z.coerce.date().optional(),
});
