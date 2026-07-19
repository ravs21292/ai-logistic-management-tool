import { Types } from "mongoose";
import { Quote, QuoteStatus, type QuoteStatusType } from "../../models/Quote.js";
import { CarrierProfile } from "../../models/CarrierProfile.js";
import { CustomerProfile } from "../../models/CustomerProfile.js";
import { Shipment, ShipmentStatus } from "../../models/Shipment.js";
import { emitShipmentStatusTracking } from "../shipmentTracking.service.js";
import { QuoteDealRequest, QuoteDealRequestStatus } from "../../models/QuoteDealRequest.js";
import { QuoteDeleteRequest, QuoteDeleteRequestStatus } from "../../models/QuoteDeleteRequest.js";
import { QuoteEditRequest, QuoteEditRequestStatus } from "../../models/QuoteEditRequest.js";
import { ApiError } from "../../utils/ApiError.js";
import { quoteLatLngOut } from "../../utils/quoteGeoSerde.js";
import { getQuoteEditWindowEnd, quoteEditWindowEndsAt } from "../../utils/quoteWindow.js";
import * as notificationService from "../notifications/notification.service.js";
import { emitNewQuoteToastToStaff } from "../../realtime/notificationPush.js";
import { env } from "../../config/env.js";
import { enrichLeanQuoteRows } from "../quoteRouteGeocode.service.js";
import {
  canCarrierStillRateShipper,
  getRatingRevealAt,
  hasRatingResponse,
  isRatingRevealed,
} from "../shipmentRatingVisibility.service.js";
import {
  allActiveCarrierProfileIdsForBroadcast,
  findNearbyCarriers,
  resolveSelectedCarrierUserIds,
} from "./carrierMatch.service.js";
import * as invoiceService from "../invoice.service.js";
import type { z } from "zod";
import type {
  confirmQuoteCompleteBodySchema,
  customerCreateQuoteSchema,
  customerUpdateQuoteSchema,
} from "../../validators/customerPortalSchemas.js";

type CreateQuoteInput = z.infer<typeof customerCreateQuoteSchema>;
type UpdateQuoteInput = z.infer<typeof customerUpdateQuoteSchema>;
type ConfirmQuoteCompleteInput = z.infer<typeof confirmQuoteCompleteBodySchema>;

const SELF_EDIT_STATUSES: QuoteStatusType[] = [QuoteStatus.DRAFT, QuoteStatus.SUBMITTED];

function canRequestDeleteStatus(status: QuoteStatusType): boolean {
  return status !== QuoteStatus.CANCELLED;
}

function canRequestEditStatus(status: QuoteStatusType): boolean {
  return status !== QuoteStatus.ACCEPTED && status !== QuoteStatus.CANCELLED;
}

async function loadOwnQuote(customerProfileId: string, quoteId: string) {
  if (!Types.ObjectId.isValid(quoteId)) {
    throw ApiError.badRequest("Invalid quote id");
  }
  const q = await Quote.findOne({
    _id: new Types.ObjectId(quoteId),
    customerProfileId: new Types.ObjectId(customerProfileId),
  }).exec();
  if (!q) {
    throw ApiError.notFound("Quote not found");
  }
  return q;
}

function canSelfEditNow(quote: { status: QuoteStatusType; customerSelfEditUsed: boolean; receivedAt: Date; customerEditWindowEndsAt?: Date | null }): boolean {
  if (quote.customerSelfEditUsed) {
    return false;
  }
  if (!SELF_EDIT_STATUSES.includes(quote.status)) {
    return false;
  }
  return Date.now() <= getQuoteEditWindowEnd(quote).getTime();
}

