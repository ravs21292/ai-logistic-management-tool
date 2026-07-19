import type { NextFunction, Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { ZodError } from "zod";
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";

function formatZodError(err: ZodError): { message: string; details: unknown } {
  return {
    message: "Validation failed",
    details: err.flatten(),
  };
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof ApiError) {
    res.status(err.statusCode).json({
      message: err.message,
      code: err.code,
      details: err.details,
    });
    return;
  }

  if (err instanceof ZodError) {
    const { message, details } = formatZodError(err);
    res.status(StatusCodes.BAD_REQUEST).json({ message, code: "VALIDATION_ERROR", details });
    return;
  }

  if (err instanceof mongoose.Error.ValidationError) {
    const message = err.message
      .replace(/\bpickupArea\b/g, "pickup city or region")
      .replace(/\bdeliveryArea\b/g, "delivery city or region")
      .replace(/\boriginSummary\b/g, "pickup site notes")
      .replace(/\bdestinationSummary\b/g, "delivery site notes");
    res.status(StatusCodes.BAD_REQUEST).json({
      message,
      code: "MONGOOSE_VALIDATION",
    });
    return;
  }

  if (err instanceof mongoose.mongo.MongoServerError && err.code === 11000) {
    res.status(StatusCodes.CONFLICT).json({
      message: "Duplicate key violation",
      code: "DUPLICATE_KEY",
    });
    return;
  }

  const message = env.NODE_ENV === "production" ? "Internal server error" : String(err);
  res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
    message,
    code: "INTERNAL",
  });
}
