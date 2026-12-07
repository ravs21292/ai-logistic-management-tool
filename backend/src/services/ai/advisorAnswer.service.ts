import { Types } from "mongoose";
import { env } from "../../config/env.js";
import { CarrierProfile } from "../../models/CarrierProfile.js";
import { CustomerProfile } from "../../models/CustomerProfile.js";
import { Quote } from "../../models/Quote.js";
import { retrieveChunks, type AdvisorAudience, type RetrievedChunk } from "./knowledgeLibrary.service.js";

type CollectionName = "quotes" | "shipments" | "invoices";
type QueryOperation = "find" | "count" | "sum";

type QueryPlan = {
  collection: CollectionName;
  operation: QueryOperation;
  filter: Record<string, unknown>;
  fields: string[];
  sort: Record<string, 1 | -1>;
  limit: number;
  sumField?: string;
};

export type AdvisorTurn = {
  answer: string;
  citations: Array<{ sourceId: string; title: string; score: number }>;
  suggestions: string[];
};

export function suggestionTags(audience: AdvisorAudience): string[] {
  const shared = [
    "How many shipments do I have?",
    "What is my total revenue?",
    "Show my last 5 shipments",
    "What does the privacy policy say?",
    "What do the terms and conditions say?",
  ];
  if (audience === "carrier") return shared;
  return [
    ...shared.slice(0, 3),
    "How many quotes have I created?",
    "Show my last 5 quotes",
    "I want to create a quote",
    ...shared.slice(3),
  ];
}

const QUERY_FIELDS: Record<CollectionName, string[]> = {
  quotes: [
    "status",
    "pickupArea",
    "deliveryArea",
    "pickupGeo",
    "deliveryGeo",
    "originSummary",
    "destinationSummary",
    "cargoDescription",
    "weightKg",
    "shipmentType",
    "vehicleType",
    "urgencyLevel",
    "amount",
    "currency",
    "pickupAt",
    "deliveryAt",
    "receivedAt",
    "createdAt",
  ],
  shipments: [
    "referenceCode",
    "status",
    "revenue",
    "currency",
    "startedAt",
    "deliveredAt",
    "completedAt",
    "lastKnownLocation",
    "createdAt",
  ],
  invoices: ["invoiceNumber", "paymentStatus", "issuedForEvent", "amount", "currency", "issuedAt", "paidAt", "createdAt"],
};

const SUM_FIELDS = new Set(["amount", "revenue"]);
const FILTER_OPERATORS = new Set(["$in", "$nin", "$eq", "$ne", "$gt", "$gte", "$lt", "$lte"]);
const planCache = new Map<string, QueryPlan | null>();

const QUERY_SCHEMA = `Collections and fields. Quote and shipment are the same loads for a shipper; use quotes for a shipper unless they ask about invoices or a trip that is already moving.
quotes.status: draft, submitted, quoted, accepted, completed, rejected, expired, cancelled. There is no status named failed.
quotes fields: status, pickupArea, deliveryArea, pickupGeo, deliveryGeo, originSummary, destinationSummary, cargoDescription, weightKg, shipmentType, vehicleType, urgencyLevel, amount, currency, pickupAt, deliveryAt, receivedAt, createdAt.
shipments.status: pending, in_progress, delivered, completed, cancelled.
shipments fields: referenceCode, status, revenue, currency, startedAt, deliveredAt, completedAt, lastKnownLocation, createdAt.
invoices.paymentStatus: pending, paid. invoices.issuedForEvent: deal_approved, shipment_completed.
invoices fields: invoiceNumber, paymentStatus, issuedForEvent, amount, currency, issuedAt, paidAt, createdAt.
pickupGeo and deliveryGeo are {lat, lng}. lastKnownLocation is {lat, lng, recordedAt}.`;

async function chatJson(system: string, user: string): Promise<string | null> {
  if (!env.OPENAI_API_KEY) return null;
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
        temperature: 0,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: ctrl.signal,
    });
    if (!resp.ok) return null;
    const raw = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return raw.choices?.[0]?.message?.content?.trim() ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function parseModelJson(text: string): unknown {
  const json = text.replace(/^```json\s*|```$/g, "").trim();
  return JSON.parse(json);
}

function coerceFilterValue(value: unknown): unknown {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date;
  }
  return value;
}

function sanitizeFilter(input: unknown, fields: Set<string>, depth = 0): Record<string, unknown> {
  if (depth > 3 || input == null || typeof input !== "object" || Array.isArray(input)) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (key.startsWith("$")) continue;
    if (!fields.has(key) || value == null) continue;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      out[key] = coerceFilterValue(value);
      continue;
    }
    if (typeof value !== "object" || Array.isArray(value)) continue;
    const ops: Record<string, unknown> = {};
    for (const [op, operand] of Object.entries(value as Record<string, unknown>)) {
      if (!FILTER_OPERATORS.has(op)) continue;
      if (op === "$in" || op === "$nin") {
        if (!Array.isArray(operand)) continue;
        const items = operand
          .filter((item) => typeof item === "string" || typeof item === "number")
          .slice(0, 12)
          .map(coerceFilterValue);
        if (items.length > 0) ops[op] = items;
        continue;
      }
      if (typeof operand === "string" || typeof operand === "number") ops[op] = coerceFilterValue(operand);
    }
    if (Object.keys(ops).length > 0) out[key] = ops;
  }
  return out;
}

