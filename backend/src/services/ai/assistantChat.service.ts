import mongoose, { Types } from "mongoose";
import { createHash } from "node:crypto";
import { parseDate } from "chrono-node";
import { env } from "../../config/env.js";
import { ApiError } from "../../utils/ApiError.js";
import { UserRole, type UserRoleType } from "../../types/roles.js";
import { AssistantThread } from "../../models/AssistantThread.js";
import { AssistantMessage } from "../../models/AssistantMessage.js";
import { KnowledgeChunk } from "../../models/KnowledgeChunk.js";
import { FAQ_DOCS } from "./faqKnowledgeBase.js";
import { bm25Scores, hybridDenseLexicalScores, minMaxNormalize } from "./bm25.js";
import { tryAnswerCarrierBusinessDataQuery } from "./carrierAdvisorData.service.js";

type Audience = "customer" | "carrier";

type QuoteAdvisorStage =
  | "confirm_start"
  | "collect_route_map"
  | "collect_pickup_at"
  | "confirm_pickup_at"
  | "collect_cargo_description"
  | "collect_weight_kg"
  | "collect_urgency_level"
  | "collect_shipment_type"
  | "collect_vehicle_type"
  | "ready_to_open_quote";

type AssistantAction = {
  type: "open_route_picker" | "open_quote_form" | "open_quote_orchestration";
  label: string;
  payload?: {
    source: "advisor";
    threadId: string;
    rawMessage?: string;
    /** When true, shipper UI may auto-continue to quote form and run the full automated submit flow. */
    advisorFullAutomate?: boolean;
    autoRunAiAgent?: boolean;
    prefill?: {
      pickup: { lat: number; lng: number };
      delivery: { lat: number; lng: number };
      pickupArea: string;
      deliveryArea: string;
      pickupAt: string;
      cargoDescription: string;
      weightKg: number;
      urgencyLevel: "low" | "normal" | "high" | "critical";
      shipmentType: string;
      vehicleType: string;
    };
  };
};

type RetrievedChunk = {
  sourceId: string;
  title: string;
  text: string;
  score: number;
};

const QUERY_EMBED_CACHE_MAX = 500;
const queryEmbedCache = new Map<string, number[]>();
let seedInProgress: Promise<void> | null = null;

function threadTitleFromFirstQuery(query: string): string {
  return query.trim().slice(0, 50);
}

function outOfScopeReply(audience: Audience): string {
  const roleLabel = audience === "carrier" ? "carrier operations" : "shipper operations";
  return `Sorry, I can help only with freight and logistics topics in this platform (quotes, bidding, shipments, pricing guidance, and policy content). Please ask a ${roleLabel} question and I will help right away.`;
}

function normalizeAssistantAnswer(raw: string | null | undefined, audience: Audience): string {
  const text = (raw ?? "").trim();
  if (!text) return outOfScopeReply(audience);
  const lc = text.toLowerCase();
  if (
    lc === "i do not know." ||
    lc === "i do not know" ||
    lc === "i don't know." ||
    lc === "i don't know" ||
    lc === "unknown"
  ) {
    return outOfScopeReply(audience);
  }
  return text;
}

function isCreateQuoteIntent(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t.includes("quote")) return false;
  if (/(create|new|make|generate)\s+(a\s+|the\s+)?(new\s+)?quote/.test(t)) return true;
  if (/want\s+to\s+(create|make|generate)\s+(a\s+|the\s+)?(new\s+)?quote/.test(t)) return true;
  if (/help\s+me\s+(create|make|generate)\s+(a\s+|the\s+)?(new\s+)?quote/.test(t)) return true;
  if (/start\s+(a\s+|the\s+)?(new\s+)?quote/.test(t)) return true;
  return /\bcreate\b|\bnew\b|\bmake\b|\bgenerate\b/.test(t);
}

/** Natural-language shipper shipment requests without the word "quote" (e.g. "move freight from A to B"). */
function isShipperFreightQuoteRequestIntent(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t || t.length < 12) return false;
  if (isCreateQuoteIntent(text)) return true;
  const hasLane =
    /\bfrom\s+[a-z0-9][^?.!]{2,60}\s+to\s+[a-z0-9]/i.test(t) ||
    /\b(toronto|dallas|montreal|vancouver|chicago|houston|new york|los angeles)\b.*\bto\b/i.test(t);
  const hasFreightNoun = /\b(freight|cargo|shipment|load|goods|pallets?)\b/i.test(t);
  const hasMoveVerb = /\b(move|ship|transport|haul|deliver|send)\b/i.test(t);
  const hasBudget = /\b(under|below|max|budget)\s*\$?\s*[\d,]+/i.test(t);
  const hasEquipment = /\b(refrigerat|reefer|ftl|ltl|dry\s*van|flatbed|container)\b/i.test(t);
  const hasDeadline = /\bby\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}\s)/i.test(t);
  if (hasLane && (hasFreightNoun || hasMoveVerb || hasEquipment)) return true;
  if (hasMoveVerb && hasFreightNoun && (hasLane || hasBudget || hasDeadline)) return true;
  return false;
}

function isShipperQuoteFlowIntent(text: string): boolean {
  return isCreateQuoteIntent(text) || isShipperFreightQuoteRequestIntent(text);
}

/** Follow-up detail while we already captured a NL quote request (date, weight, etc.). */
function isQuoteRequestSupplement(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 400) return false;
  if (isYes(trimmed) || isNo(trimmed)) return false;
  if (isShipperQuoteFlowIntent(trimmed)) return false;
  if (parseRoutePayload(trimmed)) return false;
  if (parsePickupDateTime(trimmed)) return true;
  if (parseWeightKg(trimmed)) return true;
  if (normalizeUrgencyLevel(trimmed)) return true;
  if (/\b(refrigerat|reefer|ftl|ltl|van|flatbed)\b/i.test(trimmed)) return true;
  if (/\b\d{1,2}\s*(am|pm)\b/i.test(trimmed)) return true;
  if (/\b(may|june|january|february|march|april|july|august|september|october|november|december)\b/i.test(trimmed)) {
    return true;
  }
  return trimmed.length <= 120;
}

function isResetQuoteWizardIntent(text: string): boolean {
  return /(reset\s+quote\s+wizard|reset\s+quote|start\s+over|restart|reset)/i.test(text.trim());
}

function isYes(text: string): boolean {
  return /^(yes|y|correct|confirm|ok|okay|sure|right)$/i.test(text.trim());
}

function isNo(text: string): boolean {
  return /^(no|n|wrong|change|edit|not correct)$/i.test(text.trim());
}

function isThanks(text: string): boolean {
  return /\b(thanks|thank you|thankyou|thx)\b/i.test(text.trim());
}

function isContinueQuoteIntent(text: string): boolean {
  const t = text.trim().toLowerCase();
  return (
    /\bcontinue\b/.test(t) ||
    /\bopen\b/.test(t) ||
    /\bcreate\b/.test(t) ||
    /\bquote\b/.test(t) ||
    /\bproceed\b/.test(t) ||
    /\bstart\b/.test(t)
  );
}

