import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ApiError } from "../../utils/ApiError.js";
import * as quotesAdminService from "../../services/admin/quotesAdmin.service.js";
import { listQuerySchema } from "../../validators/adminSchemas.js";
import {
  adminApplyQuoteEditSchema,
  adminRejectRequestSchema,
  customerRoutePreviewQuerySchema,
} from "../../validators/customerPortalSchemas.js";
import { getMapboxRoutePreview } from "../../services/mapboxDirections.service.js";
import * as invoiceService from "../../services/invoice.service.js";

export const getQuotes = asyncHandler(async (req: Request, res: Response) => {
  const q = listQuerySchema.parse(req.query);
  const result = await quotesAdminService.listAllQuotes(q.page, q.limit, q.search);
  res.status(StatusCodes.OK).json(result);
});

export const getQuote = asyncHandler(async (req: Request, res: Response) => {
  const row = await quotesAdminService.getQuoteForAdmin(req.params.quoteId);
  res.status(StatusCodes.OK).json(row);
});

export const getRoutePreview = asyncHandler(async (req: Request, res: Response) => {
  const q = customerRoutePreviewQuerySchema.parse(req.query);
  const route = await getMapboxRoutePreview(
    { lat: q.pickupLat, lng: q.pickupLng },
    { lat: q.deliveryLat, lng: q.deliveryLng },
    { departAtIso: q.pickupAt ?? null }
  );
  res.status(StatusCodes.OK).json(route);
});

export const getPendingQuoteRequests = asyncHandler(async (_req: Request, res: Response) => {
  const result = await quotesAdminService.listPendingQuoteRequests();
  res.status(StatusCodes.OK).json(result);
});

export const postApproveDeleteRequest = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) {
    throw ApiError.unauthorized();
  }
  await quotesAdminService.approveDeleteRequest(req.userId, req.params.requestId);
  res.status(StatusCodes.NO_CONTENT).send();
});

export const postRejectDeleteRequest = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) {
    throw ApiError.unauthorized();
  }
  const body = adminRejectRequestSchema.parse(req.body ?? {});
  await quotesAdminService.rejectDeleteRequest(req.userId, req.params.requestId, body.adminNote);
  res.status(StatusCodes.NO_CONTENT).send();
});

export const postApplyEditRequest = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) {
    throw ApiError.unauthorized();
  }
  const body = adminApplyQuoteEditSchema.parse(req.body ?? {});
  await quotesAdminService.applyEditRequest(req.userId, req.params.requestId, body);
  res.status(StatusCodes.NO_CONTENT).send();
});

export const postRejectEditRequest = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) {
    throw ApiError.unauthorized();
  }
  const body = adminRejectRequestSchema.parse(req.body ?? {});
  await quotesAdminService.rejectEditRequest(req.userId, req.params.requestId, body.adminNote);
  res.status(StatusCodes.NO_CONTENT).send();
});

export const getQuoteInvoices = asyncHandler(async (req: Request, res: Response) => {
  const items = await invoiceService.listInvoicesForAdminQuote(req.params.quoteId);
  res.status(StatusCodes.OK).json({ items });
});

export const getInvoicePdf = asyncHandler(async (req: Request, res: Response) => {
  const { filename, contentType, pdf } = await invoiceService.getInvoicePdfForAdmin(req.params.invoiceId);
  const mode = String(req.query.download ?? "").trim().toLowerCase() === "1" ? "attachment" : "inline";
  res.setHeader("Content-Type", contentType);
  res.setHeader("Content-Disposition", `${mode}; filename="${filename}"`);
  res.status(StatusCodes.OK).send(pdf);
});
