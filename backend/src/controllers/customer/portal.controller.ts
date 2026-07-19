import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ApiError } from "../../utils/ApiError.js";
import * as profileService from "../../services/customerPortal/profile.service.js";
import * as dashboardService from "../../services/customerPortal/dashboard.service.js";
import * as quoteService from "../../services/customerPortal/quote.service.js";
import * as carrierMatchService from "../../services/customerPortal/carrierMatch.service.js";
import * as carrierWorkflowService from "../../services/carrierPortal/workflow.service.js";
import * as invoiceService from "../../services/invoice.service.js";
import {
  confirmQuoteCompleteBodySchema,
  customerSelfProfileSchema,
  customerChangePasswordSchema,
  customerCreateQuoteSchema,
  customerRoutePreviewQuerySchema,
  customerNearbyCarriersQuerySchema,
  customerUpdateQuoteSchema,
  customerReverseGeocodeQuerySchema,
  customerForwardGeocodeQuerySchema,
  quoteRequestReasonSchema,
  quoteEditRequestBodySchema,
} from "../../validators/customerPortalSchemas.js";
import { geocodePlaceQuery } from "../../services/addressGeocode.service.js";
import { reverseGeocodePlaceLabel } from "../../services/quoteRouteGeocode.service.js";
import { getMapboxRoutePreview } from "../../services/mapboxDirections.service.js";
import { quoteChatSendSchema, customerDealDecisionSchema } from "../../validators/carrierPortalSchemas.js";
import { listQuerySchema } from "../../validators/adminSchemas.js";
import { z } from "zod";

const customerChatCarrierQuerySchema = z.object({
  carrierProfileId: z.string().trim().length(24).optional(),
});

const customerChatSendBodySchema = quoteChatSendSchema.extend({
  carrierProfileId: z.string().trim().length(24).optional(),
});

export const getProfile = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) {
    throw ApiError.unauthorized();
  }
  const row = await profileService.getOwnProfile(req.userId);
  res.status(StatusCodes.OK).json(row);
});

export const patchProfile = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) {
    throw ApiError.unauthorized();
  }
  const body = customerSelfProfileSchema.parse(req.body);
  const row = await profileService.updateOwnProfile(req.userId, body);
  res.status(StatusCodes.OK).json(row);
});

export const postChangePassword = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) {
    throw ApiError.unauthorized();
  }
  const body = customerChangePasswordSchema.parse(req.body);
  await profileService.changeOwnPassword(req.userId, body);
  res.status(StatusCodes.NO_CONTENT).send();
});

export const getDashboard = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const stats = await dashboardService.getCustomerDashboardStats(req.customerProfileId);
  res.status(StatusCodes.OK).json(stats);
});

export const getQuotes = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const q = listQuerySchema.parse(req.query);
  const result = await quoteService.listMyQuotes(req.customerProfileId, q.page, q.limit, q.search);
  res.status(StatusCodes.OK).json(result);
});

export const getReverseGeocode = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const q = customerReverseGeocodeQuerySchema.parse(req.query);
  const label = await reverseGeocodePlaceLabel(q.lat, q.lng);
  res.status(StatusCodes.OK).json({ label });
});

export const getForwardGeocode = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const q = customerForwardGeocodeQuerySchema.parse(req.query);
  const hit = await geocodePlaceQuery(q.q);
  if (!hit) {
    res.status(StatusCodes.OK).json({ lat: null, lng: null, label: null });
    return;
  }
  res.status(StatusCodes.OK).json({ lat: hit.lat, lng: hit.lng, label: hit.label });
});

export const getRoutePreview = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const q = customerRoutePreviewQuerySchema.parse(req.query);
  const route = await getMapboxRoutePreview(
    { lat: q.pickupLat, lng: q.pickupLng },
    { lat: q.deliveryLat, lng: q.deliveryLng },
    { departAtIso: q.pickupAt ?? null }
  );
  res.status(StatusCodes.OK).json(route);
});

export const getNearbyCarriers = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const q = customerNearbyCarriersQuerySchema.parse(req.query);
  const items = await carrierMatchService.findNearbyCarriers(
    { lat: q.pickupLat, lng: q.pickupLng },
    { radiusKm: q.radiusKm, limit: q.limit }
  );
  res.status(StatusCodes.OK).json({
    items,
    radiusKmUsed: q.radiusKm ?? undefined,
  });
});

