import { Types } from "mongoose";
import { User } from "../../models/User.js";
import { CustomerProfile } from "../../models/CustomerProfile.js";
import { CarrierProfile } from "../../models/CarrierProfile.js";
import {
  Notification,
  NotificationCategory,
  type INotification,
  type QuoteRequestKindType,
} from "../../models/Notification.js";
import { UserRole } from "../../types/roles.js";
import { ApiError } from "../../utils/ApiError.js";
import {
  emitCarrierDealOutcomeToast,
  emitNotificationsRefreshToAdmins,
  emitNotificationsRefreshToUser,
  isUserViewingQuoteChat,
} from "../../realtime/notificationPush.js";

function serialize(n: INotification) {
  return {
    id: String(n._id),
    category: n.category,
    title: n.title,
    body: n.body ?? null,
    quoteId: String(n.quoteId),
    quoteRequestId: String(n.quoteRequestId),
    requestKind: n.requestKind,
    outcome: n.outcome ?? null,
    readAt: n.readAt ? n.readAt.toISOString() : null,
    createdAt: n.createdAt.toISOString(),
  };
}

export async function removeNotificationsForQuoteRequest(quoteRequestId: Types.ObjectId): Promise<void> {
  await Notification.deleteMany({ quoteRequestId });
  emitNotificationsRefreshToAdmins();
}

export async function removeNotificationsForCustomerData(userId: Types.ObjectId, quoteIds: Types.ObjectId[]): Promise<void> {
  const orClause: Record<string, unknown>[] = [{ recipientUserId: userId }];
  if (quoteIds.length > 0) {
    orClause.push({ quoteId: { $in: quoteIds } });
  }
  await Notification.deleteMany({ $or: orClause });
  emitNotificationsRefreshToUser(String(userId));
  emitNotificationsRefreshToAdmins();
}

export async function notifyAdminsPendingDeleteRequest(params: {
  quoteRequestId: Types.ObjectId;
  quoteId: Types.ObjectId;
  customerProfileId: Types.ObjectId;
  routeHint: string;
}): Promise<void> {
  const profile = await CustomerProfile.findById(params.customerProfileId).select("companyName").lean();
  const company = profile?.companyName?.trim() || "Shipper";
  const admins = await User.find({ role: UserRole.ADMIN, isActive: true }).select("_id").lean();
  if (admins.length === 0) {
    return;
  }
  const title = `Delete request: ${company}`;
  const body = `A shipper asked to delete a quote (${params.routeHint.slice(0, 120)}). Review in Quotes or Shipper requests.`;
  const docs = admins.map((a) => ({
    recipientUserId: a._id,
    category: NotificationCategory.ADMIN_PENDING_QUOTE_DELETE,
    title,
    body,
    quoteId: params.quoteId,
    quoteRequestId: params.quoteRequestId,
    requestKind: "delete" as const,
    readAt: null,
  }));
  await Notification.insertMany(docs);
  emitNotificationsRefreshToAdmins();
}

export async function notifyAdminsPendingEditRequest(params: {
  quoteRequestId: Types.ObjectId;
  quoteId: Types.ObjectId;
  customerProfileId: Types.ObjectId;
  routeHint: string;
}): Promise<void> {
  const profile = await CustomerProfile.findById(params.customerProfileId).select("companyName").lean();
  const company = profile?.companyName?.trim() || "Shipper";
  const admins = await User.find({ role: UserRole.ADMIN, isActive: true }).select("_id").lean();
  if (admins.length === 0) {
    return;
  }
  const title = `Edit request: ${company}`;
  const body = `A shipper asked you to update a quote (${params.routeHint.slice(0, 120)}). Review in Quotes or Shipper requests.`;
  const docs = admins.map((a) => ({
    recipientUserId: a._id,
    category: NotificationCategory.ADMIN_PENDING_QUOTE_EDIT,
    title,
    body,
    quoteId: params.quoteId,
    quoteRequestId: params.quoteRequestId,
    requestKind: "edit" as const,
    readAt: null,
  }));
  await Notification.insertMany(docs);
  emitNotificationsRefreshToAdmins();
}