function sanitizePlan(raw: unknown): QueryPlan | null {
  if (raw == null || typeof raw !== "object") return null;
  const body = raw as Record<string, unknown>;
  if (body.business === false) return null;
  const collection = body.collection;
  if (collection !== "quotes" && collection !== "shipments" && collection !== "invoices") return null;
  const operation = body.operation === "count" || body.operation === "sum" ? body.operation : "find";
  const fields = QUERY_FIELDS[collection];
  const fieldSet = new Set(fields);
  const requested = Array.isArray(body.fields) ? body.fields.filter((field): field is string => fieldSet.has(field)) : [];
  const sort: Record<string, 1 | -1> = {};
  if (body.sort != null && typeof body.sort === "object" && !Array.isArray(body.sort)) {
    for (const [field, direction] of Object.entries(body.sort as Record<string, unknown>)) {
      if (!fieldSet.has(field)) continue;
      if (direction === 1 || direction === -1) sort[field] = direction;
    }
  }
  if (Object.keys(sort).length === 0) sort.createdAt = -1;
  const limit = Math.min(20, Math.max(1, Number(body.limit) || 5));
  const sumField = typeof body.sumField === "string" && SUM_FIELDS.has(body.sumField) && fieldSet.has(body.sumField) ? body.sumField : undefined;
  if (operation === "sum" && !sumField) return null;
  return {
    collection,
    operation,
    filter: sanitizeFilter(body.filter, fieldSet),
    fields: requested.length > 0 ? requested.slice(0, 12) : fields.slice(0, 8),
    sort,
    limit,
    sumField,
  };
}

/** The model writes a read query for this user's own rows. Non-business questions return null. */
async function planBusinessQuery(question: string, audience: AdvisorAudience): Promise<QueryPlan | null> {
  const key = `${audience}:${question.trim().toLowerCase()}`;
  if (planCache.has(key)) return planCache.get(key) ?? null;
  const text = await chatJson(
    `You write one MongoDB read for a freight user's own account. Reply with JSON only.
Reply {"business":true,...} for their own loads: counts, lists, status, pickup or delivery location, amounts, dates, or invoices. If they mention pickup area, pickup location, delivery area, or delivery location, that is their own quote data, even if they do not say "my". Reply business true and read pickupArea and pickupGeo, or deliveryArea and deliveryGeo.
There is no status named failed. Filter failed quotes with status $in rejected, cancelled, expired. Do not return other statuses.
Reply {"business":false} only for policies, general knowledge, or creating a new load.
Shape: {"business":true,"collection":"quotes|shipments|invoices","operation":"find|count|sum","filter":{},"fields":[],"sort":{"createdAt":-1},"limit":5,"sumField":"amount"}.
Do not invent field names. filter may use $in, $gte, $lte, $gt, $lt, $ne. sum only for amount or revenue.
For a shipper, quote and shipment questions use collection quotes. Use shipments only when they ask about a trip that is already moving, and invoices for money.
For a carrier, quotes means quotes awarded to them or sent to them. Use shipments for their trips and invoices for money.
${QUERY_SCHEMA}`,
    `Role: ${audience}\nQuestion: ${question}`
  );
  let plan: QueryPlan | null = null;
  if (text) {
    try {
      plan = sanitizePlan(parseModelJson(text));
    } catch {
      plan = null;
    }
  }
  if (planCache.size > 200) planCache.clear();
  planCache.set(key, plan);
  return plan;
}

/** Account questions and policy questions must not be captured by the shipper quote wizard. */
export async function shouldBypassQuoteWizard(text: string): Promise<boolean> {
  if (/\b(privacy|terms and conditions|terms & conditions|\bterms\b|faq)\b/i.test(text)) return true;
  const plan = await planBusinessQuery(text, "customer");
  return plan != null;
}

function outOfScopeAnswer(audience: AdvisorAudience): AdvisorTurn {
  return {
    answer: "I don't have information on that. Choose one of the questions below.",
    citations: [],
    suggestions: suggestionTags(audience),
  };
}

async function phraseFacts(question: string, facts: string): Promise<string> {
  if (!env.OPENAI_API_KEY) return facts;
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
        temperature: 0,
        messages: [
          {
            role: "system",
            content:
              "Answer only from the records. Use the user's words. Do not add numbers or places that are not in the records. If they asked for a status and the records have a different status, say none match and name the statuses that are present. Do not relabel a record.",
          },
          { role: "user", content: `Question: ${question}\n\nFACTS:\n${facts}` },
        ],
      }),
      signal: ctrl.signal,
    });
    if (!resp.ok) return facts;
    const raw = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const text = raw.choices?.[0]?.message?.content?.trim();
    return text || facts;
  } catch {
    return facts;
  } finally {
    clearTimeout(timer);
  }
}

