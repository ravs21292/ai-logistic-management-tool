import type { NextFunction, Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { verifyAccessToken } from "../utils/jwt.js";
import { ApiError } from "../utils/ApiError.js";
import type { UserRoleType } from "../types/roles.js";

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return null;
  }
  return header.slice("Bearer ".length).trim() || null;
}

export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  try {
    const token = extractBearer(req);
    if (!token) {
      throw ApiError.unauthorized("Missing or invalid Authorization header");
    }
    const payload = verifyAccessToken(token);
    req.userId = payload.sub;
    req.userEmail = payload.email;
    req.userRole = payload.role as UserRoleType;
    next();
  } catch {
    next(ApiError.unauthorized("Invalid or expired access token"));
  }
}

export function optionalAuthenticate(req: Request, _res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (!token) {
    next();
    return;
  }
  try {
    const payload = verifyAccessToken(token);
    req.userId = payload.sub;
    req.userEmail = payload.email;
    req.userRole = payload.role as UserRoleType;
  } catch {
    /* no user context when token is invalid */
  }
  next();
}

export function requireRoles(...allowed: UserRoleType[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.userRole || !allowed.includes(req.userRole)) {
      next(new ApiError(StatusCodes.FORBIDDEN, "Insufficient permissions"));
      return;
    }
    next();
  };
}
