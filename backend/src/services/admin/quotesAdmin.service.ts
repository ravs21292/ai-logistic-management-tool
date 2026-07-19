import { Types } from "mongoose";
import { Quote, QuoteStatus, type QuoteStatusType } from "../../models/Quote.js";
import { Shipment } from "../../models/Shipment.js";
import { CustomerProfile } from "../../models/CustomerProfile.js";
import { CarrierProfile } from "../../models/CarrierProfile.js";
import { QuoteDeleteRequest, QuoteDeleteRequestStatus } from "../../models/QuoteDeleteRequest.js";
import { QuoteEditRequest, QuoteEditRequestStatus } from "../../models/QuoteEditRequest.js";
import { ApiError } from "../../utils/ApiError.js";
import { quoteLatLngOut } from "../../utils/quoteGeoSerde.js";
import { env } from "../../config/env.js";
import { enrichLeanQuoteRows } from "../quoteRouteGeocode.service.js";
import * as notificationService from "../notifications/notification.service.js";
import type { z } from "zod";
import type { adminApplyQuoteEditSchema } from "../../validators/customerPortalSchemas.js";

type ApplyEditInput = z.infer<typeof adminApplyQuoteEditSchema>;

function quoteRefSummary(quoteIdField: unknown): { id: string; originSummary?: string; destinationSummary?: string; status?: string } | null {
  if (!quoteIdField || typeof quoteIdField !== "object") {
    return null;
  }
  const o = quoteIdField as { _id?: unknown; originSummary?: string; destinationSummary?: string; status?: string };
  if (!o._id) {
    return null;
  }
  return {
    id: String(o._id),
    originSummary: o.originSummary,
    destinationSummary: o.destinationSummary,
    status: o.status,
  };
}

function requestQuoteId(quoteIdField: unknown): string {
  if (quoteIdField && typeof quoteIdField === "object" && "_id" in quoteIdField) {
    return String((quoteIdField as { _id: unknown })._id);
  }
  return String(quoteIdField);
}

function refId(ref: unknown): string {
  if (ref && typeof ref === "object" && "_id" in ref) {
    return String((ref as { _id: unknown })._id);
  }
  return String(ref);
}

