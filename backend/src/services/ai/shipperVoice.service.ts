import { env } from "../../config/env.js";
import { ApiError } from "../../utils/ApiError.js";

function requireOpenAiKey(): string {
  const key = env.OPENAI_API_KEY?.trim();
  if (!key) {
    throw ApiError.badRequest("Voice mode needs OPENAI_API_KEY configured on the backend.");
  }
  return key;
}

function normalizeAudioMeta(mimeType: string, filename?: string): { ext: string; mime: string; filename: string } {
  const raw = (mimeType || "").toLowerCase();
  const name = (filename || "").toLowerCase();
  const ext =
    raw.includes("mp4") || name.endsWith(".mp4") || name.endsWith(".m4a")
      ? "mp4"
      : raw.includes("mpeg") || raw.includes("mp3") || name.endsWith(".mp3")
        ? "mp3"
        : raw.includes("wav") || name.endsWith(".wav")
          ? "wav"
          : raw.includes("ogg") || name.endsWith(".ogg")
            ? "ogg"
            : "webm";
  // OpenAI rejects codec suffixes like "audio/webm;codecs=opus"
  const mime = raw.split(";")[0]?.trim() || `audio/${ext}`;
  return { ext, mime, filename: filename?.trim() || `speech.${ext}` };
}

/** Speech-to-text via OpenAI Whisper (shipper voice advisor). */
export async function transcribeShipperAudio(params: {
  buffer: Buffer;
  mimeType: string;
  filename?: string;
  /** Hint for better recognition on address turns. */
  addressHint?: boolean;
}): Promise<{ text: string }> {
  const apiKey = requireOpenAiKey();
  if (!params.buffer.length) {
    throw ApiError.badRequest("Empty audio upload.");
  }

  const { mime, filename } = normalizeAudioMeta(params.mimeType, params.filename);
  const form = new FormData();
  form.append("model", env.OPENAI_WHISPER_MODEL);
  form.append("language", "en");
  form.append("response_format", "json");
  if (params.addressHint) {
    form.append(
      "prompt",
      "Canadian freight pickup or delivery location. Civic street address or named place such as a shopping centre, mall, or plaza — include city and province Ontario Canada."
    );
  }
  // File (not bare Blob) is what OpenAI's multipart parser expects reliably in Node.
  const file = new File([new Uint8Array(params.buffer)], filename, { type: mime });
  form.append("file", file);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), env.OPENAI_VOICE_TIMEOUT_MS);
  try {
    const resp = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      let detail = errText.slice(0, 220);
      try {
        const parsed = JSON.parse(errText) as { error?: { message?: string } };
        if (parsed.error?.message) detail = parsed.error.message;
      } catch {
        /* keep raw */
      }
      throw ApiError.badRequest(`Speech recognition failed (${resp.status}). ${detail || "Try again."}`);
    }
    const data = (await resp.json()) as { text?: string };
    const text = (data.text ?? "").trim();
    if (!text) {
      throw ApiError.badRequest("I could not hear a clear address or question. Please try speaking again.");
    }
    return { text };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (e instanceof Error && e.name === "AbortError") {
      throw ApiError.badRequest("Speech recognition timed out. Please try a shorter message.");
    }
    const detail = e instanceof Error && e.message ? e.message : "Unknown error";
    throw ApiError.badRequest(`Speech recognition failed. ${detail}`);
  } finally {
    clearTimeout(timer);
  }
}

/** Short spoken clip for TTS — long FAQ answers must not wait on multi-second synthesis. */
function toSpokenClip(text: string, maxChars = 380): string {
  const cleaned = text
    .replace(/\*\*/g, "")
    .replace(/`/g, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/\n+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  if (cleaned.length <= maxChars) return cleaned;
  const sentences = cleaned.match(/[^.!?]+[.!?]+/g);
  if (sentences?.length) {
    let out = "";
    for (const s of sentences) {
      const next = `${out}${s}`;
      if (next.length > maxChars) break;
      out = next;
      if (out.length >= 140) break;
    }
    if (out.trim()) {
      return cleaned.length > out.length
        ? `${out.trim()} I put the full details in the chat.`
        : out.trim();
    }
  }
  return `${cleaned.slice(0, maxChars).replace(/\s+\S*$/, "")}. I put the full details in the chat.`;
}

/** Text-to-speech via OpenAI TTS (shipper voice advisor). */
export async function synthesizeShipperSpeech(text: string): Promise<{
  audio: Buffer;
  contentType: string;
}> {
  const apiKey = requireOpenAiKey();
  const spoken = toSpokenClip(text);
  if (!spoken) {
    throw ApiError.badRequest("Nothing to speak.");
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), env.OPENAI_VOICE_TIMEOUT_MS);
  try {
    const resp = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: env.OPENAI_TTS_MODEL,
        voice: env.OPENAI_TTS_VOICE,
        input: spoken,
        response_format: "mp3",
        speed: 0.96,
      }),
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      let detail = errText.slice(0, 220);
      try {
        const parsed = JSON.parse(errText) as { error?: { message?: string } };
        if (parsed.error?.message) detail = parsed.error.message;
      } catch {
        /* keep raw */
      }
      throw ApiError.badRequest(`Speech playback failed (${resp.status}). ${detail || "Try again."}`);
    }
    const ab = await resp.arrayBuffer();
    return { audio: Buffer.from(ab), contentType: "audio/mpeg" };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (e instanceof Error && e.name === "AbortError") {
      throw ApiError.badRequest("Speech synthesis timed out.");
    }
    const detail = e instanceof Error && e.message ? e.message : "Unknown error";
    throw ApiError.badRequest(`Speech playback failed. ${detail}`);
  } finally {
    clearTimeout(timer);
  }
}