export const postQuote = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const body = customerCreateQuoteSchema.parse(req.body);
  const row = await quoteService.createMyQuote(req.customerProfileId, body);
  res.status(StatusCodes.CREATED).json(row);
});

export const getQuote = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const row = await quoteService.getMyQuote(req.customerProfileId, req.params.quoteId);
  res.status(StatusCodes.OK).json(row);
});

export const patchQuote = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const body = customerUpdateQuoteSchema.parse(req.body);
  const row = await quoteService.updateMyQuoteOnce(req.customerProfileId, req.params.quoteId, body);
  res.status(StatusCodes.OK).json(row);
});

export const postDeleteRequest = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const body = quoteRequestReasonSchema.parse(req.body);
  const row = await quoteService.submitDeleteRequest(req.customerProfileId, req.params.quoteId, body.reason);
  res.status(StatusCodes.OK).json(row);
});

export const postEditRequest = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const body = quoteEditRequestBodySchema.parse(req.body);
  const row = await quoteService.submitEditRequest(
    req.customerProfileId,
    req.params.quoteId,
    body.reason,
    body.requestedChanges
  );
  res.status(StatusCodes.OK).json(row);
});

export const getQuoteChat = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId || !req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  await quoteService.getMyQuote(req.customerProfileId, req.params.quoteId);
  const q = customerChatCarrierQuerySchema.parse(req.query);
  const items = await carrierWorkflowService.listQuoteChatForUserByCarrier(req.params.quoteId, req.userId, {
    carrierProfileId: q.carrierProfileId,
  });
  res.status(StatusCodes.OK).json({ items });
});

export const getQuoteChatThreads = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId || !req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  await quoteService.getMyQuote(req.customerProfileId, req.params.quoteId);
  const items = await carrierWorkflowService.listCustomerQuoteChatThreads(
    req.customerProfileId,
    req.params.quoteId,
    req.userId
  );
  res.status(StatusCodes.OK).json({ items });
});

export const postQuoteChat = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId || !req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  await quoteService.getMyQuote(req.customerProfileId, req.params.quoteId);
  const body = customerChatSendBodySchema.parse(req.body);
  const row = await carrierWorkflowService.sendCustomerMessage(
    req.userId,
    req.customerProfileId,
    req.params.quoteId,
    body.message,
    body.carrierProfileId
  );
  res.status(StatusCodes.CREATED).json(row);
});

export const postQuoteChatClear = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId || !req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  await quoteService.getMyQuote(req.customerProfileId, req.params.quoteId);
  const q = customerChatCarrierQuerySchema.parse(req.body ?? {});
  await carrierWorkflowService.clearQuoteChatForUserByCarrier(req.params.quoteId, req.userId, {
    carrierProfileId: q.carrierProfileId,
  });
  res.status(StatusCodes.NO_CONTENT).send();
});

export const postQuoteConfirmComplete = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const body = confirmQuoteCompleteBodySchema.parse(req.body ?? {});
  const row = await quoteService.confirmShipmentCompletedByCustomer(
    req.customerProfileId,
    req.params.quoteId,
    body
  );
  res.status(StatusCodes.OK).json(row);
});

export const getPendingDealRequests = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const items = await carrierWorkflowService.listCustomerPendingDealRequests(req.customerProfileId);
  res.status(StatusCodes.OK).json({ items });
});

export const postDealDecision = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId || !req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const body = customerDealDecisionSchema.parse(req.body);
  const row = await carrierWorkflowService.decideDealRequest(
    req.userId,
    req.customerProfileId,
    req.params.requestId,
    body
  );
  res.status(StatusCodes.OK).json(row);
});

export const getQuoteInvoices = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const items = await invoiceService.listInvoicesForCustomerQuote(req.customerProfileId, req.params.quoteId);
  res.status(StatusCodes.OK).json({ items });
});

export const getQuoteInvoicePdf = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const { filename, contentType, pdf } = await invoiceService.getInvoicePdfForCustomer(
    req.customerProfileId,
    req.params.invoiceId
  );
  const mode = String(req.query.download ?? "").trim().toLowerCase() === "1" ? "attachment" : "inline";
  res.setHeader("Content-Type", contentType);
  res.setHeader("Content-Disposition", `${mode}; filename="${filename}"`);
  res.status(StatusCodes.OK).send(pdf);
});
