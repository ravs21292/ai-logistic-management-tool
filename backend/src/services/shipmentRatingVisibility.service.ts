import type { IShipment, ShipmentRatingEntry } from "../models/Shipment.js";
import { env } from "../config/env.js";

const MS_PER_HOUR = 60 * 60 * 1000;

type MaybeDate = Date | string | null | undefined;

function toDate(value: MaybeDate): Date | null {
  if (!value) return null;
  const dt = value instanceof Date ? value : new Date(value);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export function hasRatingResponse(
  rating: ShipmentRatingEntry | null | undefined,
  skippedAt: MaybeDate
): boolean {
  return Boolean(rating) || Boolean(toDate(skippedAt));
}

function responseComplete(shipment: {
  carrierToShipperRating?: ShipmentRatingEntry | null;
  carrierToShipperSkippedAt?: MaybeDate;
  shipperToCarrierRating?: ShipmentRatingEntry | null;
  shipperToCarrierSkippedAt?: MaybeDate;
}) {
  return (
    hasRatingResponse(shipment.carrierToShipperRating, shipment.carrierToShipperSkippedAt) &&
    hasRatingResponse(shipment.shipperToCarrierRating, shipment.shipperToCarrierSkippedAt)
  );
}

export function getRatingRevealAt(shipment: { deliveredAt?: MaybeDate; createdAt?: MaybeDate }): Date {
  const delivered = toDate(shipment.deliveredAt);
  const fallback = toDate(shipment.createdAt) ?? new Date();
  const base = delivered ?? fallback;
  return new Date(base.getTime() + env.SHIPMENT_RATING_REVEAL_HOURS * MS_PER_HOUR);
}

export function isRatingRevealed(
  shipment: {
    deliveredAt?: MaybeDate;
    createdAt?: MaybeDate;
    carrierToShipperRating?: ShipmentRatingEntry | null;
    carrierToShipperSkippedAt?: MaybeDate;
    shipperToCarrierRating?: ShipmentRatingEntry | null;
    shipperToCarrierSkippedAt?: MaybeDate;
  },
  now = new Date()
): boolean {
  if (responseComplete(shipment)) {
    return true;
  }
  return now.getTime() >= getRatingRevealAt(shipment).getTime();
}

export function canCarrierStillRateShipper(shipment: Pick<IShipment, "status" | "deliveredAt" | "createdAt" | "carrierToShipperRating" | "carrierToShipperSkippedAt">): boolean {
  if (shipment.status !== "delivered") {
    return false;
  }
  if (hasRatingResponse(shipment.carrierToShipperRating, shipment.carrierToShipperSkippedAt)) {
    return false;
  }
  return !isRatingRevealed(shipment);
}
