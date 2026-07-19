import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { faqAskSchema } from "../../validators/faqSchemas.js";
import * as faqRagService from "../../services/ai/faqRag.service.js";

export const postFaqAsk = asyncHandler(async (req: Request, res: Response) => {
  const body = faqAskSchema.parse(req.body);
  const result = await faqRagService.answerFaq(body.question, "customer");
  res.status(StatusCodes.OK).json(result);
});
