import { z } from "zod";

export const faqAskSchema = z.object({
  question: z.string().trim().min(3).max(600),
});
