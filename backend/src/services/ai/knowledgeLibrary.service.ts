import { createHash, randomUUID } from "node:crypto";
import { env } from "../../config/env.js";
import { KnowledgeChunk } from "../../models/KnowledgeChunk.js";
import { UserRole, type UserRoleType } from "../../types/roles.js";
import { ApiError } from "../../utils/ApiError.js";
import { bm25Scores, hybridDenseLexicalScores, minMaxNormalize } from "./bm25.js";

export type KnowledgeAudience = UserRoleType | "shared";
export type DocumentKind = "privacy" | "terms" | "faq";
export type AdvisorAudience = "customer" | "carrier";

export type RetrievedChunk = {
  sourceId: string;
  title: string;
  text: string;
  /** Hybrid rank used to order chunks. */
  score: number;
  /** Absolute vector similarity, before min-max scaling. */
  dense: number;
};

const QUERY_EMBED_CACHE_MAX = 500;
const queryEmbedCache = new Map<string, number[]>();

function hashText(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

function chunkText(input: string, maxChars = 1400, overlapChars = 220): string[] {
  const text = input.replace(/\s+/g, " ").trim();
  if (!text) return [];
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    const end = Math.min(text.length, start + maxChars);
    chunks.push(text.slice(start, end).trim());
    if (end >= text.length) break;
    start = Math.max(start + 1, end - overlapChars);
  }
  return chunks.filter(Boolean);
}

export async function embedText(text: string): Promise<number[] | null> {
  if (!env.OPENAI_API_KEY) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), env.OPENAI_TIMEOUT_MS);
  try {
    const resp = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({ model: env.OPENAI_EMBEDDING_MODEL, input: text }),
      signal: ctrl.signal,
    });
    if (!resp.ok) return null;
    const raw = (await resp.json()) as { data?: Array<{ embedding?: number[] }> };
    const vec = raw.data?.[0]?.embedding;
    return Array.isArray(vec) && vec.length > 0 ? vec : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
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

export function defaultDocumentSourceKey(kind: DocumentKind, audience: KnowledgeAudience): string {
  return `doc:${kind}:${audience}`;
}

/**
 * Store or replace a document. Chunks whose text is unchanged keep their embedding.
 * Changed text gets a new embedding. Chunks no longer in the document are deleted when replaceExisting is true.
 */
export async function ingestKnowledgeText(input: {
  title: string;
  text: string;
  sourceType: "pdf" | "manual";
  sourceKey: string;
  audience: KnowledgeAudience;
  documentKind: DocumentKind;
  replaceExisting?: boolean;
}): Promise<{ inserted: number; reused: number; removed: number }> {
  if (!env.OPENAI_API_KEY) {
    throw ApiError.serviceUnavailable("OPENAI_API_KEY is missing. Embeddings cannot be generated.");
  }
  const chunks = chunkText(input.text, 1400, 220);
  if (chunks.length === 0) throw ApiError.badRequest("No extractable text found for ingestion.");

  const existing = await KnowledgeChunk.find({ sourceKey: input.sourceKey })
    .select("_id chunkHash")
    .lean()
    .exec();
  const existingByHash = new Map(existing.map((row) => [row.chunkHash, row]));
  const keepHashes = new Set<string>();
  let inserted = 0;
  let reused = 0;
  let failed = 0;

  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    const chunkHash = hashText(chunk);
    keepHashes.add(chunkHash);
    const title = chunks.length === 1 ? input.title : `${input.title} (part ${i + 1})`;
    const existingRow = existingByHash.get(chunkHash);
    if (existingRow) {
      reused += 1;
      await KnowledgeChunk.updateOne(
        { _id: existingRow._id },
        {
          $set: {
            sourceType: input.sourceType,
            documentKind: input.documentKind,
            audience: input.audience,
            title,
            text: chunk,
            chunkIndex: i + 1,
            chunkTotal: chunks.length,
            embeddingModel: env.OPENAI_EMBEDDING_MODEL,
          },
        }
      ).exec();
      continue;
    }

    const embedding = await embedText(`${title}\n${chunk}`);
    if (!embedding) {
      failed += 1;
      continue;
    }
    await KnowledgeChunk.create({
      sourceKey: input.sourceKey,
      sourceId: `${input.sourceKey}:chunk:${i + 1}:h:${chunkHash.slice(0, 12)}`,
      sourceType: input.sourceType,
      documentKind: input.documentKind,
      audience: input.audience,
      title,
      text: chunk,
      chunkHash,
      chunkIndex: i + 1,
      chunkTotal: chunks.length,
      embedding,
      embeddingModel: env.OPENAI_EMBEDDING_MODEL,
      version: 1,
    });
    inserted += 1;
  }

  if (inserted === 0 && reused === 0) {
    throw ApiError.serviceUnavailable(
      `Embedding generation failed for all ${failed} chunk(s). Check the OpenAI key and model.`
    );
  }

  let removed = 0;
  if (input.replaceExisting !== false) {
    const rm = await KnowledgeChunk.deleteMany({
      sourceKey: input.sourceKey,
      chunkHash: { $nin: Array.from(keepHashes) },
    }).exec();
    removed = rm.deletedCount ?? 0;
  }
  return { inserted, reused, removed };
}

