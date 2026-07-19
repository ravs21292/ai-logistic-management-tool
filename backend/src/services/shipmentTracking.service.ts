import { Types } from "mongoose";
import { env } from "../config/env.js";
import { Shipment, ShipmentStatus, type ShipmentStatusType } from "../models/Shipment.js";
import { Quote } from "../models/Quote.js";
import { QuoteDealRequest, QuoteDealRequestStatus } from "../models/QuoteDealRequest.js";
import { ShipmentLocationPing } from "../models/ShipmentLocationPing.js";
import { CustomerProfile } from "../models/CustomerProfile.js";
import { CarrierProfile } from "../models/CarrierProfile.js";
import { UserRole } from "../types/roles.js";
import type { UserRoleType } from "../types/roles.js";
import { ApiError } from "../utils/ApiError.js";
import { quoteLatLngOut } from "../utils/quoteGeoSerde.js";
import { haversineMeters, totalPathLengthMeters } from "../utils/geo.js";
import { emitShipmentTrackingUpdate } from "../realtime/notificationPush.js";
import type { CarrierShipmentLocationBody } from "../validators/shipmentTrackingSchemas.js";
import type { HydratedDocument } from "mongoose";
import type { IShipment } from "../models/Shipment.js";
import { getMapboxRoutePreview } from "./mapboxDirections.service.js";

function nearestRouteIndexMeters(
  pt: { lat: number; lng: number },
  route: Array<{ lat: number; lng: number }>
): { idx: number; distMeters: number } | null {
  if (route.length === 0) return null;
  let bestIdx = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < route.length; i++) {
    const r = route[i];
    const d = haversineMeters(pt.lat, pt.lng, r.lat, r.lng);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return { idx: bestIdx, distMeters: bestDist };
}

function routeDistanceFromIndex(
  route: Array<{ lat: number; lng: number }>,
  startIdx: number
): number {
  if (route.length < 2 || startIdx >= route.length - 1) return 0;
  let sum = 0;
  for (let i = Math.max(1, startIdx + 1); i < route.length; i++) {
    const a = route[i - 1];
    const b = route[i];
    sum += haversineMeters(a.lat, a.lng, b.lat, b.lng);
  }
  return sum;
}

function ensureShipmentObjectId(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) {
    throw ApiError.badRequest("Invalid shipment id");
  }
  return new Types.ObjectId(id);
}

export async function canUserViewShipment(userId: string, role: UserRoleType, shipmentId: string): Promise<boolean> {
  if (!userId || !shipmentId) {
    return false;
  }
  const sid = Types.ObjectId.isValid(shipmentId) ? new Types.ObjectId(shipmentId) : null;
  if (!sid) {
    return false;
  }
  const s = await Shipment.findById(sid).select("customerProfileId carrierProfileId").lean().exec();
  if (!s) {
    return false;
  }
  if (role === UserRole.ADMIN) {
    return true;
  }
  if (role === UserRole.CARRIER) {
    const p = await CarrierProfile.findOne({ userId: new Types.ObjectId(userId) }).select("_id").lean().exec();
    return Boolean(p && String(s.carrierProfileId) === String(p._id));
  }
  if (role === UserRole.CUSTOMER) {
    const p = await CustomerProfile.findOne({ userId: new Types.ObjectId(userId) }).select("_id").lean().exec();
    return Boolean(p && String(s.customerProfileId) === String(p._id));
  }
  return false;
}

export type TrackingViewerContext =
  | { role: typeof UserRole.ADMIN; userId: string }
  | { role: typeof UserRole.CUSTOMER; userId: string; customerProfileId: string }
  | { role: typeof UserRole.CARRIER; userId: string; carrierProfileId: string };

async function assertCanView(viewer: TrackingViewerContext, shipmentId: string): Promise<void> {
  const ok = await canUserViewShipment(viewer.userId, viewer.role, shipmentId);
  if (!ok) {
    throw ApiError.forbidden("You cannot view tracking for this shipment");
  }
}

function serializePing(row: {
  lat: number;
  lng: number;
  recordedAt: Date;
  source: string;
  accuracy?: number | null;
}) {
  return {
    lat: row.lat,
    lng: row.lng,
    recordedAt: row.recordedAt.toISOString(),
    source: row.source as "gps" | "manual",
    accuracy: row.accuracy ?? null,
  };
}

