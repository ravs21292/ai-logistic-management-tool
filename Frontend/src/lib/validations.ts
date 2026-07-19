import { z } from "zod";

const QUOTE_TIME_PAST_GRACE_MS = 60_000;

export const passwordSchema = z
  .string()
  .min(12)
  .max(128)
  .regex(/[A-Z]/, "Need uppercase letter")
  .regex(/[a-z]/, "Need lowercase letter")
  .regex(/[0-9]/, "Need a digit")
  .regex(/[^A-Za-z0-9]/, "Need a special character");

export const customerCreateSchema = z.object({
  email: z.string().email(),
  password: passwordSchema,
  companyName: z.string().min(1).max(200),
  contactName: z.string().min(1).max(200),
  phone: z.string().min(5).max(40),
  addressLine1: z.string().min(1).max(200),
  addressLine2: z.string().max(200).optional().or(z.literal("")),
  city: z.string().min(1).max(100),
  stateOrRegion: z.string().min(1).max(100),
  postalCode: z.string().min(1).max(20),
  country: z.string().min(1).max(100),
  taxId: z.string().max(64).optional().or(z.literal("")),
  notes: z.string().max(4000).optional().or(z.literal("")),
});

export const customerUpdateSchema = customerCreateSchema.partial().extend({
  password: passwordSchema.optional().or(z.literal("")),
  isActive: z.boolean().optional(),
});

const carrierBaseSchema = z.object({
  email: z.string().email(),
  password: passwordSchema,
  companyName: z.string().min(1).max(200),
  contactName: z.string().min(1).max(200),
  phone: z.string().min(5).max(40),
  dotNumber: z.string().max(32).optional().or(z.literal("")),
  mcNumber: z.string().max(32).optional().or(z.literal("")),
  insuranceProvider: z.string().max(200).optional().or(z.literal("")),
  insurancePolicyNumber: z.string().max(120).optional().or(z.literal("")),
  insuranceExpiryDate: z.string().optional().or(z.literal("")),
  addressLine1: z.string().min(1).max(200),
  addressLine2: z.string().max(200).optional().or(z.literal("")),
  city: z.string().min(1).max(100),
  stateOrRegion: z.string().min(1).max(100),
  postalCode: z.string().min(1).max(20),
  country: z.string().min(1).max(100),
  baseLat: z.string().optional().or(z.literal("")),
  baseLng: z.string().optional().or(z.literal("")),
  notes: z.string().max(4000).optional().or(z.literal("")),
});

function validateCarrierBaseLocationFields(
  d: { baseLat?: string; baseLng?: string },
  ctx: z.RefinementCtx
) {
  const hasLat = Boolean(d.baseLat && d.baseLat.trim().length > 0);
  const hasLng = Boolean(d.baseLng && d.baseLng.trim().length > 0);
  if (hasLat !== hasLng) {
    ctx.addIssue({
      code: "custom",
      message: "Provide both base latitude and longitude",
      path: hasLat ? ["baseLng"] : ["baseLat"],
    });
    return;
  }
  if (!hasLat || !hasLng) return;
  const lat = Number(d.baseLat);
  const lng = Number(d.baseLng);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    ctx.addIssue({ code: "custom", message: "Latitude must be between -90 and 90", path: ["baseLat"] });
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    ctx.addIssue({ code: "custom", message: "Longitude must be between -180 and 180", path: ["baseLng"] });
  }
}

export const carrierCreateSchema = carrierBaseSchema.superRefine((d, ctx) => {
  validateCarrierBaseLocationFields(d, ctx);
});

export const carrierUpdateSchema = carrierBaseSchema
  .partial()
  .extend({
  password: passwordSchema.optional().or(z.literal("")),
  isActive: z.boolean().optional(),
  })
  .superRefine((d, ctx) => {
    validateCarrierBaseLocationFields(d, ctx);
  });

const quoteLatLngSchema = z.object({
  lat: z.number().gte(-90).lte(90),
  lng: z.number().gte(-180).lte(180),
});

