import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ApiError } from "../../utils/ApiError.js";
import * as profileService from "../../services/carrierPortal/profile.service.js";
import * as workflowService from "../../services/carrierPortal/workflow.service.js";
import * as shipmentRatingService from "../../services/shipmentRating.service.js";
import * as pricingInsightService from "../../services/ai/pricingInsight.service.js";
import * as invoiceService from "../../services/invoice.service.js";
import { getMapboxRoutePreview } from "../../services/mapboxDirections.service.js";
import {
  carrierSelfProfileSchema,
  carrierChangePasswordSchema,
  carrierQuoteSearchSchema,
  carrierRoutePreviewQuerySchema,
  quoteChatSendSchema,
  createDealRequestSchema,
  carrierRateShipperBodySchema,
  carrierShipmentListQuerySchema,
} from "../../validators/carrierPortalSchemas.js";

export const getProfile = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) throw ApiError.unauthorized();
  const row = await profileService.getOwnProfile(req.userId);
  res.status(StatusCodes.OK).json(row);
});

export const patchProfile = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) throw ApiError.unauthorized();
  const body = carrierSelfProfileSchema.parse(req.body);
  const row = await profileService.updateOwnProfile(req.userId, body);
  res.status(StatusCodes.OK).json(row);
});

export const postChangePassword = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) throw ApiError.unauthorized();
  const body = carrierChangePasswordSchema.parse(req.body);
  await profileService.changeOwnPassword(req.userId, body);
  res.status(StatusCodes.NO_CONTENT).send();
});

export const getQuotes = asyncHandler(async (req: Request, res: Response) => {
  if (!req.carrierProfileId) throw ApiError.forbidden("Carrier profile required");
  const q = carrierQuoteSearchSchema.parse(req.query);
  const result = await workflowService.searchQuotesForCarrier(req.carrierProfileId, q);
  res.status(StatusCodes.OK).json(result);
});

export const getQuote = asyncHandler(async (req: Request, res: Response) => {
  if (!req.carrierProfileId) throw ApiError.forbidden("Carrier profile required");
  const row = await workflowService.getQuoteForCarrier(req.carrierProfileId, req.params.quoteId);
  res.status(StatusCodes.OK).json(row);
});

export const getRoutePreview = asyncHandler(async (req: Request, res: Response) => {
  if (!req.carrierProfileId) throw ApiError.forbidden("Carrier profile required");
  const q = carrierRoutePreviewQuerySchema.parse(req.query);
  const route = await getMapboxRoutePreview(
    { lat: q.pickupLat, lng: q.pickupLng },
    { lat: q.deliveryLat, lng: q.deliveryLng },
    { departAtIso: q.pickupAt ?? null }
  );
  res.status(StatusCodes.OK).json(route);
});

/** ML fair-price insight for carriers (same engine as shipper advisory). */
export const getQuotePricingInsight = asyncHandler(async (req: Request, res: Response) => {
  if (!req.carrierProfileId) throw ApiError.forbidden("Carrier profile required");
  const q = await workflowService.getQuoteForCarrier(req.carrierProfileId, req.params.quoteId);
  const insight = await pricingInsightService.computeCarrierPriceInsight({
    pickup: q.pickup,
    delivery: q.delivery,
    pickupAt: q.pickupAt ?? null,
    weightKg: q.weightKg ?? null,
    shipmentType: q.shipmentType ?? null,
    vehicleType: q.vehicleType ?? null,
    urgencyLevel: q.urgencyLevel ?? null,
    pickupArea: q.pickupArea ?? null,
    deliveryArea: q.deliveryArea ?? null,
    currency: q.currency ?? null,
  });
  res.status(StatusCodes.OK).json(insight);
});

export const postChat = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId || !req.carrierProfileId) throw ApiError.forbidden("Carrier profile required");
  const body = quoteChatSendSchema.parse(req.body);
  const row = await workflowService.sendCarrierMessage(req.userId, req.carrierProfileId, req.params.quoteId, body.message);
  res.status(StatusCodes.CREATED).json(row);
});