export async function getTrackingSnapshot(viewer: TrackingViewerContext, shipmentId: string) {
  await assertCanView(viewer, shipmentId);
  const sid = ensureShipmentObjectId(shipmentId);
  const shipment = await Shipment.findById(sid).lean().exec();
  if (!shipment) {
    throw ApiError.notFound("Shipment not found");
  }

  const maxPings = env.TRACKING_MAX_PINGS_PER_RESPONSE;
  const rowsDesc = await ShipmentLocationPing.find({ shipmentId: sid })
    .sort({ recordedAt: -1 })
    .limit(maxPings)
    .select("lat lng recordedAt source accuracy")
    .lean()
    .exec();
  const rows = [...rowsDesc].reverse();

  const pings = rows.map((r) =>
    serializePing({
      lat: r.lat,
      lng: r.lng,
      recordedAt: r.recordedAt,
      source: r.source,
      accuracy: r.accuracy,
    })
  );

  const last = pings.length > 0 ? pings[pings.length - 1] : null;
  const lk = shipment.lastKnownLocation as
    | { lat: number; lng: number; recordedAt: Date; accuracy?: number | null; source?: string }
    | undefined
    | null;
  const lastKnown =
    last ??
    (lk && typeof lk.lat === "number" && typeof lk.lng === "number" && lk.recordedAt
      ? serializePing({
          lat: lk.lat,
          lng: lk.lng,
          recordedAt: lk.recordedAt instanceof Date ? lk.recordedAt : new Date(lk.recordedAt),
          source: (lk.source as string) || "gps",
          accuracy: lk.accuracy,
        })
      : null);
  let pathMetersTotal = totalPathLengthMeters(pings.map((p) => ({ lat: p.lat, lng: p.lng })));
  if (lastKnown && pings.length > 0) {
    const lastStored = pings[pings.length - 1];
    const lastStoredAt = new Date(lastStored.recordedAt).getTime();
    const lastKnownAt = new Date(lastKnown.recordedAt).getTime();
    if (
      Number.isFinite(lastStoredAt) &&
      Number.isFinite(lastKnownAt) &&
      lastKnownAt >= lastStoredAt &&
      (lastKnown.lat !== lastStored.lat || lastKnown.lng !== lastStored.lng)
    ) {
      pathMetersTotal += haversineMeters(lastStored.lat, lastStored.lng, lastKnown.lat, lastKnown.lng);
    }
  }

  let plannedRoute: {
    pickup: { lat: number; lng: number };
    delivery: { lat: number; lng: number };
  } | null = null;
  let pickupArea: string | null = null;
  let deliveryArea: string | null = null;
  if (shipment.quoteId) {
    const qRow = await Quote.findById(shipment.quoteId)
      .select("pickupGeo deliveryGeo pickupArea deliveryArea")
      .lean()
      .exec();
    if (qRow) {
      const pk = quoteLatLngOut((qRow as { pickupGeo?: unknown }).pickupGeo);
      const dl = quoteLatLngOut((qRow as { deliveryGeo?: unknown }).deliveryGeo);
      if (pk && dl) {
        plannedRoute = { pickup: pk, delivery: dl };
      }
      pickupArea =
        typeof (qRow as { pickupArea?: unknown }).pickupArea === "string"
          ? (((qRow as { pickupArea: string }).pickupArea || "").trim() || null)
          : null;
      deliveryArea =
        typeof (qRow as { deliveryArea?: unknown }).deliveryArea === "string"
          ? (((qRow as { deliveryArea: string }).deliveryArea || "").trim() || null)
          : null;
    }
  }

  const plannedCorridorMeters =
    plannedRoute !== null
      ? Math.round(haversineMeters(plannedRoute.pickup.lat, plannedRoute.pickup.lng, plannedRoute.delivery.lat, plannedRoute.delivery.lng))
      : null;

  let plannedRoadRoute:
    | {
        geometry: Array<{ lat: number; lng: number }>;
        distanceMeters: number;
        durationSeconds: number;
      }
    | null = null;
  let etaToDeliveryIso: string | null = null;
  let remainingDistanceMeters: number | null = null;
  let offRouteDistanceMeters: number | null = null;
  let vehicle: { truckNumberPlate: string | null; driverName: string | null } | null = null;
  if (shipment.quoteId) {
    const approvedDeal = await QuoteDealRequest.findOne({
      quoteId: shipment.quoteId,
      status: QuoteDealRequestStatus.APPROVED,
    })
      .select("truckNumberPlate driverName")
      .sort({ reviewedAt: -1 })
      .lean()
      .exec();
    if (approvedDeal) {
      vehicle = {
        truckNumberPlate: approvedDeal.truckNumberPlate ?? null,
        driverName: approvedDeal.driverName ?? null,
      };
    }
  }
  if (plannedRoute) {
    try {
      /**
       * Use the planned pickup->delivery route for this shipment lane and compute
       * progress from live position against that single geometry. This avoids a
       * fresh routing API call for every new GPS point.
       */
      const route = await getMapboxRoutePreview(plannedRoute.pickup, plannedRoute.delivery);
      plannedRoadRoute = {
        geometry: route.geometry,
        distanceMeters: route.distanceMeters,
        durationSeconds: route.durationSeconds,
      };
      const distanceToPickup = lastKnown
        ? haversineMeters(lastKnown.lat, lastKnown.lng, plannedRoute.pickup.lat, plannedRoute.pickup.lng)
        : 0;
      const treatAsNotStarted =
        Boolean(lastKnown) &&
        env.TRACKING_ROUTE_START_MAX_DISTANCE_METERS > 0 &&
        distanceToPickup > env.TRACKING_ROUTE_START_MAX_DISTANCE_METERS &&
        pings.length <= 1;
      etaToDeliveryIso = treatAsNotStarted ? null : route.etaIso;
      remainingDistanceMeters = route.distanceMeters;
      if (lastKnown) {
        const nearest = nearestRouteIndexMeters(lastKnown, route.geometry);
        if (nearest && !treatAsNotStarted) {
          offRouteDistanceMeters = Math.round(nearest.distMeters);
          const routeTailMeters = routeDistanceFromIndex(route.geometry, nearest.idx);
          if (routeTailMeters > 0) {
            remainingDistanceMeters = Math.round(routeTailMeters);
            if (route.distanceMeters > 0 && route.durationSeconds > 0) {
              const ratio = Math.min(1, Math.max(0, routeTailMeters / route.distanceMeters));
              etaToDeliveryIso = new Date(Date.now() + route.durationSeconds * ratio * 1000).toISOString();
            }
          }
        }
      }
    } catch {
      /* keep legacy tracking payload when routing provider is unavailable */
    }
  }

  return {
    shipmentId: String(shipment._id),
    quoteId: shipment.quoteId ? String(shipment.quoteId) : null,
    referenceCode: shipment.referenceCode,
    status: shipment.status,
    startedAt: shipment.startedAt ? new Date(shipment.startedAt).toISOString() : null,
    deliveredAt: shipment.deliveredAt ? new Date(shipment.deliveredAt).toISOString() : null,
    completedAt: shipment.completedAt ? new Date(shipment.completedAt).toISOString() : null,
    pathMetersTotal: Math.round(pathMetersTotal),
    plannedCorridorMeters,
    plannedRoadRoute,
    etaToDeliveryIso,
    remainingDistanceMeters,
    offRouteDistanceMeters,
    vehicle,
    pings,
    lastKnown,
    plannedRoute,
    pickupArea,
    deliveryArea,
  };
}