export function routeHintFromQuote(q: {
  pickupArea?: string;
  deliveryArea?: string;
  originSummary?: string;
  destinationSummary?: string;
  pickupGeo?: unknown;
  deliveryGeo?: unknown;
}): string {
  const pa = (q.pickupArea ?? "").trim();
  const da = (q.deliveryArea ?? "").trim();
  if (pa && da) {
    return `${pa} → ${da}`;
  }
  const o = (q.originSummary ?? "").trim();
  const d = (q.destinationSummary ?? "").trim();
  if (o && d) {
    return `${o} → ${d}`;
  }
  const pk = quoteLatLngOut(q.pickupGeo);
  const dl = quoteLatLngOut(q.deliveryGeo);
  if (pk && dl) {
    return `Map ${pk.lat.toFixed(4)},${pk.lng.toFixed(4)} → ${dl.lat.toFixed(4)},${dl.lng.toFixed(4)}`;
  }
  if (pa || da) {
    return `${pa || "—"} → ${da || "—"}`;
  }
  if (o || d) {
    return `${o || "—"} → ${d || "—"}`;
  }
  return "quote";
}

async function serializeCustomerQuote(
  quote: InstanceType<typeof Quote>,
  extras?: { pendingDelete?: boolean; pendingEdit?: boolean }
) {
  const q = quote.toObject ? quote.toObject() : quote;
  const windowEnd = getQuoteEditWindowEnd(q as { receivedAt: Date; customerEditWindowEndsAt?: Date | null });
  const selfEdit = canSelfEditNow(q as { status: QuoteStatusType; customerSelfEditUsed: boolean; receivedAt: Date; customerEditWindowEndsAt?: Date | null });
  return {
    id: String(q._id),
    customerProfileId: String(q.customerProfileId),
    carrierProfileId: q.carrierProfileId ? String(q.carrierProfileId) : null,
    pickup: quoteLatLngOut(q.pickupGeo),
    delivery: quoteLatLngOut(q.deliveryGeo),
    pickupArea: q.pickupArea ?? "",
    deliveryArea: q.deliveryArea ?? "",
    originSummary: q.originSummary,
    destinationSummary: q.destinationSummary,
    cargoDescription: q.cargoDescription,
    weightKg: q.weightKg != null && Number.isFinite(q.weightKg) ? q.weightKg : null,
    shipmentType: q.shipmentType ?? null,
    vehicleType: q.vehicleType ?? null,
    urgencyLevel: q.urgencyLevel ?? null,
    amount: q.amount,
    currency: q.currency,
    status: q.status,
    receivedAt: q.receivedAt.toISOString(),
    customerSelfEditUsed: Boolean(q.customerSelfEditUsed),
    customerEditWindowEndsAt: windowEnd.toISOString(),
    canSelfEdit: selfEdit,
    pendingDeleteRequest: extras?.pendingDelete ?? false,
    pendingEditRequest: extras?.pendingEdit ?? false,
    pickupAt: q.pickupAt ? q.pickupAt.toISOString() : null,
    deliveryAt: q.deliveryAt ? q.deliveryAt.toISOString() : null,
    createdAt: q.createdAt.toISOString(),
    updatedAt: q.updatedAt.toISOString(),
  };
}

