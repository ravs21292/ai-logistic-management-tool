import { z } from "zod";

export const quoteOrchestrationStartSchema = z.object({
  threadId: z.string().min(1),
  rawMessage: z.string().min(3).max(4000),
});

export const quoteOrchestrationRunParamsSchema = z.object({
  runId: z.string().min(1),
});

/** Voice mode: finish a quote entirely server-side from confirmed advisor state. */
export const quoteOrchestrationAutoSchema = z.object({
  threadId: z.string().min(1),
});

export const quoteOrchestrationPlannerSchema = z.object({
  quoteType: z.enum(["normal", "urgent"]),
});

export const quoteOrchestrationLaneSchema = z.object({
  pickupArea: z.string().min(3).max(500),
  deliveryArea: z.string().min(3).max(500),
  pickupAt: z.string().min(1),
  pickup: z.object({ lat: z.number(), lng: z.number() }).optional(),
  delivery: z.object({ lat: z.number(), lng: z.number() }).optional(),
});

export const quoteOrchestrationResumeSchema = z.object({
  action: z.enum(["approve", "cancel"]),
  overrides: z
    .object({
      pickup: z.object({ lat: z.number(), lng: z.number() }).optional(),
      delivery: z.object({ lat: z.number(), lng: z.number() }).optional(),
      pickupAt: z.string().optional(),
      deliveryAt: z.string().optional(),
      pickupArea: z.string().optional(),
      deliveryArea: z.string().optional(),
      cargoDescription: z.string().optional(),
      weightKg: z.number().positive().optional(),
      shipmentType: z.string().optional(),
      vehicleType: z.string().optional(),
      urgencyLevel: z.enum(["low", "normal", "high", "critical"]).optional(),
      amount: z.number().nonnegative().optional(),
      currency: z.string().optional(),
      notifyCarrierProfileIds: z.array(z.string()).optional(),
    })
    .optional(),
});
