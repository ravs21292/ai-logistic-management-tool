import type { PortalNotification } from "@/api/types";

/** Mirrors backend `NotificationCategory` — used to route after mark-read. */
export const NotificationCategory = {
  customerDealRequestPending: "customer_deal_request_pending",
  customerShipmentStarted: "customer_shipment_started",
  customerShipmentDelivered: "customer_shipment_delivered",
  customerChatMessage: "customer_chat_message",
  customerRequestOutcome: "customer_request_outcome",
  carrierNewQuote: "carrier_new_quote",
  carrierDealRequestOutcome: "carrier_deal_request_outcome",
  carrierShipmentCompletedByCustomer: "carrier_shipment_completed_by_customer",
  carrierChatMessage: "carrier_chat_message",
} as const;

export function getShipperNotificationDestination(n: PortalNotification): {
  path: string;
  state?: { openChat?: boolean };
} {
  if (n.category === NotificationCategory.customerDealRequestPending) {
    return { path: "/shipper/deal-requests" };
  }
  if (
    n.category === NotificationCategory.customerShipmentStarted ||
    n.category === NotificationCategory.customerShipmentDelivered
  ) {
    return { path: `/shipper/quotes/${n.quoteId}` };
  }
  if (n.category === NotificationCategory.customerChatMessage) {
    return { path: `/shipper/quotes/${n.quoteId}`, state: { openChat: true } };
  }
  if (n.category === NotificationCategory.customerRequestOutcome) {
    if (n.requestKind === "delete" && n.outcome === "approved") {
      return { path: "/shipper/quotes" };
    }
    return { path: `/shipper/quotes/${n.quoteId}` };
  }
  if (n.requestKind === "delete" && n.outcome === "approved") {
    return { path: "/shipper/quotes" };
  }
  return { path: `/shipper/quotes/${n.quoteId}` };
}

export function getCarrierNotificationDestination(n: PortalNotification): {
  path: string;
  state?: { openChat?: boolean };
} {
  if (n.category === NotificationCategory.carrierNewQuote) {
    return { path: `/carrier/quotes/${n.quoteId}` };
  }
  if (n.category === NotificationCategory.carrierChatMessage) {
    return { path: `/carrier/quotes/${n.quoteId}`, state: { openChat: true } };
  }
  if (n.category === NotificationCategory.carrierDealRequestOutcome) {
    if (n.outcome === "approved") {
      return { path: "/carrier/shipments" };
    }
    /**
     * Not selected: quote is now assigned to the winning carrier — opening quote detail would 403.
     * Send them to the marketplace instead; the row is informational only.
     */
    if (n.outcome === "cancelled") {
      return { path: "/carrier/quotes" };
    }
    return { path: `/carrier/quotes/${n.quoteId}` };
  }
  if (n.category === NotificationCategory.carrierShipmentCompletedByCustomer) {
    return { path: "/carrier/shipments" };
  }
  return { path: `/carrier/quotes/${n.quoteId}` };
}

/** Short label for the primary button on the carrier notifications list. */
export function getCarrierNotificationCtaLabel(n: PortalNotification): string {
  if (n.category === NotificationCategory.carrierNewQuote) {
    return "Mark read & open quote";
  }
  if (n.category === NotificationCategory.carrierDealRequestOutcome) {
    if (n.outcome === "approved") return "Mark read & view shipments";
    if (n.outcome === "cancelled") return "Mark read";
  }
  if (n.category === NotificationCategory.carrierShipmentCompletedByCustomer) {
    return "Mark read & view shipments";
  }
  if (n.category === NotificationCategory.carrierChatMessage) {
    return "Mark read & open chat";
  }
  return "Mark read & open";
}
