import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { UserRole } from "../types/roles.js";
import * as shipmentTrackingService from "../services/shipmentTracking.service.js";
import type { TrackingViewerContext } from "../services/shipmentTracking.service.js";
import { carrierShipmentLocationBodySchema } from "../validators/shipmentTrackingSchemas.js";

function buildViewer(req: Request): TrackingViewerContext {
  const userId = req.userId;
  const role = req.userRole;
  if (!userId || !role) {
    throw ApiError.unauthorized();
  }
  if (role === UserRole.ADMIN) {
    return { role: UserRole.ADMIN, userId };
  }
  if (role === UserRole.CUSTOMER) {
    if (!req.customerProfileId) {
      throw ApiError.forbidden("Customer profile required");
    }
    return { role: UserRole.CUSTOMER, userId, customerProfileId: req.customerProfileId };
  }
  if (role === UserRole.CARRIER) {
    if (!req.carrierProfileId) {
      throw ApiError.forbidden("Carrier profile required");
    }
    return { role: UserRole.CARRIER, userId, carrierProfileId: req.carrierProfileId };
  }
  throw ApiError.forbidden("Unsupported role");
}

export const getShipmentTracking = asyncHandler(async (req: Request, res: Response) => {
  const viewer = buildViewer(req);
  const data = await shipmentTrackingService.getTrackingSnapshot(viewer, req.params.shipmentId);
  res.status(StatusCodes.OK).json(data);
});

export const postCarrierShipmentLocation = asyncHandler(async (req: Request, res: Response) => {
  if (!req.carrierProfileId) {
    throw ApiError.forbidden("Carrier profile required");
  }
  const body = carrierShipmentLocationBodySchema.parse(req.body);
  await shipmentTrackingService.recordCarrierLocationPing(req.carrierProfileId, req.params.shipmentId, body);
  res.status(StatusCodes.NO_CONTENT).send();
});