export async function notifyCustomerRequestOutcome(params: {
  customerProfileId: Types.ObjectId;
  quoteId: Types.ObjectId;
  quoteRequestId: Types.ObjectId;
  requestKind: QuoteRequestKindType;
  outcome: string;
  title: string;
  body?: string;
}): Promise<void> {
  const profile = await CustomerProfile.findById(params.customerProfileId).select("userId").lean();
  if (!profile) {
    return;
  }
  await Notification.create({
    recipientUserId: profile.userId,
    category: NotificationCategory.CUSTOMER_REQUEST_OUTCOME,
    title: params.title,
    body: params.body,
    quoteId: params.quoteId,
    quoteRequestId: params.quoteRequestId,
    requestKind: params.requestKind,
    outcome: params.outcome,
    readAt: null,
  });
  emitNotificationsRefreshToUser(String(profile.userId));
}

export async function listAdminNotifications(userId: string, limit: number) {
  const oid = new Types.ObjectId(userId);
  const [items, total] = await Promise.all([
    Notification.find({
      recipientUserId: oid,
      category: {
        $in: [NotificationCategory.ADMIN_PENDING_QUOTE_DELETE, NotificationCategory.ADMIN_PENDING_QUOTE_EDIT],
      },
    })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean()
      .exec(),
    Notification.countDocuments({
      recipientUserId: oid,
      category: {
        $in: [NotificationCategory.ADMIN_PENDING_QUOTE_DELETE, NotificationCategory.ADMIN_PENDING_QUOTE_EDIT],
      },
    }),
  ]);
  return {
    items: items.map((row) => serialize(row as unknown as INotification)),
    total,
  };
}

export async function countAdminNotifications(userId: string): Promise<number> {
  return Notification.countDocuments({
    recipientUserId: new Types.ObjectId(userId),
    category: {
      $in: [NotificationCategory.ADMIN_PENDING_QUOTE_DELETE, NotificationCategory.ADMIN_PENDING_QUOTE_EDIT],
    },
  });
}

export async function listCustomerUnreadNotifications(userId: string, limit: number) {
  const oid = new Types.ObjectId(userId);
  const filter = {
    recipientUserId: oid,
    category: {
      $in: [
        NotificationCategory.CUSTOMER_REQUEST_OUTCOME,
        NotificationCategory.CUSTOMER_DEAL_REQUEST_PENDING,
        NotificationCategory.CUSTOMER_SHIPMENT_STARTED,
        NotificationCategory.CUSTOMER_SHIPMENT_DELIVERED,
        NotificationCategory.CUSTOMER_CHAT_MESSAGE,
      ],
    },
    readAt: null,
  };
  const [items, total] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).limit(limit).lean().exec(),
    Notification.countDocuments(filter),
  ]);
  return {
    items: items.map((row) => serialize(row as unknown as INotification)),
    total,
  };
}

export async function countCustomerUnreadNotifications(userId: string): Promise<number> {
  return Notification.countDocuments({
    recipientUserId: new Types.ObjectId(userId),
    category: {
      $in: [
        NotificationCategory.CUSTOMER_REQUEST_OUTCOME,
        NotificationCategory.CUSTOMER_DEAL_REQUEST_PENDING,
        NotificationCategory.CUSTOMER_SHIPMENT_STARTED,
        NotificationCategory.CUSTOMER_SHIPMENT_DELIVERED,
        NotificationCategory.CUSTOMER_CHAT_MESSAGE,
      ],
    },
    readAt: null,
  });
}

