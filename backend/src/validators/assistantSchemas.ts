import { z } from "zod";

export const assistantCreateThreadSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
});

export const assistantThreadParamsSchema = z.object({
  threadId: z.string().trim().min(1),
});

export const assistantSendMessageSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  /** Shipper voice mode: advisor drives quote creation fully hands-free (no UI buttons/screens). */
  voiceMode: z.boolean().optional(),
});

/** Shipper-only: append a deterministic assistant line (e.g. quote created) without running the model. */
export const assistantAppendNoteSchema = z.object({
  message: z.string().trim().min(1).max(2000),
});

export const assistantUpdateThreadSchema = z.object({
  title: z.string().trim().min(1).max(200),
});