async function emitLocationTrackingUpdate(
  sid: Types.ObjectId,
  shipment: HydratedDocument<IShipment>,
  recordedAt: Date,
  body: { lat: number; lng: number; accuracy?: number | null; source: string }
): Promise<void> {
  const rowsDesc = await ShipmentLocationPing.find({ shipmentId: sid })
    .sort({ recordedAt: -1 })
    .limit(env.TRACKING_MAX_PINGS_PER_RESPONSE)
    .select("lat lng")
    .lean()
    .exec();
  const rows = [...rowsDesc].reverse();
  const pathMetersTotal = Math.round(totalPathLengthMeters(rows.map((r) => ({ lat: r.lat, lng: r.lng }))));

  emitShipmentTrackingUpdate(String(sid), {
    kind: "location",
    shipmentId: String(sid),
    quoteId: shipment.quoteId ? String(shipment.quoteId) : null,
    referenceCode: shipment.referenceCode,
    status: shipment.status,
    lat: body.lat,
    lng: body.lng,
    recordedAt: recordedAt.toISOString(),
    accuracy: body.accuracy ?? null,
    source: body.source,
    pathMetersTotal,
  });
}

export async function recordCarrierLocationPing(
  carrierProfileId: string,
  shipmentId: string,
  body: CarrierShipmentLocationBody
): Promise<void> {
  const sid = ensureShipmentObjectId(shipmentId);
  const shipment = await Shipment.findById(sid).exec();
  if (!shipment) {
    throw ApiError.notFound("Shipment not found");
  }
  if (String(shipment.carrierProfileId) !== carrierProfileId) {
    throw ApiError.forbidden("Not your shipment");
  }
  if (shipment.status !== ShipmentStatus.IN_PROGRESS) {
    throw ApiError.badRequest("Location pings are only accepted while the shipment is in progress");
  }

  const recordedAt = new Date();

  if (body.source === "gps") {
    if (
      env.TRACKING_GPS_MAX_ACCURACY_METERS > 0 &&
      typeof body.accuracy === "number" &&
      Number.isFinite(body.accuracy) &&
      body.accuracy > env.TRACKING_GPS_MAX_ACCURACY_METERS
    ) {
      return;
    }
    const pingCount = await ShipmentLocationPing.countDocuments({ shipmentId: sid });
    const recentDesc = await ShipmentLocationPing.find({ shipmentId: sid })
      .sort({ recordedAt: -1 })
      .limit(2)
      .select("_id lat lng recordedAt accuracy")
      .lean()
      .exec();
    const lastPing = recentDesc[0] ?? null;
    const secondLast = recentDesc[1] ?? null;

    if (lastPing) {
      const prevAt = new Date(lastPing.recordedAt);
      const dtSec = Math.max(1, (recordedAt.getTime() - prevAt.getTime()) / 1000);
      const d = haversineMeters(lastPing.lat, lastPing.lng, body.lat, body.lng);

      const replaceThreshold = env.TRACKING_GPS_REPLACE_FIRST_JUMP_METERS;
      const jumpReplace =
        replaceThreshold > 0 &&
        dtSec <= env.TRACKING_GPS_REPLACE_FIRST_WINDOW_SEC &&
        d >= replaceThreshold &&
        pingCount === 1;

      if (jumpReplace) {
        await ShipmentLocationPing.deleteOne({ _id: lastPing._id });
        /* Fall through: store this reading as the corrected first ping. */
      } else {
        if (env.TRACKING_GPS_MAX_SEGMENT_METERS > 0 && d >= env.TRACKING_GPS_MAX_SEGMENT_METERS) {
          return;
        }
        const impliedSpeed = d / dtSec;
        if (impliedSpeed > env.TRACKING_GPS_MAX_SPEED_MPS) {
          return;
        }
        if (secondLast) {
          const dToSecond = haversineMeters(secondLast.lat, secondLast.lng, body.lat, body.lng);
          if (dToSecond < env.TRACKING_GPS_MIN_MOVE_METERS && d >= env.TRACKING_GPS_MIN_MOVE_METERS) {
            await ShipmentLocationPing.updateOne(
              { _id: lastPing._id },
              { $set: { lat: body.lat, lng: body.lng, recordedAt, accuracy: body.accuracy ?? null } }
            );
            shipment.lastKnownLocation = {
              lat: body.lat,
              lng: body.lng,
              recordedAt,
              accuracy: body.accuracy ?? null,
              source: body.source,
            };
            await shipment.save();
            await emitLocationTrackingUpdate(sid, shipment, recordedAt, {
              lat: body.lat,
              lng: body.lng,
              accuracy: body.accuracy ?? null,
              source: body.source,
            });
            return;
          }
        }
        if (d < env.TRACKING_GPS_MIN_MOVE_METERS) {
          shipment.lastKnownLocation = {
            lat: body.lat,
            lng: body.lng,
            recordedAt,
            accuracy: body.accuracy ?? null,
            source: body.source,
          };
          await shipment.save();
          await emitLocationTrackingUpdate(sid, shipment, recordedAt, {
            lat: body.lat,
            lng: body.lng,
            accuracy: body.accuracy ?? null,
            source: body.source,
          });
          return;
        }
      }
    }
  }

  await ShipmentLocationPing.create({
    shipmentId: sid,
    carrierProfileId: new Types.ObjectId(carrierProfileId),
    lat: body.lat,
    lng: body.lng,
    accuracy: body.accuracy ?? null,
    source: body.source,
    recordedAt,
  });

  shipment.lastKnownLocation = {
    lat: body.lat,
    lng: body.lng,
    recordedAt,
    accuracy: body.accuracy ?? null,
    source: body.source,
  };
  await shipment.save();

  await emitLocationTrackingUpdate(sid, shipment, recordedAt, {
    lat: body.lat,
    lng: body.lng,
    accuracy: body.accuracy ?? null,
    source: body.source,
  });
}

export function buildStatusPayload(shipment: {
  _id: Types.ObjectId;
  quoteId?: Types.ObjectId | null;
  referenceCode: string;
  status: ShipmentStatusType;
  startedAt?: Date | null;
  deliveredAt?: Date | null;
  completedAt?: Date | null;
}) {
  return {
    kind: "status" as const,
    shipmentId: String(shipment._id),
    quoteId: shipment.quoteId ? String(shipment.quoteId) : null,
    referenceCode: shipment.referenceCode,
    status: shipment.status,
    startedAt: shipment.startedAt ? new Date(shipment.startedAt).toISOString() : null,
    deliveredAt: shipment.deliveredAt ? new Date(shipment.deliveredAt).toISOString() : null,
    completedAt: shipment.completedAt ? new Date(shipment.completedAt).toISOString() : null,
  };
}

export function emitShipmentStatusTracking(shipment: {
  _id: Types.ObjectId;
  quoteId?: Types.ObjectId | null;
  referenceCode: string;
  status: ShipmentStatusType;
  startedAt?: Date | null;
  deliveredAt?: Date | null;
  completedAt?: Date | null;
}): void {
  emitShipmentTrackingUpdate(String(shipment._id), buildStatusPayload(shipment));
}
