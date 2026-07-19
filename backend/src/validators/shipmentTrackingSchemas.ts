import { z } from "zod";

export const carrierShipmentLocationBodySchema = z.object({
  lat: z.number().gte(-90).lte(90),
  lng: z.number().gte(-180).lte(180),
  accuracy: z.number().nonnegative().optional(),
  /** `gps` from device; `manual` from map pin or typed coords. */
  source: z.enum(["gps", "manual"]).default("gps"),
});

export type CarrierShipmentLocationBody = z.infer<typeof carrierShipmentLocationBodySchema>;
