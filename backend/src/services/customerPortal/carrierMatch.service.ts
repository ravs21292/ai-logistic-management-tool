import { Types } from "mongoose";
import { CarrierProfile } from "../../models/CarrierProfile.js";
import { User } from "../../models/User.js";
import { UserRole } from "../../types/roles.js";
import { haversineMeters } from "../../utils/geo.js";
import { env } from "../../config/env.js";
import { aggregateCarrierRatingsByCarrierIds } from "../admin/profileRatingAggregates.js";

export type NearbyCarrierCandidate = {
  carrierProfileId: string;
  userId: string;
  companyName: string;
  contactName: string;
  vehicleHint: string | null;
  ratingAverage: number | null;
  ratingCount: number | null;
  address: {
    addressLine1: string;
    addressLine2: string | null;
    city: string;
    stateOrRegion: string;
    postalCode: string;
    country: string;
  };
  distanceMeters: number;
  location: { lat: number; lng: number };
};

type FindNearbyOptions = {
  radiusKm?: number;
  limit?: number;
};

export async function findNearbyCarriers(
  pickup: { lat: number; lng: number },
  options?: FindNearbyOptions
): Promise<NearbyCarrierCandidate[]> {
  const radiusKm = options?.radiusKm ?? env.QUOTE_NEARBY_RADIUS_KM;
  const maxDistance = Math.round(radiusKm * 1000);
  const limit = Math.max(1, Math.min(options?.limit ?? env.QUOTE_NEARBY_MAX_CARRIERS, env.QUOTE_NEARBY_MAX_CARRIERS));
  const queryLimit = Math.max(limit, Math.min(limit * 4, env.QUOTE_NEARBY_MAX_CARRIERS));

  const rows = await CarrierProfile.find({
    baseLocation: {
      $nearSphere: {
        $geometry: { type: "Point", coordinates: [pickup.lng, pickup.lat] },
        $maxDistance: maxDistance,
      },
    },
  })
    .select("_id userId companyName contactName addressLine1 addressLine2 city stateOrRegion postalCode country baseLocation")
    .limit(queryLimit)
    .lean()
    .exec();

  if (rows.length === 0) {
    return [];
  }

  const userIds = rows.map((r) => r.userId as Types.ObjectId);
  const activeCarrierUsers = await User.find({
    _id: { $in: userIds },
    role: UserRole.CARRIER,
    isActive: true,
  })
    .select("_id")
    .lean()
    .exec();
  const activeUserIdSet = new Set(activeCarrierUsers.map((u) => String(u._id)));
  const ratingMap = await aggregateCarrierRatingsByCarrierIds(rows.map((r) => r._id as Types.ObjectId));

  return rows
    .filter((r) => activeUserIdSet.has(String(r.userId)))
    .map((r) => {
      const coords = Array.isArray(r.baseLocation?.coordinates) ? r.baseLocation.coordinates : [];
      const lng = typeof coords[0] === "number" ? coords[0] : 0;
      const lat = typeof coords[1] === "number" ? coords[1] : 0;
      const rating = ratingMap.get(String(r._id));
      return {
        carrierProfileId: String(r._id),
        userId: String(r.userId),
        companyName: r.companyName,
        contactName: r.contactName,
        vehicleHint: null,
        ratingAverage: rating ? rating.average : null,
        ratingCount: rating ? rating.count : null,
        address: {
          addressLine1: r.addressLine1,
          addressLine2: r.addressLine2 ?? null,
          city: r.city,
          stateOrRegion: r.stateOrRegion,
          postalCode: r.postalCode,
          country: r.country,
        },
        distanceMeters: Math.round(haversineMeters(pickup.lat, pickup.lng, lat, lng)),
        location: { lat, lng },
      };
    })
    .sort((a, b) => {
      const aScore = a.ratingAverage ?? -1;
      const bScore = b.ratingAverage ?? -1;
      if (bScore !== aScore) return bScore - aScore;
      const aCount = a.ratingCount ?? 0;
      const bCount = b.ratingCount ?? 0;
      if (bCount !== aCount) return bCount - aCount;
      return a.distanceMeters - b.distanceMeters;
    })
    .slice(0, limit);
}

const MAX_BROADCAST_NOTIFY_PROFILES = 2_500;

/**
 * When a submitted quote has no shipper-selected roster and no nearby matches, the realtime toast still goes to
 * all carriers. Persist these profile ids so the carrier portal list matches that audience (not “everyone forever”).
 */
export async function allActiveCarrierProfileIdsForBroadcast(): Promise<Types.ObjectId[]> {
  const rows = await CarrierProfile.find({})
    .select("_id userId")
    .lean()
    .limit(MAX_BROADCAST_NOTIFY_PROFILES)
    .exec();
  if (rows.length === 0) {
    return [];
  }
  const userIds = rows.map((r) => r.userId as Types.ObjectId);
  const active = await User.find({
    _id: { $in: userIds },
    role: UserRole.CARRIER,
    isActive: true,
  })
    .select("_id")
    .lean()
    .exec();
  const activeSet = new Set(active.map((u) => String(u._id)));
  return rows.filter((r) => activeSet.has(String(r.userId))).map((r) => r._id as Types.ObjectId);
}

export async function resolveSelectedCarrierUserIds(carrierProfileIds: string[]): Promise<string[]> {
  if (carrierProfileIds.length === 0) {
    return [];
  }
  const ids = carrierProfileIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
  if (ids.length === 0) {
    return [];
  }
  const carriers = await CarrierProfile.find({ _id: { $in: ids } }).select("_id userId").lean().exec();
  if (carriers.length === 0) {
    return [];
  }
  const userIds = carriers.map((c) => c.userId as Types.ObjectId);
  const activeCarrierUsers = await User.find({
    _id: { $in: userIds },
    role: UserRole.CARRIER,
    isActive: true,
  })
    .select("_id")
    .lean()
    .exec();
  const activeUserSet = new Set(activeCarrierUsers.map((u) => String(u._id)));
  return carriers.map((c) => String(c.userId)).filter((uid) => activeUserSet.has(uid));
}