export const getChat = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId || !req.carrierProfileId) throw ApiError.forbidden("Carrier profile required");
  await workflowService.getQuoteForCarrier(req.carrierProfileId, req.params.quoteId);
  const items = await workflowService.listQuoteChatForUser(req.params.quoteId, req.userId);
  res.status(StatusCodes.OK).json({ items });
});

export const postChatClear = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId || !req.carrierProfileId) throw ApiError.forbidden("Carrier profile required");
  await workflowService.getQuoteForCarrier(req.carrierProfileId, req.params.quoteId);
  await workflowService.clearQuoteChatForUser(req.params.quoteId, req.userId);
  res.status(StatusCodes.NO_CONTENT).send();
});

export const postDealRequest = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId || !req.carrierProfileId) throw ApiError.forbidden("Carrier profile required");
  const body = createDealRequestSchema.parse(req.body);
  const row = await workflowService.createDealRequest(req.userId, req.carrierProfileId, req.params.quoteId, body);
  res.status(StatusCodes.CREATED).json(row);
});

export const getShipments = asyncHandler(async (req: Request, res: Response) => {
  if (!req.carrierProfileId) throw ApiError.forbidden("Carrier profile required");
  const q = carrierShipmentListQuerySchema.parse(req.query);
  const result = await workflowService.listMyShipments(req.carrierProfileId, q.page, q.limit, q.search);
  res.status(StatusCodes.OK).json(result);
});

export const getShipmentsSummary = asyncHandler(async (req: Request, res: Response) => {
  if (!req.carrierProfileId) throw ApiError.forbidden("Carrier profile required");
  const result = await workflowService.getMyShipmentSummary(req.carrierProfileId);
  res.status(StatusCodes.OK).json(result);
});

export const postShipmentStart = asyncHandler(async (req: Request, res: Response) => {
  if (!req.carrierProfileId) throw ApiError.forbidden("Carrier profile required");
  await workflowService.startShipmentForCarrier(req.carrierProfileId, req.params.shipmentId);
  res.status(StatusCodes.NO_CONTENT).send();
});

export const postShipmentDeliver = asyncHandler(async (req: Request, res: Response) => {
  if (!req.carrierProfileId) throw ApiError.forbidden("Carrier profile required");
  await workflowService.deliverShipmentForCarrier(req.carrierProfileId, req.params.shipmentId);
  res.status(StatusCodes.NO_CONTENT).send();
});

export const postShipmentRateShipper = asyncHandler(async (req: Request, res: Response) => {
  if (!req.carrierProfileId) throw ApiError.forbidden("Carrier profile required");
  const body = carrierRateShipperBodySchema.parse(req.body);
  await shipmentRatingService.rateShipperByCarrier(
    req.carrierProfileId,
    req.params.shipmentId,
    body.stars,
    body.comment
  );
  res.status(StatusCodes.NO_CONTENT).send();
});

export const postShipmentSkipRateShipper = asyncHandler(async (req: Request, res: Response) => {
  if (!req.carrierProfileId) throw ApiError.forbidden("Carrier profile required");
  await shipmentRatingService.skipRateShipperByCarrier(req.carrierProfileId, req.params.shipmentId);
  res.status(StatusCodes.NO_CONTENT).send();
});

export const getQuoteInvoices = asyncHandler(async (req: Request, res: Response) => {
  if (!req.carrierProfileId) throw ApiError.forbidden("Carrier profile required");
  const items = await invoiceService.listInvoicesForCarrierQuote(req.carrierProfileId, req.params.quoteId);
  res.status(StatusCodes.OK).json({ items });
});

export const getQuoteInvoicePdf = asyncHandler(async (req: Request, res: Response) => {
  if (!req.carrierProfileId) throw ApiError.forbidden("Carrier profile required");
  const { filename, contentType, pdf } = await invoiceService.getInvoicePdfForCarrier(
    req.carrierProfileId,
    req.params.invoiceId
  );
  const mode = String(req.query.download ?? "").trim().toLowerCase() === "1" ? "attachment" : "inline";
  res.setHeader("Content-Type", contentType);
  res.setHeader("Content-Disposition", `${mode}; filename="${filename}"`);
  res.status(StatusCodes.OK).send(pdf);
});
