import { Router } from "express";
import multer from "multer";
import { authenticate, requireRoles } from "../../middleware/authenticate.js";
import { UserRole } from "../../types/roles.js";
import { env } from "../../config/env.js";
import * as customerController from "../../controllers/admin/customer.controller.js";
import * as carrierController from "../../controllers/admin/carrier.controller.js";
import * as truckController from "../../controllers/admin/truck.controller.js";
import * as dashboardController from "../../controllers/admin/dashboard.controller.js";
import * as recordsController from "../../controllers/admin/records.controller.js";
import * as quotesAdminController from "../../controllers/admin/quotesAdmin.controller.js";
import * as adminNotificationController from "../../controllers/admin/notification.controller.js";
import * as shipmentTrackingController from "../../controllers/shipmentTracking.controller.js";
import * as assistantKnowledgeController from "../../controllers/admin/assistantKnowledge.controller.js";

const r = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.ASSISTANT_KNOWLEDGE_UPLOAD_MAX_BYTES },
});

r.use(authenticate);
r.use(requireRoles(UserRole.ADMIN));

r.get("/dashboard/summary", dashboardController.getSummary);
r.get("/dashboard/ops-stats", dashboardController.getOpsStats);
r.get("/dashboard/quotes-trend", dashboardController.getQuoteTrend);
r.get("/dashboard/shipment-outcomes", dashboardController.getShipmentPie);
r.get("/dashboard/portal-signups-trend", dashboardController.getPortalSignupTrend);

r.post("/customers", customerController.postCustomer);
r.get("/customers", customerController.getCustomers);
r.get("/customers/:customerId", customerController.getCustomer);
r.patch("/customers/:customerId", customerController.patchCustomer);
r.delete("/customers/:customerId", customerController.deleteCustomer);

r.post("/carriers", carrierController.postCarrier);
r.post("/carriers/geocode-address", carrierController.postCarrierAddressGeocode);
r.get("/carriers", carrierController.getCarriers);
r.get("/carriers/:carrierId", carrierController.getCarrier);
r.patch("/carriers/:carrierId", carrierController.patchCarrier);
r.delete("/carriers/:carrierId", carrierController.deleteCarrier);

r.post("/carriers/:carrierId/trucks", truckController.postTruck);
r.get("/carriers/:carrierId/trucks", truckController.getTrucks);
r.patch("/carriers/:carrierId/trucks/:truckId", truckController.patchTruck);
r.delete("/carriers/:carrierId/trucks/:truckId", truckController.deleteTruck);

r.post("/quotes", recordsController.postQuote);
r.get("/quotes", quotesAdminController.getQuotes);
r.get("/routing/preview", quotesAdminController.getRoutePreview);
r.get("/quotes/:quoteId", quotesAdminController.getQuote);
r.get("/quotes/:quoteId/invoices", quotesAdminController.getQuoteInvoices);
r.get("/invoices/:invoiceId/pdf", quotesAdminController.getInvoicePdf);

r.get("/quote-requests/pending", quotesAdminController.getPendingQuoteRequests);
r.post("/quote-requests/delete/:requestId/approve", quotesAdminController.postApproveDeleteRequest);
r.post("/quote-requests/delete/:requestId/reject", quotesAdminController.postRejectDeleteRequest);
r.post("/quote-requests/edit/:requestId/apply", quotesAdminController.postApplyEditRequest);
r.post("/quote-requests/edit/:requestId/reject", quotesAdminController.postRejectEditRequest);

r.get("/notifications/count", adminNotificationController.getNotificationsCount);
r.get("/notifications", adminNotificationController.getNotifications);

r.post("/shipments", recordsController.postShipment);
r.get("/shipments/:shipmentId/tracking", shipmentTrackingController.getShipmentTracking);
r.post("/ai/knowledge/pdf", upload.single("file"), assistantKnowledgeController.postPdfKnowledgeUpload);
r.post("/ai/knowledge/faqs", assistantKnowledgeController.postFaqKnowledge);
r.get("/ai/knowledge/sources", assistantKnowledgeController.getKnowledgeSources);
r.delete("/ai/knowledge/sources/:sourceKey", assistantKnowledgeController.deleteKnowledgeSource);
r.post("/ai/knowledge/clear", assistantKnowledgeController.postClearKnowledgeLibrary);

export const adminRoutes = r;