export async function upsertFaqEntry(input: {
  sourceKey?: string;
  question: string;
  answer: string;
  audience: KnowledgeAudience;
}): Promise<{ sourceKey: string; inserted: number; reused: number; removed: number }> {
  const question = input.question.trim();
  const answer = input.answer.trim();
  if (question.length < 3) throw ApiError.badRequest("FAQ question is too short.");
  if (answer.length < 1) throw ApiError.badRequest("FAQ answer is required.");
  const sourceKey = input.sourceKey?.trim() || `faq:${randomUUID()}`;
  const out = await ingestKnowledgeText({
    title: question,
    text: `Question: ${question}\nAnswer: ${answer}`,
    sourceType: "manual",
    sourceKey,
    audience: input.audience,
    documentKind: "faq",
    replaceExisting: true,
  });
  return { sourceKey, ...out };
}

export async function listKnowledgeSources(page: number, limit: number) {
  const skip = (page - 1) * limit;
  const groupedRows = await KnowledgeChunk.aggregate<{
    sourceKey: string;
    sourceType: string;
    documentKind: string | null;
    audience: string;
    chunks: number;
    title: string;
    updatedAt: Date;
  }>([
    {
      $group: {
        _id: "$sourceKey",
        sourceType: { $first: "$sourceType" },
        documentKind: { $first: "$documentKind" },
        audience: { $first: "$audience" },
        chunks: { $sum: 1 },
        title: { $first: "$title" },
        updatedAt: { $max: "$updatedAt" },
      },
    },
    { $sort: { updatedAt: -1 } },
  ]).exec();
  const total = groupedRows.length;
  const items = groupedRows.slice(skip, skip + limit).map((row) => ({
    sourceKey: row.sourceKey,
    sourceType: row.sourceType,
    documentKind: row.documentKind ?? null,
    audience: row.audience,
    chunks: row.chunks,
    title: row.title,
    updatedAt: row.updatedAt.toISOString(),
  }));
  return { items, page, limit, total, totalPages: Math.ceil(total / limit) || 1 };
}

export async function deleteKnowledgeSource(sourceKey: string): Promise<{ deleted: number }> {
  const key = sourceKey.trim();
  if (!key) throw ApiError.badRequest("sourceKey is required.");
  const out = await KnowledgeChunk.deleteMany({ sourceKey: key }).exec();
  return { deleted: out.deletedCount ?? 0 };
}

export async function clearKnowledgeLibrary(): Promise<{ deleted: number }> {
  const out = await KnowledgeChunk.deleteMany({}).exec();
  return { deleted: out.deletedCount ?? 0 };
}

