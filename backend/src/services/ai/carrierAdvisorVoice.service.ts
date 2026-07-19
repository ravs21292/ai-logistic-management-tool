import { env } from "../../config/env.js";

/**
 * Turns factual account strings into short, human-sounding replies while preserving numbers/refs exactly.
 */
export async function humanizeCarrierAccountReply(userMessage: string, dryAnswer: string): Promise<string> {
  if (!env.OPENAI_API_KEY?.trim()) return dryAnswer.trim();
  const trimmed = dryAnswer.trim();
  if (!trimmed || trimmed.length > 1200) return trimmed;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.min(env.OPENAI_TIMEOUT_MS, 12_000));
  try {
    const resp = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: env.OPENAI_MODEL,
        temperature: 0.35,
        max_tokens: 220,
        messages: [
          {
            role: "system",
            content: `You answer for a carrier in a freight logistics app. Sound like a normal colleague: warm, short, 1–2 sentences.

Rules:
- Keep every number, amount, currency code (USD, EUR, …), and shipment ref (SH-…) exactly as provided. Never round or recompute.
- If the facts say whether money is paid, not paid yet, or not applicable (cancelled), keep that meaning—do not contradict it.
- Do not talk about databases, timestamps, updatedAt, paidAt, or how the system works internally.
- If the facts say zero, say so simply—no lectures.
- No bullet points. Plain sentences only.`,
          },
          {
            role: "user",
            content: `Their question:\n${userMessage.trim().slice(0, 600)}\n\nFacts (use exactly):\n${trimmed}`,
          },
        ],
      }),
      signal: ctrl.signal,
    });
    if (!resp.ok) return trimmed;
    const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const out = data.choices?.[0]?.message?.content?.trim();
    return out && out.length > 0 ? out : trimmed;
  } catch {
    return trimmed;
  } finally {
    clearTimeout(timer);
  }
}
