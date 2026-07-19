import { Types } from "mongoose";
import { Shipment } from "../../models/Shipment.js";

function roundAvg(sum: number, count: number): number {
  return Math.round((sum / count) * 100) / 100;
}

/** Carriers rating shippers — grouped by customer profile id. */
export async function aggregateShipperRatingsByCustomerIds(
  profileIds: Types.ObjectId[]
): Promise<Map<string, { average: number; count: number }>> {
  if (!profileIds.length) {
    return new Map();
  }
  const rows = await Shipment.aggregate<{ _id: Types.ObjectId; c: number; s: number }>([
    {
      $match: {
        customerProfileId: { $in: profileIds },
        "carrierToShipperRating.stars": { $gte: 1, $lte: 5 },
      },
    },
    {
      $group: {
        _id: "$customerProfileId",
        c: { $sum: 1 },
        s: { $sum: "$carrierToShipperRating.stars" },
      },
    },
  ]).exec();
  return new Map(
    rows.map((r) => [String(r._id), { count: r.c, average: roundAvg(r.s, r.c) }])
  );
}

/** Shippers rating carriers — grouped by carrier profile id. */
export async function aggregateCarrierRatingsByCarrierIds(
  profileIds: Types.ObjectId[]
): Promise<Map<string, { average: number; count: number }>> {
  if (!profileIds.length) {
    return new Map();
  }
  const rows = await Shipment.aggregate<{ _id: Types.ObjectId; c: number; s: number }>([
    {
      $match: {
        carrierProfileId: { $in: profileIds },
        "shipperToCarrierRating.stars": { $gte: 1, $lte: 5 },
      },
    },
    {
      $group: {
        _id: "$carrierProfileId",
        c: { $sum: 1 },
        s: { $sum: "$shipperToCarrierRating.stars" },
      },
    },
  ]).exec();
  return new Map(
    rows.map((r) => [String(r._id), { count: r.c, average: roundAvg(r.s, r.c) }])
  );
}
