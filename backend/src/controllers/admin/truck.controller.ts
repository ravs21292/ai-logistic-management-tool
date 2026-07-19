import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import * as truckService from "../../services/admin/truck.service.js";
import { createTruckBodySchema, updateTruckBodySchema } from "../../validators/adminSchemas.js";
import { asyncHandler } from "../../utils/asyncHandler.js";

export const postTruck = asyncHandler(async (req: Request, res: Response) => {
  const body = createTruckBodySchema.parse(req.body);
  const created = await truckService.createTruckForCarrier(req.params.carrierId, body);
  res.status(StatusCodes.CREATED).json(created);
});

export const getTrucks = asyncHandler(async (req: Request, res: Response) => {
  const rows = await truckService.listTrucksForCarrier(req.params.carrierId);
  res.status(StatusCodes.OK).json({ items: rows });
});

export const patchTruck = asyncHandler(async (req: Request, res: Response) => {
  const body = updateTruckBodySchema.parse(req.body);
  const row = await truckService.updateTruck(req.params.carrierId, req.params.truckId, body);
  res.status(StatusCodes.OK).json(row);
});

export const deleteTruck = asyncHandler(async (req: Request, res: Response) => {
  await truckService.deleteTruck(req.params.carrierId, req.params.truckId);
  res.status(StatusCodes.NO_CONTENT).send();
});
