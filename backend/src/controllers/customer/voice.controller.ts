import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { z } from "zod";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ApiError } from "../../utils/ApiError.js";
import * as shipperVoice from "../../services/ai/shipperVoice.service.js";

const speakBodySchema = z
  .object({
    text: z.string().trim().min(1).max(8000),
  })
  .strict();

export const postTranscribe = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) throw ApiError.unauthorized();
  const file = req.file;
  if (!file?.buffer?.length) {
    throw ApiError.badRequest("Audio file is required (field name: audio).");
  }
  const out = await shipperVoice.transcribeShipperAudio({
    buffer: file.buffer,
    mimeType: file.mimetype || "audio/webm",
    filename: file.originalname,
    addressHint: String(req.body?.addressHint ?? "").toLowerCase() === "true",
  });
  res.status(StatusCodes.OK).json(out);
});

export const postSpeak = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) throw ApiError.unauthorized();
  const body = speakBodySchema.parse(req.body ?? {});
  const { audio, contentType } = await shipperVoice.synthesizeShipperSpeech(body.text);
  res.setHeader("Content-Type", contentType);
  res.setHeader("Cache-Control", "no-store");
  res.status(StatusCodes.OK).send(audio);
});
