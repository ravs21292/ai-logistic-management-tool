import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import * as recordsService from "../../services/admin/records.service.js";
import { createQuoteBodySchema, createShipmentBodySchema } from "../../validators/adminSchemas.js";
import { asyncHandler } from "../../utils/asyncHandler.js";

export const postQuote = asyncHandler(async (req: Request, res: Response) => {
  const body = createQuoteBodySchema.parse(req.body);
  const row = await recordsService.createQuoteRecord(body);
  res.status(StatusCodes.CREATED).json(row);
});

export const postShipment = asyncHandler(async (req: Request, res: Response) => {
  const body = createShipmentBodySchema.parse(req.body);
  const row = await recordsService.createShipmentRecord(body);
  res.status(StatusCodes.CREATED).json(row);
});
