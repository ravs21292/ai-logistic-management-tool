import { Router } from "express";
import { authenticate, requireRoles } from "../../middleware/authenticate.js";
import { UserRole } from "../../types/roles.js";
import { attachCarrierProfile } from "../../middleware/carrierProfile.js";
import {
  assistantReadLimiter,
  carrierShipmentLocationLimiter,
  faqAssistantLimiter,
} from "../../middleware/rateLimiter.js";
import * as portalController from "../../controllers/carrier/portal.controller.js";
import * as notificationController from "../../controllers/carrier/notification.controller.js";
import * as shipmentTrackingController from "../../controllers/shipmentTracking.controller.js";
import * as fuelStationsController from "../../controllers/carrier/fuelStations.controller.js";
import * as faqController from "../../controllers/carrier/faq.controller.js";
import * as assistantController from "../../controllers/carrier/assistant.controller.js";

const r = Router();

r.use(authenticate);
r.use(requireRoles(UserRole.CARRIER));
r.use(attachCarrierProfile);

r.get("/profile", portalController.getProfile);
r.patch("/profile", portalController.patchProfile);
r.post("/change-password", portalController.postChangePassword);

r.get("/quotes", portalController.getQuotes);
r.get("/routing/preview", portalController.getRoutePreview);
r.get("/quotes/:quoteId/pricing-insight", portalController.getQuotePricingInsight);
r.get("/quotes/:quoteId", portalController.getQuote);
r.get("/quotes/:quoteId/chat", portalController.getChat);
r.post("/quotes/:quoteId/chat", portalController.postChat);
r.post("/quotes/:quoteId/chat/clear", portalController.postChatClear);
r.post("/quotes/:quoteId/deal-requests", portalController.postDealRequest);
r.get("/quotes/:quoteId/invoices", portalController.getQuoteInvoices);
r.get("/quotes/:quoteId/invoices/:invoiceId/pdf", portalController.getQuoteInvoicePdf);

r.get("/shipments", portalController.getShipments);
r.get("/shipments/summary", portalController.getShipmentsSummary);
r.post("/shipments/:shipmentId/start", portalController.postShipmentStart);
r.post("/shipments/:shipmentId/deliver", portalController.postShipmentDeliver);
r.post("/shipments/:shipmentId/rate-shipper", portalController.postShipmentRateShipper);
r.post("/shipments/:shipmentId/skip-rate-shipper", portalController.postShipmentSkipRateShipper);

r.get("/shipments/:shipmentId/tracking", shipmentTrackingController.getShipmentTracking);
r.get("/shipments/:shipmentId/fuel-stations", fuelStationsController.getFuelStationsForShipment);
r.post("/ai/faq", faqAssistantLimiter, faqController.postFaqAsk);
r.get("/ai/assistant/threads", assistantReadLimiter, assistantController.getThreads);
r.post("/ai/assistant/threads", faqAssistantLimiter, assistantController.postThread);
r.delete("/ai/assistant/threads/:threadId", faqAssistantLimiter, assistantController.deleteThread);
r.patch("/ai/assistant/threads/:threadId", faqAssistantLimiter, assistantController.patchThread);
r.get("/ai/assistant/threads/:threadId/messages", assistantReadLimiter, assistantController.getMessages);
r.post("/ai/assistant/threads/:threadId/messages", faqAssistantLimiter, assistantController.postMessage);
r.post("/ai/assistant/threads/:threadId/messages/stream", faqAssistantLimiter, assistantController.postMessageStream);
r.post(
  "/shipments/:shipmentId/location",
  carrierShipmentLocationLimiter,
  shipmentTrackingController.postCarrierShipmentLocation
);

r.get("/notifications/count", notificationController.getNotificationsCount);
r.get("/notifications", notificationController.getNotifications);
r.post("/notifications/read-all", notificationController.postMarkAllRead);
r.post("/notifications/:notificationId/read", notificationController.postMarkRead);

export const carrierRoutes = r;