function parsePickupDateTime(input: string): Date | null {
  const normalized = input
    .trim()
    .replace(/\s*:\s*/g, ":")
    .replace(/\s+/g, " ");
  const d = parseDate(normalized, new Date(), { forwardDate: false });
  if (!d || Number.isNaN(d.getTime())) return null;
  const timeExplicit =
    normalized.match(/\b(\d{1,2}):(\d{2})\s*(am|pm)\b/i) ??
    normalized.match(/\b(\d{1,2})\s+(\d{2})\s*(am|pm)\b/i);
  if (timeExplicit) {
    let hour = Number(timeExplicit[1]);
    const minute = Number(timeExplicit[2]);
    const meridian = timeExplicit[3].toLowerCase();
    if (minute >= 0 && minute <= 59 && hour >= 1 && hour <= 12) {
      if (meridian === "pm" && hour < 12) hour += 12;
      if (meridian === "am" && hour === 12) hour = 0;
      d.setHours(hour, minute, 0, 0);
    }
  }
  if (d.getTime() < Date.now() + 60_000) return null;
  return d;
}

function normalizeUrgencyLevel(input: string): "low" | "normal" | "high" | "critical" | null {
  const txt = input.trim().toLowerCase();
  if (["low", "normal", "high", "critical"].includes(txt)) {
    return txt as "low" | "normal" | "high" | "critical";
  }
  return null;
}

function parseWeightKg(input: string): number | null {
  const m = input.trim().match(/(\d+(\.\d+)?)/);
  const n = m ? Number(m[1]) : Number.NaN;
  if (!Number.isFinite(n) || n <= 0 || n > 100000) return null;
  return n;
}

function initQuoteAdvisorState() {
  return {
    flow: "create_quote" as const,
    stage: "confirm_start" as QuoteAdvisorStage,
    pickup: null,
    delivery: null,
    pickupArea: null,
    deliveryArea: null,
    pendingPickupAtIso: null,
    pickupAtIso: null,
    cargoDescription: null,
    weightKg: null,
    urgencyLevel: null,
    shipmentType: null,
    vehicleType: null,
  };
}

function nextQuoteWizardPrompt(stage: QuoteAdvisorStage): string {
  if (stage === "confirm_start") {
    return "I can start a quote for this shipment with our planner and specialist agents. Do you want to create a quote? (yes/no)";
  }
  if (stage === "collect_route_map") return "Please select pickup and delivery points from the map action.";
  if (stage === "collect_pickup_at") return "On what date and time do you want carrier pickup?";
  if (stage === "collect_weight_kg") return "What is the shipment weight? (example: 1000 kg)";
  if (stage === "collect_shipment_type") return "What is the shipment type? (example: FTL, Reefer, LTL)";
  if (stage === "collect_vehicle_type") return "What vehicle type do you need? (example: Dry Van, Flatbed)";
  if (stage === "collect_urgency_level") return "What is the urgency level? (low, normal, high, critical)";
  if (stage === "collect_cargo_description") return "Please provide cargo description for the quote.";
  return "Ready to open quote form.";
}

function parseRoutePayload(input: string): {
  pickup: { lat: number; lng: number };
  delivery: { lat: number; lng: number };
  pickupArea: string;
  deliveryArea: string;
} | null {
  const idx = input.indexOf("ROUTE_SELECTED:");
  if (idx < 0) return null;
  const jsonRaw = input.slice(idx + "ROUTE_SELECTED:".length).trim();
  if (!jsonRaw.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(jsonRaw) as {
      pickup?: { lat?: number; lng?: number };
      delivery?: { lat?: number; lng?: number };
      pickupArea?: string;
      deliveryArea?: string;
    };
    const p = parsed.pickup;
    const d = parsed.delivery;
    if (
      !p ||
      !d ||
      typeof p.lat !== "number" ||
      typeof p.lng !== "number" ||
      typeof d.lat !== "number" ||
      typeof d.lng !== "number"
    ) {
      return null;
    }
    const pickupArea = (parsed.pickupArea ?? "").trim();
    const deliveryArea = (parsed.deliveryArea ?? "").trim();
    if (!pickupArea || !deliveryArea) return null;
    return {
      pickup: { lat: p.lat, lng: p.lng },
      delivery: { lat: d.lat, lng: d.lng },
      pickupArea,
      deliveryArea,
    };
  } catch {
    return null;
  }
}

function sanitizeUserBodyForChat(body: string): string {
  return body.trim().startsWith("ROUTE_SELECTED:") ? "Route selected and shared with advisor." : body;
}