export async function listAllQuotes(page: number, limit: number, search?: string) {
  const skip = (page - 1) * limit;
  const filter: Record<string, unknown> = {};
  if (search && search.length > 0) {
    const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const [customerRows, carrierRows] = await Promise.all([
      CustomerProfile.find({
        $or: [{ companyName: rx }, { contactName: rx }, { email: rx }],
      })
        .select("_id")
        .lean()
        .exec(),
      CarrierProfile.find({
        $or: [{ companyName: rx }, { contactName: rx }, { email: rx }],
      })
        .select("_id")
        .lean()
        .exec(),
    ]);
    const customerIds = customerRows.map((r) => r._id);
    const carrierIds = carrierRows.map((r) => r._id);
    filter.$or = [
      { pickupArea: rx },
      { deliveryArea: rx },
      { originSummary: rx },
      { destinationSummary: rx },
      { cargoDescription: rx },
      ...(customerIds.length > 0 ? [{ customerProfileId: { $in: customerIds } }] : []),
      ...(carrierIds.length > 0 ? [{ carrierProfileId: { $in: carrierIds } }] : []),
    ];
  }
  const [rows, total] = await Promise.all([
    Quote.find(filter)
      .sort({ receivedAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate("customerProfileId", "companyName contactName email")
      .lean()
      .exec(),
    Quote.countDocuments(filter),
  ]);

  await enrichLeanQuoteRows(rows as never[], { budgetMs: env.NOMINATIM_REVERSE_BUDGET_MS });

  const items = rows.map((row) => ({
    id: String(row._id),
    customerProfileId: refId(row.customerProfileId),
    customer: row.customerProfileId as unknown as {
      companyName?: string;
      contactName?: string;
      email?: string;
    } | null,
    pickupArea: (row as { pickupArea?: string }).pickupArea ?? "",
    deliveryArea: (row as { deliveryArea?: string }).deliveryArea ?? "",
    originSummary: row.originSummary,
    destinationSummary: row.destinationSummary,
    status: row.status,
    amount: row.amount,
    currency: row.currency,
    receivedAt: row.receivedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  }));

  return { items, page, limit, total, totalPages: Math.ceil(total / limit) || 1 };
}

export async function getQuoteForAdmin(quoteId: string) {
  if (!Types.ObjectId.isValid(quoteId)) {
    throw ApiError.badRequest("Invalid quote id");
  }
  const row = await Quote.findById(quoteId)
    .populate("customerProfileId", "companyName contactName email phone addressLine1 city stateOrRegion postalCode country")
    .populate("carrierProfileId", "companyName contactName email")
    .lean()
    .exec();
  if (!row) {
    throw ApiError.notFound("Quote not found");
  }
  await enrichLeanQuoteRows([row as Record<string, unknown>], { budgetMs: Math.max(env.NOMINATIM_REVERSE_BUDGET_MS, 20_000) });
  const [pendDel, pendEdit, shipmentRow] = await Promise.all([
    QuoteDeleteRequest.findOne({ quoteId: row._id, status: QuoteDeleteRequestStatus.PENDING }).lean(),
    QuoteEditRequest.findOne({ quoteId: row._id, status: QuoteEditRequestStatus.PENDING }).lean(),
    Shipment.findOne({ quoteId: row._id }).lean().exec(),
  ]);

  function serializeRatingEntry(r?: { stars: number; comment?: string; ratedAt: Date } | null) {
    if (!r?.ratedAt) {
      return null;
    }
    return {
      stars: r.stars,
      ...(r.comment ? { comment: r.comment } : {}),
      ratedAt: r.ratedAt.toISOString(),
    };
  }

  const shipment = shipmentRow
    ? {
        id: String(shipmentRow._id),
        referenceCode: shipmentRow.referenceCode,
        status: shipmentRow.status,
        deliveredAt: shipmentRow.deliveredAt?.toISOString() ?? null,
        completedAt: shipmentRow.completedAt?.toISOString() ?? null,
        carrierToShipperRating: serializeRatingEntry(
          shipmentRow.carrierToShipperRating as { stars: number; comment?: string; ratedAt: Date } | undefined
        ),
        carrierToShipperSkippedAt: shipmentRow.carrierToShipperSkippedAt?.toISOString() ?? null,
        shipperToCarrierRating: serializeRatingEntry(
          shipmentRow.shipperToCarrierRating as { stars: number; comment?: string; ratedAt: Date } | undefined
        ),
        shipperToCarrierSkippedAt: shipmentRow.shipperToCarrierSkippedAt?.toISOString() ?? null,
      }
    : null;

  return {
    id: String(row._id),
    customerProfileId: refId(row.customerProfileId),
    carrierProfileId: row.carrierProfileId ? refId(row.carrierProfileId) : null,
    customer: row.customerProfileId,
    carrier: row.carrierProfileId,
    pickup: quoteLatLngOut((row as { pickupGeo?: unknown }).pickupGeo),
    delivery: quoteLatLngOut((row as { deliveryGeo?: unknown }).deliveryGeo),
    pickupAt: (row as { pickupAt?: Date | null }).pickupAt?.toISOString() ?? null,
    deliveryAt: (row as { deliveryAt?: Date | null }).deliveryAt?.toISOString() ?? null,
    pickupArea: (row as { pickupArea?: string }).pickupArea ?? "",
    deliveryArea: (row as { deliveryArea?: string }).deliveryArea ?? "",
    originSummary: row.originSummary,
    destinationSummary: row.destinationSummary,
    cargoDescription: row.cargoDescription,
    amount: row.amount,
    currency: row.currency,
    status: row.status,
    receivedAt: row.receivedAt.toISOString(),
    customerSelfEditUsed: Boolean(row.customerSelfEditUsed),
    customerEditWindowEndsAt: row.customerEditWindowEndsAt?.toISOString() ?? null,
    shipment,
    pendingDeleteRequest: pendDel
      ? { id: String(pendDel._id), reason: pendDel.reason, createdAt: pendDel.createdAt.toISOString() }
      : null,
    pendingEditRequest: pendEdit
      ? {
          id: String(pendEdit._id),
          reason: pendEdit.reason,
          requestedChanges: pendEdit.requestedChanges ?? null,
          createdAt: pendEdit.createdAt.toISOString(),
        }
      : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listPendingQuoteRequests() {
  const [deletes, edits] = await Promise.all([
    QuoteDeleteRequest.find({ status: QuoteDeleteRequestStatus.PENDING })
      .sort({ createdAt: -1 })
      .populate("quoteId")
      .populate("customerProfileId", "companyName contactName email")
      .lean()
      .exec(),
    QuoteEditRequest.find({ status: QuoteEditRequestStatus.PENDING })
      .sort({ createdAt: -1 })
      .populate("quoteId")
      .populate("customerProfileId", "companyName contactName email")
      .lean()
      .exec(),
  ]);

  return {
    deleteRequests: deletes.map((r) => ({
      id: String(r._id),
      quoteId: requestQuoteId(r.quoteId),
      quote: quoteRefSummary(r.quoteId),
      customerProfileId: refId(r.customerProfileId),
      customer: r.customerProfileId,
      reason: r.reason,
      createdAt: r.createdAt.toISOString(),
    })),
    editRequests: edits.map((r) => ({
      id: String(r._id),
      quoteId: requestQuoteId(r.quoteId),
      quote: quoteRefSummary(r.quoteId),
      customerProfileId: refId(r.customerProfileId),
      customer: r.customerProfileId,
      reason: r.reason,
      requestedChanges: r.requestedChanges ?? null,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function approveDeleteRequest(adminUserId: string, requestId: string) {
  if (!Types.ObjectId.isValid(requestId)) {
    throw ApiError.badRequest("Invalid request id");
  }
  const reqDoc = await QuoteDeleteRequest.findById(requestId).exec();
  if (!reqDoc || reqDoc.status !== QuoteDeleteRequestStatus.PENDING) {
    throw ApiError.notFound("Pending delete request not found");
  }
  const quoteId = reqDoc.quoteId as Types.ObjectId;
  const qrId = reqDoc._id as Types.ObjectId;
  const customerProfileId = reqDoc.customerProfileId as Types.ObjectId;

  await notificationService.removeNotificationsForQuoteRequest(qrId);
  await notificationService.notifyCustomerRequestOutcome({
    customerProfileId,
    quoteId,
    quoteRequestId: qrId,
    requestKind: "delete",
    outcome: "approved",
    title: "Your delete request was approved",
    body: "The quote has been removed from the system.",
  });

  await QuoteEditRequest.deleteMany({ quoteId });
  await Quote.deleteOne({ _id: quoteId });
  reqDoc.status = QuoteDeleteRequestStatus.APPROVED;
  reqDoc.reviewedByAdminId = new Types.ObjectId(adminUserId);
  reqDoc.reviewedAt = new Date();
  await reqDoc.save();
}

export async function rejectDeleteRequest(adminUserId: string, requestId: string, adminNote?: string) {
  if (!Types.ObjectId.isValid(requestId)) {
    throw ApiError.badRequest("Invalid request id");
  }
  const reqDoc = await QuoteDeleteRequest.findById(requestId).exec();
  if (!reqDoc || reqDoc.status !== QuoteDeleteRequestStatus.PENDING) {
    throw ApiError.notFound("Pending delete request not found");
  }
  const qrId = reqDoc._id as Types.ObjectId;
  const quoteId = reqDoc.quoteId as Types.ObjectId;
  const customerProfileId = reqDoc.customerProfileId as Types.ObjectId;

  reqDoc.status = QuoteDeleteRequestStatus.REJECTED;
  reqDoc.reviewedByAdminId = new Types.ObjectId(adminUserId);
  reqDoc.reviewedAt = new Date();
  reqDoc.adminNote = adminNote?.trim();
  await reqDoc.save();

  await notificationService.removeNotificationsForQuoteRequest(qrId);
  const note = adminNote?.trim();
  await notificationService.notifyCustomerRequestOutcome({
    customerProfileId,
    quoteId,
    quoteRequestId: qrId,
    requestKind: "delete",
    outcome: "rejected",
    title: "Your delete request was declined",
    body: note ? `Administrator note: ${note}` : undefined,
  });
}

export async function applyEditRequest(adminUserId: string, requestId: string, input: ApplyEditInput) {
  if (!Types.ObjectId.isValid(requestId)) {
    throw ApiError.badRequest("Invalid request id");
  }
  const reqDoc = await QuoteEditRequest.findById(requestId).exec();
  if (!reqDoc || reqDoc.status !== QuoteEditRequestStatus.PENDING) {
    throw ApiError.notFound("Pending edit request not found");
  }
  const quote = await Quote.findById(reqDoc.quoteId).exec();
  if (!quote) {
    throw ApiError.notFound("Quote no longer exists");
  }

  if (input.pickupArea !== undefined) quote.pickupArea = input.pickupArea.trim();
  if (input.deliveryArea !== undefined) quote.deliveryArea = input.deliveryArea.trim();
  if (input.originSummary !== undefined) quote.originSummary = input.originSummary;
  if (input.destinationSummary !== undefined) quote.destinationSummary = input.destinationSummary;
  if (input.cargoDescription !== undefined) quote.cargoDescription = input.cargoDescription;
  if (input.amount !== undefined) quote.amount = input.amount;
  if (input.currency !== undefined) quote.currency = input.currency.toUpperCase();
  if (input.status !== undefined) {
    const s = input.status as QuoteStatusType;
    if (!Object.values(QuoteStatus).includes(s)) {
      throw ApiError.badRequest("Invalid quote status");
    }
    quote.status = s;
  }

  await quote.save();

  reqDoc.status = QuoteEditRequestStatus.APPLIED;
  reqDoc.reviewedByAdminId = new Types.ObjectId(adminUserId);
  reqDoc.reviewedAt = new Date();
  reqDoc.adminNote = input.adminNote?.trim();
  await reqDoc.save();

  const qrId = reqDoc._id as Types.ObjectId;
  const customerProfileId = reqDoc.customerProfileId as Types.ObjectId;
  await notificationService.removeNotificationsForQuoteRequest(qrId);
  const admNote = input.adminNote?.trim();
  await notificationService.notifyCustomerRequestOutcome({
    customerProfileId,
    quoteId: quote._id as Types.ObjectId,
    quoteRequestId: qrId,
    requestKind: "edit",
    outcome: "applied",
    title: "Your edit request was applied",
    body: admNote ? `Administrator note: ${admNote}` : "The quote was updated as requested.",
  });
}

export async function rejectEditRequest(adminUserId: string, requestId: string, adminNote?: string) {
  if (!Types.ObjectId.isValid(requestId)) {
    throw ApiError.badRequest("Invalid request id");
  }
  const reqDoc = await QuoteEditRequest.findById(requestId).exec();
  if (!reqDoc || reqDoc.status !== QuoteEditRequestStatus.PENDING) {
    throw ApiError.notFound("Pending edit request not found");
  }
  reqDoc.status = QuoteEditRequestStatus.REJECTED;
  reqDoc.reviewedByAdminId = new Types.ObjectId(adminUserId);
  reqDoc.reviewedAt = new Date();
  reqDoc.adminNote = adminNote?.trim();
  await reqDoc.save();

  const qrId = reqDoc._id as Types.ObjectId;
  const customerProfileId = reqDoc.customerProfileId as Types.ObjectId;
  const quoteId = reqDoc.quoteId as Types.ObjectId;
  await notificationService.removeNotificationsForQuoteRequest(qrId);
  const note = adminNote?.trim();
  await notificationService.notifyCustomerRequestOutcome({
    customerProfileId,
    quoteId,
    quoteRequestId: qrId,
    requestKind: "edit",
    outcome: "rejected",
    title: "Your edit request was declined",
    body: note ? `Administrator note: ${note}` : undefined,
  });
}
