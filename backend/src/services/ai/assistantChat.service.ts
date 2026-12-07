import { Types } from "mongoose";
import { parseDate } from "chrono-node";
import { env } from "../../config/env.js";
import { ApiError } from "../../utils/ApiError.js";
import { UserRole, type UserRoleType } from "../../types/roles.js";
import { AssistantThread } from "../../models/AssistantThread.js";
import { AssistantMessage } from "../../models/AssistantMessage.js";
import { answerAdvisorQuestion, shouldBypassQuoteWizard } from "./advisorAnswer.service.js";
import { geocodePlaceQuery, geocodeSpokenPlaceQuery, applyLetterCorrectionToAddress, extractSpokenLetterCue, preferAddressDisplayLabel, buildAddressCorrectionQuery, cleanSpokenAddressText, withSpokenCityContext, looksLikeStreetAddress, looksLikePlaceOrLandmark } from "../addressGeocode.service.js";
import {
  detectCreateQuoteIntent,
  interpretConfirmation,
  landmarkGeocodeSearchQueries,
  normalizeSpokenAddress,
  speakLikeAdvisor,
} from "./shipperAdvisorNlu.service.js";

type Audience = "customer" | "carrier";

type QuoteAdvisorStage =
  | "confirm_start"
  | "collect_pickup_address"
  | "confirm_pickup_address"
  | "collect_delivery_address"
  | "confirm_delivery_address"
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
  type: "open_route_picker" | "open_quote_form" | "open_quote_orchestration" | "voice_control";
  label: string;
  payload?: {
    source: "advisor";
    threadId: string;
    /** Shipper voice: stay silent (no TTS) and keep listening patiently. */
    silent?: boolean;
    /** Spoken nudge if the user stays quiet after a wait request. */
    readyPrompt?: string;
    /** End-of-utterance silence window (ms) while the user looks something up. */
    extendedSilenceMs?: number;
    rawMessage?: string;
    /** Shipper voice mode: create the quote fully server-side (no UI screen). */
    autoCreate?: boolean;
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

function threadTitleFromFirstQuery(query: string): string {
  return query.trim().slice(0, 50);
}

function isGreeting(text: string): boolean {
  const t = text.trim().toLowerCase().replace(/[!?.]+$/g, "");
  return /^(hi|hello|hey|howdy|good\s+(morning|afternoon|evening)|hiya|yo)\b/.test(t) && t.length <= 40;
}

function greetingReply(audience: Audience): string {
  if (audience === "carrier") {
    return "Hello! I'm your carrier logistics advisor. I can help with opportunities, bids, deliveries, and policies. What would you like to work on?";
  }
  return "Hello! I'm your shipper logistics advisor. I can help with shipment quotes, carriers, tracking, and shipper portal questions. How can I help you today?";
}

/** Resolve a pickup/delivery place — voice and spoken addresses use STT-tolerant matching. */
async function resolveAdvisorPlace(
  text: string,
  voiceMode: boolean,
  options?: { excludeLabels?: string[] }
): Promise<{ lat: number; lng: number; label: string } | null> {
  const cleaned = cleanSpokenAddressText(text);
  const useSpokenGeocode =
    voiceMode || looksLikeStreetAddress(cleaned) || looksLikePlaceOrLandmark(text);
  const geocodeOpts = { excludeLabels: options?.excludeLabels };
  if (useSpokenGeocode) {
    let hit = await geocodeSpokenPlaceQuery(text, geocodeOpts);
    if (hit) return hit;

    if (looksLikePlaceOrLandmark(text)) {
      const llmQueries = await landmarkGeocodeSearchQueries(text);
      for (const q of llmQueries) {
        hit = await geocodeSpokenPlaceQuery(q, geocodeOpts);
        if (hit) return hit;
        hit = await geocodeSpokenPlaceQuery(withSpokenCityContext(q), geocodeOpts);
        if (hit) return hit;
      }
    }

    // LLM cleanup only as a second pass — never invent a different city.
    const normalized = await normalizeSpokenAddress(text);
    if (normalized && normalized.toLowerCase() !== text.trim().toLowerCase()) {
      hit = await geocodeSpokenPlaceQuery(normalized, geocodeOpts);
      if (hit) return hit;
      hit = await geocodeSpokenPlaceQuery(withSpokenCityContext(normalized), geocodeOpts);
      if (hit) return hit;
    }
    // Last try: structured city-locked query from the raw utterance.
    const locked = withSpokenCityContext(text);
    if (locked.toLowerCase() !== cleaned.toLowerCase()) {
      hit = await geocodeSpokenPlaceQuery(locked, geocodeOpts);
      if (hit) return hit;
    }
    return null;
  }
  const hit = await geocodePlaceQuery(text);
  if (!hit) return null;
  return { ...hit, label: preferAddressDisplayLabel(text, hit.label) };
}

function spokenCityHint(text: string): string | null {
  const locked = withSpokenCityContext(text);
  const m = locked.match(/,\s*([^,]+),\s*(Ontario|British Columbia|Alberta|Quebec|Canada)/i);
  return m?.[1]?.trim() ?? null;
}

function addressNotFoundPrompt(kind: "pickup" | "delivery", spoken: string, voiceMode: boolean): string {
  const city = spokenCityHint(spoken);
  const landmark = looksLikePlaceOrLandmark(spoken);
  if (voiceMode) {
    if (city && landmark) {
      return `I couldn't find that exact ${kind} place in ${city}. Please say the street number and street name if you have it — for example the main entrance address — plus city and province. Or spell the place name slowly, letter by letter.`;
    }
    if (city) {
      return `I couldn't find that ${kind} street in ${city}. Please say the street number and street name again — speak slowly, or spell the street name letter by letter, then city and province.`;
    }
    return `I could not pin that ${kind} address from what I heard. Please say the street number, street name, city, and province clearly.`;
  }
  return city
    ? `I could not find that ${kind} street in ${city}. Please try a clearer address with city and province.`
    : `I could not find that ${kind} location. Please try a clearer address, for example: Mississauga, ON.`;
}

function formatPickupConfirmLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-CA", {
    weekday: "short",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function isCreateQuoteIntent(text: string): boolean {
  // Whisper often hears "quote" as code / coat / court / quota.
  const t = text
    .trim()
    .toLowerCase()
    .replace(/\b(codes?|coats?|courts?|quotas?)\b/g, "quote");
  // Never treat greetings / tiny utterances as quote intent.
  if (!t || t.length < 8) return false;
  if (/^(hi|hello|hey|howdy|thanks|thank you|bye|goodbye)\b/.test(t) && t.length <= 40) return false;

  if (/\b(help\s+me\s+)?(create|start|make|generate|open)\s+(a\s+|the\s+)?(new\s+)?(shipment\s+)?quote\b/.test(t)) {
    return true;
  }
  if (/\bi\s+want\s+(to\s+)?(create|make|start|generate)\s+(a\s+|the\s+)?(new\s+)?quote\b/.test(t)) {
    return true;
  }
  if (/\b(assist|help)\s+(me\s+)?(in\s+|to\s+|with\s+)?(create|creating|start|starting|make|making)\s+(a\s+|the\s+)?(new\s+)?quote\b/.test(t)) {
    return true;
  }
  if (/\bhelp\s+me\s+with\s+(a\s+|the\s+)?(new\s+)?quote\b/.test(t)) return true;
  if (/\b(creating|create)\s+(a\s+|the\s+)?(new\s+)?(shipment\s+)?quote\b/.test(t)) return true;
  if (/\blet'?s\s+(create|start|make)\s+(a\s+|the\s+)?(new\s+)?quote\b/.test(t)) return true;
  if (/\bneed\s+(a\s+|to\s+(create|get)\s+(a\s+)?)?(new\s+)?quote\b/.test(t)) return true;
  if (!t.includes("quote")) return false;
  // Require an action verb near "quote" — not just mentioning quotes in a question.
  if (/\b(how\s+(do|does|to)|what\s+is|explain|tell\s+me\s+about)\b.*\bquote/.test(t)) return false;
  if (/(create|start|make|generate|open)\s+(a\s+|the\s+)?(new\s+)?quote/.test(t)) return true;
  if (/want\s+to\s+(create|make|generate|start)\s+(a\s+|the\s+)?(new\s+)?quote/.test(t)) return true;
  if (/help\s+me\s+(create|make|generate|start)\s+(a\s+|the\s+)?(new\s+)?quote/.test(t)) return true;
  if (/start\s+(a\s+|the\s+)?(new\s+)?quote/.test(t)) return true;
  if (/\bnew\s+quote\b/.test(t) && /\b(create|start|make|want|need|please|assist|help)\b/.test(t)) return true;
  return false;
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
  return /(reset\s+quote\s+wizard|reset\s+quote|start\s+over|restart\s+quote|cancel\s+(the\s+)?quote)/i.test(text.trim());
}

function isResumeQuoteIntent(text: string): boolean {
  const t = text.trim().toLowerCase();
  return (
    /\b(continue|resume)\b.*\b(quote|shipment|wizard)\b/.test(t) ||
    /\b(back to|return to)\b.*\b(quote|shipment)\b/.test(t) ||
    /\blet'?s continue\b/.test(t) ||
    /^(continue|resume)([.!]?)$/.test(t)
  );
}

/**
 * Mid-quote: shipper asked a portal/logistics question instead of answering the current step.
 * Keep wizard state and let normal chat/FAQ handle the question.
 */
/** User needs a moment — advisor should stay quiet and keep listening (voice only). */
function isUserAskingToWait(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t || t.length < 3) return false;
  if (isYes(t) || isNo(t)) return false;
  return (
    /\b(wait|hold on|hold up|one moment|one sec(ond)?|just a (sec(ond)?|minute|moment)|give me a (sec(ond)?|minute|moment)|hang on|stand by|bear with me)\b/.test(
      t
    ) ||
    /\bplease wait\b/.test(t) ||
    /\b(i('?m| am) (checking|looking|finding|searching|verifying)|let me (check|look|find|verify|confirm)|checking (the )?(address|location|map|details))\b/.test(
      t
    )
  );
}

/** Gate geocoding — do not treat "wait, I'm checking" or filler as an address. */
function isLikelyAddressUtterance(text: string): boolean {
  if (isUserAskingToWait(text)) return false;
  const cleaned = cleanSpokenAddressText(text);
  if (cleaned.length < 8) return false;
  if (looksLikeStreetAddress(cleaned)) return true;
  if (looksLikePlaceOrLandmark(cleaned)) return true;
  if (/\b(street|st|avenue|ave|road|rd|drive|dr|boulevard|blvd|lane|ln|way|court|ct)\b/i.test(cleaned) && /\d/.test(cleaned)) {
    return true;
  }
  if (
    /\b(ontario|on|canada|british columbia|alberta|quebec|bc|ab|qc)\b/i.test(cleaned) &&
    cleaned.length >= 12
  ) {
    return true;
  }
  return false;
}

function voiceReadyPromptForStage(stage: QuoteAdvisorStage | undefined): string {
  if (!stage) return "I'm here whenever you're ready. How can I help?";
  if (stage === "collect_pickup_address" || stage === "confirm_pickup_address") {
    return "Are you ready with the pickup location?";
  }
  if (stage === "collect_delivery_address" || stage === "confirm_delivery_address") {
    return "Are you ready with the delivery location?";
  }
  if (stage === "collect_pickup_at" || stage === "confirm_pickup_at") {
    return "Are you ready with the pickup date and time?";
  }
  if (stage === "collect_shipment_type") return "Are you ready to share the shipment type — FTL or LTL?";
  if (stage === "collect_weight_kg") return "Are you ready with the shipment weight?";
  if (stage === "collect_cargo_description") return "Are you ready with a brief cargo description?";
  if (stage === "collect_urgency_level") return "Are you ready to choose an urgency level?";
  if (stage === "collect_vehicle_type") return "Are you ready with the vehicle type?";
  if (stage === "ready_to_open_quote" || stage === "confirm_start") {
    return "Are you ready to continue with your quote?";
  }
  return "Are you ready to continue?";
}

function makeVoiceWaitResponse(
  threadId: string,
  stage: QuoteAdvisorStage | undefined
): { answer: string; actions: AssistantAction[] } {
  return {
    answer: "Take your time — I'm listening.",
    actions: [
      {
        type: "voice_control",
        label: "Voice listen",
        payload: {
          source: "advisor",
          threadId,
          silent: true,
          readyPrompt: voiceReadyPromptForStage(stage),
          extendedSilenceMs: 3500,
        },
      },
    ],
  };
}

function isSideQuestionDuringQuote(text: string): boolean {
  const t = text.trim();
  if (!t || t.length < 4) return false;
  if (isUserAskingToWait(t)) return false;
  if (isYes(t) || isNo(t) || isThanks(t)) return false;
  if (isShipperQuoteFlowIntent(t) || isResumeQuoteIntent(t) || isResetQuoteWizardIntent(t)) return false;
  if (parseRoutePayload(t) || parsePickupDateTime(t) || parseWeightKg(t) || normalizeUrgencyLevel(t)) return false;
  if (/^\d+[A-Za-z]?\b/.test(t)) return false; // street-number answers
  if (/\?/.test(t)) return true;
  if (/^(how|what|where|when|why|who|which|can you|could you|would you|please explain|tell me|explain|do i|does the|is there)\b/i.test(t)) {
    return true;
  }
  if (
    /\b(portal|dashboard|invoice|invoices|tracking|track(ing)?|approval|password|notification|policy|policies|help center|faq)\b/i.test(
      t
    )
  ) {
    return true;
  }
  return false;
}

function quotePausedHint(stage: QuoteAdvisorStage): string {
  return ` When you're ready to continue your quote, just say "continue quote". Next step: ${nextQuoteWizardPrompt(stage)}`;
}

function withQuotePauseHint(
  answer: string,
  thread: { advisorState?: { flow?: string; stage?: QuoteAdvisorStage } | null }
): string {
  const st = thread.advisorState;
  if (!st || st.flow !== "create_quote" || !st.stage) return answer;
  if (/continue quote/i.test(answer)) return answer;
  return `${answer.trim()}${quotePausedHint(st.stage)}`;
}

function isYes(text: string): boolean {
  const t = text.trim().toLowerCase();
  // Voice replies often continue after yes: "Yes, I want to create a quote"
  return /^(yes|y|yeah|yep|yup|correct|confirm|ok|okay|sure|right|please|go ahead)\b/.test(t);
}

function isNo(text: string): boolean {
  const t = text.trim().toLowerCase();
  return /^(no|n|nope|wrong|change|edit|not correct|incorrect)\b/.test(t);
}

function isThanks(text: string): boolean {
  return /\b(thanks|thank you|thankyou|thx)\b/i.test(text.trim());
}

/** Soft yes during confirm steps — "thank you" / "perfect" should not trap the wizard. */
function isSoftConfirmYes(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (isYes(t) || isThanks(t)) return true;
  if (/\b(this|that)\s+(is\s+)?correct\b/.test(t) && !/\b(not|no)\b/.test(t)) return true;
  if (/\byes\b/.test(t) && /\b(correct|right|said yes|i said)\b/.test(t)) return true;
  return /^(perfect|great|good|fine|alright|all right|that'?s (it|fine|good|correct|right)|sounds good|looks good)\b/.test(t);
}

function isContinueQuoteIntent(text: string): boolean {
  const t = text.trim().toLowerCase();
  return (
    /\b(continue|resume)\b.*\b(quote|shipment)\b/.test(t) ||
    /\blet'?s continue\b/.test(t) ||
    /^(continue|resume)([.!]?)$/.test(t)
  );
}

/** Questions about the quote steps themselves (not portal FAQ) — stay inside the wizard. */
function isQuoteProcessQuestion(text: string): boolean {
  const t = text.trim().toLowerCase();
  return (
    /\b(delivery date|pickup date|date of (the )?(delivery|pickup)|delivery time|pickup time)\b/.test(t) ||
    /\b(shipment type|ftl|ltl|weight|cargo|urgency|vehicle type|load type|type of shipment|load of shipment)\b/.test(t) ||
    /\byou (have |did )?(not|never) asked\b/.test(t) ||
    /\bwhy (didn'?t|did not|haven'?t) you ask\b/.test(t) ||
    /\bwhat about (the )?(date|time|weight|type|vehicle|urgency|cargo)\b/.test(t)
  );
}

function parsePickupDateTime(input: string): Date | null {
  const normalized = input
    .trim()
    .replace(/\s*:\s*/g, ":")
    .replace(/\s+/g, " ");
  if (!normalized) return null;

  // Require a real date/time cue — never invent a pickup time from "yes", addresses, or casual words.
  const hasTimeCue =
    /\b(\d{1,2}:\d{2}\s*(am|pm)?|\d{1,2}\s*(am|pm)|o'?clock|noon|midnight|morning|afternoon|evening)\b/i.test(
      normalized
    );
  const hasDateCue =
    /\b(today|tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december|\d{1,2}[\/\-]\d{1,2}([\/\-]\d{2,4})?|\d{4}-\d{2}-\d{2})\b/i.test(
      normalized
    );
  if (!hasTimeCue && !hasDateCue) return null;

  // forwardDate: spoken "Friday" / "the 3rd" should land in the future.
  const d = parseDate(normalized, new Date(), { forwardDate: true });
  if (!d || Number.isNaN(d.getTime())) return null;

  const hm = normalized.match(/\b(\d{1,2}):(\d{2})\s*(am|pm)\b/i);
  const hSpace = normalized.match(/\b(\d{1,2})\s+(\d{2})\s*(am|pm)\b/i);
  const hOnly = normalized.match(/\b(\d{1,2})\s*(am|pm)\b/i);
  if (hm) {
    let hour = Number(hm[1]);
    const minute = Number(hm[2]);
    const meridian = hm[3]!.toLowerCase();
    if (minute >= 0 && minute <= 59 && hour >= 1 && hour <= 12) {
      if (meridian === "pm" && hour < 12) hour += 12;
      if (meridian === "am" && hour === 12) hour = 0;
      d.setHours(hour, minute, 0, 0);
    }
  } else if (hSpace) {
    let hour = Number(hSpace[1]);
    const minute = Number(hSpace[2]);
    const meridian = hSpace[3]!.toLowerCase();
    if (minute >= 0 && minute <= 59 && hour >= 1 && hour <= 12) {
      if (meridian === "pm" && hour < 12) hour += 12;
      if (meridian === "am" && hour === 12) hour = 0;
      d.setHours(hour, minute, 0, 0);
    }
  } else if (hOnly) {
    let hour = Number(hOnly[1]);
    const meridian = hOnly[2]!.toLowerCase();
    if (hour >= 1 && hour <= 12) {
      if (meridian === "pm" && hour < 12) hour += 12;
      if (meridian === "am" && hour === 12) hour = 0;
      d.setHours(hour, 0, 0, 0);
    }
  }
  if (d.getTime() < Date.now() + 60_000) return null;
  return d;
}

function parseWeightKg(input: string): number | null {
  const t = input.trim().toLowerCase();
  // Prefer explicit weight phrasing so dates/addresses with numbers are not treated as kg.
  const explicit =
    t.match(/(\d+(?:\.\d+)?)\s*(kg|kgs|kilograms?|pounds?|lbs?)\b/i) ||
    t.match(/\b(weight|weighs?|about|around|approximately)\s*(is\s*|of\s*)?(\d+(?:\.\d+)?)/i);
  const raw = explicit ? Number(explicit[1] && /^\d/.test(explicit[1]) ? explicit[1] : explicit[3]) : null;
  if (raw != null && Number.isFinite(raw) && raw > 0 && raw <= 100_000) {
    if (/\b(lb|lbs|pounds?)\b/i.test(t)) return Math.round(raw * 0.453592);
    return raw;
  }
  // Bare number only when the whole utterance is basically the number (e.g. "1250").
  const bare = t.match(/^(\d+(?:\.\d+)?)\s*(kg|kgs|kilograms?)?\.?$/i);
  if (!bare) return null;
  const n = Number(bare[1]);
  if (!Number.isFinite(n) || n <= 0 || n > 100000) return null;
  return n;
}

function normalizeShipmentType(input: string): string | null {
  const t = input
    .trim()
    .toLowerCase()
    .replace(/[.,!?]/g, " ")
    // STT often hears FTL as FTN / FTM / full tee el.
    .replace(/\b(ftn|ftm|f\s*t\s*l|full\s*tee\s*el)\b/g, "ftl")
    .replace(/\b(ltn|l\s*t\s*l)\b/g, "ltl");
  if (/\b(ftl|full\s*truck|full\s*load)\b/.test(t)) return "FTL";
  if (/\b(ltl|less\s*than\s*truck|partial\s*load)\b/.test(t)) return "LTL";
  if (/\b(reefer|refrigerat)/.test(t)) return "Reefer";
  if (/\b(container|intermodal)\b/.test(t)) return "Container";
  // Do not accept free-text fillers like "it's a ftn" as a shipment type.
  return null;
}

function normalizeVehicleType(input: string): string | null {
  const t = input.trim().toLowerCase().replace(/[.,!?]/g, " ");
  if (/\b(dry\s*van|van)\b/.test(t)) return "Dry Van";
  if (/\b(flatbed|flat\s*bed)\b/.test(t)) return "Flatbed";
  if (/\b(reefer|refrigerat)/.test(t)) return "Reefer";
  if (/\b(box\s*truck|straight\s*truck)\b/.test(t)) return "Box Truck";
  if (t.length >= 2 && t.length <= 40 && !/^(yes|no|ok|okay|sure|right)\b/.test(t)) {
    return input.trim().slice(0, 120);
  }
  return null;
}

function normalizeUrgencyLevel(input: string): "low" | "normal" | "high" | "critical" | null {
  const txt = input.trim().toLowerCase().replace(/[.,!?]/g, " ");
  // Exact single-word answers
  if (["low", "normal", "high", "critical"].includes(txt.trim())) {
    return txt.trim() as "low" | "normal" | "high" | "critical";
  }
  // Spoken answers: "normal shipment is normal", "I said normal", "yes normal", "urgency is high"
  if (/\b(critical|asap|emergency|highest)\b/.test(txt)) return "critical";
  if (/\b(high|urgent|rush|priority)\b/.test(txt)) return "high";
  if (/\b(low|not\s+urgent|no\s+rush|whenever)\b/.test(txt)) return "low";
  if (/\b(normal|regular|standard|usual|medium|moderate)\b/.test(txt)) return "normal";
  return null;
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

function nextQuoteWizardPrompt(stage: QuoteAdvisorStage, voiceMode = false): string {
  if (stage === "confirm_start") {
    return voiceMode
      ? "Would you like me to start a new shipment quote? Please say yes or no."
      : "Would you like me to start a new shipment quote? Please say yes or no.";
  }
  if (stage === "collect_pickup_address") {
    return voiceMode
      ? "What's the pickup location? You can say a full street address with number, city, and province — or a place name like a mall or shopping centre plus city and province."
      : "What is the full pickup address or place? For example: 100 King St W, Toronto, ON — or Bramalea City Centre, Brampton, ON.";
  }
  if (stage === "confirm_pickup_address") {
    return "Please confirm the pickup address: say yes if correct, or no to change it.";
  }
  if (stage === "collect_delivery_address") {
    return voiceMode
      ? "What's the delivery address? Street number, street name, city, and province please."
      : "What is the full delivery address or city? For example: Mississauga, ON.";
  }
  if (stage === "confirm_delivery_address") {
    return "Please confirm the delivery address: say yes if correct, or no to change it.";
  }
  if (stage === "collect_route_map") return "Please select pickup and delivery points from the map action.";
  if (stage === "collect_pickup_at") {
    return voiceMode
      ? "When should the carrier pick up? Please say the date and time — for example, tomorrow at 3 PM."
      : "On what date and time do you want carrier pickup?";
  }
  if (stage === "confirm_pickup_at") {
    return "Please confirm that pickup date and time: say yes if correct, or no to change it.";
  }
  if (stage === "collect_weight_kg") {
    return voiceMode
      ? "What's the shipment weight? You can say kilograms or pounds — for example, 1000 kilograms."
      : "What is the shipment weight? (example: 1000 kg or 2200 lbs)";
  }
  if (stage === "collect_shipment_type") {
    return voiceMode
      ? "Is this FTL or LTL? You can also say reefer if it needs refrigeration."
      : "What is the shipment type? (example: FTL, Reefer, LTL)";
  }
  if (stage === "collect_vehicle_type") {
    return voiceMode
      ? "What vehicle do you need — dry van, flatbed, or reefer?"
      : "What vehicle type do you need? (example: Dry Van, Flatbed)";
  }
  if (stage === "collect_urgency_level") {
    return voiceMode
      ? "How urgent is this — low, normal, high, or critical?"
      : "What is the urgency level? (low, normal, high, critical)";
  }
  if (stage === "collect_cargo_description") {
    return voiceMode
      ? "Briefly, what is the cargo? A short description is fine."
      : "Please provide cargo description for the quote.";
  }
  return "Ready to open quote form.";
}

function buildCollectedQuoteSummary(state: {
  pickupArea?: string | null;
  deliveryArea?: string | null;
  pickupAtIso?: string | null;
  weightKg?: number | null;
  shipmentType?: string | null;
  vehicleType?: string | null;
  urgencyLevel?: string | null;
  cargoDescription?: string | null;
}): string {
  const parts = [
    state.pickupArea ? `Pickup: ${state.pickupArea}` : null,
    state.deliveryArea ? `Delivery: ${state.deliveryArea}` : null,
    state.pickupAtIso ? `Pickup at: ${new Date(state.pickupAtIso).toLocaleString()}` : null,
    state.shipmentType ? `Shipment type: ${state.shipmentType}` : null,
    state.weightKg != null ? `Weight: ${state.weightKg} kg` : null,
    state.cargoDescription ? `Cargo: ${state.cargoDescription}` : null,
    state.urgencyLevel ? `Urgency: ${state.urgencyLevel}` : null,
    state.vehicleType ? `Vehicle: ${state.vehicleType}` : null,
  ].filter(Boolean);
  return parts.join(". ");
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

/** Cheap gate so we only spend an LLM call when the message plausibly asks for a quote. */
function mightBeQuoteIntent(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t || t.length > 300) return false;
  return /\b(quote|quotes|quota|code|coat|court|shipment|ship|shipping|freight|cargo|load|pallet|pallets|move|transport|haul|deliver|pickup|price|pricing|rate)\b/.test(
    t
  );
}

async function maybeHandleQuoteAdvisorWizard(
  thread: InstanceType<typeof AssistantThread>,
  audience: Audience,
  message: string,
  voiceMode = false
): Promise<{ answer: string; actions: AssistantAction[] } | null> {
  const hadStateBefore = Boolean(thread.advisorState);
  const out = await runQuoteWizardStep(thread, audience, message, voiceMode);
  if (!out) return null;
  // Voice: skip the extra LLM rewrite so tokens can stream (and TTS can start) immediately.
  if (voiceMode) return out;
  const answer = await speakLikeAdvisor({
    userText: message,
    draftAnswer: out.answer,
    isFirstQuoteTurn: !hadStateBefore,
  });
  return { ...out, answer };
}

async function runQuoteWizardStep(
  thread: InstanceType<typeof AssistantThread>,
  audience: Audience,
  message: string,
  voiceMode = false
): Promise<{ answer: string; actions: AssistantAction[] } | null> {
  if (audience !== "customer") return null;
  const text = message.trim();
  if (await shouldBypassQuoteWizard(text)) return null;
  const routeFromPayload = parseRoutePayload(text);
  let state = thread.advisorState ?? null;
  let createIntent = isShipperQuoteFlowIntent(text);
  // Only call the LLM classifier when there is no active wizard and the text is a plausible quote ask —
  // never for greetings or tiny messages.
  if (!createIntent && !state && mightBeQuoteIntent(text) && text.length >= 10 && !isGreeting(text)) {
    createIntent = (await detectCreateQuoteIntent(text)) === true;
  }

  if (!state && thread.pendingQuoteMessage && isQuoteRequestSupplement(text)) {
    thread.pendingQuoteMessage = `${thread.pendingQuoteMessage.trim()}\n${text.trim()}`;
    state = initQuoteAdvisorState();
    state.stage = "collect_pickup_address";
    thread.advisorState = state;
    await thread.save();
    return {
      answer: `Thanks, I noted that. Let's build your quote. ${nextQuoteWizardPrompt("collect_pickup_address")}`,
      actions: [],
    };
  }

  // Explicit create-quote intent: start fresh only when idle / finished / user asked for a *new* quote.
  if (createIntent) {
    const wantsBrandNew =
      !state ||
      state.flow !== "create_quote" ||
      state.stage === "ready_to_open_quote" ||
      state.stage === "confirm_start" ||
      /\bnew\s+quote\b/i.test(text);
    if (wantsBrandNew) {
      state = initQuoteAdvisorState();
      state.stage = "collect_pickup_address";
      thread.advisorState = state;
      thread.pendingQuoteMessage = text;
      await thread.save();
      return {
        answer: `Sure — I'll help you create a new shipment quote. ${nextQuoteWizardPrompt("collect_pickup_address", voiceMode)}`,
        actions: [],
      };
    }
    // wantsBrandNew is false only when an in-progress create_quote state exists.
    const activeStage = state!.stage;
    return {
      answer: `We're already working on your quote. ${nextQuoteWizardPrompt(activeStage, voiceMode)}`,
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
      answer: voiceMode
        ? `Route is set. Delivery date and time are calculated automatically from distance. ${nextQuoteWizardPrompt("collect_pickup_at", true)}`
        : `Route selected (${routeFromPayload.pickupArea} -> ${routeFromPayload.deliveryArea}). Delivery ETA is calculated automatically. ${nextQuoteWizardPrompt("collect_pickup_at")}`,
      actions: [],
    };
  }
  if (!state) {
    return null;
  }
  if (state.flow !== "create_quote") return null;

  // Voice: user asked for a moment — stay silent, keep listening, nudge later if still quiet.
  if (voiceMode && isUserAskingToWait(text)) {
    return makeVoiceWaitResponse(String(thread._id), state.stage);
  }

  // Quote-process questions stay in the wizard (never dump to free-form LLM).
  if (isQuoteProcessQuestion(text)) {
    const t = text.toLowerCase();
    if (/\bdelivery (date|time)\b|\bdate of (the )?delivery\b/.test(t)) {
      if (state.stage === "confirm_delivery_address" && state.deliveryArea) {
        state.stage = "collect_pickup_at";
        thread.advisorState = state;
        await thread.save();
        return {
          answer: voiceMode
            ? `Good question — you don't enter a delivery date. We calculate it automatically from driving distance after pickup time is set. ${nextQuoteWizardPrompt("collect_pickup_at", true)}`
            : `Delivery date/time is calculated automatically from distance after pickup time is set. ${nextQuoteWizardPrompt("collect_pickup_at")}`,
          actions: [],
        };
      }
      return {
        answer: `You don't need a delivery date — it's calculated automatically from distance once pickup time is set. ${nextQuoteWizardPrompt(state.stage, voiceMode)}`,
        actions: [],
      };
    }
    if (/\bpickup (date|time)\b|\bdate of (the )?pickup\b/.test(t)) {
      if (state.deliveryArea && (state.stage === "confirm_delivery_address" || !state.pickupAtIso)) {
        state.stage = "collect_pickup_at";
        thread.advisorState = state;
        await thread.save();
      }
      return {
        answer: `Yes — I need your pickup date and time. ${nextQuoteWizardPrompt(state.stage === "collect_pickup_at" || state.stage === "confirm_pickup_at" ? state.stage : "collect_pickup_at", voiceMode)}`,
        actions: [],
      };
    }
    if (/\b(shipment type|ftl|ltl|load type|weight|cargo|urgency|vehicle)\b/.test(t)) {
      return {
        answer: `I'll collect that in order — same as the quote form. Right now: ${nextQuoteWizardPrompt(state.stage, voiceMode)}`,
        actions: [],
      };
    }
    return {
      answer: `Let's continue the quote step by step. ${nextQuoteWizardPrompt(state.stage, voiceMode)}`,
      actions: [],
    };
  }

  // Mid-quote portal/FAQ side question: keep wizard state, fall through to normal chat.
  if (isSideQuestionDuringQuote(text) && !routeFromPayload) {
    return null;
  }

  if (isResumeQuoteIntent(text) || isContinueQuoteIntent(text)) {
    const summary = buildCollectedQuoteSummary(state);
    const progress = summary ? ` Here's what I have so far: ${summary}.` : "";
    return {
      answer: `Of course — let's continue your quote.${progress} ${nextQuoteWizardPrompt(state.stage, voiceMode)}`,
      actions: [],
    };
  }

  if (state.stage === "ready_to_open_quote" && isThanks(text)) {
    thread.advisorState = null;
    thread.pendingQuoteMessage = null;
    await thread.save();
    return {
      answer: "You're welcome. If you have any question about the shipper portal or logistics, I'm happy to help.",
      actions: [],
    };
  }
  if (isResetQuoteWizardIntent(text)) {
    thread.advisorState = null;
    thread.pendingQuoteMessage = null;
    await thread.save();
    return {
      answer: "Okay, I've cancelled the in-progress quote. If you have any shipper portal or logistics question, I'm happy to help — or say when you'd like to create a new quote.",
      actions: [],
    };
  }

  if (state.stage === "confirm_start") {
    const decision = await interpretConfirmation(text, "Do you want to create a new shipment quote?");
    if (decision === "no") {
      thread.advisorState = null;
      thread.pendingQuoteMessage = null;
      await thread.save();
      return {
        answer: "No problem — I have not started a quote. If you have any question about the shipper portal or logistics, I'm happy to help.",
        actions: [],
      };
    }
    if (decision === "unclear") {
      if (isQuoteRequestSupplement(text)) {
        thread.pendingQuoteMessage = `${(thread.pendingQuoteMessage ?? "").trim()}\n${text.trim()}`.trim();
        await thread.save();
        return {
          answer: `Noted that detail. ${nextQuoteWizardPrompt("confirm_start")}`,
          actions: [],
        };
      }
      // Don't trap the user — leave quote mode and let normal chat answer.
      return null;
    }
    state.stage = "collect_pickup_address";
    thread.advisorState = state;
    await thread.save();
    return {
      answer: `Sure, let's set up a new shipment. I'll ask a few quick questions. ${nextQuoteWizardPrompt("collect_pickup_address")}`,
      actions: [],
    };
  }

  if (state.stage === "collect_pickup_address") {
    if (text.length < 3) {
      return { answer: "Please share a fuller pickup address or city name.", actions: [] };
    }
    if (voiceMode && !isLikelyAddressUtterance(text)) {
      return {
        answer: `No problem — take your time. When you're ready, please say the full pickup address with street number, city, and province.`,
        actions: [
          {
            type: "voice_control",
            label: "Voice listen",
            payload: {
              source: "advisor",
              threadId: String(thread._id),
              silent: false,
              readyPrompt: voiceReadyPromptForStage("collect_pickup_address"),
              extendedSilenceMs: 3500,
            },
          },
        ],
      };
    }
    const geo = await resolveAdvisorPlace(text, voiceMode);
    if (!geo) {
      return {
        answer: addressNotFoundPrompt("pickup", text, voiceMode),
        actions: [],
      };
    }
    state.pickup = { lat: geo.lat, lng: geo.lng };
    state.pickupArea = geo.label;
    state.stage = "confirm_pickup_address";
    thread.advisorState = state;
    await thread.save();
    return {
      answer: `I found pickup as: ${geo.label}. Is this correct? Please say yes or no.`,
      actions: [],
    };
  }

  if (state.stage === "confirm_pickup_address") {
    const softYes = isSoftConfirmYes(text);
    const decision = softYes
      ? "yes"
      : await interpretConfirmation(text, `Is the pickup location ${state.pickupArea ?? "the address I found"} correct?`);

    const rejectedLabel = decision === "no" ? state.pickupArea?.trim() || null : null;
    const geocodeExclude = rejectedLabel ? { excludeLabels: [rejectedLabel] } : undefined;

    // Any correction utterance with a street/number — including "unclear" soft corrections —
    // must re-geocode. Do not keep repeating a city-only label.
    if (decision === "no" || decision === "unclear") {
      const correctedFromLabel =
        state.pickupArea && extractSpokenLetterCue(text)
          ? applyLetterCorrectionToAddress(state.pickupArea, text)
          : null;
      const correctionQuery =
        correctedFromLabel ||
        buildAddressCorrectionQuery(text, state.pickupArea) ||
        cleanSpokenAddressText(text).replace(/^(no|nope|nah|not\s+correct|wrong|incorrect)\b[,.\s]*/i, "").trim() ||
        (decision === "no" && text.length > 12 ? text : null);
      if (correctionQuery && correctionQuery.length >= 5) {
        const geo = await resolveAdvisorPlace(correctionQuery, voiceMode, geocodeExclude);
        if (geo) {
          state.pickup = { lat: geo.lat, lng: geo.lng };
          state.pickupArea = geo.label;
          state.stage = "confirm_pickup_address";
          thread.advisorState = state;
          await thread.save();
          return {
            answer: `Thanks — I updated pickup to: ${geo.label}. Is this correct now? Please say yes or no.`,
            actions: [],
          };
        }
        if (decision === "no") {
          state.pickup = null;
          state.pickupArea = null;
          state.stage = "collect_pickup_address";
          thread.advisorState = state;
          await thread.save();
          return {
            answer: addressNotFoundPrompt("pickup", correctionQuery, voiceMode),
            actions: [],
          };
        }
      }
    }

    if (decision === "no") {
      state.pickup = null;
      state.pickupArea = null;
      state.stage = "collect_pickup_address";
      thread.advisorState = state;
      await thread.save();
      return {
        answer: voiceMode
          ? "No problem. Please say the full pickup address again — street number, street name, city, and province."
          : `No problem. ${nextQuoteWizardPrompt("collect_pickup_address")}`,
        actions: [],
      };
    }
    if (decision === "unclear") {
      return {
        answer: `I have pickup as ${state.pickupArea ?? "that address"}. Is that right? Please say yes or no.`,
        actions: [],
      };
    }
    state.stage = "collect_delivery_address";
    thread.advisorState = state;
    await thread.save();
    return {
      answer: voiceMode
        ? `Pickup is confirmed. ${nextQuoteWizardPrompt("collect_delivery_address", true)}`
        : `Pickup confirmed. ${nextQuoteWizardPrompt("collect_delivery_address")}`,
      actions: [],
    };
  }

  if (state.stage === "collect_delivery_address") {
    if (text.length < 3) {
      return { answer: "Please share a fuller delivery address or city name.", actions: [] };
    }
    if (voiceMode && !isLikelyAddressUtterance(text)) {
      return {
        answer: `No problem — take your time. When you're ready, please say the full delivery address with street number, city, and province.`,
        actions: [
          {
            type: "voice_control",
            label: "Voice listen",
            payload: {
              source: "advisor",
              threadId: String(thread._id),
              silent: false,
              readyPrompt: voiceReadyPromptForStage("collect_delivery_address"),
              extendedSilenceMs: 3500,
            },
          },
        ],
      };
    }
    const geo = await resolveAdvisorPlace(text, voiceMode);
    if (!geo) {
      return {
        answer: addressNotFoundPrompt("delivery", text, voiceMode),
        actions: [],
      };
    }
    state.delivery = { lat: geo.lat, lng: geo.lng };
    state.deliveryArea = geo.label;
    state.stage = "confirm_delivery_address";
    thread.advisorState = state;
    await thread.save();
    return {
      answer: `I found delivery as: ${geo.label}. Is this correct? Please say yes or no.`,
      actions: [],
    };
  }

  if (state.stage === "confirm_delivery_address") {
    const softYes = isSoftConfirmYes(text);
    const decision = softYes
      ? "yes"
      : await interpretConfirmation(text, `Is the delivery location ${state.deliveryArea ?? "the address I found"} correct?`);

    if (decision === "no" || decision === "unclear") {
      const correctedFromLabel =
        state.deliveryArea && extractSpokenLetterCue(text)
          ? applyLetterCorrectionToAddress(state.deliveryArea, text)
          : null;
      const rejectedLabel = decision === "no" ? state.deliveryArea?.trim() || null : null;
      const geocodeExclude = rejectedLabel ? { excludeLabels: [rejectedLabel] } : undefined;
      const correctionQuery =
        correctedFromLabel ||
        buildAddressCorrectionQuery(text, state.deliveryArea) ||
        cleanSpokenAddressText(text).replace(/^(no|nope|nah|not\s+correct|wrong|incorrect)\b[,.\s]*/i, "").trim() ||
        (decision === "no" && text.length > 12 ? text : null);
      if (correctionQuery && correctionQuery.length >= 5) {
        const geo = await resolveAdvisorPlace(correctionQuery, voiceMode, geocodeExclude);
        if (geo) {
          state.delivery = { lat: geo.lat, lng: geo.lng };
          state.deliveryArea = geo.label;
          state.stage = "confirm_delivery_address";
          thread.advisorState = state;
          await thread.save();
          return {
            answer: `Thanks — I updated delivery to: ${geo.label}. Is this correct now? Please say yes or no.`,
            actions: [],
          };
        }
        if (decision === "no") {
          state.delivery = null;
          state.deliveryArea = null;
          state.stage = "collect_delivery_address";
          thread.advisorState = state;
          await thread.save();
          return {
            answer: addressNotFoundPrompt("delivery", correctionQuery, voiceMode),
            actions: [],
          };
        }
      }
    }

    if (decision === "no") {
      state.delivery = null;
      state.deliveryArea = null;
      state.stage = "collect_delivery_address";
      thread.advisorState = state;
      await thread.save();
      return {
        answer: voiceMode
          ? "No problem. Please say the delivery street number, street name, city, and province clearly."
          : `No problem. ${nextQuoteWizardPrompt("collect_delivery_address")}`,
        actions: [],
      };
    }
    if (decision === "unclear") {
      return {
        answer: `I have delivery as ${state.deliveryArea ?? "that address"}. Is that right? Please say yes or no.`,
        actions: [],
      };
    }
    state.stage = "collect_pickup_at";
    thread.advisorState = state;
    await thread.save();
    return {
      answer: voiceMode
        ? `Delivery is confirmed. Delivery date and time will be calculated automatically from distance — you only need pickup time. ${nextQuoteWizardPrompt("collect_pickup_at", true)}`
        : `Delivery confirmed. Delivery ETA is calculated automatically from distance. ${nextQuoteWizardPrompt("collect_pickup_at")}`,
      actions: [],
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
        answer: voiceMode
          ? "I still need a pickup date and time. Please say something like tomorrow at 3 PM, or July 28 at 9 AM."
          : "Pickup date/time must be in the future. Please provide like '26 April 2027 at 9:00 AM' or '2027-04-26 09:00'.",
        actions: [],
      };
    }
    state.pendingPickupAtIso = parsed.toISOString();
    state.stage = "confirm_pickup_at";
    thread.advisorState = state;
    await thread.save();
    const label = formatPickupConfirmLabel(state.pendingPickupAtIso);
    return {
      answer: voiceMode
        ? `Got it — pickup at ${label}. Is that correct? Please say yes or no.`
        : `I understood pickup as ${label}. Is this correct? (yes/no)`,
      actions: [],
    };
  }

  if (state.stage === "confirm_pickup_at") {
    const pendingLabel = state.pendingPickupAtIso
      ? formatPickupConfirmLabel(state.pendingPickupAtIso)
      : "that pickup time";
    const softYes = isSoftConfirmYes(text);
    const decision = softYes
      ? "yes"
      : await interpretConfirmation(text, `Is pickup at ${pendingLabel} correct?`);
    if (decision === "no") {
      state.pendingPickupAtIso = null;
      state.stage = "collect_pickup_at";
      thread.advisorState = state;
      await thread.save();
      return {
        answer: voiceMode
          ? "No problem. When should the carrier pick up? Please say the date and time."
          : "No problem. What date and time should the carrier pick up?",
        actions: [],
      };
    }
    if (decision === "unclear") {
      // If they spoke a new datetime instead of yes/no, accept the reparse.
      const reparsed = parsePickupDateTime(text);
      if (reparsed && state.pendingPickupAtIso) {
        const prev = new Date(state.pendingPickupAtIso);
        const sameDay =
          reparsed.getFullYear() === prev.getFullYear() &&
          reparsed.getMonth() === prev.getMonth() &&
          reparsed.getDate() === prev.getDate();
        const hasExplicitTime =
          /\b(\d{1,2}:\d{2}\s*(am|pm)?|\d{1,2}\s*(am|pm)|noon|midnight|o'?clock)\b/i.test(text);
        // "it's second August" confirming the date — keep the original time, treat as yes.
        if (sameDay && !hasExplicitTime) {
          state.pickupAtIso = state.pendingPickupAtIso;
          state.pendingPickupAtIso = null;
          state.stage = "collect_shipment_type";
          thread.advisorState = state;
          await thread.save();
          return {
            answer: voiceMode
              ? `Pickup time saved. ${nextQuoteWizardPrompt("collect_shipment_type", true)}`
              : `Pickup date/time set. ${nextQuoteWizardPrompt("collect_shipment_type")}`,
            actions: [],
          };
        }
      }
      if (reparsed) {
        const hasExplicitTime =
          /\b(\d{1,2}:\d{2}\s*(am|pm)?|\d{1,2}\s*(am|pm)|noon|midnight|o'?clock)\b/i.test(text);
        if (!hasExplicitTime && state.pendingPickupAtIso) {
          const prev = new Date(state.pendingPickupAtIso);
          reparsed.setHours(prev.getHours(), prev.getMinutes(), 0, 0);
        }
        state.pendingPickupAtIso = reparsed.toISOString();
        thread.advisorState = state;
        await thread.save();
        const label = formatPickupConfirmLabel(state.pendingPickupAtIso);
        return {
          answer: voiceMode
            ? `Got it — pickup at ${label}. Is that correct? Please say yes or no.`
            : `I understood pickup as ${label}. Is this correct? (yes/no)`,
          actions: [],
        };
      }
      return {
        answer: voiceMode
          ? `I have pickup at ${pendingLabel}. Is that right? Please say yes or no.`
          : `I have pickup at ${pendingLabel}. Is that right?`,
        actions: [],
      };
    }
    state.pickupAtIso = state.pendingPickupAtIso ?? null;
    state.pendingPickupAtIso = null;
    state.stage = "collect_shipment_type";
    thread.advisorState = state;
    await thread.save();
    return {
      answer: voiceMode
        ? `Pickup time saved. ${nextQuoteWizardPrompt("collect_shipment_type", true)}`
        : `Pickup date/time set. ${nextQuoteWizardPrompt("collect_shipment_type")}`,
      actions: [],
    };
  }

  if (state.stage === "collect_shipment_type") {
    const shipmentType = normalizeShipmentType(text);
    if (!shipmentType) {
      return {
        answer: voiceMode
          ? "Please say the shipment type — FTL, LTL, or reefer."
          : "Please provide shipment type (FTL, LTL, Reefer, etc.).",
        actions: [],
      };
    }
    state.shipmentType = shipmentType;
    state.stage = "collect_weight_kg";
    thread.advisorState = state;
    await thread.save();
    return {
      answer: voiceMode
        ? `Shipment type is ${shipmentType}. ${nextQuoteWizardPrompt("collect_weight_kg", true)}`
        : `Shipment type set to ${shipmentType}. ${nextQuoteWizardPrompt("collect_weight_kg")}`,
      actions: [],
    };
  }

  if (state.stage === "collect_weight_kg") {
    const weight = parseWeightKg(text);
    if (!weight) {
      return {
        answer: voiceMode
          ? "Please say the weight in kilograms — for example, 1250 kilograms."
          : "Please provide a valid weight in kg (example: 1000).",
        actions: [],
      };
    }
    state.weightKg = weight;
    state.stage = "collect_cargo_description";
    thread.advisorState = state;
    await thread.save();
    return {
      answer: voiceMode
        ? `Weight saved at ${weight} kilograms. ${nextQuoteWizardPrompt("collect_cargo_description", true)}`
        : `Weight set to ${weight} kg. ${nextQuoteWizardPrompt("collect_cargo_description")}`,
      actions: [],
    };
  }

  if (state.stage === "collect_cargo_description") {
    if (text.length < 3) {
      return {
        answer: voiceMode
          ? "Please give a short cargo description — for example, palletized electronics or general freight."
          : "Please add a bit more detail for cargo description.",
        actions: [],
      };
    }
    if (
      /\b(provide|give|tell|share|send).{0,40}\b(later|at pickup|at the pickup|when (you|they) (arrive|pick)|on site|onsite)\b/i.test(
        text
      ) ||
      /\b(i('?ll| will) provide)\b/i.test(text)
    ) {
      return {
        answer: voiceMode
          ? "I still need a short cargo description for the quote — even one or two words is fine, like general freight or palletized goods."
          : "Please provide a short cargo description now (example: general freight). You can refine details later if needed.",
        actions: [],
      };
    }
    state.cargoDescription = text.slice(0, 2000);
    state.stage = "collect_urgency_level";
    thread.advisorState = state;
    await thread.save();
    return {
      answer: voiceMode
        ? `Cargo noted. ${nextQuoteWizardPrompt("collect_urgency_level", true)}`
        : `Cargo description saved. ${nextQuoteWizardPrompt("collect_urgency_level")}`,
      actions: [],
    };
  }

  if (state.stage === "collect_urgency_level") {
    const urgency = normalizeUrgencyLevel(text);
    if (!urgency) {
      return {
        answer: voiceMode
          ? "Please say one urgency level: low, normal, high, or critical."
          : "Urgency must be one of: low, normal, high, critical.",
        actions: [],
      };
    }
    state.urgencyLevel = urgency;
    state.stage = "collect_vehicle_type";
    thread.advisorState = state;
    await thread.save();
    return {
      answer: voiceMode
        ? `Urgency is ${urgency}. ${nextQuoteWizardPrompt("collect_vehicle_type", true)}`
        : `Urgency set to ${urgency}. ${nextQuoteWizardPrompt("collect_vehicle_type")}`,
      actions: [],
    };
  }

  if (state.stage === "collect_vehicle_type") {
    const vehicleType = normalizeVehicleType(text);
    if (!vehicleType) {
      return {
        answer: voiceMode
          ? "Please say the vehicle type — dry van, flatbed, or reefer."
          : "Please provide vehicle type (Dry Van, Flatbed, etc.).",
        actions: [],
      };
    }
    state.vehicleType = vehicleType;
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
      const missingStage =
        !state.shipmentType
          ? "collect_shipment_type"
          : !state.weightKg
            ? "collect_weight_kg"
            : !state.cargoDescription
              ? "collect_cargo_description"
              : !state.urgencyLevel
                ? "collect_urgency_level"
                : !state.pickupAtIso
                  ? "collect_pickup_at"
                  : "collect_vehicle_type";
      state.stage = missingStage as QuoteAdvisorStage;
      thread.advisorState = state;
      await thread.save();
      return {
        answer: `I still need one more detail. ${nextQuoteWizardPrompt(state.stage, voiceMode)}`,
        actions: [],
      };
    }
    const summary = buildCollectedQuoteSummary(state);
    const rawMessage = [`Create quote. ${summary}`, thread.pendingQuoteMessage ?? ""]
      .map((s) => s.trim())
      .filter(Boolean)
      .join("\n")
      .slice(0, 3900);
    thread.pendingQuoteMessage = rawMessage;
    await thread.save();
    if (env.QUOTE_ORCHESTRATION_ENABLED) {
      if (voiceMode) {
        return {
          answer: `Perfect — I have everything. Give me a moment while I get the price recommendation and notify the top nearby carriers.`,
          actions: [
            {
              type: "open_quote_orchestration",
              label: "Creating your quote",
              payload: { source: "advisor", threadId: String(thread._id), rawMessage, autoCreate: true },
            },
          ],
        };
      }
      thread.advisorState = null;
      await thread.save();
      return {
        answer: `Perfect. Here is what I collected: ${summary}. Tap below to start quote orchestration (pricing + nearby carriers).`,
        actions: [
          {
            type: "open_quote_orchestration",
            label: "Start quote orchestration",
            payload: { source: "advisor", threadId: String(thread._id), rawMessage },
          },
        ],
      };
    }
    return {
      answer: `Vehicle type set to ${vehicleType}. ${summary}. You can open Create Quote with these details prefilled.`,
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

  if (state.stage === "ready_to_open_quote") {
    const decision = await interpretConfirmation(text, "Should I start the quote with these details?");
    if (decision === "no") {
      thread.advisorState = null;
      thread.pendingQuoteMessage = null;
      await thread.save();
      return {
        answer: "Okay, I've set that quote aside. If you have any question about the shipper portal or logistics, I'm happy to help.",
        actions: [],
      };
    }
    if (decision === "yes" || isContinueQuoteIntent(text) || isSoftConfirmYes(text)) {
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
      const summary = buildCollectedQuoteSummary(state);
      const rawMessage = [`Create quote. ${summary}`, thread.pendingQuoteMessage ?? ""]
        .map((s) => s.trim())
        .filter(Boolean)
        .join("\n")
        .slice(0, 3900);
      if (env.QUOTE_ORCHESTRATION_ENABLED) {
        if (voiceMode) {
          // Keep advisorState so the server-side auto-create can read confirmed details.
          thread.pendingQuoteMessage = rawMessage;
          await thread.save();
          return {
            answer: voiceMode
              ? `Perfect — I have everything I need. Give me a moment while I price this lane, find nearby carriers, and create your quote.`
              : `Perfect, I have everything I need: ${summary}. Give me a moment while I price the shipment, find nearby carriers, and create your quote.`,
            actions: [
              {
                type: "open_quote_orchestration",
                label: "Creating your quote",
                payload: { source: "advisor", threadId: String(thread._id), rawMessage, autoCreate: true },
              },
            ],
          };
        }
        thread.advisorState = null;
        thread.pendingQuoteMessage = rawMessage;
        await thread.save();
        return {
          answer: `Perfect. Starting quote orchestration with: ${summary}. Tap the button below to continue.`,
          actions: [
            {
              type: "open_quote_orchestration",
              label: "Start quote orchestration",
              payload: { source: "advisor", threadId: String(thread._id), rawMessage },
            },
          ],
        };
      }
      return {
        answer:
          "You are ready. Open Create Quote with prefilled details. AI assistance can run there automatically.",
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
    return {
      answer: voiceMode
        ? `I have your quote details ready. Say yes to price it and notify nearby carriers, or say cancel quote to stop.`
        : `I have your quote details ready. Say yes to continue, or cancel quote to stop. ${buildCollectedQuoteSummary(state)}`,
      actions: [],
    };
  }
  return {
    answer: `Let us continue step by step. ${nextQuoteWizardPrompt(state.stage, voiceMode)}`,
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

function normalizeAudience(audience: Audience): UserRoleType {
  return audience === "customer" ? UserRole.CUSTOMER : UserRole.CARRIER;
}

function estimateTokens(input: string): number {
  return Math.ceil(input.length / 4);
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
    suggestions: r.suggestions ?? [],
    actions: r.actions ?? [],
    createdAt: r.createdAt.toISOString(),
  }));
}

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
    suggestions: [],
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
    suggestions: assistantMsg.suggestions ?? [],
    actions: assistantMsg.actions ?? [],
    createdAt: assistantMsg.createdAt.toISOString(),
  };
}

export async function resetShipperVoiceAdvisorSession(userId: string, threadId: string): Promise<void> {
  const thread = await loadThreadForUser(userId, threadId, "customer");
  if (thread.advisorState == null && thread.pendingQuoteMessage == null) return;
  thread.advisorState = null;
  thread.pendingQuoteMessage = null;
  await thread.save();
}

export async function deleteThread(userId: string, audience: Audience, threadId: string): Promise<void> {
  const thread = await loadThreadForUser(userId, threadId, audience);
  const ownerUserId = new Types.ObjectId(userId);
  await Promise.all([
    AssistantMessage.deleteMany({ threadId: thread._id, ownerUserId }).exec(),
    AssistantThread.deleteOne({ _id: thread._id, ownerUserId }).exec(),
  ]);
}

async function finishAdvisorTurn(input: {
  userId: string;
  audience: Audience;
  thread: InstanceType<typeof AssistantThread>;
  trimmed: string;
  userMsg: InstanceType<typeof AssistantMessage>;
  onToken?: (token: string) => void;
}) {
  const ownerUserId = new Types.ObjectId(input.userId);
  await summarizeThreadIfNeeded(input.thread._id as Types.ObjectId, ownerUserId, input.audience);
  const history = await loadHistoryRows(input.thread._id as Types.ObjectId, ownerUserId);
  const turned = await answerAdvisorQuestion({
    userId: input.userId,
    audience: input.audience,
    question: input.trimmed,
    history,
  });
  const body = withQuotePauseHint(turned.answer, input.thread);
  input.onToken?.(body);
  const assistantMsg = await AssistantMessage.create({
    threadId: input.thread._id,
    ownerUserId,
    ownerRole: normalizeAudience(input.audience),
    role: "assistant",
    body,
    citations: turned.citations,
    suggestions: turned.suggestions,
    actions: [],
    tokenCount: estimateTokens(body),
  });
  if (input.thread.title === "New assistant chat") {
    input.thread.title = threadTitleFromFirstQuery(input.trimmed);
  }
  input.thread.lastMessageAt = new Date();
  await input.thread.save();
  return {
    userMessage: {
      id: String(input.userMsg._id),
      role: input.userMsg.role,
      body: sanitizeUserBodyForChat(input.userMsg.body),
      citations: [] as [],
      actions: [] as [],
      createdAt: input.userMsg.createdAt.toISOString(),
    },
    assistantMessage: {
      id: String(assistantMsg._id),
      role: assistantMsg.role,
      body: assistantMsg.body,
      citations: assistantMsg.citations,
      suggestions: assistantMsg.suggestions ?? [],
      actions: assistantMsg.actions ?? [],
      createdAt: assistantMsg.createdAt.toISOString(),
    },
  };
}

export async function sendMessage(
  userId: string,
  audience: Audience,
  threadId: string,
  message: string,
  options?: { voiceMode?: boolean }
) {
  const thread = await loadThreadForUser(userId, threadId, audience);
  const trimmed = message.trim();
  const voiceMode = Boolean(options?.voiceMode);
  const userMsg = await AssistantMessage.create({
    threadId: thread._id,
    ownerUserId: new Types.ObjectId(userId),
    ownerRole: normalizeAudience(audience),
    role: "user",
    body: trimmed,
    citations: [],
    tokenCount: estimateTokens(trimmed),
  });

  // Greeting mid-quote: keep wizard state and re-ask the current step (only mic/session reset clears).
  if (isGreeting(trimmed)) {
    const activeQuote =
      thread.advisorState?.flow === "create_quote" && thread.advisorState.stage
        ? thread.advisorState
        : null;
    const answer = activeQuote
      ? `Hi — we're still working on your shipment quote. ${nextQuoteWizardPrompt(activeQuote.stage, voiceMode)}`
      : greetingReply(audience);
    const assistantMsg = await AssistantMessage.create({
      threadId: thread._id,
      ownerUserId: new Types.ObjectId(userId),
      ownerRole: normalizeAudience(audience),
      role: "assistant",
      body: answer,
      citations: [],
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

  const wizard = await maybeHandleQuoteAdvisorWizard(thread, audience, trimmed, voiceMode);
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

  if (voiceMode && audience === "customer" && isUserAskingToWait(trimmed)) {
    const wait = makeVoiceWaitResponse(String(thread._id), thread.advisorState?.stage);
    const assistantMsg = await AssistantMessage.create({
      threadId: thread._id,
      ownerUserId: new Types.ObjectId(userId),
      ownerRole: normalizeAudience(audience),
      role: "assistant",
      body: wait.answer,
      citations: [],
      actions: wait.actions,
      tokenCount: estimateTokens(wait.answer),
    });
    if (thread.title === "New assistant chat") thread.title = threadTitleFromFirstQuery(trimmed);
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
        actions: assistantMsg.actions ?? [],
        createdAt: assistantMsg.createdAt.toISOString(),
      },
    };
  }

  return finishAdvisorTurn({
    userId,
    audience,
    thread,
    trimmed,
    userMsg,
  });
}

export async function streamMessage(
  userId: string,
  audience: Audience,
  threadId: string,
  message: string,
  onToken: (token: string) => void,
  options?: { voiceMode?: boolean }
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
  const voiceMode = Boolean(options?.voiceMode);
  const userMsg = await AssistantMessage.create({
    threadId: thread._id,
    ownerUserId,
    ownerRole: normalizeAudience(audience),
    role: "user",
    body: trimmed,
    citations: [],
    tokenCount: estimateTokens(trimmed),
  });

  // Greeting mid-quote: keep wizard state and re-ask the current step (only mic/session reset clears).
  if (isGreeting(trimmed)) {
    const activeQuote =
      thread.advisorState?.flow === "create_quote" && thread.advisorState.stage
        ? thread.advisorState
        : null;
    const answer = activeQuote
      ? `Hi — we're still working on your shipment quote. ${nextQuoteWizardPrompt(activeQuote.stage, voiceMode)}`
      : greetingReply(audience);
    onToken(answer);
    const assistantMsg = await AssistantMessage.create({
      threadId: thread._id,
      ownerUserId,
      ownerRole: normalizeAudience(audience),
      role: "assistant",
      body: answer,
      citations: [],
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
        citations: [],
        actions: [],
        createdAt: assistantMsg.createdAt.toISOString(),
      },
    };
  }

  const wizard = await maybeHandleQuoteAdvisorWizard(thread, audience, trimmed, voiceMode);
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

  if (voiceMode && audience === "customer" && isUserAskingToWait(trimmed)) {
    const wait = makeVoiceWaitResponse(String(thread._id), thread.advisorState?.stage);
    onToken(wait.answer);
    const assistantMsg = await AssistantMessage.create({
      threadId: thread._id,
      ownerUserId,
      ownerRole: normalizeAudience(audience),
      role: "assistant",
      body: wait.answer,
      citations: [],
      actions: wait.actions,
      tokenCount: estimateTokens(wait.answer),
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

  return finishAdvisorTurn({
    userId,
    audience,
    thread,
    trimmed,
    userMsg,
    onToken,
  });
}