function parseDateTimeLike(value: string): Date | null {
  const trimmed = value.trim();
  const localPicker = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (localPicker) {
    const year = Number(localPicker[1]);
    const month = Number(localPicker[2]);
    const day = Number(localPicker[3]);
    const hour = Number(localPicker[4]);
    const minute = Number(localPicker[5]);
    const d = new Date(year, month - 1, day, hour, minute, 0, 0);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const isoDate = new Date(trimmed);
  if (!Number.isNaN(isoDate.getTime())) return isoDate;
  const m = trimmed.match(
    /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:,)?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i
  );
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  let hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = m[6] ? Number(m[6]) : 0;
  const meridian = m[7]?.toUpperCase() ?? null;
  if (meridian === "PM" && hour < 12) hour += 12;
  if (meridian === "AM" && hour === 12) hour = 0;
  const d = new Date(year, month - 1, day, hour, minute, second, 0);
  return Number.isNaN(d.getTime()) ? null : d;
}

export const shipperQuoteCreateSchema = z
  .object({
    pickup: quoteLatLngSchema.optional(),
    delivery: quoteLatLngSchema.optional(),
    pickupAt: z.string().min(1, "Pickup date and time required"),
    deliveryAt: z.string().min(1, "Delivery date and time required"),
    pickupArea: z.string().trim().min(1, "Pickup city or region is required").max(200),
    deliveryArea: z.string().trim().min(1, "Delivery city or region is required").max(200),
    originSummary: z.string().trim().max(500).default(""),
    destinationSummary: z.string().trim().max(500).default(""),
    weightKg: z
      .string()
      .min(1, "Weight (kg) is required")
      .refine((s) => {
        const n = Number(s);
        return !Number.isNaN(n) && n > 0 && n <= 100_000;
      }, "Enter a valid weight in kg (greater than 0)")
      .transform((s) => Number(s)),
    shipmentType: z.string().trim().min(1, "Shipment type is required").max(120),
    vehicleType: z.string().trim().min(1, "Vehicle type is required").max(120),
    urgencyLevel: z.enum(["low", "normal", "high", "critical"], { message: "Select urgency" }),
    cargoDescription: z.string().trim().min(1).max(2000),
    amount: z
      .string()
      .min(1, "Amount required")
      .refine((s) => {
        const n = Number(s);
        return !Number.isNaN(n) && n >= 0;
      }, "Enter a valid non-negative amount")
      .transform((s) => Number(s)),
    currency: z.string().trim().min(3).max(8).default("USD"),
    status: z.enum(["draft", "submitted"]).optional(),
    notifyCarrierProfileIds: z.array(z.string().length(24)).max(100).optional(),
  })
  .refine((d) => d.pickup != null, { message: "Set pickup on the map", path: ["pickup"] })
  .refine((d) => d.delivery != null, { message: "Set delivery on the map", path: ["delivery"] })
  .refine((d) => parseDateTimeLike(d.pickupAt) != null && parseDateTimeLike(d.deliveryAt) != null, {
    message: "Enter valid pickup and delivery times",
    path: ["pickupAt"],
  })
  .refine((d) => (parseDateTimeLike(d.pickupAt)?.getTime() ?? 0) >= Date.now() - QUOTE_TIME_PAST_GRACE_MS, {
    message: "Pickup must be a future date/time",
    path: ["pickupAt"],
  })
  .refine((d) => (parseDateTimeLike(d.deliveryAt)?.getTime() ?? 0) >= Date.now() - QUOTE_TIME_PAST_GRACE_MS, {
    message: "Delivery must be a future date/time",
    path: ["deliveryAt"],
  })
  .refine((d) => (parseDateTimeLike(d.deliveryAt)?.getTime() ?? -1) >= (parseDateTimeLike(d.pickupAt)?.getTime() ?? 0), {
    message: "Delivery must be on or after pickup",
    path: ["deliveryAt"],
  });

