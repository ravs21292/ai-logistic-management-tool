import { randomBytes } from "crypto";
import { Types } from "mongoose";
import { Quote, QuoteStatus } from "../../models/Quote.js";
import { CustomerProfile } from "../../models/CustomerProfile.js";
import { CarrierProfile } from "../../models/CarrierProfile.js";
import { Shipment, ShipmentStatus } from "../../models/Shipment.js";
import { QuoteChatMessage } from "../../models/QuoteChatMessage.js";
import { QuoteDealRequest, QuoteDealRequestStatus } from "../../models/QuoteDealRequest.js";
import { Invoice, InvoicePaymentStatus } from "../../models/Invoice.js";
import { ApiError } from "../../utils/ApiError.js";
import { UserRole } from "../../types/roles.js";
import type { z } from "zod";
import type {
  carrierQuoteSearchSchema,
  createDealRequestSchema,
  customerDealDecisionSchema,
} from "../../validators/carrierPortalSchemas.js";
import * as notificationService from "../notifications/notification.service.js";
import { emitChatMessageToUsers } from "../../realtime/notificationPush.js";
import { quoteLatLngOut } from "../../utils/quoteGeoSerde.js";
import { routeHintFromQuote } from "../customerPortal/quote.service.js";
import { emitShipmentStatusTracking } from "../shipmentTracking.service.js";
import { enrichLeanQuoteRows } from "../quoteRouteGeocode.service.js";
import { env } from "../../config/env.js";
import * as invoiceService from "../invoice.service.js";
import { canCarrierStillRateShipper, getRatingRevealAt, isRatingRevealed } from "../shipmentRatingVisibility.service.js";

type QuoteSearchInput = z.infer<typeof carrierQuoteSearchSchema>;
type DealRequestInput = z.infer<typeof createDealRequestSchema>;
type DealDecisionInput = z.infer<typeof customerDealDecisionSchema>;

/** Stored on deal rows; carrier no longer submits type — shipper quote defines the lane. */
const DEAL_SHIPMENT_TYPE_FROM_QUOTE = "As per shipper quote";

function ensureId(id: string, name: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) {
    throw ApiError.badRequest(`Invalid ${name}`);
  }
  return new Types.ObjectId(id);
}

type QuoteAccessFields = {
  _id: Types.ObjectId;
  status?: string;
  carrierProfileId?: Types.ObjectId | null;
  notifiedCarrierProfileIds?: Types.ObjectId[] | null;
};

/**
 * Submitted/quoted quotes: carrier may browse only if their profile is on the persisted notification roster
 * (`notifiedCarrierProfileIds`), or they already have a deal request on this quote. After acceptance, only the
 * awarded carrier keeps access. Empty/missing rosters do not grant open-market access (avoids new carriers seeing old quotes).
 */
function carrierInvitedToOpenQuote(quote: QuoteAccessFields, carrierProfileId: string): boolean {
  const ids = quote.notifiedCarrierProfileIds;
  if (!Array.isArray(ids) || ids.length === 0) {
    return false;
  }
  return ids.some((id) => String(id) === carrierProfileId);
}

async function carrierCanAccessQuote(quote: QuoteAccessFields, carrierProfileId: string): Promise<boolean> {
  const st = quote.status;
  const oid = ensureId(carrierProfileId, "carrier profile id");
  const assigned = quote.carrierProfileId != null && String(quote.carrierProfileId) === carrierProfileId;

  if (st === QuoteStatus.ACCEPTED) {
    return assigned;
  }
  if (st === QuoteStatus.SUBMITTED || st === QuoteStatus.QUOTED) {
    if (carrierInvitedToOpenQuote(quote, carrierProfileId)) {
      return true;
    }
    const hasDeal = await QuoteDealRequest.exists({ quoteId: quote._id, carrierProfileId: oid });
    return Boolean(hasDeal);
  }
  if (!quote.carrierProfileId) {
    return false;
  }
  return String(quote.carrierProfileId) === carrierProfileId;
}

type MyDealLean = { quoteId: Types.ObjectId; status: string; createdAt: Date };

