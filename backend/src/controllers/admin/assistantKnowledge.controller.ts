import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { PDFParse } from "pdf-parse";
import { z } from "zod";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ApiError } from "../../utils/ApiError.js";
import * as assistantChatService from "../../services/ai/assistantChat.service.js";
import { listQuerySchema } from "../../validators/adminSchemas.js";

const audienceSchema = z.enum(["shared", "customer", "carrier"]).default("shared");
const deleteSourceSchema = z.object({ sourceKey: z.string().trim().min(1) });
const clearKnowledgeSchema = z.object({
  includeSeed: z.preprocess((v) => {
    if (v === undefined || v === null || v === "") return false;
    const s = String(v).toLowerCase().trim();
    return ["1", "true", "yes", "on"].includes(s);
  }, z.boolean()),
});

export const postPdfKnowledgeUpload = asyncHandler(async (req: Request, res: Response) => {
  const file = req.file;
  if (!file) {
    throw ApiError.badRequest("PDF file is required.");
  }
  if (!file.mimetype.includes("pdf")) {
    throw ApiError.badRequest("Only PDF uploads are supported.");
  }
  const audience = audienceSchema.parse(req.body?.audience);
  const titleInput = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  const title = titleInput || file.originalname || "Knowledge PDF";
  const sourceKeyInput = typeof req.body?.sourceKey === "string" ? req.body.sourceKey.trim() : "";
  const sourceKey = sourceKeyInput || `pdf:${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}`;
  const replaceExisting = String(req.body?.replaceExisting ?? "true").toLowerCase() !== "false";
  const parser = new PDFParse({ data: file.buffer });
  const parsed = await parser.getText();
  await parser.destroy();
  const text = (parsed.text ?? "").trim();
  if (!text) throw ApiError.badRequest("No extractable text found in uploaded PDF.");

  const out = await assistantChatService.ingestKnowledgeText({
    title,
    text,
    sourceType: "pdf",
    sourceKey,
    audience,
    replaceExisting,
  });

  res.status(StatusCodes.CREATED).json({
    message: "PDF ingested into assistant knowledge base.",
    insertedChunks: out.inserted,
    reusedChunks: out.reused,
    removedChunks: out.removed,
    audience,
    title,
    sourceKey,
    replaceExisting,
  });
});

export const getKnowledgeSources = asyncHandler(async (req: Request, res: Response) => {
  const q = listQuerySchema.parse(req.query);
  const result = await assistantChatService.listKnowledgeSources(q.page, q.limit);
  res.status(StatusCodes.OK).json(result);
});

export const deleteKnowledgeSource = asyncHandler(async (req: Request, res: Response) => {
  const { sourceKey } = deleteSourceSchema.parse(req.params);
  const out = await assistantChatService.deleteKnowledgeSource(sourceKey);
  res.status(StatusCodes.OK).json(out);
});

export const postClearKnowledgeLibrary = asyncHandler(async (req: Request, res: Response) => {
  const body = clearKnowledgeSchema.parse(req.body ?? {});
  const out = await assistantChatService.clearKnowledgeLibrary({ includeSeed: body.includeSeed });
  res.status(StatusCodes.OK).json({
    message: body.includeSeed ? "Knowledge library cleared (including seeded FAQ)." : "Custom knowledge sources cleared.",
    deleted: out.deleted,
    includeSeed: body.includeSeed,
  });
});
