import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ApiError } from "../../utils/ApiError.js";
import {
  quoteOrchestrationLaneSchema,
  quoteOrchestrationPlannerSchema,
  quoteOrchestrationAutoSchema,
  quoteOrchestrationResumeSchema,
  quoteOrchestrationRunParamsSchema,
  quoteOrchestrationStartSchema,
} from "../../validators/quoteOrchestrationSchemas.js";
import * as orchestrationService from "../../services/ai/quoteOrchestration/quoteOrchestration.service.js";

export const postStartRun = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId || !req.customerProfileId) throw ApiError.unauthorized();
  const body = quoteOrchestrationStartSchema.parse(req.body ?? {});
  const run = await orchestrationService.startQuoteOrchestration(
    req.userId,
    req.customerProfileId,
    body.threadId,
    body.rawMessage
  );
  res.status(StatusCodes.CREATED).json(run);
});

export const getRun = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) throw ApiError.unauthorized();
  const { runId } = quoteOrchestrationRunParamsSchema.parse(req.params);
  const run = await orchestrationService.getQuoteOrchestrationRun(req.customerProfileId, runId);
  res.status(StatusCodes.OK).json(run);
});

export const postSubmitPlanner = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) throw ApiError.unauthorized();
  const { runId } = quoteOrchestrationRunParamsSchema.parse(req.params);
  const body = quoteOrchestrationPlannerSchema.parse(req.body ?? {});
  const run = await orchestrationService.submitQuoteOrchestrationPlanner(req.customerProfileId, runId, body);
  res.status(StatusCodes.OK).json(run);
});

export const postSubmitLane = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) throw ApiError.unauthorized();
  const { runId } = quoteOrchestrationRunParamsSchema.parse(req.params);
  const body = quoteOrchestrationLaneSchema.parse(req.body ?? {});
  const run = await orchestrationService.submitQuoteOrchestrationLane(req.customerProfileId, runId, body);
  res.status(StatusCodes.OK).json(run);
});

export const postAutoComplete = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId || !req.customerProfileId) throw ApiError.unauthorized();
  const body = quoteOrchestrationAutoSchema.parse(req.body ?? {});
  const out = await orchestrationService.autoCompleteQuoteOrchestration(
    req.userId,
    req.customerProfileId,
    body.threadId
  );
  res.status(StatusCodes.OK).json(out);
});

export const postResumeRun = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId || !req.customerProfileId) throw ApiError.unauthorized();
  const { runId } = quoteOrchestrationRunParamsSchema.parse(req.params);
  const body = quoteOrchestrationResumeSchema.parse(req.body ?? {});
  const out = await orchestrationService.resumeQuoteOrchestration(
    req.userId,
    req.customerProfileId,
    runId,
    body
  );
  res.status(StatusCodes.OK).json(out);
});