/** Latest meaningful deal state for this carrier on a quote (for UI: pending / approved / …). */
function myDealRequestLabelForQuote(quoteId: Types.ObjectId, mine: MyDealLean[]): string | null {
  const forQ = mine.filter((d) => String(d.quoteId) === String(quoteId));
  if (forQ.some((d) => d.status === QuoteDealRequestStatus.PENDING)) return QuoteDealRequestStatus.PENDING;
  const sorted = [...forQ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return sorted[0]?.status ?? null;
}

function serializeQuoteLite(
  row: {
    _id: Types.ObjectId;
    customerProfileId: Types.ObjectId;
    carrierProfileId?: Types.ObjectId | null;
    pickupArea?: string;
    deliveryArea?: string;
    originSummary: string;
    destinationSummary: string;
    cargoDescription: string;
    weightKg?: number;
    shipmentType?: string;
    vehicleType?: string;
    urgencyLevel?: string;
    amount: number;
    currency: string;
    status: string;
    receivedAt: Date;
    createdAt: Date;
  },
  options?: { viewerCarrierProfileId?: string }
) {
  const r = row as typeof row & { pickupGeo?: unknown; deliveryGeo?: unknown; pickupAt?: Date | null; deliveryAt?: Date | null };
  const viewer = options?.viewerCarrierProfileId?.trim();
  const awardedTo = row.carrierProfileId ? String(row.carrierProfileId) : null;
  const displayStatus =
    viewer &&
    row.status === QuoteStatus.ACCEPTED &&
    awardedTo &&
    awardedTo !== viewer
      ? "not_selected"
      : undefined;

  return {
    id: String(row._id),
    customerProfileId: String(row.customerProfileId),
    carrierProfileId: row.carrierProfileId ? String(row.carrierProfileId) : null,
    pickup: quoteLatLngOut(r.pickupGeo),
    delivery: quoteLatLngOut(r.deliveryGeo),
    pickupAt: r.pickupAt ? new Date(r.pickupAt).toISOString() : null,
    deliveryAt: r.deliveryAt ? new Date(r.deliveryAt).toISOString() : null,
    pickupArea: r.pickupArea ?? "",
    deliveryArea: r.deliveryArea ?? "",
    originSummary: row.originSummary,
    destinationSummary: row.destinationSummary,
    cargoDescription: row.cargoDescription,
    weightKg: r.weightKg != null && Number.isFinite(r.weightKg) ? r.weightKg : null,
    shipmentType: r.shipmentType ?? null,
    vehicleType: r.vehicleType ?? null,
    urgencyLevel: r.urgencyLevel ?? null,
    amount: row.amount,
    currency: row.currency,
    status: row.status,
    ...(displayStatus ? { displayStatus } : {}),
    receivedAt: row.receivedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

export async function searchQuotesForCarrier(carrierProfileId: string, q: QuoteSearchInput) {
  const carrierOid = ensureId(carrierProfileId, "carrier profile id");
  /** Avoid `Model.distinct()` — not allowed when MongoDB client uses Stable API v1 with `apiStrict: true`. */
  const dealRows = await QuoteDealRequest.find({ carrierProfileId: carrierOid })
    .select("quoteId")
    .lean()
    .exec();
  const dealQuoteIdSet = new Set<string>();
  for (const r of dealRows) {
    if (r.quoteId) {
      dealQuoteIdSet.add(String(r.quoteId));
    }
  }
  const dealQuoteIds = [...dealQuoteIdSet].map((id) => new Types.ObjectId(id));

  /**
   * Standard `{ notifiedCarrierProfileIds: carrierOid }` matches documents whose array contains that profile.
   * Avoid `$expr` + `$in` here — some MongoDB/driver combinations failed to match ObjectIds in the array, so carriers
   * received toasts but saw an empty quote list.
   */
  const visibilityOr: Record<string, unknown>[] = [
    { notifiedCarrierProfileIds: carrierOid },
    { carrierProfileId: carrierOid },
  ];
  if (dealQuoteIds.length > 0) {
    visibilityOr.push({ _id: { $in: dealQuoteIds } });
  }
  const andClauses: Record<string, unknown>[] = [
    {
      $or: [
        { status: { $in: [QuoteStatus.SUBMITTED, QuoteStatus.QUOTED] } },
        { status: QuoteStatus.ACCEPTED, carrierProfileId: carrierOid },
        { status: QuoteStatus.COMPLETED, carrierProfileId: carrierOid },
      ],
    },
    { $or: visibilityOr },
  ];
  const searchText = (q.search ?? "").trim();
  if (searchText.length > 0) {
    const rx = new RegExp(searchText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    andClauses.push({
      $or: [
        { pickupArea: rx },
        { deliveryArea: rx },
        { originSummary: rx },
        { destinationSummary: rx },
        { cargoDescription: rx },
      ],
    });
  } else {
    if (q.origin) {
      const rx = new RegExp(q.origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      andClauses.push({ $or: [{ pickupArea: rx }, { originSummary: rx }] });
    }
    if (q.destination) {
      const rx = new RegExp(q.destination.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      andClauses.push({ $or: [{ deliveryArea: rx }, { destinationSummary: rx }] });
    }
  }
  if (q.minAmount !== undefined || q.maxAmount !== undefined) {
    const amount: Record<string, number> = {};
    if (q.minAmount !== undefined) amount.$gte = q.minAmount;
    if (q.maxAmount !== undefined) amount.$lte = q.maxAmount;
    andClauses.push({ amount });
  }
  const filter: Record<string, unknown> = { $and: andClauses };
  const skip = (q.page - 1) * q.limit;
  const [rows, total] = await Promise.all([
    Quote.find(filter).sort({ receivedAt: -1 }).skip(skip).limit(q.limit).lean().exec(),
    Quote.countDocuments(filter),
  ]);
  await enrichLeanQuoteRows(rows as never[], { budgetMs: env.NOMINATIM_REVERSE_BUDGET_MS });
  const quoteIds = rows.map((r) => r._id as Types.ObjectId);
  const myDeals: MyDealLean[] =
    quoteIds.length === 0
      ? []
      : ((await QuoteDealRequest.find({ quoteId: { $in: quoteIds }, carrierProfileId: carrierOid })
          .select("quoteId status createdAt")
          .lean()
          .exec()) as MyDealLean[]);

  const viewerId = String(carrierOid);
  return {
    items: rows.map((r) => ({
      ...serializeQuoteLite(r as never, { viewerCarrierProfileId: viewerId }),
      myDealRequestStatus: myDealRequestLabelForQuote(r._id as Types.ObjectId, myDeals),
    })),
    page: q.page,
    limit: q.limit,
    total,
    totalPages: Math.ceil(total / q.limit) || 1,
  };
}

export async function getQuoteForCarrier(carrierProfileId: string, quoteId: string) {
  const qid = ensureId(quoteId, "quote id");
  const row = await Quote.findById(qid).lean().exec();
  if (!row) throw ApiError.notFound("Quote not found");
  if (!(await carrierCanAccessQuote(row as QuoteAccessFields, carrierProfileId))) {
    throw ApiError.forbidden("You do not have access to this quote.");
  }
  await enrichLeanQuoteRows([row as Record<string, unknown>], { budgetMs: Math.max(env.NOMINATIM_REVERSE_BUDGET_MS, 20_000) });
  const myDeals = (await QuoteDealRequest.find({
    quoteId: row._id,
    carrierProfileId: ensureId(carrierProfileId, "carrier profile id"),
  })
    .select("quoteId status createdAt")
    .lean()
    .exec()) as MyDealLean[];
  const customer = await CustomerProfile.findById(row.customerProfileId)
    .select("companyName contactName")
    .lean()
    .exec();
  return {
    ...serializeQuoteLite(row as never, { viewerCarrierProfileId: carrierProfileId }),
    myDealRequestStatus: myDealRequestLabelForQuote(row._id as Types.ObjectId, myDeals),
    customer: customer
      ? {
          companyName: customer.companyName,
          contactName: customer.contactName,
        }
      : null,
  };
}

async function uniqueShipmentReference(): Promise<string> {
  for (let i = 0; i < 8; i += 1) {
    const code = `SH-${randomBytes(5).toString("hex").toUpperCase()}`;
    const exists = await Shipment.exists({ referenceCode: code });
    if (!exists) return code;
  }
  throw ApiError.internal("Could not allocate unique shipment reference");
}

export async function createDealRequest(
  _carrierUserId: string,
  carrierProfileId: string,
  quoteId: string,
  input: DealRequestInput
) {
  const qid = ensureId(quoteId, "quote id");
  const quote = await Quote.findById(qid).exec();
  if (!quote) throw ApiError.notFound("Quote not found");
  if (!(await carrierCanAccessQuote(quote as unknown as QuoteAccessFields, carrierProfileId))) {
    throw ApiError.forbidden("You do not have access to this quote.");
  }
  if (quote.status === QuoteStatus.CANCELLED || quote.status === QuoteStatus.COMPLETED || quote.status === QuoteStatus.REJECTED) {
    throw ApiError.badRequest("Deal request cannot be created for this quote status");
  }

  const myPending = await QuoteDealRequest.findOne({
    quoteId: qid,
    carrierProfileId: ensureId(carrierProfileId, "carrier profile id"),
    status: QuoteDealRequestStatus.PENDING,
  }).exec();
  if (myPending) throw ApiError.conflict("You already have a pending deal request for this quote");

  const myResolved = await QuoteDealRequest.findOne({
    quoteId: qid,
    carrierProfileId: ensureId(carrierProfileId, "carrier profile id"),
    status: { $in: [QuoteDealRequestStatus.REJECTED, QuoteDealRequestStatus.CANCELLED] },
  })
    .sort({ createdAt: -1 })
    .exec();
  if (myResolved) {
    const msg =
      myResolved.status === QuoteDealRequestStatus.REJECTED
        ? "The shipper declined your proposal for this quote. You cannot submit another approval request for this lane."
        : "This quote was awarded to another carrier. You cannot submit another proposal for this lane.";
    throw ApiError.conflict(msg);
  }

  /** Do not set `quote.carrierProfileId` here — that field means “awarded carrier” only after shipper approval. */
  quote.status = QuoteStatus.QUOTED;
  await quote.save();

  const loadAtFromQuote =
    quote.pickupAt && !Number.isNaN(new Date(quote.pickupAt).getTime())
      ? new Date(quote.pickupAt)
      : quote.receivedAt
        ? new Date(quote.receivedAt)
        : new Date();

  const deal = await QuoteDealRequest.create({
    quoteId: qid,
    customerProfileId: quote.customerProfileId,
    carrierProfileId: ensureId(carrierProfileId, "carrier profile id"),
    shipmentType: DEAL_SHIPMENT_TYPE_FROM_QUOTE,
    agreedPrice: input.agreedPrice,
    currency: input.currency.toUpperCase(),
    routeSummary: input.routeSummary,
    truckNumberPlate: input.truckNumberPlate,
    driverName: input.driverName,
    loadAt: loadAtFromQuote,
    status: QuoteDealRequestStatus.PENDING,
  });

  await notificationService.notifyCustomerDealRequestPending({
    customerProfileId: quote.customerProfileId as Types.ObjectId,
    quoteId: qid,
    dealRequestId: deal._id as Types.ObjectId,
    title: "New carrier shipment approval request",
    body: `Carrier submitted a shipment proposal for quote ${routeHintFromQuote(quote)}.`,
  });

  return { id: String(deal._id), status: deal.status };
}

export async function listMyShipments(carrierProfileId: string, page: number, limit: number, search?: string) {
  const skip = (page - 1) * limit;
  const filter: Record<string, unknown> = {
    carrierProfileId: ensureId(carrierProfileId, "carrier profile id"),
  };
  const txt = (search ?? "").trim();
  if (txt.length > 0) {
    const rx = new RegExp(txt.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ referenceCode: rx }, { status: rx }];
  }
  const [rows, total] = await Promise.all([
    Shipment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean().exec(),
    Shipment.countDocuments(filter),
  ]);
  const items = rows.map((s) => {
    const cts = s.carrierToShipperRating as { stars: number; comment?: string; ratedAt: Date } | undefined;
    const cSkip = s.carrierToShipperSkippedAt as Date | undefined;
    const stc = s.shipperToCarrierRating as { stars: number; comment?: string; ratedAt: Date } | undefined;
    const revealAt = getRatingRevealAt(s);
    const revealed = isRatingRevealed(s);
    return {
      id: String(s._id),
      quoteId: s.quoteId ? String(s.quoteId) : null,
      referenceCode: s.referenceCode,
      status: s.status,
      revenue: s.revenue,
      currency: s.currency,
      startedAt: s.startedAt?.toISOString() ?? null,
      deliveredAt: s.deliveredAt?.toISOString() ?? null,
      completedAt: s.completedAt?.toISOString() ?? null,
      createdAt: s.createdAt.toISOString(),
      canRateShipper: canCarrierStillRateShipper(s as never),
      carrierToShipperRating: cts
        ? {
            stars: cts.stars,
            ...(cts.comment ? { comment: cts.comment } : {}),
            ratedAt: cts.ratedAt.toISOString(),
          }
        : null,
      carrierToShipperSkippedAt: cSkip?.toISOString() ?? null,
      shipperToCarrierRating:
        revealed && stc
          ? {
              stars: stc.stars,
              ...(stc.comment ? { comment: stc.comment } : {}),
              ratedAt: stc.ratedAt.toISOString(),
            }
          : null,
      shipperToCarrierSkippedAt: (s.shipperToCarrierSkippedAt as Date | undefined)?.toISOString() ?? null,
      ratingRevealAt: revealAt.toISOString(),
      ratingRevealed: revealed,
    };
  });
  return {
    items,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

export async function getMyShipmentSummary(carrierProfileId: string) {
  const carrierId = ensureId(carrierProfileId, "carrier profile id");
  const [rows, revenueAgg] = await Promise.all([
    Shipment.aggregate<{ _id: string; count: number }>([
      { $match: { carrierProfileId: carrierId } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]).exec(),
    Invoice.aggregate<{ _id: null; total: number }>([
      { $match: { carrierProfileId: carrierId, paymentStatus: InvoicePaymentStatus.PAID } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]).exec(),
  ]);
  const byStatus = new Map(rows.map((r) => [r._id, r.count]));
  const inProgress =
    (byStatus.get(ShipmentStatus.PENDING) ?? 0) +
    (byStatus.get(ShipmentStatus.IN_PROGRESS) ?? 0) +
    (byStatus.get(ShipmentStatus.DELIVERED) ?? 0);
  const completed = byStatus.get(ShipmentStatus.COMPLETED) ?? 0;
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  const totalRevenue = revenueAgg[0]?.total ?? 0;
  return { total, inProgress, completed, totalRevenue };
}

export async function startShipmentForCarrier(carrierProfileId: string, shipmentId: string) {
  const sid = ensureId(shipmentId, "shipment id");
  const shipment = await Shipment.findById(sid).exec();
  if (!shipment) throw ApiError.notFound("Shipment not found");
  if (String(shipment.carrierProfileId) !== carrierProfileId) throw ApiError.forbidden("Not your shipment");
  if (shipment.status !== ShipmentStatus.PENDING) {
    throw ApiError.badRequest("Only pending shipments can be started");
  }
  shipment.status = ShipmentStatus.IN_PROGRESS;
  shipment.startedAt = shipment.startedAt ?? new Date();
  await shipment.save();
  emitShipmentStatusTracking(shipment);

  if (shipment.quoteId && shipment.customerProfileId) {
    const quote = await Quote.findById(shipment.quoteId).select("originSummary destinationSummary").lean().exec();
    const route = quote ? `${quote.originSummary} → ${quote.destinationSummary}` : "your shipment";
    await notificationService.notifyCustomerShipmentStarted({
      customerProfileId: shipment.customerProfileId as Types.ObjectId,
      quoteId: shipment.quoteId as Types.ObjectId,
      shipmentId: shipment._id as Types.ObjectId,
      title: "Carrier started the shipment",
      body: `Trip started for ${route} (ref. ${shipment.referenceCode}).`,
    });
  }
}

/** Carrier marks goods delivered; shipper confirms completion separately. */
export async function deliverShipmentForCarrier(carrierProfileId: string, shipmentId: string) {
  const sid = ensureId(shipmentId, "shipment id");
  const shipment = await Shipment.findById(sid).exec();
  if (!shipment) throw ApiError.notFound("Shipment not found");
  if (String(shipment.carrierProfileId) !== carrierProfileId) throw ApiError.forbidden("Not your shipment");
  if (shipment.status !== ShipmentStatus.IN_PROGRESS) {
    throw ApiError.badRequest("Mark as delivered only after the shipment has been started");
  }
  shipment.status = ShipmentStatus.DELIVERED;
  shipment.deliveredAt = new Date();
  await shipment.save();
  emitShipmentStatusTracking(shipment);

  if (shipment.quoteId && shipment.customerProfileId) {
    const quote = await Quote.findById(shipment.quoteId).select("originSummary destinationSummary").lean().exec();
    const route = quote ? `${quote.originSummary} → ${quote.destinationSummary}` : "your shipment";
    await notificationService.notifyCustomerShipmentDelivered({
      customerProfileId: shipment.customerProfileId as Types.ObjectId,
      quoteId: shipment.quoteId as Types.ObjectId,
      shipmentId: shipment._id as Types.ObjectId,
      title: "Shipment marked as delivered",
      body: `Carrier marked delivery for ${route}. Open the quote to confirm completion.`,
    });
  }
}

export async function listQuoteChatForUser(quoteId: string, userId: string) {
  return listQuoteChatForUserByCarrier(quoteId, userId);
}

export async function listQuoteChatForUserByCarrier(
  quoteId: string,
  userId: string,
  options?: { carrierProfileId?: string }
) {
  const qid = ensureId(quoteId, "quote id");
  const uid = ensureId(userId, "user id");
  const quote = await Quote.findById(qid).select("customerProfileId").lean().exec();
  const cust = quote ? await CustomerProfile.findOne({ userId: uid }).select("_id").lean().exec() : null;
  const isShipperForQuote = Boolean(cust && quote && String(cust._id) === String(quote.customerProfileId));

  const filter: Record<string, unknown> = {
    quoteId: qid,
    /** Array field: use $nin so "hidden for me" is correct; $ne on arrays is not "not in array". */
    deletedByUserIds: { $nin: [uid] },
  };
  /** Carriers only see their own thread with the shipper; shipper sees every carrier conversation on this quote. */
  if (!isShipperForQuote) {
    filter.$or = [{ senderUserId: uid }, { recipientUserId: uid }];
  } else if (options?.carrierProfileId) {
    const cp = await CarrierProfile.findById(ensureId(options.carrierProfileId, "carrier profile id"))
      .select("userId")
      .lean()
      .exec();
    if (!cp) {
      throw ApiError.notFound("Carrier not found");
    }
    filter.$or = [{ senderUserId: cp.userId }, { recipientUserId: cp.userId }];
  }

  const rows = await QuoteChatMessage.find(filter)
    .sort({ createdAt: 1 })
    .lean()
    .exec();
  return rows.map((m) => ({
    id: String(m._id),
    quoteId: String(m.quoteId),
    senderUserId: String(m.senderUserId),
    senderRole: m.senderRole,
    recipientUserId: String(m.recipientUserId),
    recipientRole: m.recipientRole,
    body: m.body,
    createdAt: m.createdAt.toISOString(),
  }));
}

export async function listCustomerQuoteChatThreads(customerProfileId: string, quoteId: string, userId: string) {
  const qid = ensureId(quoteId, "quote id");
  const uid = ensureId(userId, "user id");
  const quote = await Quote.findById(qid).select("customerProfileId").lean().exec();
  if (!quote || String(quote.customerProfileId) !== customerProfileId) {
    throw ApiError.notFound("Quote not found");
  }
  const rows = await QuoteChatMessage.find({
    quoteId: qid,
    deletedByUserIds: { $nin: [uid] },
    $or: [{ senderRole: UserRole.CARRIER }, { recipientRole: UserRole.CARRIER }],
  })
    .sort({ createdAt: -1 })
    .lean()
    .exec();
  if (rows.length === 0) {
    return [];
  }
  const latestByCarrierUserId = new Map<string, { createdAt: Date; body: string }>();
  for (const m of rows) {
    const carrierUserId =
      m.senderRole === UserRole.CARRIER ? String(m.senderUserId) : String(m.recipientUserId);
    if (!latestByCarrierUserId.has(carrierUserId)) {
      latestByCarrierUserId.set(carrierUserId, { createdAt: m.createdAt, body: m.body });
    }
  }
  const carrierUserOids = [...latestByCarrierUserId.keys()].map((id) => ensureId(id, "carrier user id"));
  const carriers = await CarrierProfile.find({ userId: { $in: carrierUserOids } })
    .select("_id userId companyName contactName")
    .lean()
    .exec();
  return carriers
    .map((c) => {
      const key = String(c.userId);
      const latest = latestByCarrierUserId.get(key);
      if (!latest) return null;
      return {
        carrierProfileId: String(c._id),
        carrierUserId: key,
        companyName: c.companyName,
        contactName: c.contactName,
        lastMessageAt: latest.createdAt.toISOString(),
        lastMessagePreview: latest.body.slice(0, 140),
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());
}

export async function sendCarrierMessage(carrierUserId: string, carrierProfileId: string, quoteId: string, message: string) {
  const qid = ensureId(quoteId, "quote id");
  const quote = await Quote.findById(qid).exec();
  if (!quote) throw ApiError.notFound("Quote not found");
  if (!(await carrierCanAccessQuote(quote as unknown as QuoteAccessFields, carrierProfileId))) {
    throw ApiError.forbidden("You do not have access to this quote.");
  }

  const customer = await CustomerProfile.findById(quote.customerProfileId).select("userId").lean().exec();
  if (!customer) throw ApiError.notFound("Customer not found for this quote");
  const carrierProfile = await CarrierProfile.findById(ensureId(carrierProfileId, "carrier profile id"))
    .select("companyName contactName")
    .lean()
    .exec();
  if (!carrierProfile) throw ApiError.notFound("Carrier not found for this quote");

  const doc = await QuoteChatMessage.create({
    quoteId: qid,
    senderUserId: ensureId(carrierUserId, "user id"),
    senderRole: UserRole.CARRIER,
    recipientUserId: customer.userId,
    recipientRole: UserRole.CUSTOMER,
    body: message.trim(),
    deletedByUserIds: [],
  });
  await notificationService.notifyCustomerChatMessage({
    customerProfileId: quote.customerProfileId as Types.ObjectId,
    carrierName: carrierProfile.contactName || carrierProfile.companyName,
    quoteId: qid,
    messageId: doc._id as Types.ObjectId,
    body: doc.body,
  });
  emitChatMessageToUsers([String(carrierUserId), String(customer.userId)], {
    quoteId: String(qid),
    senderRole: UserRole.CARRIER,
    body: doc.body,
    createdAt: doc.createdAt.toISOString(),
  });
  return { id: String(doc._id), createdAt: doc.createdAt.toISOString() };
}

export async function sendCustomerMessage(
  customerUserId: string,
  customerProfileId: string,
  quoteId: string,
  message: string,
  carrierProfileId?: string
) {
  const qid = ensureId(quoteId, "quote id");
  const quote = await Quote.findById(qid).exec();
  if (!quote || String(quote.customerProfileId) !== customerProfileId) throw ApiError.notFound("Quote not found");

  let targetCarrierProfileId = carrierProfileId
    ? ensureId(carrierProfileId, "carrier profile id")
    : (quote.carrierProfileId as Types.ObjectId | null | undefined);
  if (carrierProfileId) {
    const hasDeal = await QuoteDealRequest.exists({
      quoteId: qid,
      carrierProfileId: targetCarrierProfileId,
    });
    const carrier = await CarrierProfile.findById(targetCarrierProfileId).select("userId").lean().exec();
    if (!carrier) throw ApiError.notFound("Carrier not found for this quote");
    const hasChat = await QuoteChatMessage.exists({
      quoteId: qid,
      $or: [{ senderUserId: carrier.userId }, { recipientUserId: carrier.userId }],
    });
    const isAwarded =
      quote.carrierProfileId && String(quote.carrierProfileId) === String(targetCarrierProfileId);
    if (!hasDeal && !hasChat && !isAwarded) {
      throw ApiError.forbidden("This carrier is not part of this quote conversation yet.");
    }
  }
  if (!targetCarrierProfileId) {
    const lastCarrierMsg = await QuoteChatMessage.findOne({
      quoteId: qid,
      $or: [{ senderRole: UserRole.CARRIER }, { recipientRole: UserRole.CARRIER }],
    })
      .sort({ createdAt: -1 })
      .lean()
      .exec();
    if (lastCarrierMsg) {
      const carrierUserId =
        lastCarrierMsg.senderRole === UserRole.CARRIER ? lastCarrierMsg.senderUserId : lastCarrierMsg.recipientUserId;
      const cp = await CarrierProfile.findOne({ userId: carrierUserId }).select("_id").lean().exec();
      if (cp) {
        targetCarrierProfileId = cp._id as Types.ObjectId;
      }
    }
  }
  if (!targetCarrierProfileId) {
    throw ApiError.badRequest("No carrier thread yet — reply after a carrier messages you.");
  }
  const carrier = await CarrierProfile.findById(targetCarrierProfileId).select("userId").lean().exec();
  if (!carrier) throw ApiError.notFound("Carrier not found for this quote");

  const doc = await QuoteChatMessage.create({
    quoteId: qid,
    senderUserId: ensureId(customerUserId, "user id"),
    senderRole: UserRole.CUSTOMER,
    recipientUserId: carrier.userId,
    recipientRole: UserRole.CARRIER,
    body: message.trim(),
    deletedByUserIds: [],
  });
  await notificationService.notifyCarrierChatMessage({
    carrierProfileId: targetCarrierProfileId,
    quoteId: qid,
    messageId: doc._id as Types.ObjectId,
    body: doc.body,
  });
  emitChatMessageToUsers([String(customerUserId), String(carrier.userId)], {
    quoteId: String(qid),
    senderRole: UserRole.CUSTOMER,
    body: doc.body,
    createdAt: doc.createdAt.toISOString(),
  });
  return { id: String(doc._id), createdAt: doc.createdAt.toISOString() };
}

export async function clearQuoteChatForUser(quoteId: string, userId: string) {
  await clearQuoteChatForUserByCarrier(quoteId, userId);
}

export async function clearQuoteChatForUserByCarrier(
  quoteId: string,
  userId: string,
  options?: { carrierProfileId?: string }
) {
  const uid = ensureId(userId, "user id");
  const qid = ensureId(quoteId, "quote id");
  const filter: Record<string, unknown> = {
    quoteId: qid,
    deletedByUserIds: { $nin: [uid] },
  };
  const quote = await Quote.findById(qid).select("customerProfileId").lean().exec();
  const cust = quote ? await CustomerProfile.findOne({ userId: uid }).select("_id").lean().exec() : null;
  const isShipperForQuote = Boolean(cust && quote && String(cust._id) === String(quote.customerProfileId));
  if (!isShipperForQuote) {
    filter.$or = [{ senderUserId: uid }, { recipientUserId: uid }];
  } else if (options?.carrierProfileId) {
    const cp = await CarrierProfile.findById(ensureId(options.carrierProfileId, "carrier profile id"))
      .select("userId")
      .lean()
      .exec();
    if (!cp) throw ApiError.notFound("Carrier not found");
    filter.$or = [{ senderUserId: cp.userId }, { recipientUserId: cp.userId }];
  }
  await QuoteChatMessage.updateMany(filter, { $addToSet: { deletedByUserIds: uid } });
}

function quoteListRouteLabel(q: {
  originSummary?: string;
  destinationSummary?: string;
  pickupArea?: string;
  deliveryArea?: string;
  _id: Types.ObjectId;
}): string {
  const origin = (q.originSummary ?? "").trim() || (q.pickupArea ?? "").trim();
  const dest = (q.destinationSummary ?? "").trim() || (q.deliveryArea ?? "").trim();
  if (origin && dest) return `${origin} → ${dest}`;
  if (origin) return origin;
  if (dest) return dest;
  return `Quote ${String(q._id).slice(-6)}`;
}

export async function listCustomerPendingDealRequests(customerProfileId: string) {
  const rows = await QuoteDealRequest.find({
    customerProfileId: ensureId(customerProfileId, "customer profile id"),
    status: QuoteDealRequestStatus.PENDING,
  })
    .sort({ createdAt: -1 })
    .lean()
    .exec();
  const carrierIds = [...new Set(rows.map((r) => r.carrierProfileId))];
  const carriers =
    carrierIds.length > 0
      ? await CarrierProfile.find({ _id: { $in: carrierIds } })
          .select("_id companyName")
          .lean()
          .exec()
      : [];
  const companyByCarrierId = new Map(carriers.map((c) => [String(c._id), (c.companyName ?? "").trim() || "Carrier"]));

  const quoteIds = [...new Set(rows.map((r) => r.quoteId))];
  const quotes =
    quoteIds.length > 0
      ? await Quote.find({ _id: { $in: quoteIds } })
          .select("_id originSummary destinationSummary pickupArea deliveryArea")
          .lean()
          .exec()
      : [];
  const quoteRouteById = new Map(quotes.map((q) => [String(q._id), quoteListRouteLabel(q)]));

  return rows.map((r) => ({
    id: String(r._id),
    quoteId: String(r.quoteId),
    carrierProfileId: String(r.carrierProfileId),
    carrierCompanyName: companyByCarrierId.get(String(r.carrierProfileId)) ?? "Carrier",
    shipmentType: r.shipmentType,
    agreedPrice: r.agreedPrice,
    currency: r.currency,
    routeSummary: r.routeSummary,
    quoteRouteSummary: quoteRouteById.get(String(r.quoteId)) ?? "",
    truckNumberPlate: r.truckNumberPlate,
    driverName: r.driverName,
    loadAt: r.loadAt.toISOString(),
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function decideDealRequest(
  customerUserId: string,
  customerProfileId: string,
  requestId: string,
  input: DealDecisionInput
) {
  const rid = ensureId(requestId, "request id");
  const row = await QuoteDealRequest.findById(rid).exec();
  if (!row || String(row.customerProfileId) !== customerProfileId) throw ApiError.notFound("Deal request not found");
  if (row.status !== QuoteDealRequestStatus.PENDING) throw ApiError.badRequest("Deal request is already resolved");

  const quote = await Quote.findById(row.quoteId).exec();
  if (!quote) throw ApiError.notFound("Quote not found");

  if (input.decision === "reject") {
    row.status = QuoteDealRequestStatus.REJECTED;
    row.customerDecisionNote = input.note?.trim();
    row.reviewedByCustomerUserId = ensureId(customerUserId, "user id");
    row.reviewedAt = new Date();
    await row.save();

    const pendingOthers = await QuoteDealRequest.countDocuments({
      quoteId: row.quoteId,
      status: QuoteDealRequestStatus.PENDING,
    });
    quote.status = pendingOthers > 0 ? QuoteStatus.QUOTED : QuoteStatus.SUBMITTED;
    if (quote.carrierProfileId && String(quote.carrierProfileId) === String(row.carrierProfileId)) {
      quote.set("carrierProfileId", null);
    }
    await quote.save();

    await notificationService.notifyCarrierDealOutcome({
      carrierProfileId: row.carrierProfileId as Types.ObjectId,
      quoteId: row.quoteId as Types.ObjectId,
      dealRequestId: row._id as Types.ObjectId,
      outcome: "rejected",
      title: "Shipment approval request was declined",
      body: input.note?.trim() || undefined,
    });
    return { status: row.status };
  }

  const otherPending = await QuoteDealRequest.find({
    quoteId: row.quoteId,
    status: QuoteDealRequestStatus.PENDING,
    _id: { $ne: row._id },
  }).exec();
  for (const o of otherPending) {
    o.status = QuoteDealRequestStatus.CANCELLED;
    o.reviewedAt = new Date();
    o.customerDecisionNote = "Closed — the shipper selected another carrier for this quote.";
    await o.save();
    await notificationService.notifyCarrierDealOutcome({
      carrierProfileId: o.carrierProfileId as Types.ObjectId,
      quoteId: o.quoteId as Types.ObjectId,
      dealRequestId: o._id as Types.ObjectId,
      outcome: "cancelled",
      title: "Customer selected another carrier for this quote",
      body: "Your shipment approval request was closed. The shipper accepted a different carrier — you can keep browsing open quotes.",
    });
  }

  row.status = QuoteDealRequestStatus.APPROVED;
  row.customerDecisionNote = input.note?.trim();
  row.reviewedByCustomerUserId = ensureId(customerUserId, "user id");
  row.reviewedAt = new Date();
  await row.save();

  quote.status = QuoteStatus.ACCEPTED;
  quote.carrierProfileId = row.carrierProfileId;
  await quote.save();

  const shipment = await Shipment.create({
    quoteId: quote._id,
    customerProfileId: quote.customerProfileId,
    carrierProfileId: row.carrierProfileId,
    referenceCode: await uniqueShipmentReference(),
    status: ShipmentStatus.PENDING,
    revenue: row.agreedPrice,
    currency: row.currency.toUpperCase(),
  });
  await invoiceService.createPendingInvoiceOnDealApproval({
    quoteId: quote._id as Types.ObjectId,
    shipmentId: shipment._id as Types.ObjectId,
    dealRequestId: row._id as Types.ObjectId,
    customerProfileId: quote.customerProfileId as Types.ObjectId,
    carrierProfileId: row.carrierProfileId as Types.ObjectId,
    amount: row.agreedPrice,
    currency: row.currency.toUpperCase(),
  });

  await notificationService.notifyCarrierDealOutcome({
    carrierProfileId: row.carrierProfileId as Types.ObjectId,
    quoteId: row.quoteId as Types.ObjectId,
    dealRequestId: row._id as Types.ObjectId,
    outcome: "approved",
    title: "Shipment approval request approved",
    body: "Customer approved your request. Shipment is now created.",
  });

  return { status: row.status, shipmentId: String(shipment._id) };
}
