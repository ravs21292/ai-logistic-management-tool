import { Types } from "mongoose";
import { Shipment } from "../models/Shipment.js";
import { ApiError } from "../utils/ApiError.js";
import { canCarrierStillRateShipper } from "./shipmentRatingVisibility.service.js";

function ensureShipmentId(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) {
    throw ApiError.badRequest("Invalid shipment id");
  }
  return new Types.ObjectId(id);
}

export async function rateShipperByCarrier(carrierProfileId: string, shipmentId: string, stars: number, comment?: string) {
  const sid = ensureShipmentId(shipmentId);
  const shipment = await Shipment.findById(sid).exec();
  if (!shipment) {
    throw ApiError.notFound("Shipment not found");
  }
  if (String(shipment.carrierProfileId) !== carrierProfileId) {
    throw ApiError.forbidden("Not your shipment");
  }
  if (!canCarrierStillRateShipper(shipment)) {
    throw ApiError.badRequest(
      "Rating window is closed for this shipment."
    );
  }
  if (shipment.carrierToShipperRating) {
    throw ApiError.conflict("You already submitted a rating for this shipment.");
  }
  if (shipment.carrierToShipperSkippedAt) {
    throw ApiError.badRequest("You chose not to leave feedback for this shipment.");
  }
  const trimmed = comment?.trim();
  shipment.carrierToShipperRating = {
    stars,
    ...(trimmed ? { comment: trimmed } : {}),
    ratedAt: new Date(),
  };
  await shipment.save();
}

export async function skipRateShipperByCarrier(carrierProfileId: string, shipmentId: string) {
  const sid = ensureShipmentId(shipmentId);
  const shipment = await Shipment.findById(sid).exec();
  if (!shipment) {
    throw ApiError.notFound("Shipment not found");
  }
  if (String(shipment.carrierProfileId) !== carrierProfileId) {
    throw ApiError.forbidden("Not your shipment");
  }
  if (!canCarrierStillRateShipper(shipment)) {
    throw ApiError.badRequest("Feedback window is closed for this shipment.");
  }
  if (shipment.carrierToShipperRating) {
    throw ApiError.badRequest("You already submitted a rating.");
  }
  if (shipment.carrierToShipperSkippedAt) {
    return;
  }
  shipment.carrierToShipperSkippedAt = new Date();
  await shipment.save();
}
