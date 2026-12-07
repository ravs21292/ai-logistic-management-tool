import { Router } from "express";
import multer from "multer";
import { authenticate, requireRoles } from "../../middleware/authenticate.js";
import { UserRole } from "../../types/roles.js";
import { attachCustomerProfile } from "../../middleware/customerProfile.js";
import { env } from "../../config/env.js";
import {
  assistantReadLimiter,
  faqAssistantLimiter,
  orchestrationPollLimiter,
} from "../../middleware/rateLimiter.js";
import * as portalController from "../../controllers/customer/portal.controller.js";
import * as customerNotificationController from "../../controllers/customer/notification.controller.js";
import * as shipmentTrackingController from "../../controllers/shipmentTracking.controller.js";
import * as aiController from "../../controllers/customer/ai.controller.js";
import * as assistantController from "../../controllers/customer/assistant.controller.js";
import * as quoteOrchestrationController from "../../controllers/customer/quoteOrchestration.controller.js";
import * as voiceController from "../../controllers/customer/voice.controller.js";

const r = Router();
const voiceUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.VOICE_UPLOAD_MAX_BYTES },
});

r.use(authenticate);
r.use(requireRoles(UserRole.CUSTOMER));
r.use(attachCustomerProfile);

r.get("/profile", portalController.getProfile);
r.patch("/profile", portalController.patchProfile);
r.post("/change-password", portalController.postChangePassword);

r.get("/dashboard", portalController.getDashboard);

r.get("/geocode/reverse", assistantReadLimiter, portalController.getReverseGeocode);
r.get("/geocode/forward", assistantReadLimiter, portalController.getForwardGeocode);
r.get("/routing/preview", portalController.getRoutePreview);
r.get("/carriers/nearby", portalController.getNearbyCarriers);

r.get("/quotes", portalController.getQuotes);
r.post("/quotes", portalController.postQuote);
r.get("/quotes/:quoteId", portalController.getQuote);
r.patch("/quotes/:quoteId", portalController.patchQuote);
r.post("/quotes/:quoteId/delete-request", portalController.postDeleteRequest);
r.post("/quotes/:quoteId/edit-request", portalController.postEditRequest);
r.get("/quotes/:quoteId/chat/threads", portalController.getQuoteChatThreads);
r.get("/quotes/:quoteId/chat", portalController.getQuoteChat);
r.post("/quotes/:quoteId/chat", portalController.postQuoteChat);
r.post("/quotes/:quoteId/chat/clear", portalController.postQuoteChatClear);
r.post("/quotes/:quoteId/confirm-complete", portalController.postQuoteConfirmComplete);

r.get("/deal-requests/pending", portalController.getPendingDealRequests);
r.post("/deal-requests/:requestId/decision", portalController.postDealDecision);
r.post("/ai/price-recommendation", aiController.postPriceRecommendation);
r.post("/ai/quote-matching-assist", aiController.postQuoteMatchingAssist);
r.post("/ai/quote-assistant/session", aiController.postQuoteAssistantRun);
r.post("/ai/quote-assistant/session/:sessionId/approve", aiController.postQuoteAssistantApprove);
r.get("/ai/deal-requests/:requestId/evaluation", aiController.getDealRequestEvaluation);
r.get("/ai/quotes/:quoteId/pending-bids-comparison", aiController.getPendingBidsComparison);
r.get("/ai/assistant/threads", assistantReadLimiter, assistantController.getThreads);
r.post("/ai/assistant/threads", faqAssistantLimiter, assistantController.postThread);
r.delete("/ai/assistant/threads/:threadId", faqAssistantLimiter, assistantController.deleteThread);
r.patch("/ai/assistant/threads/:threadId", faqAssistantLimiter, assistantController.patchThread);
r.get("/ai/assistant/threads/:threadId/messages", assistantReadLimiter, assistantController.getMessages);
r.post("/ai/assistant/threads/:threadId/assistant-note", assistantReadLimiter, assistantController.postAssistantNote);
r.post(
  "/ai/assistant/threads/:threadId/voice-session",
  faqAssistantLimiter,
  assistantController.postVoiceSessionStart
);
r.post("/ai/assistant/threads/:threadId/messages", faqAssistantLimiter, assistantController.postMessage);
r.post("/ai/assistant/threads/:threadId/messages/stream", faqAssistantLimiter, assistantController.postMessageStream);
r.post(
  "/ai/assistant/voice/transcribe",
  faqAssistantLimiter,
  voiceUpload.single("audio"),
  voiceController.postTranscribe
);
r.post("/ai/assistant/voice/speak", faqAssistantLimiter, voiceController.postSpeak);
r.post("/ai/quote-orchestration/runs", faqAssistantLimiter, quoteOrchestrationController.postStartRun);
r.post("/ai/quote-orchestration/auto", faqAssistantLimiter, quoteOrchestrationController.postAutoComplete);
r.get("/ai/quote-orchestration/runs/:runId", orchestrationPollLimiter, quoteOrchestrationController.getRun);
r.post("/ai/quote-orchestration/runs/:runId/planner", faqAssistantLimiter, quoteOrchestrationController.postSubmitPlanner);
r.post("/ai/quote-orchestration/runs/:runId/lane", faqAssistantLimiter, quoteOrchestrationController.postSubmitLane);
r.post("/ai/quote-orchestration/runs/:runId/resume", faqAssistantLimiter, quoteOrchestrationController.postResumeRun);
r.get("/quotes/:quoteId/invoices", portalController.getQuoteInvoices);
r.get("/quotes/:quoteId/invoices/:invoiceId/pdf", portalController.getQuoteInvoicePdf);

r.get("/notifications/count", customerNotificationController.getNotificationsCount);
r.get("/notifications", customerNotificationController.getNotifications);
r.post("/notifications/read-all", customerNotificationController.postMarkAllRead);
r.post("/notifications/:notificationId/read", customerNotificationController.postMarkRead);

r.get("/shipments/:shipmentId/tracking", shipmentTrackingController.getShipmentTracking);

export const customerRoutes = r;
