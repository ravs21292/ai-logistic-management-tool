import type { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { PDFParse } from "pdf-parse";
import { z } from "zod";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ApiError } from "../../utils/ApiError.js";
import * as knowledgeLibrary from "../../services/ai/knowledgeLibrary.service.js";
import { listQuerySchema } from "../../validators/adminSchemas.js";

const audienceSchema = z.enum(["shared", "customer", "carrier"]);
const documentKindSchema = z.enum(["privacy", "terms", "faq"]);
const deleteSourceSchema = z.object({ sourceKey: z.string().trim().min(1) });
const faqBodySchema = z.object({
  sourceKey: z.string().trim().min(1).max(200).optional(),
  question: z.string().trim().min(3).max(300),
  answer: z.string().trim().min(1).max(8000),
  audience: audienceSchema.default("shared"),
});

export const postPdfKnowledgeUpload = asyncHandler(async (req: Request, res: Response) => {
  const file = req.file;
  if (!file) throw ApiError.badRequest("PDF file is required.");
  if (!file.mimetype.includes("pdf")) throw ApiError.badRequest("Only PDF uploads are supported.");

  const audience = audienceSchema.default("shared").parse(req.body?.audience);
  const documentKind = documentKindSchema.parse(req.body?.documentKind ?? "privacy");
  const titleInput = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  const title = titleInput || file.originalname || "Knowledge PDF";
  const sourceKeyInput = typeof req.body?.sourceKey === "string" ? req.body.sourceKey.trim() : "";
  const sourceKey = sourceKeyInput || knowledgeLibrary.defaultDocumentSourceKey(documentKind, audience);
  const replaceExisting = String(req.body?.replaceExisting ?? "true").toLowerCase() !== "false";

  const parser = new PDFParse({ data: file.buffer });
  const parsed = await parser.getText();
  await parser.destroy();
  const text = (parsed.text ?? "").trim();
  if (!text) throw ApiError.badRequest("No extractable text found in uploaded PDF.");

  const out = await knowledgeLibrary.ingestKnowledgeText({
    title,
    text,
    sourceType: "pdf",
    sourceKey,
    audience,
    documentKind,
    replaceExisting,
  });

  res.status(StatusCodes.CREATED).json({
    message: "Document stored in the knowledge library.",
    insertedChunks: out.inserted,
    reusedChunks: out.reused,
    removedChunks: out.removed,
    audience,
    documentKind,
    title,
    sourceKey,
    replaceExisting,
  });
});

export const postFaqKnowledge = asyncHandler(async (req: Request, res: Response) => {
  const body = faqBodySchema.parse(req.body ?? {});
  const out = await knowledgeLibrary.upsertFaqEntry(body);
  res.status(StatusCodes.CREATED).json({
    message: "FAQ stored in the knowledge library.",
    sourceKey: out.sourceKey,
    insertedChunks: out.inserted,
    reusedChunks: out.reused,
    removedChunks: out.removed,
  });
});

export const getKnowledgeSources = asyncHandler(async (req: Request, res: Response) => {
  const q = listQuerySchema.parse(req.query);
  const result = await knowledgeLibrary.listKnowledgeSources(q.page, q.limit);
  res.status(StatusCodes.OK).json(result);
});

export const deleteKnowledgeSource = asyncHandler(async (req: Request, res: Response) => {
  const { sourceKey } = deleteSourceSchema.parse(req.params);
  const out = await knowledgeLibrary.deleteKnowledgeSource(sourceKey);
  res.status(StatusCodes.OK).json(out);
});

export const postClearKnowledgeLibrary = asyncHandler(async (_req: Request, res: Response) => {
  const out = await knowledgeLibrary.clearKnowledgeLibrary();
  res.status(StatusCodes.OK).json({
    message: "Knowledge library cleared.",
    deleted: out.deleted,
  });
});