export async function listMyQuotes(customerProfileId: string, page: number, limit: number, search?: string) {
  const skip = (page - 1) * limit;
  const oid = new Types.ObjectId(customerProfileId);
  const filter: Record<string, unknown> = { customerProfileId: oid };
  const txt = (search ?? "").trim();
  if (txt.length > 0) {
    const rx = new RegExp(txt.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [
      { pickupArea: rx },
      { deliveryArea: rx },
      { originSummary: rx },
      { destinationSummary: rx },
      { cargoDescription: rx },
    ];
  }
  const [rows, total] = await Promise.all([
    Quote.find(filter).sort({ receivedAt: -1 }).skip(skip).limit(limit).lean().exec(),
    Quote.countDocuments(filter),
  ]);
  await enrichLeanQuoteRows(rows as never[], { budgetMs: env.NOMINATIM_REVERSE_BUDGET_MS });

  const items = await Promise.all(
    rows.map(async (row) => {
      const [pd, pe] = await Promise.all([
        QuoteDeleteRequest.exists({ quoteId: row._id, status: QuoteDeleteRequestStatus.PENDING }),
        QuoteEditRequest.exists({ quoteId: row._id, status: QuoteEditRequestStatus.PENDING }),
      ]);
      return serializeCustomerQuote(row as InstanceType<typeof Quote>, { pendingDelete: Boolean(pd), pendingEdit: Boolean(pe) });
    })
  );

  return {
    items,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

export async function getMyQuote(customerProfileId: string, quoteId: string) {
  const q = await loadOwnQuote(customerProfileId, quoteId);
  const plain = q.toObject() as unknown as Record<string, unknown>;
  await enrichLeanQuoteRows([plain], { budgetMs: Math.max(env.NOMINATIM_REVERSE_BUDGET_MS, 20_000) });
  q.set({
    pickupArea: typeof plain.pickupArea === "string" ? plain.pickupArea : q.pickupArea,
    deliveryArea: typeof plain.deliveryArea === "string" ? plain.deliveryArea : q.deliveryArea,
  });

  const [pd, pe, shipmentRow, dealRow] = await Promise.all([
    QuoteDeleteRequest.exists({ quoteId: q._id, status: QuoteDeleteRequestStatus.PENDING }),
    QuoteEditRequest.exists({ quoteId: q._id, status: QuoteEditRequestStatus.PENDING }),
    Shipment.findOne({ quoteId: q._id }).lean().exec(),
    QuoteDealRequest.findOne({ quoteId: q._id, status: QuoteDealRequestStatus.APPROVED })
      .sort({ reviewedAt: -1 })
      .lean()
      .exec(),
  ]);
  const base = await serializeCustomerQuote(q, { pendingDelete: Boolean(pd), pendingEdit: Boolean(pe) });
  let carrier: Record<string, unknown> | null = null;
  if (q.carrierProfileId) {
    const cp = await CarrierProfile.findById(q.carrierProfileId)
      .select(
        "companyName contactName phone email dotNumber mcNumber addressLine1 addressLine2 city stateOrRegion postalCode country"
      )
      .lean()
      .exec();
    if (cp) {
      carrier = {
        companyName: cp.companyName,
        contactName: cp.contactName,
        phone: cp.phone,
        email: cp.email,
        dotNumber: cp.dotNumber ?? null,
        mcNumber: cp.mcNumber ?? null,
        addressLine1: cp.addressLine1,
        addressLine2: cp.addressLine2 ?? null,
        city: cp.city,
        stateOrRegion: cp.stateOrRegion,
        postalCode: cp.postalCode,
        country: cp.country,
      };
    }
  }

  let shipment: {
    id: string;
    referenceCode: string;
    status: string;
    startedAt: string | null;
    deliveredAt: string | null;
    completedAt: string | null;
    carrierToShipperRating: { stars: number; comment?: string; ratedAt: string } | null;
    carrierToShipperSkippedAt: string | null;
    shipperToCarrierRating: { stars: number; comment?: string; ratedAt: string } | null;
    shipperToCarrierSkippedAt: string | null;
    canCarrierRateShipper: boolean;
    ratingRevealAt: string | null;
    ratingRevealed: boolean;
  } | null = null;
  if (shipmentRow) {
    const sr = shipmentRow as typeof shipmentRow & {
      carrierToShipperRating?: { stars: number; comment?: string; ratedAt: Date };
      carrierToShipperSkippedAt?: Date;
      shipperToCarrierRating?: { stars: number; comment?: string; ratedAt: Date };
      shipperToCarrierSkippedAt?: Date;
    };
    const cts = sr.carrierToShipperRating;
    const stc = sr.shipperToCarrierRating;
    const ratingRevealAt = getRatingRevealAt(sr);
    const ratingRevealed = isRatingRevealed(sr);
    shipment = {
      id: String(sr._id),
      referenceCode: sr.referenceCode,
      status: sr.status,
      startedAt: sr.startedAt?.toISOString() ?? null,
      deliveredAt: sr.deliveredAt?.toISOString() ?? null,
      completedAt: sr.completedAt?.toISOString() ?? null,
      carrierToShipperRating: ratingRevealed && cts
        ? {
            stars: cts.stars,
            ...(cts.comment ? { comment: cts.comment } : {}),
            ratedAt: cts.ratedAt.toISOString(),
          }
        : null,
      carrierToShipperSkippedAt: sr.carrierToShipperSkippedAt?.toISOString() ?? null,
      shipperToCarrierRating: stc
        ? {
            stars: stc.stars,
            ...(stc.comment ? { comment: stc.comment } : {}),
            ratedAt: stc.ratedAt.toISOString(),
          }
        : null,
      shipperToCarrierSkippedAt: sr.shipperToCarrierSkippedAt?.toISOString() ?? null,
      canCarrierRateShipper: q.status === QuoteStatus.ACCEPTED && canCarrierStillRateShipper(sr as never),
      ratingRevealAt: ratingRevealAt.toISOString(),
      ratingRevealed,
    };
  }

  let approvedDealRequest: {
    shipmentType: string;
    agreedPrice: number;
    currency: string;
    routeSummary: string;
    truckNumberPlate: string;
    driverName: string;
    loadAt: string;
  } | null = null;
  if (dealRow) {
    approvedDealRequest = {
      shipmentType: dealRow.shipmentType,
      agreedPrice: dealRow.agreedPrice,
      currency: dealRow.currency,
      routeSummary: dealRow.routeSummary,
      truckNumberPlate: dealRow.truckNumberPlate,
      driverName: dealRow.driverName,
      loadAt: dealRow.loadAt.toISOString(),
    };
  }

  return {
    ...base,
    carrier,
    shipment,
    approvedDealRequest,
  };
}

export async function confirmShipmentCompletedByCustomer(
  customerProfileId: string,
  quoteId: string,
  input: ConfirmQuoteCompleteInput = {}
) {
  const q = await loadOwnQuote(customerProfileId, quoteId);
  if (q.status === QuoteStatus.COMPLETED) {
    throw ApiError.badRequest("This quote is already completed.");
  }
  const shipment = await Shipment.findOne({ quoteId: q._id }).exec();
  if (!shipment) {
    throw ApiError.notFound("Shipment not found");
  }
  if (String(shipment.customerProfileId) !== customerProfileId) {
    throw ApiError.forbidden("Not your shipment");
  }
  if (shipment.status !== ShipmentStatus.DELIVERED) {
    throw ApiError.badRequest(
      "The carrier must mark the shipment as delivered before you can complete this quote."
    );
  }
  if (input.rateCarrier) {
    const shipperAlreadyResponded = hasRatingResponse(
      shipment.shipperToCarrierRating,
      shipment.shipperToCarrierSkippedAt
    );
    if (!shipperAlreadyResponded && isRatingRevealed(shipment)) {
      throw ApiError.badRequest("Carrier rating window has closed for this shipment.");
    }
  }
  if (input.rateCarrier) {
    const trimmed = input.rateCarrier.comment?.trim();
    shipment.shipperToCarrierRating = {
      stars: input.rateCarrier.stars,
      ...(trimmed ? { comment: trimmed } : {}),
      ratedAt: new Date(),
    };
  } else {
    shipment.shipperToCarrierSkippedAt = new Date();
  }
  shipment.status = ShipmentStatus.COMPLETED;
  shipment.completedAt = new Date();
  await shipment.save();
  await invoiceService.createPaidInvoiceOnShipmentComplete({
    quoteId: q._id as Types.ObjectId,
    shipmentId: shipment._id as Types.ObjectId,
    customerProfileId: shipment.customerProfileId as Types.ObjectId,
    carrierProfileId: shipment.carrierProfileId as Types.ObjectId,
    amount: shipment.revenue,
    currency: shipment.currency.toUpperCase(),
  });
  emitShipmentStatusTracking(shipment);
  q.status = QuoteStatus.COMPLETED;
  await q.save();

  if (shipment.carrierProfileId) {
    await notificationService.notifyCarrierShipmentCompletedByCustomer({
      carrierProfileId: shipment.carrierProfileId as Types.ObjectId,
      quoteId: q._id as Types.ObjectId,
      shipmentId: shipment._id as Types.ObjectId,
      title: "Shipper confirmed completion",
      body: `${q.originSummary} → ${q.destinationSummary} is now marked complete.`,
    });
  }

  return getMyQuote(customerProfileId, quoteId);
}

export async function createMyQuote(customerProfileId: string, input: CreateQuoteInput) {
  const receivedAt = new Date();
  const status = input.status === "draft" ? QuoteStatus.DRAFT : QuoteStatus.SUBMITTED;

  /** Profiles allowed to see this quote in the carrier portal (same roster used for targeted toast users). */
  let notifiedCarrierProfileIds: Types.ObjectId[] | undefined;
  let targetedCarrierUserIds: string[] = [];
  /** When true, quote used `allActiveCarrierProfileIdsForBroadcast` — toast should fan out via `carriers` room. */
  let usedAllActiveBroadcast = false;
  if (status === QuoteStatus.SUBMITTED) {
    notifiedCarrierProfileIds = [];
    if (env.QUOTE_NEARBY_MATCH_ENABLED) {
      const selectedCarrierIds = Array.isArray(input.notifyCarrierProfileIds)
        ? [...new Set(input.notifyCarrierProfileIds.filter((id) => Types.ObjectId.isValid(id)))]
        : [];
      if (selectedCarrierIds.length > 0) {
        targetedCarrierUserIds = await resolveSelectedCarrierUserIds(selectedCarrierIds);
        if (targetedCarrierUserIds.length > 0) {
          const userOids = targetedCarrierUserIds.map((uid) => new Types.ObjectId(uid));
          const profileRows = await CarrierProfile.find({ userId: { $in: userOids } })
            .select("_id")
            .lean()
            .exec();
          notifiedCarrierProfileIds = profileRows.map((row) => row._id as Types.ObjectId);
        }
        if (notifiedCarrierProfileIds.length === 0) {
          notifiedCarrierProfileIds = selectedCarrierIds.map((id) => new Types.ObjectId(id));
        }
      } else {
        const radiiKm = [env.QUOTE_NEARBY_RADIUS_KM, env.QUOTE_NEARBY_RADIUS_KM * 2, env.QUOTE_NEARBY_MAX_RADIUS_KM]
          .map((n) => Math.min(n, env.QUOTE_NEARBY_MAX_RADIUS_KM))
          .filter((n, i, arr) => n > 0 && arr.indexOf(n) === i);
        for (const radiusKm of radiiKm) {
          const nearby = await findNearbyCarriers(
            { lat: input.pickup.lat, lng: input.pickup.lng },
            { radiusKm, limit: env.QUOTE_NEARBY_MAX_CARRIERS }
          );
          if (nearby.length > 0) {
            notifiedCarrierProfileIds = nearby.map((n) => new Types.ObjectId(n.carrierProfileId));
            targetedCarrierUserIds = nearby.map((n) => n.userId);
            break;
          }
        }
      }
    }
    if (notifiedCarrierProfileIds.length === 0) {
      notifiedCarrierProfileIds = await allActiveCarrierProfileIdsForBroadcast();
      usedAllActiveBroadcast = true;
    }
  }

  const doc = await Quote.create({
    customerProfileId: new Types.ObjectId(customerProfileId),
    pickupGeo: { lat: input.pickup.lat, lng: input.pickup.lng },
    deliveryGeo: { lat: input.delivery.lat, lng: input.delivery.lng },
    pickupAt: input.pickupAt,
    deliveryAt: input.deliveryAt,
    pickupArea: input.pickupArea.trim(),
    deliveryArea: input.deliveryArea.trim(),
    originSummary: (input.originSummary ?? "").trim(),
    destinationSummary: (input.destinationSummary ?? "").trim(),
    cargoDescription: input.cargoDescription,
    weightKg: input.weightKg,
    shipmentType: input.shipmentType.trim(),
    vehicleType: input.vehicleType.trim(),
    urgencyLevel: input.urgencyLevel,
    amount: input.amount,
    currency: input.currency.toUpperCase(),
    status,
    receivedAt,
    customerSelfEditUsed: false,
    customerEditWindowEndsAt: quoteEditWindowEndsAt(receivedAt),
    ...(status === QuoteStatus.SUBMITTED ? { notifiedCarrierProfileIds: notifiedCarrierProfileIds ?? [] } : {}),
  });

  if (status === QuoteStatus.SUBMITTED) {
    const profile = await CustomerProfile.findById(customerProfileId).select("companyName").lean().exec();
    let recipientCarrierUserIds: string[] | undefined;
    if (!usedAllActiveBroadcast) {
      if (targetedCarrierUserIds.length > 0) {
        recipientCarrierUserIds = targetedCarrierUserIds;
      } else if (notifiedCarrierProfileIds && notifiedCarrierProfileIds.length > 0) {
        const rows = await CarrierProfile.find({ _id: { $in: notifiedCarrierProfileIds } })
          .select("userId")
          .lean()
          .exec();
        recipientCarrierUserIds = rows.map((r) => String(r.userId)).filter(Boolean);
      }
    }

    const shipperCompany = profile?.companyName?.trim() || "Shipper";
    const routeHint = routeHintFromQuote(doc);

    // Persist unread notifications so carriers also get a bell count/list (toast alone is ephemeral).
    if (recipientCarrierUserIds && recipientCarrierUserIds.length > 0) {
      await notificationService.notifyCarriersNewQuote({
        recipientCarrierUserIds,
        quoteId: doc._id,
        shipperCompany,
        routeHint,
      });
    }
    emitNewQuoteToastToStaff({
      quoteId: String(doc._id),
      routeHint,
      shipperCompany,
      ...(recipientCarrierUserIds && recipientCarrierUserIds.length > 0
        ? { recipientCarrierUserIds }
        : {}),
    });
  }
  return getMyQuote(customerProfileId, String(doc._id));
}

export async function updateMyQuoteOnce(customerProfileId: string, quoteId: string, input: UpdateQuoteInput) {
  const q = await loadOwnQuote(customerProfileId, quoteId);
  if (!canSelfEditNow(q)) {
    throw ApiError.forbidden(
      "You cannot self-edit this quote (one edit per quote within the time window, or status not editable). Submit an edit request to an administrator."
    );
  }
  const hasAny =
    input.pickupArea !== undefined ||
    input.deliveryArea !== undefined ||
    input.originSummary !== undefined ||
    input.destinationSummary !== undefined ||
    input.pickup !== undefined ||
    input.delivery !== undefined ||
    input.pickupAt !== undefined ||
    input.deliveryAt !== undefined ||
    input.cargoDescription !== undefined ||
    input.weightKg !== undefined ||
    input.shipmentType !== undefined ||
    input.vehicleType !== undefined ||
    input.urgencyLevel !== undefined ||
    input.amount !== undefined ||
    input.currency !== undefined;
  if (!hasAny) {
    throw ApiError.badRequest("Provide at least one field to update.");
  }
  if (input.pickupArea !== undefined) q.pickupArea = input.pickupArea.trim();
  if (input.deliveryArea !== undefined) q.deliveryArea = input.deliveryArea.trim();
  if (input.originSummary !== undefined) q.originSummary = input.originSummary.trim();
  if (input.destinationSummary !== undefined) q.destinationSummary = input.destinationSummary.trim();
  if (input.pickup !== undefined) {
    q.pickupGeo = { lat: input.pickup.lat, lng: input.pickup.lng };
  }
  if (input.delivery !== undefined) {
    q.deliveryGeo = { lat: input.delivery.lat, lng: input.delivery.lng };
  }
  if (input.pickupAt !== undefined) q.pickupAt = input.pickupAt;
  if (input.deliveryAt !== undefined) q.deliveryAt = input.deliveryAt;
  if (input.cargoDescription !== undefined) q.cargoDescription = input.cargoDescription;
  if (input.weightKg !== undefined) q.weightKg = input.weightKg;
  if (input.shipmentType !== undefined) q.shipmentType = input.shipmentType.trim();
  if (input.vehicleType !== undefined) q.vehicleType = input.vehicleType.trim();
  if (input.urgencyLevel !== undefined) q.urgencyLevel = input.urgencyLevel;
  if (input.amount !== undefined) q.amount = input.amount;
  if (input.currency !== undefined) q.currency = input.currency.toUpperCase();
  const pu = q.pickupAt ? new Date(q.pickupAt).getTime() : null;
  const du = q.deliveryAt ? new Date(q.deliveryAt).getTime() : null;
  if (pu != null && du != null && du < pu) {
    throw ApiError.badRequest("Delivery must be on or after pickup.");
  }
  q.customerSelfEditUsed = true;
  await q.save();
  return getMyQuote(customerProfileId, quoteId);
}

export async function submitDeleteRequest(customerProfileId: string, quoteId: string, reason: string) {
  const q = await loadOwnQuote(customerProfileId, quoteId);
  if (q.status === QuoteStatus.ACCEPTED || q.status === QuoteStatus.COMPLETED) {
    q.status = QuoteStatus.CANCELLED;
    await q.save();
    return getMyQuote(customerProfileId, quoteId);
  }
  if (!canRequestDeleteStatus(q.status)) {
    throw ApiError.badRequest("Delete requests are not available for cancelled quotes.");
  }
  const existing = await QuoteDeleteRequest.findOne({
    quoteId: q._id,
    status: QuoteDeleteRequestStatus.PENDING,
  }).exec();
  if (existing) {
    throw ApiError.conflict("A delete request is already pending for this quote.");
  }
  const delDoc = await QuoteDeleteRequest.create({
    quoteId: q._id,
    customerProfileId: new Types.ObjectId(customerProfileId),
    reason: reason.trim(),
    status: QuoteDeleteRequestStatus.PENDING,
  });
  await notificationService.notifyAdminsPendingDeleteRequest({
    quoteRequestId: delDoc._id as Types.ObjectId,
    quoteId: q._id as Types.ObjectId,
    customerProfileId: new Types.ObjectId(customerProfileId),
    routeHint: routeHintFromQuote(q),
  });
  return getMyQuote(customerProfileId, quoteId);
}

export async function submitEditRequest(
  customerProfileId: string,
  quoteId: string,
  reason: string,
  requestedChanges?: Record<string, unknown>
) {
  const q = await loadOwnQuote(customerProfileId, quoteId);
  if (canSelfEditNow(q)) {
    throw ApiError.badRequest(
      "You may still perform your one self-service edit in the portal. Use that before asking an administrator."
    );
  }
  if (!canRequestEditStatus(q.status)) {
    throw ApiError.badRequest("Edit requests are not available for quotes in this status.");
  }
  const existing = await QuoteEditRequest.findOne({
    quoteId: q._id,
    status: QuoteEditRequestStatus.PENDING,
  }).exec();
  if (existing) {
    throw ApiError.conflict("An edit request is already pending for this quote.");
  }
  const editDoc = await QuoteEditRequest.create({
    quoteId: q._id,
    customerProfileId: new Types.ObjectId(customerProfileId),
    reason: reason.trim(),
    requestedChanges: requestedChanges && Object.keys(requestedChanges).length > 0 ? requestedChanges : undefined,
    status: QuoteEditRequestStatus.PENDING,
  });
  await notificationService.notifyAdminsPendingEditRequest({
    quoteRequestId: editDoc._id as Types.ObjectId,
    quoteId: q._id as Types.ObjectId,
    customerProfileId: new Types.ObjectId(customerProfileId),
    routeHint: routeHintFromQuote(q),
  });
  return getMyQuote(customerProfileId, quoteId);
}