export async function listCarrierUnreadNotifications(userId: string, limit: number) {
  const filter = {
    recipientUserId: new Types.ObjectId(userId),
    category: {
      $in: [
        NotificationCategory.CARRIER_NEW_QUOTE,
        NotificationCategory.CARRIER_DEAL_REQUEST_OUTCOME,
        NotificationCategory.CARRIER_SHIPMENT_COMPLETED_BY_CUSTOMER,
        NotificationCategory.CARRIER_CHAT_MESSAGE,
      ],
    },
    readAt: null,
  };
  const [items, total] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).limit(limit).lean().exec(),
    Notification.countDocuments(filter),
  ]);
  return { items: items.map((row) => serialize(row as unknown as INotification)), total };
}

export async function countCarrierUnreadNotifications(userId: string): Promise<number> {
  return Notification.countDocuments({
    recipientUserId: new Types.ObjectId(userId),
    category: {
      $in: [
        NotificationCategory.CARRIER_NEW_QUOTE,
        NotificationCategory.CARRIER_DEAL_REQUEST_OUTCOME,
        NotificationCategory.CARRIER_SHIPMENT_COMPLETED_BY_CUSTOMER,
        NotificationCategory.CARRIER_CHAT_MESSAGE,
      ],
    },
    readAt: null,
  });
}

export async function markCustomerNotificationRead(userId: string, notificationId: string): Promise<void> {
  if (!Types.ObjectId.isValid(notificationId)) {
    throw ApiError.badRequest("Invalid notification id");
  }
  const res = await Notification.updateOne(
    {
      _id: new Types.ObjectId(notificationId),
      recipientUserId: new Types.ObjectId(userId),
      category: {
        $in: [
          NotificationCategory.CUSTOMER_REQUEST_OUTCOME,
          NotificationCategory.CUSTOMER_DEAL_REQUEST_PENDING,
          NotificationCategory.CUSTOMER_SHIPMENT_STARTED,
          NotificationCategory.CUSTOMER_SHIPMENT_DELIVERED,
          NotificationCategory.CUSTOMER_CHAT_MESSAGE,
        ],
      },
      readAt: null,
    },
    { $set: { readAt: new Date() } }
  );
  if (res.matchedCount === 0) {
    throw ApiError.notFound("Notification not found");
  }
  emitNotificationsRefreshToUser(userId);
}

export async function markAllCustomerNotificationsRead(userId: string): Promise<void> {
  await Notification.updateMany(
    {
      recipientUserId: new Types.ObjectId(userId),
      category: {
        $in: [
          NotificationCategory.CUSTOMER_REQUEST_OUTCOME,
          NotificationCategory.CUSTOMER_DEAL_REQUEST_PENDING,
          NotificationCategory.CUSTOMER_SHIPMENT_STARTED,
          NotificationCategory.CUSTOMER_SHIPMENT_DELIVERED,
          NotificationCategory.CUSTOMER_CHAT_MESSAGE,
        ],
      },
      readAt: null,
    },
    { $set: { readAt: new Date() } }
  );
  emitNotificationsRefreshToUser(userId);
}

export async function markCarrierNotificationRead(userId: string, notificationId: string): Promise<void> {
  if (!Types.ObjectId.isValid(notificationId)) {
    throw ApiError.badRequest("Invalid notification id");
  }
  const res = await Notification.updateOne(
    {
      _id: new Types.ObjectId(notificationId),
      recipientUserId: new Types.ObjectId(userId),
      category: {
        $in: [
          NotificationCategory.CARRIER_NEW_QUOTE,
          NotificationCategory.CARRIER_DEAL_REQUEST_OUTCOME,
          NotificationCategory.CARRIER_SHIPMENT_COMPLETED_BY_CUSTOMER,
          NotificationCategory.CARRIER_CHAT_MESSAGE,
        ],
      },
      readAt: null,
    },
    { $set: { readAt: new Date() } }
  );
  if (res.matchedCount === 0) {
    throw ApiError.notFound("Notification not found");
  }
  emitNotificationsRefreshToUser(userId);
}

