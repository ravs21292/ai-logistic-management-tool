import { env } from "../../config/env.js";
import { FAQ_DOCS, type FaqAudience, type FaqDoc } from "./faqKnowledgeBase.js";

export type FaqCitation = {
  id: string;
  title: string;
  audience: FaqAudience;
  score: number;
};

export type FaqAnswerResult = {
  answer: string;
  citations: FaqCitation[];
  usedModel: boolean;
};

type EmbeddedDoc = {
  doc: FaqDoc;
  vector: number[] | null;
};

const embeddedDocsCache = new Map<FaqAudience, EmbeddedDoc[]>();
const queryEmbeddingCache = new Map<string, number[]>();
let embeddingsReady = false;
let initPromise: Promise<void> | null = null;
let openAiInFlight = 0;
const openAiQueue: Array<() => void> = [];

function docToEmbeddingInput(doc: FaqDoc): string {
  return `title: ${doc.title}\ntags: ${doc.tags.join(", ")}\ncontent: ${doc.content}`;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

async function runWithOpenAiConcurrency<T>(work: () => Promise<T>): Promise<T> {
  if (openAiInFlight >= env.FAQ_OPENAI_MAX_CONCURRENT) {
    await new Promise<void>((resolve) => {
      openAiQueue.push(resolve);
    });
  }
  openAiInFlight += 1;
  try {
    return await work();
  } finally {
    openAiInFlight = Math.max(0, openAiInFlight - 1);
    const next = openAiQueue.shift();
    if (next) next();
  }
}

async function embedTextOpenAi(text: string): Promise<number[] | null> {
  if (!env.OPENAI_API_KEY) return null;
  return runWithOpenAiConcurrency(async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), env.OPENAI_TIMEOUT_MS);
    try {
      const resp = await fetch("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: env.OPENAI_EMBEDDING_MODEL,
          input: text,
        }),
        signal: ctrl.signal,
      });
      if (!resp.ok) return null;
      const raw = (await resp.json()) as { data?: Array<{ embedding?: number[] }> };
      const embedding = raw.data?.[0]?.embedding;
      return Array.isArray(embedding) && embedding.length > 0 ? embedding : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  });
}

async function ensureDocEmbeddings(): Promise<void> {
  if (embeddingsReady) return;
  if (!initPromise) {
    initPromise = (async () => {
      const docsWithVectors = await Promise.all(
        FAQ_DOCS.map(async (doc) => ({
          doc,
          vector: await embedTextOpenAi(docToEmbeddingInput(doc)),
        }))
      );
      const customerDocs = docsWithVectors.filter((d) => d.doc.audience === "shared" || d.doc.audience === "customer");
      const carrierDocs = docsWithVectors.filter((d) => d.doc.audience === "shared" || d.doc.audience === "carrier");
      embeddedDocsCache.set("customer", customerDocs);
      embeddedDocsCache.set("carrier", carrierDocs);
      embeddedDocsCache.set("shared", docsWithVectors.filter((d) => d.doc.audience === "shared"));
      embeddingsReady = true;
    })().finally(() => {
      initPromise = null;
    });
  }
  await initPromise;
}

async function retrieveTopDocs(question: string, audience: FaqAudience, topK = 3): Promise<FaqCitation[]> {
  await ensureDocEmbeddings();
  const docs = embeddedDocsCache.get(audience) ?? [];
  if (docs.length === 0) return [];

  const cacheKey = `${audience}:${question.trim().toLowerCase()}`;
  let queryVector = queryEmbeddingCache.get(cacheKey) ?? null;
  if (!queryVector) {
    queryVector = await embedTextOpenAi(question);
    if (queryVector) {
      if (queryEmbeddingCache.size > 300) {
        const first = queryEmbeddingCache.keys().next().value;
        if (first) queryEmbeddingCache.delete(first);
      }
      queryEmbeddingCache.set(cacheKey, queryVector);
    }
  }

  if (!queryVector) {
    // Embedding unavailable: deterministic fallback with equal score ordering.
    return docs.slice(0, topK).map(({ doc }, idx) => ({
      id: doc.id,
      title: doc.title,
      audience: doc.audience,
      score: topK - idx,
    }));
  }

  const ranked = docs
    .map(({ doc, vector }) => ({
      doc,
      score: vector ? cosineSimilarity(queryVector, vector) : -1,
    }))
    .filter((r) => r.score > -1)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);

  return ranked.map((r) => ({
    id: r.doc.id,
    title: r.doc.title,
    audience: r.doc.audience,
    score: Number(r.score.toFixed(4)),
  }));
}

function buildExtractiveFallback(citations: FaqCitation[]): string {
  if (citations.length === 0) {
    return (
      "I don’t have guidance for that in the current help content yet. " +
      "If you need this covered, an admin can add it to the knowledge base. " +
      "In the meantime, ask me about quotes, shipments, invoices, or tracking in your account."
    );
  }
  const bulletLines = citations.map((c) => {
    const doc = FAQ_DOCS.find((d) => d.id === c.id);
    return doc ? `- ${doc.title}: ${doc.content}` : null;
  });
  return bulletLines.filter(Boolean).join("\n");
}

async function askOpenAiFaq(
  question: string,
  audience: Exclude<FaqAudience, "shared">,
  citations: FaqCitation[]
): Promise<string | null> {
  if (!env.OPENAI_API_KEY || citations.length === 0) return null;

  const contextDocs = citations
    .map((c) => {
      const doc = FAQ_DOCS.find((d) => d.id === c.id);
      if (!doc) return null;
      return {
        id: doc.id,
        title: doc.title,
        audience: doc.audience,
        content: doc.content,
      };
    })
    .filter(Boolean);

  return runWithOpenAiConcurrency(async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), env.OPENAI_TIMEOUT_MS);
    try {
      const resp = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: env.OPENAI_MODEL,
          temperature: 0.1,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                "You are a logistics FAQ assistant for a freight app. Only answer from provided context docs. If context is insufficient, say you do not know. Keep answer concise and practical.",
            },
            {
              role: "user",
              content: JSON.stringify({
                audience,
                question,
                contextDocs,
                outputSchema: { answer: "string" },
              }),
            },
          ],
        }),
        signal: ctrl.signal,
      });
      if (!resp.ok) return null;
      const raw = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const text = raw.choices?.[0]?.message?.content;
      if (!text) return null;
      const parsed = JSON.parse(text) as { answer?: string };
      return parsed.answer?.trim() ? parsed.answer.trim() : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  });
}

export async function answerFaq(
  question: string,
  audience: Exclude<FaqAudience, "shared">
): Promise<FaqAnswerResult> {
  const citations = await retrieveTopDocs(question, audience, 3);
  const modelAnswer = await askOpenAiFaq(question, audience, citations);
  return {
    answer: modelAnswer ?? buildExtractiveFallback(citations),
    citations,
    usedModel: Boolean(modelAnswer),
  };
}