function audienceFilter(audience: AdvisorAudience): Array<KnowledgeAudience> {
  return ["shared", audience === "customer" ? UserRole.CUSTOMER : UserRole.CARRIER];
}

export async function retrieveChunks(question: string, audience: AdvisorAudience, topK = 4): Promise<RetrievedChunk[]> {
  const cacheKey = `${audience}:${question.trim().toLowerCase()}`;
  const cached = queryEmbedCache.get(cacheKey);
  const queryEmbedding = cached ?? (await embedText(question));
  if (!cached && queryEmbedding) {
    queryEmbedCache.set(cacheKey, queryEmbedding);
    if (queryEmbedCache.size > QUERY_EMBED_CACHE_MAX) {
      const first = queryEmbedCache.keys().next().value;
      if (first) queryEmbedCache.delete(first);
    }
  }
  const bm25Opts = { k1: env.BM25_K1, b: env.BM25_B };
  const allowed = audienceFilter(audience);

  if (!queryEmbedding) {
    const rows = await KnowledgeChunk.find({ audience: { $in: allowed } })
      .sort({ updatedAt: -1 })
      .limit(env.BM25_FALLBACK_DOC_LIMIT)
      .lean()
      .exec();
    if (rows.length === 0) return [];
    const docTexts = rows.map((row) => `${row.title}\n${row.text}`);
    const norm = minMaxNormalize(bm25Scores(question, docTexts, bm25Opts));
    return rows
      .map((row, i) => ({
        sourceId: row.sourceId,
        title: row.title,
        text: row.text,
        score: norm[i] ?? 0,
        dense: norm[i] ?? 0,
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }

  try {
    const rows = await KnowledgeChunk.aggregate<{ sourceId: string; title: string; text: string; score: number }>([
      {
        $vectorSearch: {
          index: "knowledge_embedding_index",
          path: "embedding",
          queryVector: queryEmbedding,
          numCandidates: 60,
          limit: Math.max(topK * 3, 10),
          filter: { audience: { $in: allowed } },
        },
      },
      { $project: { sourceId: 1, title: 1, text: 1, score: { $meta: "vectorSearchScore" } } },
    ]).exec();
    if (rows.length > 0) {
      const docTexts = rows.map((row) => `${row.title}\n${row.text}`);
      const hybrid = hybridDenseLexicalScores(
        rows.map((row) => row.score),
        bm25Scores(question, docTexts, bm25Opts),
        env.HYBRID_VECTOR_WEIGHT,
        env.HYBRID_BM25_WEIGHT
      );
      return rows
        .map((row, i) => ({
          sourceId: row.sourceId,
          title: row.title,
          text: row.text,
          score: hybrid[i] ?? 0,
          dense: row.score,
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, topK);
    }
  } catch {
    // Local MongoDB has no Atlas vector index. Rank in process below.
  }

  const rows = await KnowledgeChunk.find({ audience: { $in: allowed } })
    .select("sourceId title text embedding")
    .limit(500)
    .lean()
    .exec();
  const scored = rows
    .map((row) => ({
      sourceId: row.sourceId,
      title: row.title,
      text: row.text,
      dense: Array.isArray(row.embedding) ? cosineSimilarity(queryEmbedding, row.embedding as number[]) : -1,
    }))
    .filter((row) => row.dense > -1)
    .sort((a, b) => b.dense - a.dense)
    .slice(0, Math.min(env.HYBRID_RERANK_POOL_MAX, rows.length));
  if (scored.length === 0) return [];
  const docTexts = scored.map((row) => `${row.title}\n${row.text}`);
  const hybrid = hybridDenseLexicalScores(
    scored.map((row) => row.dense),
    bm25Scores(question, docTexts, bm25Opts),
    env.HYBRID_VECTOR_WEIGHT,
    env.HYBRID_BM25_WEIGHT
  );
  return scored
    .map((row, i) => ({
      sourceId: row.sourceId,
      title: row.title,
      text: row.text,
      score: hybrid[i] ?? 0,
      dense: row.dense,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}