async function maybeHandleQuoteAdvisorWizard(
  thread: InstanceType<typeof AssistantThread>,
  audience: Audience,
  message: string
): Promise<{ answer: string; actions: AssistantAction[] } | null> {
  if (audience !== "customer") return null;
  const text = message.trim();
  const routeFromPayload = parseRoutePayload(text);
  let state = thread.advisorState ?? null;
  const createIntent = isShipperQuoteFlowIntent(text);

  if (!state && thread.pendingQuoteMessage && isQuoteRequestSupplement(text)) {
    thread.pendingQuoteMessage = `${thread.pendingQuoteMessage.trim()}\n${text.trim()}`;
    state = initQuoteAdvisorState();
    thread.advisorState = state;
    await thread.save();
    return {
      answer: `Thanks, I added that detail. ${nextQuoteWizardPrompt("confirm_start")}`,
      actions: [],
    };
  }

  // Hard override: any explicit quote-create intent starts (or restarts) the map-first wizard.
  if (
    createIntent &&
    (!state ||
      state.flow !== "create_quote" ||
      state.stage === "ready_to_open_quote" ||
      text.toLowerCase().includes("new quote"))
  ) {
    state = initQuoteAdvisorState();
    thread.advisorState = state;
    thread.pendingQuoteMessage = text;
    await thread.save();
    return {
      answer: nextQuoteWizardPrompt("confirm_start"),
      actions: [],
    };
  }

  if (!state && routeFromPayload) {
    state = initQuoteAdvisorState();
    state.pickup = routeFromPayload.pickup;
    state.delivery = routeFromPayload.delivery;
    state.pickupArea = routeFromPayload.pickupArea;
    state.deliveryArea = routeFromPayload.deliveryArea;
    state.stage = "collect_pickup_at";
    thread.advisorState = state;
    await thread.save();
    return {
      answer: `Route selected (${routeFromPayload.pickupArea} -> ${routeFromPayload.deliveryArea}). ${nextQuoteWizardPrompt("collect_pickup_at")}`,
      actions: [],
    };
  }
  if (!state) {
    if (!createIntent) return null;
    state = initQuoteAdvisorState();
    thread.advisorState = state;
    thread.pendingQuoteMessage = text;
    await thread.save();
    return {
      answer: nextQuoteWizardPrompt("confirm_start"),
      actions: [],
    };
  }
  if (state.flow !== "create_quote") return null;
  if (state.stage === "ready_to_open_quote" && isThanks(text)) {
    thread.advisorState = null;
    await thread.save();
    return { answer: "You are welcome. I am here if you need more logistics help.", actions: [] };
  }
  if (isResetQuoteWizardIntent(text)) {
    thread.advisorState = initQuoteAdvisorState();
    await thread.save();
    return {
      answer: "Quote wizard has been reset. " + nextQuoteWizardPrompt("confirm_start"),
      actions: [],
    };
  }

  if (state.stage === "confirm_start") {
    if (isNo(text)) {
      thread.advisorState = null;
      await thread.save();
      return { answer: "Okay, no quote started. Ask me any logistics question anytime.", actions: [] };
    }
    if (isQuoteRequestSupplement(text)) {
      thread.pendingQuoteMessage = `${(thread.pendingQuoteMessage ?? "").trim()}\n${text.trim()}`.trim();
      await thread.save();
      return {
        answer: `Detail saved. ${nextQuoteWizardPrompt("confirm_start")}`,
        actions: [],
      };
    }
    if (!isYes(text)) {
      return { answer: "Please reply yes or no. Do you want to create a new quote?", actions: [] };
    }
    const rawMessage = (thread.pendingQuoteMessage ?? text).trim();
    if (env.QUOTE_ORCHESTRATION_ENABLED) {
      thread.advisorState = null;
      await thread.save();
      return {
        answer:
          "Great. Click Start quote orchestration below — our planner and specialist agents will prepare a draft for your review.",
        actions: [
          {
            type: "open_quote_orchestration",
            label: "Start quote orchestration",
            payload: { source: "advisor", threadId: String(thread._id), rawMessage },
          },
        ],
      };
    }
    state.stage = "collect_route_map";
    thread.advisorState = state;
    await thread.save();
    return {
      answer:
        "Great. Step 1: click Set pickup, mark pickup point, then click Set delivery, mark destination, and click Use selected route.",
      actions: [
        {
          type: "open_route_picker",
          label: "Select pickup and delivery on map",
          payload: { source: "advisor", threadId: String(thread._id) },
        },
      ],
    };
  }

  if (state.stage === "collect_route_map") {
    const route = parseRoutePayload(text);
    if (!route) {
      return {
        answer:
          "Please use the map action to select pickup and delivery points first.",
        actions: [
          {
            type: "open_route_picker",
            label: "Select pickup and delivery on map",
            payload: { source: "advisor", threadId: String(thread._id) },
          },
        ],
      };
    }
    state.pickup = route.pickup;
    state.delivery = route.delivery;
    state.pickupArea = route.pickupArea;
    state.deliveryArea = route.deliveryArea;
    state.stage = "collect_pickup_at";
    thread.advisorState = state;
    await thread.save();
    return {
      answer: `Route selected (${route.pickupArea} -> ${route.deliveryArea}). ${nextQuoteWizardPrompt("collect_pickup_at")}`,
      actions: [],
    };
  }

  if (state.stage === "collect_pickup_at") {
    const parsed = parsePickupDateTime(text);
    if (!parsed) {
      return {
        answer:
          "Pickup date/time must be in the future. Please provide like '26 April 2027 at 9:00 AM' or '2027-04-26 09:00'.",
        actions: [],
      };
    }
    state.pendingPickupAtIso = parsed.toISOString();
    state.stage = "confirm_pickup_at";
    thread.advisorState = state;
    await thread.save();
    return {
      answer: `I understood pickup as ${parsed.toLocaleString()}. Is this correct? (yes/no)`,
      actions: [],
    };
  }

  if (state.stage === "confirm_pickup_at") {
    if (isNo(text)) {
      state.pendingPickupAtIso = null;
      state.stage = "collect_pickup_at";
      thread.advisorState = state;
      await thread.save();
      return { answer: "No problem. Please share the pickup date and time again.", actions: [] };
    }
    if (!isYes(text)) {
      return { answer: "Please reply with yes or no for the pickup date confirmation.", actions: [] };
    }
    state.pickupAtIso = state.pendingPickupAtIso ?? null;
    state.pendingPickupAtIso = null;
    state.stage = "collect_weight_kg";
    thread.advisorState = state;
    await thread.save();
    const confirmedPickup = state.pickupAtIso ? new Date(state.pickupAtIso) : null;
    const pickupText = confirmedPickup ? confirmedPickup.toLocaleString() : "the selected value";
    return {
      answer: `Pickup date/time set to ${pickupText}. ${nextQuoteWizardPrompt("collect_weight_kg")}`,
      actions: [],
    };
  }

  if (state.stage === "collect_cargo_description") {
    if (text.length < 3) {
      return { answer: "Please add a bit more detail for cargo description.", actions: [] };
    }
    state.cargoDescription = text.slice(0, 2000);
    state.stage = "ready_to_open_quote";
    thread.advisorState = state;
    await thread.save();
    if (
      !state.pickup ||
      !state.delivery ||
      !state.pickupArea ||
      !state.deliveryArea ||
      !state.pickupAtIso ||
      !state.cargoDescription ||
      !state.weightKg ||
      !state.urgencyLevel ||
      !state.shipmentType ||
      !state.vehicleType
    ) {
      return { answer: "I am missing some details. Please continue with the next question.", actions: [] };
    }
    return {
      answer:
        `Cargo description saved. Great. I captured all required quote inputs. You will be taken to Create Quote with fields prefilled in a few seconds; the AI agent will run there automatically. Use "Take control" if you prefer to open the form yourself.`,
      actions: [
        {
          type: "open_quote_form",
          label: "Continue to Create Quote",
          payload: {
            source: "advisor",
            threadId: String(thread._id),
            prefill: {
              pickup: state.pickup!,
              delivery: state.delivery!,
              pickupArea: state.pickupArea!,
              deliveryArea: state.deliveryArea!,
              pickupAt: state.pickupAtIso,
              cargoDescription: state.cargoDescription,
              weightKg: state.weightKg,
              urgencyLevel: state.urgencyLevel,
              shipmentType: state.shipmentType,
              vehicleType: state.vehicleType,
            },
            autoRunAiAgent: true,
            advisorFullAutomate: true,
          },
        },
      ],
    };
  }

  if (state.stage === "collect_weight_kg") {
    const weight = parseWeightKg(text);
    if (!weight) return { answer: "Please provide a valid weight in kg (example: 1000).", actions: [] };
    state.weightKg = weight;
    state.stage = "collect_shipment_type";
    thread.advisorState = state;
    await thread.save();
    return {
      answer: `Weight set to ${weight} kg. ${nextQuoteWizardPrompt("collect_shipment_type")}`,
      actions: [],
    };
  }

  if (state.stage === "collect_urgency_level") {
    const urgency = normalizeUrgencyLevel(text);
    if (!urgency) return { answer: "Urgency must be one of: low, normal, high, critical.", actions: [] };
    state.urgencyLevel = urgency;
    state.stage = "collect_cargo_description";
    thread.advisorState = state;
    await thread.save();
    return {
      answer: `Urgency set to ${urgency}. ${nextQuoteWizardPrompt("collect_cargo_description")}`,
      actions: [],
    };
  }

  if (state.stage === "collect_shipment_type") {
    if (text.length < 2) return { answer: "Please provide shipment type.", actions: [] };
    state.shipmentType = text.slice(0, 120);
    state.stage = "collect_vehicle_type";
    thread.advisorState = state;
    await thread.save();
    return {
      answer: `Shipment type set to ${state.shipmentType}. ${nextQuoteWizardPrompt("collect_vehicle_type")}`,
      actions: [],
    };
  }

  if (state.stage === "collect_vehicle_type") {
    if (text.length < 2) return { answer: "Please provide vehicle type.", actions: [] };
    state.vehicleType = text.slice(0, 120);
    state.stage = "collect_urgency_level";
    thread.advisorState = state;
    await thread.save();
    return {
      answer: `Vehicle type set to ${state.vehicleType}. ${nextQuoteWizardPrompt("collect_urgency_level")}`,
      actions: [],
    };
  }

  if (state.stage === "ready_to_open_quote") {
    if (isNo(text)) {
      thread.advisorState = null;
      await thread.save();
      return { answer: "Okay. Quote wizard closed. You can ask policy or logistics questions now.", actions: [] };
    }
    if (isContinueQuoteIntent(text)) {
      if (
        !state.pickup ||
        !state.delivery ||
        !state.pickupArea ||
        !state.deliveryArea ||
        !state.pickupAtIso ||
        !state.cargoDescription ||
        !state.weightKg ||
        !state.urgencyLevel ||
        !state.shipmentType ||
        !state.vehicleType
      ) {
        return { answer: "I am missing some details. Please continue with the next question.", actions: [] };
      }
      return {
        answer:
          "You are ready. You will be taken to Create Quote with prefilled details in a few seconds; AI assistance will run there automatically. Use \"Take control\" if you prefer to open the form yourself.",
        actions: [
          {
            type: "open_quote_form",
            label: "Continue to Create Quote",
            payload: {
              source: "advisor",
              threadId: String(thread._id),
              prefill: {
                pickup: state.pickup,
                delivery: state.delivery,
                pickupArea: state.pickupArea,
                deliveryArea: state.deliveryArea,
                pickupAt: state.pickupAtIso,
                cargoDescription: state.cargoDescription,
                weightKg: state.weightKg,
                urgencyLevel: state.urgencyLevel,
                shipmentType: state.shipmentType,
                vehicleType: state.vehicleType,
              },
              autoRunAiAgent: true,
              advisorFullAutomate: true,
            },
          },
        ],
      };
    }
    thread.advisorState = null;
    await thread.save();
    return null;
  }
  return {
    answer: `Let us continue step by step. ${nextQuoteWizardPrompt(state.stage)}`,
    actions: state.stage === "collect_route_map"
      ? [
          {
            type: "open_route_picker",
            label: "Select pickup and delivery on map",
            payload: { source: "advisor", threadId: String(thread._id) },
          },
        ]
      : [],
  };
}

