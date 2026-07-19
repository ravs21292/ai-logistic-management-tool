import type { Server } from "socket.io";

let ioInstance: Server | null = null;

export const NOTIFICATIONS_REFRESH_EVENT = "notifications:refresh";
/** Real-time toast for admins + carriers when a shipper submits a new quote (not persisted as a notification row). */
export const QUOTE_NEW_STAFF_EVENT = "quote:new_staff";
/** Toast for a carrier when their deal request is approved / rejected / closed in favour of another carrier. */
export const QUOTE_DEAL_OUTCOME_CARRIER_EVENT = "quote:deal_outcome_carrier";
export const CHAT_MESSAGE_EVENT = "chat:message";
/** Payload: status milestones or latest GPS ping (see shipmentTracking.service). */
export const SHIPMENT_TRACKING_EVENT = "shipment:tracking";
export const SHIPMENT_SUBSCRIPTION_ERROR_EVENT = "shipment:subscription_error";

export function shipmentTrackingRoom(shipmentId: string): string {
  return `shipment:${shipmentId}`;
}

export function setNotificationIo(io: Server): void {
  ioInstance = io;
}

export function emitShipmentTrackingUpdate(shipmentId: string, payload: Record<string, unknown>): void {
  if (!ioInstance || !shipmentId) {
    return;
  }
  ioInstance.to(shipmentTrackingRoom(shipmentId)).emit(SHIPMENT_TRACKING_EVENT, payload);
}

/** All connected admins (pending shipper-request alerts). */
export function emitNotificationsRefreshToAdmins(): void {
  ioInstance?.to("admins").emit(NOTIFICATIONS_REFRESH_EVENT, { scope: "admin" });
}

export function emitNewQuoteToastToStaff(payload: {
  quoteId: string;
  routeHint: string;
  shipperCompany: string;
  /**
   * When present and non-empty, only these carrier **user** sockets receive the toast (matches `notifiedCarrierProfileIds`).
   * When omitted or empty, the event is emitted to the shared `carriers` room (true broadcast, e.g. all-active fallback).
   */
  recipientCarrierUserIds?: string[];
}): void {
  if (!ioInstance) {
    return;
  }
  ioInstance.to("admins").emit(QUOTE_NEW_STAFF_EVENT, payload);
  const targeted = [...new Set((payload.recipientCarrierUserIds ?? []).filter(Boolean))];
  if (targeted.length > 0) {
    for (const uid of targeted) {
      ioInstance.to(`user:${uid}`).emit(QUOTE_NEW_STAFF_EVENT, payload);
    }
    return;
  }
  ioInstance.to("carriers").emit(QUOTE_NEW_STAFF_EVENT, payload);
}

/** One user (shipper outcomes, read receipts across tabs). */
export function emitNotificationsRefreshToUser(userId: string): void {
  if (!userId) {
    return;
  }
  ioInstance?.to(`user:${userId}`).emit(NOTIFICATIONS_REFRESH_EVENT, { scope: "user" });
}

export function emitCarrierDealOutcomeToast(
  userId: string,
  payload: { quoteId: string; outcome: string; title: string; body?: string | null }
): void {
  if (!userId || !payload.quoteId) {
    return;
  }
  ioInstance?.to(`user:${userId}`).emit(QUOTE_DEAL_OUTCOME_CARRIER_EVENT, payload);
}

export function emitChatMessageToUsers(
  userIds: string[],
  payload: { quoteId: string; senderRole: string; body: string; createdAt: string }
): void {
  if (!ioInstance) return;
  const uniq = Array.from(new Set(userIds.filter(Boolean)));
  uniq.forEach((uid) => {
    ioInstance?.to(`user:${uid}`).emit(CHAT_MESSAGE_EVENT, payload);
  });
}

/** Room name for users who have the quote chat drawer open (see socketServer `chat:viewing`). */
export function quoteChatPresenceRoom(quoteId: string): string {
  return `quoteChat:${quoteId}`;
}

/**
 * True if this user has at least one socket joined to the quote chat presence room
 * (they are actively viewing that quote's chat UI).
 */
export async function isUserViewingQuoteChat(quoteId: string, userId: string): Promise<boolean> {
  if (!ioInstance || !quoteId || !userId) {
    return false;
  }
  const room = quoteChatPresenceRoom(quoteId);
  try {
    const sockets = await ioInstance.in(room).fetchSockets();
    return sockets.some((s) => String(s.data.userId) === String(userId));
  } catch {
    return false;
  }
}
