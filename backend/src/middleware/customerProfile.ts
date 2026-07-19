import type { NextFunction, Request, Response } from "express";
import { CustomerProfile } from "../models/CustomerProfile.js";
import { ApiError } from "../utils/ApiError.js";
import { UserRole } from "../types/roles.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const attachCustomerProfile = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  if (req.userRole !== UserRole.CUSTOMER || !req.userId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const profile = await CustomerProfile.findOne({ userId: req.userId }).select("_id").lean().exec();
  if (!profile) {
    throw ApiError.forbidden("No shipper profile is linked to this account");
  }
  req.customerProfileId = String(profile._id);
  next();
});