function hashText(input: string): string {
  return createHash("sha256").update(input).digest("hex");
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

function docLineForBm25(title: string, text: string): string {
  return `${title}\n${text}`;
}

async function embedText(text: string): Promise<number[] | null> {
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
      body: JSON.stringify({
        model: env.OPENAI_EMBEDDING_MODEL,
        input: text,
      }),
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      try {
        const body = (await resp.json()) as { error?: { message?: string } };
        // eslint-disable-next-line no-console
        console.warn("OpenAI embedding request failed:", resp.status, body?.error?.message ?? "unknown");
      } catch {
        // eslint-disable-next-line no-console
        console.warn("OpenAI embedding request failed:", resp.status);
      }
      return null;
    }
    const raw = (await resp.json()) as { data?: Array<{ embedding?: number[] }> };
    const vec = raw.data?.[0]?.embedding;
    return Array.isArray(vec) && vec.length > 0 ? vec : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeAudience(audience: Audience): UserRoleType {
  return audience === "customer" ? UserRole.CUSTOMER : UserRole.CARRIER;
}

function chunkText(input: string, maxChars = 1200, overlapChars = 180): string[] {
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

function promptPayload(
  audience: Audience,
  question: string,
  shortHistory: Array<{ role: string; body: string }>,
  chunks: RetrievedChunk[]
) {
  return [
    {
      role: "system",
      content:
        "You are a freight assistant. Use only provided context docs + recent chat. If context is missing, say you do not know. Keep concise and practical.",
    },
    {
      role: "user",
      content: JSON.stringify({
        audience,
        question,
        recentChat: shortHistory,
        contextDocs: chunks.map((c) => ({ sourceId: c.sourceId, title: c.title, text: c.text, score: c.score })),
      }),
    },
  ];
}

export async function ensureKnowledgeSeeded(): Promise<void> {
  if (seedInProgress) {
    await seedInProgress;
    return;
  }
  seedInProgress = (async () => {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        for (const doc of FAQ_DOCS) {
          const sourceId = `faq:${doc.id}`;
          const exists = await KnowledgeChunk.exists({ sourceId }).session(session);
          if (exists) continue;
          const embedding = await embedText(`${doc.title}\n${doc.tags.join(", ")}\n${doc.content}`);
          if (!embedding) continue;
          await KnowledgeChunk.create(
            [
              {
                sourceKey: `faq:${doc.id}`,
                sourceId,
                sourceType: "faq_seed",
                audience: doc.audience === "shared" ? "shared" : doc.audience,
                title: doc.title,
                text: doc.content,
                chunkHash: hashText(doc.content),
                chunkIndex: 1,
                chunkTotal: 1,
                embedding,
                embeddingModel: env.OPENAI_EMBEDDING_MODEL,
                version: 1,
              },
            ],
            { session }
          );
        }
      });
    } finally {
      await session.endSession();
    }
  })().finally(() => {
    seedInProgress = null;
  });
  await seedInProgress;
}

