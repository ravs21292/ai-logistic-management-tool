import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { z } from "zod";
import * as authService from "../services/auth.service.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const loginBodySchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(1).max(200),
});

const refreshBodySchema = z.object({
  refreshToken: z.string().min(20).max(4096),
});

export const postLogin = asyncHandler(async (req: Request, res: Response) => {
  const body = loginBodySchema.parse(req.body);
  const result = await authService.login(body.email, body.password);
  res.status(StatusCodes.OK).json(result);
});

export const postRefresh = asyncHandler(async (req: Request, res: Response) => {
  const body = refreshBodySchema.parse(req.body);
  const result = await authService.refreshSession(body.refreshToken);
  res.status(StatusCodes.OK).json(result);
});

export const postLogout = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) {
    res.status(StatusCodes.UNAUTHORIZED).json({ message: "Unauthorized" });
    return;
  }
  await authService.logout(req.userId);
  res.status(StatusCodes.NO_CONTENT).send();
});

export const getMe = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId || !req.userEmail || !req.userRole) {
    res.status(StatusCodes.UNAUTHORIZED).json({ message: "Unauthorized" });
    return;
  }
  res.status(StatusCodes.OK).json({
    id: req.userId,
    email: req.userEmail,
    role: req.userRole,
  });
});
