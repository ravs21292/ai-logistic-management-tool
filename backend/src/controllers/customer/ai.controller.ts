import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ApiError } from "../../utils/ApiError.js";
import {
  aiDealEvaluationParamsSchema,
  aiQuoteMatchingAssistSchema,
  aiQuoteAssistantRunSchema,
  aiQuoteAssistantApproveSchema,
  aiQuoteAssistantSessionParamsSchema,
  aiQuoteBidsComparisonParamsSchema,
  aiQuoteRecommendationSchema,
} from "../../validators/aiAdvisorSchemas.js";
import * as pricingAdvisorService from "../../services/ai/pricingAdvisor.service.js";
import * as quoteAssistantService from "../../services/ai/quoteAssistant.service.js";

export const postPriceRecommendation = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const body = aiQuoteRecommendationSchema.parse(req.body);
  const result = await pricingAdvisorService.recommendQuotePrice(body);
  res.status(StatusCodes.OK).json(result);
});

export const getDealRequestEvaluation = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const { requestId } = aiDealEvaluationParamsSchema.parse(req.params);
  const result = await pricingAdvisorService.evaluatePendingDealRequest(req.customerProfileId, requestId);
  res.status(StatusCodes.OK).json(result);
});

export const getPendingBidsComparison = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const { quoteId } = aiQuoteBidsComparisonParamsSchema.parse(req.params);
  const result = await pricingAdvisorService.comparePendingBidsForQuote(req.customerProfileId, quoteId);
  res.status(StatusCodes.OK).json(result);
});

export const postQuoteMatchingAssist = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const body = aiQuoteMatchingAssistSchema.parse(req.body);
  const result = await pricingAdvisorService.buildQuoteMatchingAssist(body);
  res.status(StatusCodes.OK).json(result);
});

export const postQuoteAssistantRun = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const body = aiQuoteAssistantRunSchema.parse(req.body);
  const result = await quoteAssistantService.runQuoteAssistant(req.customerProfileId, body);
  res.status(StatusCodes.OK).json(result);
});

export const postQuoteAssistantApprove = asyncHandler(async (req: Request, res: Response) => {
  if (!req.customerProfileId) {
    throw ApiError.forbidden("Customer profile required");
  }
  const { sessionId } = aiQuoteAssistantSessionParamsSchema.parse(req.params);
  const body = aiQuoteAssistantApproveSchema.parse(req.body ?? {});
  const result = await quoteAssistantService.approveQuoteAssistantSession(req.customerProfileId, sessionId, body);
  res.status(StatusCodes.OK).json(result);
});

