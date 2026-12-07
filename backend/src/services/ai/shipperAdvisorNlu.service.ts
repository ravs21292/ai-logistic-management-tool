import { env } from "../../config/env.js";

/**
 * Small LLM helpers so the shipper advisor understands natural speech and replies like a
 * real logistics coordinator. Every function degrades to a deterministic fallback when
 * OPENAI_API_KEY is missing or the call fails, so the wizard never breaks.
 */

export type ConfirmationDecision = "yes" | "no" | "unclear";

const FALLBACK_YES = /^(yes|y|yeah|yep|yup|ya|sure|ok|okay|correct|confirm|right|please|go ahead|absolutely|of course|sounds good|let'?s do it)\b/i;
const FALLBACK_NO = /^(no|n|nope|nah|wrong|incorrect|not correct|change|edit|cancel|stop)\b/i;

async function callOpenAi(
  body: Record<string, unknown>,
  timeoutMs = Math.min(env.OPENAI_TIMEOUT_MS, 9_000)
): Promise<string | null> {
  const key = env.OPENAI_API_KEY?.trim();
  if (!key) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({ model: env.OPENAI_MODEL, ...body }),
      signal: ctrl.signal,
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return data.choices?.[0]?.message?.content?.trim() ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** True when the shipper is asking to start a new quote/shipment, phrased any natural way. */
export async function detectCreateQuoteIntent(userText: string): Promise<boolean | null> {
  const text = userText.trim();
  if (!text || text.length > 400) return null;
  const content = await callOpenAi({
    temperature: 0,
    max_tokens: 6,
    messages: [
      {
        role: "system",
        content: `You classify one shipper message in a freight app. Answer with exactly one word: YES or NO.
YES only when the person clearly wants to create/start a NEW shipment quote now — e.g. "I want to create a quote", "create a new quote", "help me start a quote", "I need to ship freight from A to B".
NO for greetings (hi/hello), thanks, cancel, questions about quotes or shipments they already have (counts, lists, status), general questions about how quotes work, tracking, invoices, portal help, policies, or anything that is not an explicit request to begin creating a quote.`,
      },
      { role: "user", content: text },
    ],
  });
  if (!content) return null;
  const upper = content.toUpperCase();
  if (upper.startsWith("YES")) return true;
  if (upper.startsWith("NO")) return false;
  return null;
}

/** Interpret a spoken/typed reply to a yes-or-no question. */
export async function interpretConfirmation(
  userText: string,
  question: string
): Promise<ConfirmationDecision> {
  const text = userText.trim();
  if (!text) return "unclear";

  const content = await callOpenAi({
    temperature: 0,
    max_tokens: 6,
    messages: [
      {
        role: "system",
        content: `A freight advisor asked the user a yes-or-no question. Decide the user's answer.
Reply with exactly one word: YES, NO, or UNCLEAR.
Treat natural agreement ("yeah sure", "that's right", "go ahead", "correct", "yes please do it") as YES.
Treat disagreement or correction requests ("no that's wrong", "change it", "not that one") as NO.
Use UNCLEAR only when the reply answers something else entirely or gives new information instead of agreeing/disagreeing.`,
      },
      { role: "user", content: `Question: ${question}\nUser reply: ${text}` },
    ],
  });
  if (content) {
    const upper = content.toUpperCase();
    if (upper.startsWith("YES")) return "yes";
    if (upper.startsWith("NO")) return "no";
    if (upper.startsWith("UNCLEAR")) return "unclear";
  }

  if (FALLBACK_YES.test(text)) return "yes";
  if (FALLBACK_NO.test(text)) return "no";
  return "unclear";
}

/** Interpret a spoken/typed Canadian/US address from noisy speech-to-text into a clean geocode query. */
export async function normalizeSpokenAddress(userText: string): Promise<string | null> {
  const text = userText.trim();
  if (!text || text.length > 300) return null;
  const content = await callOpenAi({
    temperature: 0,
    max_tokens: 80,
    messages: [
      {
        role: "system",
        content: `You clean a spoken address from speech-to-text for geocoding.
Return ONLY one cleaned address line, no quotes, no explanation.
Rules:
- Keep street number, street name, unit/suite if present, city, province/state, postal if present exactly as the speaker intended — do not invent or substitute different street names or cities.
- NEVER replace or "correct" the street name or place/landmark name to a different name (keep the exact tokens from speech-to-text even if they look unusual).
- Named places (shopping centres, malls, plazas) keep the spoken place name — do not drop it or replace with a generic street.
- Fix only mechanical STT artifacts: time-like house numbers ("2:27" / "2.27" → "227"); "code" is not part of an address; letter cues ("A for apple", "letter A") belong on the house number (295A).
- Expand or keep abbreviations naturally (St, E, ON).
- Format as: "{number} {street}, {city}, {province}, Canada" when city and province are present.
- If the text is not an address, return the original text unchanged.
- Prefer Canadian-style formatting when Ontario/ON/Canada cues are present.`,
      },
      { role: "user", content: text },
    ],
  });
  const out = content?.replace(/^["']|["']$/g, "").trim();
  return out && out.length > 0 ? out.slice(0, 240) : null;
}

/**
 * LLM-generated geocode search strings for misheard mall/landmark names.
 * Used only when deterministic geocoding fails — not hardcoded street swaps.
 */
export async function landmarkGeocodeSearchQueries(userText: string): Promise<string[]> {
  const text = userText.trim();
  if (!text || text.length > 320) return [];
  const content = await callOpenAi({
    temperature: 0,
    max_tokens: 160,
    messages: [
      {
        role: "system",
        content: `You help geocode a spoken Canadian pickup/delivery landmark for a freight app.
Return ONLY a JSON array of 1-3 geocode search strings to try, most likely first. No markdown, no explanation.
Rules:
- Keep the same city and province/state the speaker said — never substitute a different city.
- Fix obvious speech-to-text errors on well-known place names using general geographic knowledge.
- When you know a precise civic address for a major mall/centre/airport, include street number + street name + city + province + Canada.
- Always include one query that preserves the speaker's place name tokens verbatim (cleaned formatting only).
Example output: ["25 Peel Centre Drive, Brampton, Ontario, Canada","Bramalea City Centre, Brampton, Ontario, Canada"]`,
      },
      { role: "user", content: text },
    ],
  });
  if (!content) return [];
  try {
    const parsed = JSON.parse(content.replace(/^```json?\s*|\s*```$/gi, "").trim()) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((q): q is string => typeof q === "string" && q.trim().length >= 8)
      .map((q) => q.trim().slice(0, 240))
      .slice(0, 3);
  } catch {
    return [];
  }
}

/**
 * Rewrites a deterministic wizard line into a warm, professional, spoken-friendly reply.
 * Facts (addresses, numbers, dates) must survive untouched.
 */
export async function speakLikeAdvisor(params: {
  userText: string;
  draftAnswer: string;
  isFirstQuoteTurn?: boolean;
}): Promise<string> {
  const draft = params.draftAnswer.trim();
  if (!draft || draft.length > 1200) return draft;

  const content = await callOpenAi(
    {
      temperature: 0.5,
      max_tokens: 160,
      messages: [
        {
          role: "system",
          content: `You are a professional freight logistics advisor speaking with a shipper. Rewrite the draft reply so it sounds like a helpful human coordinator on a call.

Rules:
- Keep it short: 1–3 sentences, plain spoken English, no bullet points, no markdown, no emojis.
- Keep the SAME meaning and keep any question that the draft asks — ask only that one question.
- Preserve every address, city, number, weight, date, time and currency exactly as written in the draft. Never invent or change details.
- Warm and competent tone. Vary your wording naturally; do not sound scripted.
- ${params.isFirstQuoteTurn ? "This is the start of a new shipment quote: briefly acknowledge, say you'll ask a few quick questions, then ask the draft's question." : "Continue the conversation naturally, acknowledging what the user just said when it helps."}
- Never mention that you are an AI, a wizard, a form, or internal stages.`,
        },
        {
          role: "user",
          content: `User just said: ${params.userText.trim().slice(0, 400)}\n\nDraft reply to rewrite:\n${draft}`,
        },
      ],
    },
    Math.min(env.OPENAI_TIMEOUT_MS, 12_000)
  );

  const out = content?.replace(/\*\*/g, "").trim();
  return out && out.length > 0 ? out : draft;
}
