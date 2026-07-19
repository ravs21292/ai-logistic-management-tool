import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import * as carrierService from "../../services/admin/carrier.service.js";
import {
  carrierAddressGeocodeBodySchema,
  createCarrierBodySchema,
  listQuerySchema,
  updateCarrierBodySchema,
} from "../../validators/adminSchemas.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ApiError } from "../../utils/ApiError.js";
import { geocodeBusinessAddress } from "../../services/addressGeocode.service.js";

export const postCarrier = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) {
    throw ApiError.unauthorized();
  }
  const body = createCarrierBodySchema.parse(req.body);
  const created = await carrierService.createCarrier(req.userId, body);
  res.status(StatusCodes.CREATED).json(created);
});

export const getCarriers = asyncHandler(async (req: Request, res: Response) => {
  const q = listQuerySchema.parse(req.query);
  const result = await carrierService.listCarriers(q.page, q.limit, q.search);
  res.status(StatusCodes.OK).json(result);
});

export const getCarrier = asyncHandler(async (req: Request, res: Response) => {
  const row = await carrierService.getCarrierById(req.params.carrierId);
  res.status(StatusCodes.OK).json(row);
});

export const patchCarrier = asyncHandler(async (req: Request, res: Response) => {
  const body = updateCarrierBodySchema.parse(req.body);
  const row = await carrierService.updateCarrier(req.params.carrierId, body);
  res.status(StatusCodes.OK).json(row);
});

export const deleteCarrier = asyncHandler(async (req: Request, res: Response) => {
  await carrierService.deleteCarrier(req.params.carrierId);
  res.status(StatusCodes.NO_CONTENT).send();
});

export const postCarrierAddressGeocode = asyncHandler(async (req: Request, res: Response) => {
  const body = carrierAddressGeocodeBodySchema.parse(req.body);
  const point = await geocodeBusinessAddress(body);
  res.status(StatusCodes.OK).json({ location: point });
});
