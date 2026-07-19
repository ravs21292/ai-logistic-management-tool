import { StatusCodes } from "http-status-codes";

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code?: string;
  readonly details?: unknown;

  constructor(
    statusCode: number,
    message: string,
    options?: { code?: string; details?: unknown; cause?: unknown }
  ) {
    super(message, options?.cause ? { cause: options.cause } : undefined);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = options?.code;
    this.details = options?.details;
  }

  static badRequest(message: string, details?: unknown): ApiError {
    return new ApiError(StatusCodes.BAD_REQUEST, message, { code: "BAD_REQUEST", details });
  }

  static unauthorized(message = "Unauthorized"): ApiError {
    return new ApiError(StatusCodes.UNAUTHORIZED, message, { code: "UNAUTHORIZED" });
  }

  static forbidden(message = "Forbidden"): ApiError {
    return new ApiError(StatusCodes.FORBIDDEN, message, { code: "FORBIDDEN" });
  }

  static notFound(message = "Not found"): ApiError {
    return new ApiError(StatusCodes.NOT_FOUND, message, { code: "NOT_FOUND" });
  }

  static conflict(message: string, details?: unknown): ApiError {
    return new ApiError(StatusCodes.CONFLICT, message, { code: "CONFLICT", details });
  }

  static internal(message = "Internal server error", cause?: unknown): ApiError {
    return new ApiError(StatusCodes.INTERNAL_SERVER_ERROR, message, { code: "INTERNAL", cause });
  }

  static serviceUnavailable(message: string, details?: unknown): ApiError {
    return new ApiError(StatusCodes.SERVICE_UNAVAILABLE, message, { code: "SERVICE_UNAVAILABLE", details });
  }

  static unprocessableEntity(message: string, details?: unknown): ApiError {
    return new ApiError(StatusCodes.UNPROCESSABLE_ENTITY, message, { code: "UNPROCESSABLE_ENTITY", details });
  }
}