export const shipperQuoteUpdateSchema = z
  .object({
    pickupArea: z.string().trim().min(1).max(200).optional(),
    deliveryArea: z.string().trim().min(1).max(200).optional(),
    originSummary: z.string().trim().max(500).optional(),
    destinationSummary: z.string().trim().max(500).optional(),
    pickup: quoteLatLngSchema.optional(),
    delivery: quoteLatLngSchema.optional(),
    pickupAt: z.string().optional(),
    deliveryAt: z.string().optional(),
    cargoDescription: z.string().trim().min(1).max(2000).optional(),
    amount: z
      .string()
      .optional()
      .refine(
        (s) => s === undefined || s === "" || (!Number.isNaN(Number(s)) && Number(s) >= 0),
        "Invalid amount"
      )
      .transform((s) => (s === undefined || s === "" ? undefined : Number(s))),
    currency: z.string().trim().min(3).max(8).optional(),
    weightKg: z
      .string()
      .optional()
      .refine(
        (s) => s === undefined || s === "" || (!Number.isNaN(Number(s)) && Number(s) > 0 && Number(s) <= 100_000),
        "Invalid weight"
      )
      .transform((s) => (s === undefined || s === "" ? undefined : Number(s))),
    shipmentType: z.string().trim().min(1).max(120).optional(),
    vehicleType: z.string().trim().min(1).max(120).optional(),
    urgencyLevel: z.enum(["low", "normal", "high", "critical"]).optional(),
  })
  .refine(
    (d) =>
      [
        d.pickupArea,
        d.deliveryArea,
        d.originSummary,
        d.destinationSummary,
        d.pickup,
        d.delivery,
        d.pickupAt,
        d.deliveryAt,
        d.cargoDescription,
        d.amount,
        d.currency,
        d.weightKg,
        d.shipmentType,
        d.vehicleType,
        d.urgencyLevel,
      ].some((v) => v !== undefined),
    { message: "Change at least one field", path: ["originSummary"] }
  )
  .refine(
    (d) => {
      const hasP = d.pickupAt !== undefined && d.pickupAt.trim() !== "";
      const hasD = d.deliveryAt !== undefined && d.deliveryAt.trim() !== "";
      if (!hasP && !hasD) return true;
      if (hasP !== hasD) return false;
      if (!hasP) return true;
      return (
        !Number.isNaN(Date.parse(d.pickupAt!.trim())) &&
        !Number.isNaN(Date.parse(d.deliveryAt!.trim())) &&
        new Date(d.deliveryAt!.trim()).getTime() >= new Date(d.pickupAt!.trim()).getTime()
      );
    },
    { message: "Enter valid pickup and delivery times (delivery on or after pickup)", path: ["deliveryAt"] }
  );

export const shipperProfileSelfSchema = z.object({
  companyName: z.string().trim().min(1).max(200).optional(),
  contactName: z.string().trim().min(1).max(200).optional(),
  phone: z.string().trim().min(5).max(40).optional(),
  email: z.string().email().max(320).optional(),
  addressLine1: z.string().trim().min(1).max(200).optional(),
  addressLine2: z.string().trim().max(200).optional().or(z.literal("")),
  city: z.string().trim().min(1).max(100).optional(),
  stateOrRegion: z.string().trim().min(1).max(100).optional(),
  postalCode: z.string().trim().min(1).max(20).optional(),
  country: z.string().trim().min(1).max(100).optional(),
  taxId: z.string().trim().max(64).optional().or(z.literal("")),
  notes: z.string().trim().max(4000).optional().or(z.literal("")),
});

export const shipperChangePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: passwordSchema,
});

export const quoteReasonSchema = z.object({
  reason: z.string().trim().min(10).max(4000),
});

export const quoteEditRequestFormSchema = quoteReasonSchema.extend({
  requestedChangesText: z.string().trim().max(4000).optional().or(z.literal("")),
});
