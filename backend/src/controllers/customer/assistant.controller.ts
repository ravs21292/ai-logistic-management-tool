import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ApiError } from "../../utils/ApiError.js";
import {
  assistantAppendNoteSchema,
  assistantCreateThreadSchema,
  assistantSendMessageSchema,
  assistantThreadParamsSchema,
  assistantUpdateThreadSchema,
} from "../../validators/assistantSchemas.js";
import * as assistantService from "../../services/ai/assistantChat.service.js";

export const getThreads = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) throw ApiError.unauthorized();
  const items = await assistantService.listThreads(req.userId, "customer");
  res.status(StatusCodes.OK).json({ items });
});

export const postThread = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) throw ApiError.unauthorized();
  const body = assistantCreateThreadSchema.parse(req.body ?? {});
  const row = await assistantService.createThread(req.userId, "customer", body.title);
  res.status(StatusCodes.CREATED).json(row);
});

export const getMessages = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) throw ApiError.unauthorized();
  const { threadId } = assistantThreadParamsSchema.parse(req.params);
  const items = await assistantService.listMessages(req.userId, "customer", threadId);
  res.status(StatusCodes.OK).json({ items });
});

export const postAssistantNote = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) throw ApiError.unauthorized();
  const { threadId } = assistantThreadParamsSchema.parse(req.params);
  const body = assistantAppendNoteSchema.parse(req.body ?? {});
  const row = await assistantService.appendCustomerAssistantNote(req.userId, threadId, body.message);
  res.status(StatusCodes.CREATED).json(row);
});

/** Shipper voice: clear in-progress quote wizard so each mic session starts fresh. */
export const postVoiceSessionStart = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) throw ApiError.unauthorized();
  const { threadId } = assistantThreadParamsSchema.parse(req.params);
  await assistantService.resetShipperVoiceAdvisorSession(req.userId, threadId);
  res.status(StatusCodes.OK).json({ ok: true });
});

export const deleteThread = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) throw ApiError.unauthorized();
  const { threadId } = assistantThreadParamsSchema.parse(req.params);
  await assistantService.deleteThread(req.userId, "customer", threadId);
  res.status(StatusCodes.NO_CONTENT).send();
});

export const patchThread = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) throw ApiError.unauthorized();
  const { threadId } = assistantThreadParamsSchema.parse(req.params);
  const body = assistantUpdateThreadSchema.parse(req.body);
  const row = await assistantService.updateThreadTitle(req.userId, "customer", threadId, body.title);
  res.status(StatusCodes.OK).json(row);
});

export const postMessage = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) throw ApiError.unauthorized();
  const { threadId } = assistantThreadParamsSchema.parse(req.params);
  const body = assistantSendMessageSchema.parse(req.body);
  const row = await assistantService.sendMessage(req.userId, "customer", threadId, body.message, {
    voiceMode: body.voiceMode,
  });
  res.status(StatusCodes.CREATED).json(row);
});

export const postMessageStream = asyncHandler(async (req: Request, res: Response) => {
  if (!req.userId) throw ApiError.unauthorized();
  const { threadId } = assistantThreadParamsSchema.parse(req.params);
  const body = assistantSendMessageSchema.parse(req.body);

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const out = await assistantService.streamMessage(
    req.userId,
    "customer",
    threadId,
    body.message,
    (token) => {
      res.write(`event: token\ndata: ${JSON.stringify({ token })}\n\n`);
    },
    { voiceMode: body.voiceMode }
  );
  res.write(`event: done\ndata: ${JSON.stringify(out)}\n\n`);
  res.end();
});
