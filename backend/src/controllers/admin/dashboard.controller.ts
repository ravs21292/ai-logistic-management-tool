import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import * as dashboardService from "../../services/admin/dashboard.service.js";
import { portalSignupTrendQuerySchema, quoteTrendQuerySchema } from "../../validators/adminSchemas.js";
import { asyncHandler } from "../../utils/asyncHandler.js";

export const getSummary = asyncHandler(async (_req: Request, res: Response) => {
  const summary = await dashboardService.getAdminSummary();
  res.status(StatusCodes.OK).json(summary);
});

export const getQuoteTrend = asyncHandler(async (req: Request, res: Response) => {
  const q = quoteTrendQuerySchema.parse(req.query);
  const trend = await dashboardService.getQuoteReceiveTrend(q.period);
  res.status(StatusCodes.OK).json(trend);
});

export const getShipmentPie = asyncHandler(async (_req: Request, res: Response) => {
  const pie = await dashboardService.getShipmentOutcomePie();
  res.status(StatusCodes.OK).json(pie);
});

export const getPortalSignupTrend = asyncHandler(async (req: Request, res: Response) => {
  const q = portalSignupTrendQuerySchema.parse(req.query);
  const trend = await dashboardService.getPortalSignupTrend(q.granularity);
  res.status(StatusCodes.OK).json(trend);
});

export const getOpsStats = asyncHandler(async (_req: Request, res: Response) => {
  const stats = await dashboardService.getAdminOpsStats();
  res.status(StatusCodes.OK).json(stats);
});