async function profileId(userId: string, audience: AdvisorAudience): Promise<Types.ObjectId | null> {
  const uid = new Types.ObjectId(userId);
  if (audience === "customer") {
    const row = await CustomerProfile.findOne({ userId: uid }).select("_id").lean().exec();
    return row?._id ?? null;
  }
  const row = await CarrierProfile.findOne({ userId: uid }).select("_id").lean().exec();
  return row?._id ?? null;
}

function ownerScope(collection: CollectionName, audience: AdvisorAudience, id: Types.ObjectId): Record<string, unknown> {
  if (audience === "customer") return { customerProfileId: id };
  if (collection === "quotes") {
    return { $or: [{ carrierProfileId: id }, { notifiedCarrierProfileIds: id }] };
  }
  return { carrierProfileId: id };
}

function presentValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(presentValue);
  if (value != null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (key === "_id" || key.endsWith("Id")) continue;
      out[key] = presentValue(item);
    }
    return out;
  }
  return value;
}

async function runBusinessQuery(userId: string, audience: AdvisorAudience, plan: QueryPlan): Promise<string> {
  const id = await profileId(userId, audience);
  if (!id) return "No portal profile is linked to this account.";
  const rows = Quote.db.collection(plan.collection);
  const filter = { $and: [ownerScope(plan.collection, audience, id), plan.filter] };
  if (plan.operation === "count") {
    const n = await rows.countDocuments(filter);
    return `Count: ${n}.`;
  }
  if (plan.operation === "sum" && plan.sumField) {
    const summed = await rows
      .aggregate<{ _id: string; total: number }>([
        { $match: filter },
        { $group: { _id: "$currency", total: { $sum: `$${plan.sumField}` } } },
      ])
      .toArray();
    if (summed.length === 0) return "Total: 0.";
    return `Total: ${summed.map((row) => `${row.total} ${row._id ?? ""}`.trim()).join(", ")}.`;
  }
  const projection = Object.fromEntries(plan.fields.map((field) => [field, 1]));
  const found = await rows.find(filter).sort(plan.sort).limit(plan.limit).project({ ...projection, _id: 0 }).toArray();
  if (found.length === 0) return "No matching records.";
  return JSON.stringify(found.map((row) => presentValue(row)));
}

function documentsDoNotAnswer(text: string): boolean {
  const t = text.toLowerCase();
  return (
    t.includes("do not have that information") ||
    t.includes("don't have that information") ||
    t.includes("not have that information") ||
    t.includes("uploaded documents") ||
    t.includes("do not contain") ||
    t.includes("does not contain")
  );
}

async function answerFromLibrary(
  question: string,
  audience: AdvisorAudience,
  history: Array<{ role: string; body: string }>
): Promise<AdvisorTurn | null> {
  const retrieved = await retrieveChunks(question, audience, 4);
  const chunks = retrieved.filter((chunk) => chunk.dense >= env.ASSISTANT_MIN_GROUNDED_SCORE);
  if (chunks.length === 0) return null;

  const citations = chunks.map((chunk) => ({
    sourceId: chunk.sourceId,
    title: chunk.title,
    score: Number(chunk.score.toFixed(4)),
  }));
  const facts = chunks.map((chunk) => `${chunk.title}\n${chunk.text}`).join("\n\n");
  if (!env.OPENAI_API_KEY) {
    return { answer: facts, citations, suggestions: [] };
  }

  const recent = history.slice(-8).map((row) => ({ role: row.role, body: row.body }));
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
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content:
              "You are a freight logistics advisor. Answer only from the provided document excerpts. If they do not contain the answer, say you do not have that information in the uploaded documents. Do not invent policy.",
          },
          {
            role: "user",
            content: JSON.stringify({ audience, question, recentChat: recent, documents: facts }),
          },
        ],
      }),
      signal: ctrl.signal,
    });
    if (!resp.ok) return { answer: facts, citations, suggestions: [] };
    const raw = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const text = raw.choices?.[0]?.message?.content?.trim();
    if (!text || documentsDoNotAnswer(text)) return null;
    return { answer: text, citations, suggestions: [] };
  } catch {
    return { answer: facts, citations, suggestions: [] };
  } finally {
    clearTimeout(timer);
  }
}

export async function answerAdvisorQuestion(input: {
  userId: string;
  audience: AdvisorAudience;
  question: string;
  history: Array<{ role: string; body: string }>;
}): Promise<AdvisorTurn> {
  const plan = await planBusinessQuery(input.question, input.audience);
  if (plan) {
    const facts = await runBusinessQuery(input.userId, input.audience, plan);
    const answer = await phraseFacts(input.question, facts);
    return { answer, citations: [], suggestions: [] };
  }
  const fromLibrary = await answerFromLibrary(input.question, input.audience, input.history);
  if (fromLibrary) return fromLibrary;
  return outOfScopeAnswer(input.audience);
}

export type { RetrievedChunk };
