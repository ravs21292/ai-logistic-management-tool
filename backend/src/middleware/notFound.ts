import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";

export function notFoundHandler(req: Request, res: Response): void {
  res.status(StatusCodes.NOT_FOUND).json({
    message: `Route ${req.method} ${req.originalUrl} not found`,
    code: "NOT_FOUND",
  });
}