export async function ingestKnowledgeText(input: {
  title: string;
  text: string;
  sourceType: "pdf" | "markdown" | "manual";
  sourceKey: string;
  audience: "shared" | "customer" | "carrier";
  replaceExisting?: boolean;
}): Promise<{ inserted: number; reused: number; removed: number }> {
  await ensureKnowledgeSeeded();
  if (!env.OPENAI_API_KEY) {
    throw ApiError.serviceUnavailable(
      "OPENAI_API_KEY is missing in backend runtime. Embeddings cannot be generated."
    );
  }
  const chunks = chunkText(input.text, 1400, 220);
  if (chunks.length === 0) throw ApiError.badRequest("No extractable text found for ingestion.");
  const existing = await KnowledgeChunk.find({ sourceKey: input.sourceKey })
    .select("_id chunkHash embedding sourceId")
    .lean()
    .exec();
  const existingByHash = new Map(existing.map((r) => [r.chunkHash, r]));
  const keepHashes = new Set<string>();
  let inserted = 0;
  let reused = 0;
  let failed = 0;
  const chunkTotal = chunks.length;
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    const chunkHash = hashText(chunk);
    keepHashes.add(chunkHash);

    const existingRow = existingByHash.get(chunkHash);
    if (existingRow) {
      reused += 1;
      await KnowledgeChunk.updateOne(
        { _id: existingRow._id },
        {
          $set: {
            sourceType: input.sourceType,
            audience: input.audience,
            title: `${input.title} (part ${i + 1})`,
            text: chunk,
            chunkIndex: i + 1,
            chunkTotal,
            embeddingModel: env.OPENAI_EMBEDDING_MODEL,
          },
        }
      ).exec();
      continue;
    }

    const sourceId = `${input.sourceKey}:chunk:${i + 1}:h:${chunkHash.slice(0, 12)}`;
    const embedding = await embedText(`${input.title}\n${chunk}`);
    if (!embedding) {
      failed += 1;
      continue;
    }
    await KnowledgeChunk.create({
      sourceKey: input.sourceKey,
      sourceId,
      sourceType: input.sourceType,
      audience: input.audience,
      title: `${input.title} (part ${i + 1})`,
      text: chunk,
      chunkHash,
      chunkIndex: i + 1,
      chunkTotal,
      embedding,
      embeddingModel: env.OPENAI_EMBEDDING_MODEL,
      version: 1,
    });
    inserted += 1;
  }
  if (inserted === 0) {
    if (reused > 0) {
      const removeFilter = input.replaceExisting
        ? { sourceKey: input.sourceKey, chunkHash: { $nin: Array.from(keepHashes) } }
        : null;
      let removed = 0;
      if (removeFilter) {
        const rm = await KnowledgeChunk.deleteMany(removeFilter).exec();
        removed = rm.deletedCount ?? 0;
      }
      return { inserted: 0, reused, removed };
    }
    throw ApiError.serviceUnavailable(
      `Embedding generation failed for all ${failed} chunk(s). Check OpenAI key/model access and backend logs.`
    );
  }
  let removed = 0;
  if (input.replaceExisting) {
    const rm = await KnowledgeChunk.deleteMany({
      sourceKey: input.sourceKey,
      chunkHash: { $nin: Array.from(keepHashes) },
    }).exec();
    removed = rm.deletedCount ?? 0;
  }
  return { inserted, reused, removed };
}

