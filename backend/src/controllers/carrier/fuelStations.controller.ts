import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { z } from "zod";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ApiError } from "../../utils/ApiError.js";
import { UserRole } from "../../types/roles.js";
import * as shipmentTrackingService from "../../services/shipmentTracking.service.js";
import * as fuelStationsService from "../../services/fuelStations.service.js";

const querySchema = z.object({
  radiusMeters: z.coerce.number().int().min(300).max(5000).optional().default(2500),
  sampleSpacingMeters: z.coerce.number().int().min(3000).max(40000).optional().default(15000),
});

export const getFuelStationsForShipment = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) throw ApiError.unauthorized();
  if (!req.carrierProfileId) throw ApiError.forbidden("Carrier profile required");

  const q = querySchema.parse(req.query);
  const viewer: shipmentTrackingService.TrackingViewerContext = {
    role: UserRole.CARRIER,
    userId: req.userId,
    carrierProfileId: req.carrierProfileId,
  };

  // Reuse the existing access control and route resolution.
  const snap = await shipmentTrackingService.getTrackingSnapshot(viewer, req.params.shipmentId);

  const route =
    snap.plannedRoadRoute?.geometry && snap.plannedRoadRoute.geometry.length > 1
      ? snap.plannedRoadRoute.geometry
      : snap.plannedRoute
        ? [snap.plannedRoute.pickup, snap.plannedRoute.delivery]
        : [];

  const cacheKey = `ship:${snap.shipmentId}:r${q.radiusMeters}:s${q.sampleSpacingMeters}`;

  const result = await fuelStationsService.findFuelStationsNearRoute({
    route,
    radiusMeters: q.radiusMeters,
    sampleSpacingMeters: q.sampleSpacingMeters,
    cacheKey,
  });

  res.status(StatusCodes.OK).json({
    items: result.items,
    cached: result.cached,
  });
});

