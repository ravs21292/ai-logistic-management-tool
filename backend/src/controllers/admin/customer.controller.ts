import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import * as customerService from "../../services/admin/customer.service.js";
import { createCustomerBodySchema, listQuerySchema, updateCustomerBodySchema } from "../../validators/adminSchemas.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ApiError } from "../../utils/ApiError.js";

export const postCustomer = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) {
    throw ApiError.unauthorized();
  }
  const body = createCustomerBodySchema.parse(req.body);
  const created = await customerService.createCustomer(req.userId, body);
  res.status(StatusCodes.CREATED).json(created);
});

export const getCustomers = asyncHandler(async (req: Request, res: Response) => {
  const q = listQuerySchema.parse(req.query);
  const result = await customerService.listCustomers(q.page, q.limit, q.search);
  res.status(StatusCodes.OK).json(result);
});

export const getCustomer = asyncHandler(async (req: Request, res: Response) => {
  const row = await customerService.getCustomerById(req.params.customerId);
  res.status(StatusCodes.OK).json(row);
});

export const patchCustomer = asyncHandler(async (req: Request, res: Response) => {
  const body = updateCustomerBodySchema.parse(req.body);
  const row = await customerService.updateCustomer(req.params.customerId, body);
  res.status(StatusCodes.OK).json(row);
});

export const deleteCustomer = asyncHandler(async (req: Request, res: Response) => {
  await customerService.deleteCustomer(req.params.customerId);
  res.status(StatusCodes.NO_CONTENT).send();
});