export async function listKnowledgeSources(page: number, limit: number) {
  const skip = (page - 1) * limit;
  const groupedRows = await KnowledgeChunk.aggregate<{
    sourceKey: string;
    sourceType: string;
    audience: string;
    chunks: number;
    title: string;
    updatedAt: Date;
  }>([
    {
      $group: {
        _id: "$sourceKey",
        sourceType: { $first: "$sourceType" },
        audience: { $first: "$audience" },
        chunks: { $sum: 1 },
        title: { $first: "$title" },
        updatedAt: { $max: "$updatedAt" },
      },
    },
    { $sort: { updatedAt: -1 } },
  ]).exec();
  const total = groupedRows.length;
  const pageRows = groupedRows.slice(skip, skip + limit);
  const items = pageRows.map((r) => ({
    sourceKey: r.sourceKey,
    sourceType: r.sourceType,
    audience: r.audience,
    chunks: r.chunks,
    title: r.title,
    updatedAt: r.updatedAt.toISOString(),
  }));
  return {
    items,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

export async function deleteKnowledgeSource(sourceKey: string): Promise<{ deleted: number }> {
  const key = sourceKey.trim();
  if (!key) throw ApiError.badRequest("sourceKey is required.");
  const out = await KnowledgeChunk.deleteMany({ sourceKey: key }).exec();
  return { deleted: out.deletedCount ?? 0 };
}

export async function clearKnowledgeLibrary(options?: { includeSeed?: boolean }): Promise<{ deleted: number }> {
  const includeSeed = Boolean(options?.includeSeed);
  const filter = includeSeed ? {} : { sourceType: { $ne: "faq_seed" } };
  const out = await KnowledgeChunk.deleteMany(filter).exec();
  return { deleted: out.deletedCount ?? 0 };
}

async function getQueryEmbedding(question: string, audience: Audience): Promise<number[] | null> {
  const key = `${audience}:${question.trim().toLowerCase()}`;
  const hit = queryEmbedCache.get(key);
  if (hit) return hit;
  const vec = await embedText(question);
  if (!vec) return null;
  if (queryEmbedCache.size >= QUERY_EMBED_CACHE_MAX) {
    const first = queryEmbedCache.keys().next().value;
    if (first) queryEmbedCache.delete(first);
  }
  queryEmbedCache.set(key, vec);
  return vec;
}

async function retrieveChunks(question: string, audience: Audience, topK = 4): Promise<RetrievedChunk[]> {
  await ensureKnowledgeSeeded();
  const queryEmbedding = await getQueryEmbedding(question, audience);
  const bm25Opts = { k1: env.BM25_K1, b: env.BM25_B };
  const wV = env.HYBRID_VECTOR_WEIGHT;
  const wB = env.HYBRID_BM25_WEIGHT;

  if (!queryEmbedding) {
    const rows = await KnowledgeChunk.find({
      audience: { $in: ["shared", normalizeAudience(audience)] },
    })
      .sort({ updatedAt: -1 })
      .limit(env.BM25_FALLBACK_DOC_LIMIT)
      .lean()
      .exec();
    if (rows.length === 0) return [];
    const docTexts = rows.map((r) => docLineForBm25(r.title, r.text));
    const raw = bm25Scores(question, docTexts, bm25Opts);
    const norm = minMaxNormalize(raw);
    return rows
      .map((r, i) => ({
        sourceId: r.sourceId,
        title: r.title,
        text: r.text,
        score: norm[i] ?? 0,
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }

  // Prefer Atlas vector search if index is available, fallback to application cosine ranking.
  try {
    const role = normalizeAudience(audience);
    const rows = await KnowledgeChunk.aggregate<{
      sourceId: string;
      title: string;
      text: string;
      score: number;
    }>([
      {
        $vectorSearch: {
          index: "knowledge_embedding_index",
          path: "embedding",
          queryVector: queryEmbedding,
          numCandidates: 60,
          limit: Math.max(topK * 3, 10),
          filter: { audience: { $in: ["shared", role] } },
        },
      },
      {
        $project: {
          sourceId: 1,
          title: 1,
          text: 1,
          score: { $meta: "vectorSearchScore" },
        },
      },
    ]).exec();
    if (rows.length > 0) {
      const docTexts = rows.map((r) => docLineForBm25(r.title, r.text));
      const dense = rows.map((r) => r.score);
      const bmRaw = bm25Scores(question, docTexts, bm25Opts);
      const hybrid = hybridDenseLexicalScores(dense, bmRaw, wV, wB);
      return rows
        .map((r, i) => ({
          sourceId: r.sourceId,
          title: r.title,
          text: r.text,
          score: hybrid[i] ?? 0,
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, topK);
    }
  } catch {
    // Fallback below when index is missing/not configured.
  }

  const rows = await KnowledgeChunk.find({
    audience: { $in: ["shared", normalizeAudience(audience)] },
  })
    .select("sourceId title text embedding")
    .limit(500)
    .lean()
    .exec();

  const scored = rows
    .map((r) => {
      const cos = Array.isArray(r.embedding) ? cosineSimilarity(queryEmbedding, r.embedding as number[]) : -1;
      return {
        sourceId: r.sourceId,
        title: r.title,
        text: r.text,
        dense: cos,
      };
    })
    .filter((r) => r.dense > -1)
    .sort((a, b) => b.dense - a.dense)
    .slice(0, Math.min(env.HYBRID_RERANK_POOL_MAX, rows.length));

  if (scored.length === 0) return [];

  const docTexts = scored.map((r) => docLineForBm25(r.title, r.text));
  const bmRaw = bm25Scores(question, docTexts, bm25Opts);
  const denseArr = scored.map((r) => r.dense);
  const hybrid = hybridDenseLexicalScores(denseArr, bmRaw, wV, wB);

  return scored
    .map((r, i) => ({
      sourceId: r.sourceId,
      title: r.title,
      text: r.text,
      score: hybrid[i] ?? 0,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

function estimateTokens(input: string): number {
  return Math.ceil(input.length / 4);
}

function buildContextWindow(messages: Array<{ role: string; body: string }>, maxTokens: number): Array<{ role: string; body: string }> {
  const out: Array<{ role: string; body: string }> = [];
  let total = 0;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const row = messages[i];
    const t = estimateTokens(row.body) + 6;
    if (total + t > maxTokens) break;
    out.unshift(row);
    total += t;
  }
  return out;
}

export async function listThreads(userId: string, audience: Audience) {
  const rows = await AssistantThread.find({
    ownerUserId: new Types.ObjectId(userId),
    audience: normalizeAudience(audience),
    archivedAt: null,
  })
    .sort({ lastMessageAt: -1 })
    .limit(150)
    .lean()
    .exec();
  return rows.map((r) => ({
    id: String(r._id),
    title: r.title,
    lastMessageAt: r.lastMessageAt.toISOString(),
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function createThread(userId: string, audience: Audience, title?: string) {
  const ownerUserId = new Types.ObjectId(userId);
  const role = normalizeAudience(audience);
  const existingDraft = await AssistantThread.findOne({
    ownerUserId,
    audience: role,
    title: "New assistant chat",
    archivedAt: null,
  })
    .sort({ updatedAt: -1 })
    .lean()
    .exec();

  if (existingDraft) {
    const hasMessages = await AssistantMessage.exists({ threadId: existingDraft._id, ownerUserId });
    if (!hasMessages) {
      return {
        id: String(existingDraft._id),
        title: existingDraft.title,
        lastMessageAt: existingDraft.lastMessageAt.toISOString(),
        createdAt: existingDraft.createdAt.toISOString(),
      };
    }
  }

  const row = await AssistantThread.create({
    ownerUserId,
    ownerRole: role,
    audience: role,
    title: title?.trim() || "New assistant chat",
    lastMessageAt: new Date(),
  });
  return {
    id: String(row._id),
    title: row.title,
    lastMessageAt: row.lastMessageAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

export async function updateThreadTitle(userId: string, audience: Audience, threadId: string, title: string) {
  const thread = await loadThreadForUser(userId, threadId, audience);
  thread.title = title.trim();
  await thread.save();
  return {
    id: String(thread._id),
    title: thread.title,
    lastMessageAt: thread.lastMessageAt.toISOString(),
    createdAt: thread.createdAt.toISOString(),
  };
}

async function loadThreadForUser(userId: string, threadId: string, audience: Audience) {
  if (!Types.ObjectId.isValid(threadId)) throw ApiError.badRequest("Invalid thread id");
  const thread = await AssistantThread.findOne({
    _id: new Types.ObjectId(threadId),
    ownerUserId: new Types.ObjectId(userId),
    audience: normalizeAudience(audience),
    archivedAt: null,
  }).exec();
  if (!thread) throw ApiError.notFound("Assistant thread not found");
  return thread;
}

export async function listMessages(userId: string, audience: Audience, threadId: string) {
  await loadThreadForUser(userId, threadId, audience);
  const rows = await AssistantMessage.find({
    threadId: new Types.ObjectId(threadId),
    ownerUserId: new Types.ObjectId(userId),
  })
    .sort({ createdAt: 1 })
    .limit(300)
    .lean()
    .exec();
  return rows.map((r) => ({
    id: String(r._id),
    role: r.role,
    body: r.role === "user" ? sanitizeUserBodyForChat(r.body) : r.body,
    citations: r.citations ?? [],
    actions: r.actions ?? [],
    createdAt: r.createdAt.toISOString(),
  }));
}

/**
 * Customer (shipper) only: persist a short assistant message without invoking FAQ/RAG or wizard logic.
 * Used after advisor-driven quote creation so the thread shows a clear confirmation.
 */
export async function appendCustomerAssistantNote(userId: string, threadId: string, body: string) {
  const thread = await loadThreadForUser(userId, threadId, "customer");
  const trimmed = body.trim();
  if (!trimmed) throw ApiError.badRequest("Message is required");
  if (trimmed.length > 2000) throw ApiError.badRequest("Message is too long");

  const assistantMsg = await AssistantMessage.create({
    threadId: thread._id,
    ownerUserId: new Types.ObjectId(userId),
    ownerRole: normalizeAudience("customer"),
    role: "assistant",
    body: trimmed,
    citations: [],
    actions: [],
    tokenCount: estimateTokens(trimmed),
  });
  thread.lastMessageAt = new Date();
  await thread.save();

  return {
    id: String(assistantMsg._id),
    role: assistantMsg.role,
    body: assistantMsg.body,
    citations: assistantMsg.citations ?? [],
    actions: assistantMsg.actions ?? [],
    createdAt: assistantMsg.createdAt.toISOString(),
  };
}

export async function deleteThread(userId: string, audience: Audience, threadId: string): Promise<void> {
  const thread = await loadThreadForUser(userId, threadId, audience);
  const ownerUserId = new Types.ObjectId(userId);
  await Promise.all([
    AssistantMessage.deleteMany({ threadId: thread._id, ownerUserId }).exec(),
    AssistantThread.deleteOne({ _id: thread._id, ownerUserId }).exec(),
  ]);
}

async function generateAssistantReply(
  question: string,
  audience: Audience,
  history: Array<{ role: string; body: string }>
): Promise<{ answer: string; chunks: RetrievedChunk[] }> {
  const chunks = await retrieveChunks(question, audience, 4);
  const topScore = chunks[0]?.score ?? -1;
  if (chunks.length === 0 || topScore < env.ASSISTANT_MIN_GROUNDED_SCORE) {
    return { answer: outOfScopeReply(audience), chunks: [] };
  }
  const shortHistory = buildContextWindow(history, env.ASSISTANT_CONTEXT_MAX_TOKENS);
  if (!env.OPENAI_API_KEY) {
    const fallback = chunks.length
      ? chunks.map((c) => `- ${c.title}: ${c.text}`).join("\n")
      : outOfScopeReply(audience);
    return { answer: fallback, chunks };
  }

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
        response_format: { type: "json_object" },
        messages: promptPayload(audience, question, shortHistory, chunks),
      }),
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      const fallback = chunks.length ? chunks.map((c) => `- ${c.title}: ${c.text}`).join("\n") : outOfScopeReply(audience);
      return { answer: fallback, chunks };
    }
    const raw = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const txt = raw.choices?.[0]?.message?.content;
    if (!txt) {
      const fallback = chunks.length ? chunks.map((c) => `- ${c.title}: ${c.text}`).join("\n") : outOfScopeReply(audience);
      return { answer: fallback, chunks };
    }
    const parsed = JSON.parse(txt) as { answer?: string };
    return { answer: normalizeAssistantAnswer(parsed.answer, audience), chunks };
  } catch {
    const fallback = chunks.length ? chunks.map((c) => `- ${c.title}: ${c.text}`).join("\n") : outOfScopeReply(audience);
    return { answer: fallback, chunks };
  } finally {
    clearTimeout(timer);
  }
}

async function summarizeThreadIfNeeded(
  threadId: Types.ObjectId,
  ownerUserId: Types.ObjectId,
  audience: Audience
): Promise<void> {
  const rows = await AssistantMessage.find({ threadId, ownerUserId }).sort({ createdAt: 1 }).limit(180).lean().exec();
  const totalTokens = rows.reduce((sum, r) => sum + (r.tokenCount ?? estimateTokens(r.body)), 0);
  if (totalTokens < env.ASSISTANT_SUMMARY_TRIGGER_TOKENS || rows.length < 20) return;

  const summarySource = rows.slice(0, Math.max(0, rows.length - 12));
  const transcript = summarySource.map((r) => `${r.role.toUpperCase()}: ${r.body}`).join("\n");
  let summary = `Thread memory summary (${new Date().toISOString()}):\n${transcript.slice(0, 3500)}`;
  if (env.OPENAI_API_KEY) {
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
            { role: "system", content: "Summarize conversation memory for future assistant context." },
            { role: "user", content: JSON.stringify({ audience, transcript, outputSchema: { summary: "string" } }) },
          ],
        }),
        signal: ctrl.signal,
      });
      if (resp.ok) {
        const raw = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const txt = raw.choices?.[0]?.message?.content;
        if (txt) {
          const parsed = JSON.parse(txt) as { summary?: string };
          if (parsed.summary?.trim()) summary = parsed.summary.trim();
        }
      }
    } catch {
      // keep fallback summary
    } finally {
      clearTimeout(timer);
    }
  }

  await AssistantMessage.create({
    threadId,
    ownerUserId,
    ownerRole: normalizeAudience(audience),
    role: "system",
    body: `Memory summary: ${summary}`,
    citations: [],
    tokenCount: estimateTokens(summary),
  });
  const idsToDelete = summarySource.map((r) => r._id);
  if (idsToDelete.length > 0) {
    await AssistantMessage.deleteMany({ _id: { $in: idsToDelete } }).exec();
  }
}

async function loadHistoryRows(threadId: Types.ObjectId, ownerUserId: Types.ObjectId) {
  const historyRows = await AssistantMessage.find({
    threadId,
    ownerUserId,
  })
    .sort({ createdAt: 1 })
    .limit(120)
    .lean()
    .exec();
  return historyRows.map((m) => ({ role: m.role, body: m.body }));
}

export async function sendMessage(userId: string, audience: Audience, threadId: string, message: string) {
  const thread = await loadThreadForUser(userId, threadId, audience);
  const trimmed = message.trim();
  const userMsg = await AssistantMessage.create({
    threadId: thread._id,
    ownerUserId: new Types.ObjectId(userId),
    ownerRole: normalizeAudience(audience),
    role: "user",
    body: trimmed,
    citations: [],
    tokenCount: estimateTokens(trimmed),
  });

  const wizard = await maybeHandleQuoteAdvisorWizard(thread, audience, trimmed);
  if (wizard) {
    const assistantMsg = await AssistantMessage.create({
      threadId: thread._id,
      ownerUserId: new Types.ObjectId(userId),
      ownerRole: normalizeAudience(audience),
      role: "assistant",
      body: wizard.answer,
      citations: [],
      actions: wizard.actions,
      tokenCount: estimateTokens(wizard.answer),
    });
    if (thread.title === "New assistant chat") {
      thread.title = threadTitleFromFirstQuery(trimmed);
    }
    thread.lastMessageAt = new Date();
    await thread.save();
    return {
      userMessage: {
        id: String(userMsg._id),
        role: userMsg.role,
        body: sanitizeUserBodyForChat(userMsg.body),
        citations: [],
        actions: [],
        createdAt: userMsg.createdAt.toISOString(),
      },
      assistantMessage: {
        id: String(assistantMsg._id),
        role: assistantMsg.role,
        body: assistantMsg.body,
        citations: assistantMsg.citations,
        actions: assistantMsg.actions ?? [],
        createdAt: assistantMsg.createdAt.toISOString(),
      },
    };
  }

  if (audience === "carrier") {
    const carrierData = await tryAnswerCarrierBusinessDataQuery(userId, trimmed);
    if (carrierData) {
      const assistantMsg = await AssistantMessage.create({
        threadId: thread._id,
        ownerUserId: new Types.ObjectId(userId),
        ownerRole: normalizeAudience(audience),
        role: "assistant",
        body: carrierData.answer,
        citations: [],
        actions: [],
        tokenCount: estimateTokens(carrierData.answer),
      });
      if (thread.title === "New assistant chat") {
        thread.title = threadTitleFromFirstQuery(trimmed);
      }
      thread.lastMessageAt = new Date();
      await thread.save();
      return {
        userMessage: {
          id: String(userMsg._id),
          role: userMsg.role,
          body: sanitizeUserBodyForChat(userMsg.body),
          citations: [],
          actions: [],
          createdAt: userMsg.createdAt.toISOString(),
        },
        assistantMessage: {
          id: String(assistantMsg._id),
          role: assistantMsg.role,
          body: assistantMsg.body,
          citations: [],
          actions: [],
          createdAt: assistantMsg.createdAt.toISOString(),
        },
      };
    }
  }

  await summarizeThreadIfNeeded(thread._id as Types.ObjectId, new Types.ObjectId(userId), audience);
  const history = await loadHistoryRows(thread._id as Types.ObjectId, new Types.ObjectId(userId));
  const generated = await generateAssistantReply(trimmed, audience, history);

  const assistantMsg = await AssistantMessage.create({
    threadId: thread._id,
    ownerUserId: new Types.ObjectId(userId),
    ownerRole: normalizeAudience(audience),
    role: "assistant",
    body: generated.answer,
    citations: generated.chunks.map((c) => ({ sourceId: c.sourceId, title: c.title, score: Number(c.score.toFixed(4)) })),
    actions: [],
    tokenCount: estimateTokens(generated.answer),
  });

  if (thread.title === "New assistant chat") {
    thread.title = threadTitleFromFirstQuery(trimmed);
  }
  thread.lastMessageAt = new Date();
  await thread.save();

  return {
    userMessage: {
      id: String(userMsg._id),
      role: userMsg.role,
      body: sanitizeUserBodyForChat(userMsg.body),
      citations: [],
      actions: [],
      createdAt: userMsg.createdAt.toISOString(),
    },
    assistantMessage: {
      id: String(assistantMsg._id),
      role: assistantMsg.role,
      body: assistantMsg.body,
      citations: assistantMsg.citations,
      actions: assistantMsg.actions ?? [],
      createdAt: assistantMsg.createdAt.toISOString(),
    },
  };
}

export async function streamMessage(
  userId: string,
  audience: Audience,
  threadId: string,
  message: string,
  onToken: (token: string) => void
): Promise<{
  userMessage: { id: string; role: string; body: string; actions: []; createdAt: string };
  assistantMessage: {
    id: string;
    role: string;
    body: string;
    citations: Array<{ sourceId: string; title: string; score: number }>;
    actions: AssistantAction[];
    createdAt: string;
  };
}> {
  const thread = await loadThreadForUser(userId, threadId, audience);
  const ownerUserId = new Types.ObjectId(userId);
  const trimmed = message.trim();
  const userMsg = await AssistantMessage.create({
    threadId: thread._id,
    ownerUserId,
    ownerRole: normalizeAudience(audience),
    role: "user",
    body: trimmed,
    citations: [],
    tokenCount: estimateTokens(trimmed),
  });

  const wizard = await maybeHandleQuoteAdvisorWizard(thread, audience, trimmed);
  if (wizard) {
    onToken(wizard.answer);
    const assistantMsg = await AssistantMessage.create({
      threadId: thread._id,
      ownerUserId,
      ownerRole: normalizeAudience(audience),
      role: "assistant",
      body: wizard.answer,
      citations: [],
      actions: wizard.actions,
      tokenCount: estimateTokens(wizard.answer),
    });
    if (thread.title === "New assistant chat") thread.title = threadTitleFromFirstQuery(trimmed);
    thread.lastMessageAt = new Date();
    await thread.save();
    return {
      userMessage: {
        id: String(userMsg._id),
        role: userMsg.role,
        body: sanitizeUserBodyForChat(userMsg.body),
        actions: [],
        createdAt: userMsg.createdAt.toISOString(),
      },
      assistantMessage: {
        id: String(assistantMsg._id),
        role: assistantMsg.role,
        body: assistantMsg.body,
        citations: [],
        actions: assistantMsg.actions ?? [],
        createdAt: assistantMsg.createdAt.toISOString(),
      },
    };
  }

  if (audience === "carrier") {
    const carrierData = await tryAnswerCarrierBusinessDataQuery(userId, trimmed);
    if (carrierData) {
      onToken(carrierData.answer);
      const assistantMsg = await AssistantMessage.create({
        threadId: thread._id,
        ownerUserId,
        ownerRole: normalizeAudience(audience),
        role: "assistant",
        body: carrierData.answer,
        citations: [],
        actions: [],
        tokenCount: estimateTokens(carrierData.answer),
      });
      if (thread.title === "New assistant chat") thread.title = threadTitleFromFirstQuery(trimmed);
      thread.lastMessageAt = new Date();
      await thread.save();
      return {
        userMessage: {
          id: String(userMsg._id),
          role: userMsg.role,
          body: sanitizeUserBodyForChat(userMsg.body),
          actions: [],
          createdAt: userMsg.createdAt.toISOString(),
        },
        assistantMessage: {
          id: String(assistantMsg._id),
          role: assistantMsg.role,
          body: assistantMsg.body,
          citations: [],
          actions: [],
          createdAt: assistantMsg.createdAt.toISOString(),
        },
      };
    }
  }

  await summarizeThreadIfNeeded(thread._id as Types.ObjectId, ownerUserId, audience);
  const history = await loadHistoryRows(thread._id as Types.ObjectId, ownerUserId);
  const chunks = await retrieveChunks(trimmed, audience, 4);
  const topScore = chunks[0]?.score ?? -1;
  if (chunks.length === 0 || topScore < env.ASSISTANT_MIN_GROUNDED_SCORE) {
    const fallback = outOfScopeReply(audience);
    onToken(fallback);
    const assistantMsg = await AssistantMessage.create({
      threadId: thread._id,
      ownerUserId,
      ownerRole: normalizeAudience(audience),
      role: "assistant",
      body: fallback,
      citations: [],
      actions: [],
      tokenCount: estimateTokens(fallback),
    });
    if (thread.title === "New assistant chat") thread.title = threadTitleFromFirstQuery(trimmed);
    thread.lastMessageAt = new Date();
    await thread.save();
    return {
      userMessage: {
        id: String(userMsg._id),
        role: userMsg.role,
        body: sanitizeUserBodyForChat(userMsg.body),
        actions: [],
        createdAt: userMsg.createdAt.toISOString(),
      },
      assistantMessage: {
        id: String(assistantMsg._id),
        role: assistantMsg.role,
        body: assistantMsg.body,
        citations: [],
        actions: [],
        createdAt: assistantMsg.createdAt.toISOString(),
      },
    };
  }
  const shortHistory = buildContextWindow(history, env.ASSISTANT_CONTEXT_MAX_TOKENS);
  let answer = "";

  if (env.OPENAI_API_KEY) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), env.OPENAI_TIMEOUT_MS * 2);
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
          stream: true,
          messages: promptPayload(audience, trimmed, shortHistory, chunks),
        }),
        signal: ctrl.signal,
      });
      if (resp.ok && resp.body) {
        const decoder = new TextDecoder("utf-8");
        const reader = resp.body.getReader();
        let buffer = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            const trimmedLine = line.trim();
            if (!trimmedLine.startsWith("data: ")) continue;
            const payload = trimmedLine.slice(6);
            if (payload === "[DONE]") continue;
            try {
              const obj = JSON.parse(payload) as { choices?: Array<{ delta?: { content?: string } }> };
              const token = obj.choices?.[0]?.delta?.content;
              if (token) {
                answer += token;
                onToken(token);
              }
            } catch {
              // ignore malformed chunk
            }
          }
        }
      }
    } catch {
      // fallback below
    } finally {
      clearTimeout(timer);
    }
  }

  if (!answer.trim()) {
    const generated = await generateAssistantReply(trimmed, audience, history);
    answer = generated.answer;
    onToken(answer);
  }

  answer = normalizeAssistantAnswer(answer, audience);

  const assistantMsg = await AssistantMessage.create({
    threadId: thread._id,
    ownerUserId,
    ownerRole: normalizeAudience(audience),
    role: "assistant",
    body: answer.trim() || outOfScopeReply(audience),
    citations: chunks.map((c) => ({ sourceId: c.sourceId, title: c.title, score: Number(c.score.toFixed(4)) })),
    actions: [],
    tokenCount: estimateTokens(answer),
  });

  if (thread.title === "New assistant chat") thread.title = threadTitleFromFirstQuery(trimmed);
  thread.lastMessageAt = new Date();
  await thread.save();

  return {
    userMessage: {
      id: String(userMsg._id),
      role: userMsg.role,
      body: sanitizeUserBodyForChat(userMsg.body),
      actions: [],
      createdAt: userMsg.createdAt.toISOString(),
    },
    assistantMessage: {
      id: String(assistantMsg._id),
      role: assistantMsg.role,
      body: assistantMsg.body,
      citations: assistantMsg.citations,
      actions: assistantMsg.actions ?? [],
      createdAt: assistantMsg.createdAt.toISOString(),
    },
  };
}
