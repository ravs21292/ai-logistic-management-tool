import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { z } from "zod";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ApiError } from "../../utils/ApiError.js";
import * as notificationService from "../../services/notifications/notification.service.js";

const limitQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
});

export const getNotifications = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) throw ApiError.unauthorized();
  const q = limitQuery.parse(req.query);
  const result = await notificationService.listCarrierUnreadNotifications(req.userId, q.limit);
  res.status(StatusCodes.OK).json(result);
});

export const getNotificationsCount = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) throw ApiError.unauthorized();
  const total = await notificationService.countCarrierUnreadNotifications(req.userId);
  res.status(StatusCodes.OK).json({ total });
});

export const postMarkRead = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) throw ApiError.unauthorized();
  await notificationService.markCarrierNotificationRead(req.userId, req.params.notificationId);
  res.status(StatusCodes.NO_CONTENT).send();
});

export const postMarkAllRead = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) throw ApiError.unauthorized();
  await notificationService.markAllCarrierNotificationsRead(req.userId);
  res.status(StatusCodes.NO_CONTENT).send();
});