export async function markAllCarrierNotificationsRead(userId: string): Promise<void> {
  await Notification.updateMany(
    {
      recipientUserId: new Types.ObjectId(userId),
      category: {
        $in: [
          NotificationCategory.CARRIER_NEW_QUOTE,
          NotificationCategory.CARRIER_DEAL_REQUEST_OUTCOME,
          NotificationCategory.CARRIER_SHIPMENT_COMPLETED_BY_CUSTOMER,
          NotificationCategory.CARRIER_CHAT_MESSAGE,
        ],
      },
      readAt: null,
    },
    { $set: { readAt: new Date() } }
  );
  emitNotificationsRefreshToUser(userId);
}

export async function notifyCarriersNewQuote(params: {
  recipientCarrierUserIds: string[];
  quoteId: Types.ObjectId;
  shipperCompany: string;
  routeHint: string;
}): Promise<void> {
  const uniq = Array.from(new Set((params.recipientCarrierUserIds ?? []).map(String).filter(Boolean)));
  if (uniq.length === 0) {
    return;
  }
  const title = `New quote request: ${params.shipperCompany?.trim() || "Shipper"}`;
  const body = params.routeHint?.trim()
    ? `Route: ${params.routeHint.trim().slice(0, 240)}`
    : "A shipper sent you a new quote request.";

  await Notification.insertMany(
    uniq.map((uid) => ({
      recipientUserId: new Types.ObjectId(uid),
      category: NotificationCategory.CARRIER_NEW_QUOTE,
      title,
      body,
      quoteId: params.quoteId,
      /**
       * This notification type is quote-centric (not a request workflow),
       * but the current schema requires these fields for all notification rows.
       * Use quoteId as a stable reference.
       */
      quoteRequestId: params.quoteId,
      requestKind: "edit" as const,
      readAt: null,
    }))
  );

  uniq.forEach((uid) => emitNotificationsRefreshToUser(uid));
}

export async function notifyCustomerDealRequestPending(params: {
  customerProfileId: Types.ObjectId;
  quoteId: Types.ObjectId;
  dealRequestId: Types.ObjectId;
  title: string;
  body?: string;
}) {
  const profile = await CustomerProfile.findById(params.customerProfileId).select("userId").lean();
  if (!profile) return;
  await Notification.create({
    recipientUserId: profile.userId,
    category: NotificationCategory.CUSTOMER_DEAL_REQUEST_PENDING,
    title: params.title,
    body: params.body,
    quoteId: params.quoteId,
    quoteRequestId: params.dealRequestId,
    requestKind: "edit",
    readAt: null,
  });
  emitNotificationsRefreshToUser(String(profile.userId));
}

export async function notifyCarrierDealOutcome(params: {
  carrierProfileId: Types.ObjectId;
  quoteId: Types.ObjectId;
  dealRequestId: Types.ObjectId;
  outcome: string;
  title: string;
  body?: string;
}) {
  const profile = await CarrierProfile.findById(params.carrierProfileId).select("userId").lean();
  if (!profile) return;
  await Notification.create({
    recipientUserId: profile.userId,
    category: NotificationCategory.CARRIER_DEAL_REQUEST_OUTCOME,
    title: params.title,
    body: params.body,
    quoteId: params.quoteId,
    quoteRequestId: params.dealRequestId,
    requestKind: "edit",
    outcome: params.outcome,
    readAt: null,
  });
  const uid = String(profile.userId);
  emitNotificationsRefreshToUser(uid);
  emitCarrierDealOutcomeToast(uid, {
    quoteId: String(params.quoteId),
    outcome: params.outcome,
    title: params.title,
    body: params.body ?? null,
  });
}

