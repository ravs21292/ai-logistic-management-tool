import type { NextFunction, Request, Response } from "express";
import { CarrierProfile } from "../models/CarrierProfile.js";
import { ApiError } from "../utils/ApiError.js";
import { UserRole } from "../types/roles.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const attachCarrierProfile = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  if (req.userRole !== UserRole.CARRIER || !req.userId) {
    throw ApiError.forbidden("Carrier profile required");
  }
  const profile = await CarrierProfile.findOne({ userId: req.userId }).select("_id").lean().exec();
  if (!profile) {
    throw ApiError.forbidden("No carrier profile is linked to this account");
  }
  req.carrierProfileId = String(profile._id);
  next();
});