export async function notifyCustomerChatMessage(params: {
  customerProfileId: Types.ObjectId;
  carrierName?: string;
  quoteId: Types.ObjectId;
  messageId: Types.ObjectId;
  body: string;
}) {
  const profile = await CustomerProfile.findById(params.customerProfileId).select("userId").lean();
  if (!profile) return;
  const recipientId = String(profile.userId);
  if (await isUserViewingQuoteChat(String(params.quoteId), recipientId)) {
    return;
  }
  await Notification.create({
    recipientUserId: profile.userId,
    category: NotificationCategory.CUSTOMER_CHAT_MESSAGE,
    title: `New message from ${params.carrierName?.trim() || "carrier"}`,
    body: params.body.slice(0, 240),
    quoteId: params.quoteId,
    quoteRequestId: params.messageId,
    requestKind: "edit",
    readAt: null,
  });
  emitNotificationsRefreshToUser(recipientId);
}

export async function notifyCarrierChatMessage(params: {
  carrierProfileId: Types.ObjectId;
  quoteId: Types.ObjectId;
  messageId: Types.ObjectId;
  body: string;
}) {
  const profile = await CarrierProfile.findById(params.carrierProfileId).select("userId").lean();
  if (!profile) return;
  const recipientId = String(profile.userId);
  if (await isUserViewingQuoteChat(String(params.quoteId), recipientId)) {
    return;
  }
  await Notification.create({
    recipientUserId: profile.userId,
    category: NotificationCategory.CARRIER_CHAT_MESSAGE,
    title: "New message from shipper",
    body: params.body.slice(0, 240),
    quoteId: params.quoteId,
    quoteRequestId: params.messageId,
    requestKind: "edit",
    readAt: null,
  });
  emitNotificationsRefreshToUser(recipientId);
}

export async function notifyCustomerShipmentStarted(params: {
  customerProfileId: Types.ObjectId;
  quoteId: Types.ObjectId;
  shipmentId: Types.ObjectId;
  title: string;
  body?: string;
}) {
  const profile = await CustomerProfile.findById(params.customerProfileId).select("userId").lean();
  if (!profile) return;
  await Notification.create({
    recipientUserId: profile.userId,
    category: NotificationCategory.CUSTOMER_SHIPMENT_STARTED,
    title: params.title,
    body: params.body,
    quoteId: params.quoteId,
    quoteRequestId: params.shipmentId,
    requestKind: "edit",
    readAt: null,
  });
  emitNotificationsRefreshToUser(String(profile.userId));
}

export async function notifyCustomerShipmentDelivered(params: {
  customerProfileId: Types.ObjectId;
  quoteId: Types.ObjectId;
  shipmentId: Types.ObjectId;
  title: string;
  body?: string;
}) {
  const profile = await CustomerProfile.findById(params.customerProfileId).select("userId").lean();
  if (!profile) return;
  await Notification.create({
    recipientUserId: profile.userId,
    category: NotificationCategory.CUSTOMER_SHIPMENT_DELIVERED,
    title: params.title,
    body: params.body,
    quoteId: params.quoteId,
    quoteRequestId: params.shipmentId,
    requestKind: "edit",
    readAt: null,
  });
  emitNotificationsRefreshToUser(String(profile.userId));
}

export async function notifyCarrierShipmentCompletedByCustomer(params: {
  carrierProfileId: Types.ObjectId;
  quoteId: Types.ObjectId;
  shipmentId: Types.ObjectId;
  title: string;
  body?: string;
}) {
  const profile = await CarrierProfile.findById(params.carrierProfileId).select("userId").lean();
  if (!profile) return;
  await Notification.create({
    recipientUserId: profile.userId,
    category: NotificationCategory.CARRIER_SHIPMENT_COMPLETED_BY_CUSTOMER,
    title: params.title,
    body: params.body,
    quoteId: params.quoteId,
    quoteRequestId: params.shipmentId,
    requestKind: "edit",
    readAt: null,
  });
  emitNotificationsRefreshToUser(String(profile.userId));
}
