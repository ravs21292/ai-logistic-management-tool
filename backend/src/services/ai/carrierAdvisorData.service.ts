import { Types } from "mongoose";
import { parseDate } from "chrono-node";
import { CarrierProfile } from "../../models/CarrierProfile.js";
import { CustomerProfile } from "../../models/CustomerProfile.js";
import { Invoice, InvoicePaymentStatus } from "../../models/Invoice.js";
import { Quote } from "../../models/Quote.js";
import { QuoteDealRequest, QuoteDealRequestStatus } from "../../models/QuoteDealRequest.js";
import { Shipment, ShipmentStatus } from "../../models/Shipment.js";
import { carrierQuoteSearchSchema } from "../../validators/carrierPortalSchemas.js";
import * as workflowService from "../carrierPortal/workflow.service.js";
import {
  routeCarrierAssistantQuestion,
  type CarrierRoutingDecision,
  type CarrierTimeSpec,
} from "./carrierAdvisorRouter.service.js";
import { humanizeCarrierAccountReply } from "./carrierAdvisorVoice.service.js";

type DateRange = { start: Date; end: Date; label: string };
type DeliveredCountScope = { type: "all_time" } | ({ type: "range" } & DateRange);
type AccountTimeWindow = { kind: "all_time" } | ({ kind: "range" } & DateRange);
type AccountDecision = Extract<CarrierRoutingDecision, { route: "account_data" }>;

/**
 * Carrier account facts: routed by LLM JSON, with deterministic fallback + natural phrasing (voice).
 */
export async function tryAnswerCarrierBusinessDataQuery(
  userId: string,
  message: string
): Promise<{ answer: string } | null> {
  const carrierProfileId = await resolveCarrierProfileId(userId);
  if (!carrierProfileId) return null;

  let decision = await routeCarrierAssistantQuestion(message);
  if (decision.route !== "account_data") {
    const fallback = inferCarrierAccountDataDecision(message);
    if (!fallback) return null;
    decision = fallback;
  }

  const windowRaw = resolveAccountTimeWindow(decision.time, message);
  /** Router often invents "this month" when the user said nothing about dates — only honor ranges if they did. */
  const window = countWindowRespectingUserMessage(message, windowRaw);

  let raw: { answer: string } | null = null;

  switch (decision.kind) {
    case "delivered_shipment_count": {
      if (window.kind === "all_time") {
        raw = await answerDeliveredShipmentCount(carrierProfileId, { type: "all_time" });
      } else {
        raw = await answerDeliveredShipmentCount(carrierProfileId, {
          type: "range",
          start: window.start,
          end: window.end,
          label: window.label,
        });
      }
      break;
    }
    case "cancelled_shipment_count": {
      raw = await answerCancelledShipmentCount(carrierProfileId, window);
      break;
    }
    case "completed_deliveries_count": {
      raw = await answerCompletedDeliveriesCount(carrierProfileId, window);
      break;
    }
    case "active_trips_count": {
      raw = await answerActiveTripsCount(carrierProfileId);
      break;
    }
    case "quotes_routed_count": {
      raw = await answerQuotesRoutedCount(carrierProfileId);
      break;
    }
    case "quotes_by_location_count": {
      raw = await answerQuotesByLocationCount(carrierProfileId, message);
      break;
    }
    case "revenue_paid_invoices": {
      if (windowRaw.kind === "all_time") {
        raw = await answerRevenueAllTime(carrierProfileId);
      } else {
        raw = await answerRevenueRange(carrierProfileId, {
          start: windowRaw.start,
          end: windowRaw.end,
          label: windowRaw.label,
        });
      }
      break;
    }
    case "pending_customer_acceptance_count": {
      raw = await answerPendingCustomerAcceptance(carrierProfileId);
      break;
    }
    case "shipment_lookup": {
      const ref =
        decision.shipment_lookup?.reference?.trim().toUpperCase() || extractShipmentReference(message);
      if (!ref) {
        raw = { answer: "I need the shipment code (like SH-…) to look that up." };
      } else {
        const includeCustomer = decision.shipment_lookup?.include_customer ?? true;
        const includeInvoices = decision.shipment_lookup?.include_invoices ?? true;
        raw = await answerShipmentScopedQuery(carrierProfileId, ref, {
          includeCustomer,
          includeInvoices,
        });
      }
      break;
    }
    default:
      return null;
  }

  if (!raw) return null;
  const spoken = await humanizeCarrierAccountReply(message, raw.answer);
  return { answer: spoken };
}

/** When the JSON router misses, still classify obvious account questions so RAG cannot hallucinate. */
function inferCarrierAccountDataDecision(message: string): AccountDecision | null {
  const t = message.toLowerCase().trim();
  const mentionsShip = /\b(shipment|shipments|load|loads|trip|trips|freight)\b/i.test(message);
  const countish = /\b(how many|how much|count|number of|total|listed)\b/i.test(t);
  const mentionsCancelled = /\bcancel(l)?(ed|ing)?\b/i.test(t);
  const mentionsDelivered = /\bdeliver(y|ies|ed)?\b/i.test(t);
  const mentionsQuote = /\bquotes?\b/i.test(t);
  const mentionsRevenue =
    /\b(revenue|invoice|invoices|paid|payout|earnings|billing)\b/i.test(t) && !mentionsQuote;
  const mentionsProposal =
    /\b(proposal|proposals|deal request|deal requests|deal|accept|accepted|approve|approved|awaiting|pending|not accepted|not approved)\b/i.test(
      t
    ) && !mentionsRevenue;
  const mentionsProgress =
    /\bin progress\b/i.test(t) ||
    /\bactive\b.*\b(trip|trips|shipment|shipments)\b/i.test(t) ||
    /\b(trip|trips|shipment|shipments)\b.*\bin progress\b/i.test(t);
  const mentionsCompleted = /\bcompleted\b/i.test(t) && /\b(deliver|shipment|trip)/i.test(message);

  const ref = extractShipmentReference(message);
  if (
    ref &&
    (mentionsShip ||
      /\b(who|customer|shipper|paid|pay|payment|amount|invoice|revenue|detail|details|about|status|information|info|describe|summary|lookup)\b/i.test(
        message
      ) ||
      /\b(give me|tell me|show me|what('?s| is)|need|looking for)\b/i.test(t))
  ) {
    return {
      route: "account_data",
      kind: "shipment_lookup",
      time: null,
      shipment_lookup: { reference: ref, include_customer: true, include_invoices: true },
    };
  }

  // If they mention a city/region ("for London"), prefer the location-filtered count over the total quotes count.
  if ((mentionsQuote || mentionsShip) && countish && extractLocationHint(message)) {
    return { route: "account_data", kind: "quotes_by_location_count", time: null, shipment_lookup: null };
  }

  if (mentionsQuote && (countish || /\blist(ed)?\b/i.test(t) || /\bavailable\b/i.test(t))) {
    return { route: "account_data", kind: "quotes_routed_count", time: null, shipment_lookup: null };
  }

  if (mentionsProgress && (countish || /\bhow many\b/i.test(t))) {
    return { route: "account_data", kind: "active_trips_count", time: null, shipment_lookup: null };
  }

  if (mentionsCompleted && (countish || /\bhow many\b/i.test(t))) {
    return { route: "account_data", kind: "completed_deliveries_count", time: null, shipment_lookup: null };
  }

  if (mentionsCancelled && (mentionsShip || countish)) {
    return { route: "account_data", kind: "cancelled_shipment_count", time: null, shipment_lookup: null };
  }

  if (mentionsDelivered && (mentionsShip || countish)) {
    return { route: "account_data", kind: "delivered_shipment_count", time: null, shipment_lookup: null };
  }

  if (mentionsRevenue && (countish || /\bthis month\b|\blast month\b|\ball[ -]?time\b|\bso far\b/i.test(t))) {
    return { route: "account_data", kind: "revenue_paid_invoices", time: null, shipment_lookup: null };
  }

  if (mentionsProposal && (countish || /\bany\b/i.test(t) || /\b(is there|do i have|have i got)\b/i.test(t))) {
    return { route: "account_data", kind: "pending_customer_acceptance_count", time: null, shipment_lookup: null };
  }

  return null;
}

function extractLocationHint(message: string): string | null {
  const m = message.match(/\b(?:for|in)\s+([a-z][a-z\s,.-]{2,60})/i);
  const raw = (m?.[1] || "").trim();
  if (!raw) return null;
  const cleaned = raw
    .replace(/\b(shipments?|shipment|quotes?|quote|loads?|load|trips?|trip)\b/gi, "")
    .replace(/\b(how many|count|total|do i have|get|received)\b/gi, "")
    .replace(/[?!.]+$/g, "")
    .trim();
  if (cleaned.length < 3) return null;
  return cleaned.slice(0, 80);
}

async function answerQuotesByLocationCount(carrierProfileId: string, message: string): Promise<{ answer: string }> {
  const location = extractLocationHint(message);
  if (!location) {
    return { answer: "Which city/region should I filter by (e.g. Toronto)?" };
  }
  const q = carrierQuoteSearchSchema.parse({ page: 1, limit: 1, search: location });
  const { total } = await workflowService.searchQuotesForCarrier(carrierProfileId, q);
  const noun = total === 1 ? "quote" : "quotes";
  return { answer: `You have **${total}** ${noun} that match **${location}** (pickup or delivery).` };
}

async function answerPendingCustomerAcceptance(carrierProfileId: string): Promise<{ answer: string }> {
  const cid = new Types.ObjectId(carrierProfileId);
  const rows = await QuoteDealRequest.find({
    carrierProfileId: cid,
    status: QuoteDealRequestStatus.PENDING,
  })
    .select("quoteId agreedPrice currency routeSummary createdAt")
    .sort({ createdAt: -1 })
    .limit(3)
    .lean()
    .exec();

  const total = await QuoteDealRequest.countDocuments({
    carrierProfileId: cid,
    status: QuoteDealRequestStatus.PENDING,
  }).exec();

  if (total === 0) {
    return { answer: "No—right now you have **0** proposals waiting for customer acceptance." };
  }

  const examples: string[] = [];
  for (const r of rows) {
    const q = await Quote.findById(r.quoteId).select("_id").lean().exec();
    const qid = q?._id ? String(q._id) : String(r.quoteId);
    examples.push(`quote **${qid}**: **${r.agreedPrice.toFixed(2)} ${String(r.currency).toUpperCase()}** (${r.routeSummary})`);
  }

  const noun = total === 1 ? "proposal" : "proposals";
  const extra = examples.length > 0 ? ` Latest: ${examples.join("; ")}.` : "";
  return { answer: `Yes—there ${total === 1 ? "is" : "are"} **${total}** ${noun} waiting for customer acceptance.${extra}` };
}

async function resolveCarrierProfileId(userId: string): Promise<string | null> {
  const row = await CarrierProfile.findOne({ userId: new Types.ObjectId(userId) }).select("_id").lean().exec();
  return row ? String(row._id) : null;
}

/** Prefer currency from latest paid invoice so “0.00” matches how the carrier usually gets paid. */
async function defaultRevenueCurrency(carrierProfileId: string): Promise<string> {
  const cid = new Types.ObjectId(carrierProfileId);
  const last = await Invoice.findOne({ carrierProfileId: cid, paymentStatus: InvoicePaymentStatus.PAID })
    .sort({ paidAt: -1 })
    .select("currency")
    .lean()
    .exec();
  return (last?.currency || "USD").toUpperCase();
}

function formatRevenueForPeriod(label: string, byCurr: Map<string, number>): string {
  if (byCurr.size === 0) return "";
  if (byCurr.size === 1) {
    const [[c, a]] = [...byCurr.entries()];
    return `Revenue for ${label} is ${c} ${a.toFixed(2)}.`;
  }
  const bits = [...byCurr.entries()].map(([c, a]) => `${c} ${a.toFixed(2)}`);
  return `Revenue for ${label} is ${bits.join(" and ")}.`;
}

function formatTotalRevenue(byCurr: Map<string, number>): string {
  if (byCurr.size === 0) return "";
  if (byCurr.size === 1) {
    const [[c, a]] = [...byCurr.entries()];
    return `Total revenue is ${c} ${a.toFixed(2)}.`;
  }
  const bits = [...byCurr.entries()].map(([c, a]) => `${c} ${a.toFixed(2)}`);
  return `Total revenue is ${bits.join(" and ")}.`;
}

export function extractShipmentReference(text: string): string | null {
  const upper = text.toUpperCase();
  const sh = upper.match(/\bSH-[A-F0-9]{4,24}\b/);
  if (sh) return sh[0];

  const labeled = text.match(
    /(?:shipment|trip|ref(?:erence)?)\s*(?:#|code|id)?\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{3,63})/i
  );
  if (labeled?.[1]) {
    const code = labeled[1].toUpperCase().replace(/[^A-Z0-9-]/g, "");
    if (code.length >= 4 && code.length <= 64) return code;
  }
  return null;
}

function resolveAccountTimeWindow(time: CarrierTimeSpec | null, userMessage: string): AccountTimeWindow {
  if (!time || time.type === "all_time") {
    return { kind: "all_time" };
  }
  const now = new Date();
  const t = userMessage.toLowerCase();

  // Hard-override: if the user explicitly says "last month"/"this month", do not allow "last_n_days" to spill into current month.
  // This fixes occasional router misclassification of "last month" as "last 30 days".
  if (/\blast month\b/.test(t)) {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    return { kind: "range", start, end, label: "last month" };
  }
  if (/\bthis month\b/.test(t)) {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    return { kind: "range", start, end, label: "this month" };
  }

  if (time.type === "last_month") {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    return { kind: "range", start, end, label: "last month" };
  }
  if (time.type === "this_month") {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    return { kind: "range", start, end, label: "this month" };
  }
  if (time.type === "last_n_days") {
    const n = time.n_days ?? 30;
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    const start = new Date();
    start.setDate(start.getDate() - n);
    start.setHours(0, 0, 0, 0);
    return { kind: "range", start, end, label: `last ${n} days` };
  }
  if (time.type === "between" && time.between_from && time.between_to) {
    const d1 = parseDate(time.between_from.trim(), new Date(), { forwardDate: false });
    const d2 = parseDate(time.between_to.trim(), new Date(), { forwardDate: false });
    if (d1 && d2 && !Number.isNaN(d1.getTime()) && !Number.isNaN(d2.getTime())) {
      const start = d1 < d2 ? new Date(d1) : new Date(d2);
      const endRaw = d1 < d2 ? new Date(d2) : new Date(d1);
      start.setHours(0, 0, 0, 0);
      const end = new Date(endRaw);
      end.setHours(23, 59, 59, 999);
      return {
        kind: "range",
        start,
        end,
        label: `${start.toISOString().slice(0, 10)} to ${end.toISOString().slice(0, 10)}`,
      };
    }
  }

  return { kind: "all_time" };
}

function userMentionedExplicitPeriod(message: string): boolean {
  const t = message.toLowerCase();
  return (
    /\blast month\b/.test(t) ||
    /\bthis month\b/.test(t) ||
    /\b(?:in\s+(?:the\s+)?)?last\s+\d+\s+days?\b/.test(t) ||
    /\bbetween\b/.test(t) ||
    /\bfrom\s+.+\s+to\b/.test(t) ||
    /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/.test(message) ||
    /\b\d{4}-\d{2}-\d{2}\b/.test(message) ||
    /\b(yesterday|today)\b/.test(t) ||
    /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}/i.test(
      message
    )
  );
}

function countWindowRespectingUserMessage(message: string, window: AccountTimeWindow): AccountTimeWindow {
  if (window.kind === "all_time") return window;
  if (!userMentionedExplicitPeriod(message)) {
    return { kind: "all_time" };
  }
  return window;
}

async function answerDeliveredShipmentCount(
  carrierProfileId: string,
  scope: DeliveredCountScope
): Promise<{ answer: string }> {
  const cid = new Types.ObjectId(carrierProfileId);
  const deliveredFilter: Record<string, unknown> = { carrierProfileId: cid };
  if (scope.type === "range") {
    deliveredFilter.deliveredAt = { $gte: scope.start, $lte: scope.end };
  } else {
    deliveredFilter.deliveredAt = { $ne: null };
  }

  // Many users interpret "delivered" as "completed"; show both so the answer is never misleading.
  const completedFilter: Record<string, unknown> = { carrierProfileId: cid, status: ShipmentStatus.COMPLETED };
  if (scope.type === "range") {
    completedFilter.completedAt = { $gte: scope.start, $lte: scope.end };
  }

  const [deliveredCount, completedCount] = await Promise.all([
    Shipment.countDocuments(deliveredFilter).exec(),
    Shipment.countDocuments(completedFilter).exec(),
  ]);

  const deliveredS = deliveredCount === 1 ? "" : "s";
  const completedS = completedCount === 1 ? "delivery" : "deliveries";

  if (scope.type === "all_time") {
    return {
      answer: `You’ve marked **${deliveredCount}** shipment${deliveredS} delivered so far, and **${completedCount}** ${completedS} are completed.`,
    };
  }

  const label = scope.label;
  const period =
    label === "last month" ? "last month" : label === "this month" ? "this month" : `in ${label}`;
  return {
    answer: `You marked **${deliveredCount}** shipment${deliveredS} delivered ${period}, and **${completedCount}** ${completedS} were completed ${period}.`,
  };
}

/**
 * Cancelled rows: status cancelled. For a date window we use updatedAt as an approximation of when the row last changed.
 */
async function answerCancelledShipmentCount(
  carrierProfileId: string,
  window: AccountTimeWindow
): Promise<{ answer: string }> {
  const cid = new Types.ObjectId(carrierProfileId);
  const filter: Record<string, unknown> = {
    carrierProfileId: cid,
    status: ShipmentStatus.CANCELLED,
  };
  if (window.kind === "range") {
    filter.updatedAt = { $gte: window.start, $lte: window.end };
  }
  const n = await Shipment.countDocuments(filter).exec();
  const s = n === 1 ? "" : "s";
  if (window.kind === "all_time") {
    return { answer: `You have **${n}** cancelled shipment${s}.` };
  }
  if (window.label === "last month") {
    return { answer: `You have **${n}** cancelled shipment${s} last month.` };
  }
  if (window.label === "this month") {
    return { answer: `You have **${n}** cancelled shipment${s} this month.` };
  }
  return { answer: `You have **${n}** cancelled shipment${s} in ${window.label}.` };
}

async function answerCompletedDeliveriesCount(
  carrierProfileId: string,
  window: AccountTimeWindow
): Promise<{ answer: string }> {
  const cid = new Types.ObjectId(carrierProfileId);
  const filter: Record<string, unknown> = { carrierProfileId: cid, status: ShipmentStatus.COMPLETED };
  if (window.kind === "range") {
    filter.completedAt = { $gte: window.start, $lte: window.end };
  }
  const n = await Shipment.countDocuments(filter).exec();
  const noun = n === 1 ? "delivery" : "deliveries";
  if (window.kind === "all_time") {
    return { answer: `You have **${n}** completed ${noun}.` };
  }
  if (window.label === "last month") {
    return { answer: `You have **${n}** completed ${noun} last month.` };
  }
  if (window.label === "this month") {
    return { answer: `You have **${n}** completed ${noun} this month.` };
  }
  return { answer: `You have **${n}** completed ${noun} in ${window.label}.` };
}

async function answerActiveTripsCount(carrierProfileId: string): Promise<{ answer: string }> {
  const s = await workflowService.getMyShipmentSummary(carrierProfileId);
  return { answer: `**${s.inProgress}** in progress.` };
}

async function answerQuotesRoutedCount(carrierProfileId: string): Promise<{ answer: string }> {
  const q = carrierQuoteSearchSchema.parse({ page: 1, limit: 1 });
  const { total } = await workflowService.searchQuotesForCarrier(carrierProfileId, q);
  return { answer: `**${total}** quotes for you.` };
}

async function answerRevenueAllTime(carrierProfileId: string): Promise<{ answer: string }> {
  const cid = new Types.ObjectId(carrierProfileId);
  const rows = await Invoice.find({
    carrierProfileId: cid,
    paymentStatus: InvoicePaymentStatus.PAID,
  })
    .select("amount currency invoiceNumber")
    .lean()
    .exec();

  const byCurr = new Map<string, number>();
  for (const r of rows) {
    const c = (r.currency || "USD").toUpperCase();
    byCurr.set(c, (byCurr.get(c) || 0) + r.amount);
  }

  if (byCurr.size === 0) {
    const currency = await defaultRevenueCurrency(carrierProfileId);
    return { answer: `Total revenue is ${currency} 0.00.` };
  }

  return { answer: formatTotalRevenue(byCurr) };
}

async function answerRevenueRange(
  carrierProfileId: string,
  range: DateRange
): Promise<{ answer: string }> {
  const cid = new Types.ObjectId(carrierProfileId);
  const rows = await Invoice.find({
    carrierProfileId: cid,
    paymentStatus: InvoicePaymentStatus.PAID,
    paidAt: { $gte: range.start, $lte: range.end },
  })
    .select("amount currency invoiceNumber")
    .lean()
    .exec();

  const byCurr = new Map<string, number>();
  for (const r of rows) {
    const c = (r.currency || "USD").toUpperCase();
    byCurr.set(c, (byCurr.get(c) || 0) + r.amount);
  }

  if (byCurr.size === 0) {
    const currency = await defaultRevenueCurrency(carrierProfileId);
    return { answer: `Revenue for ${range.label} is ${currency} 0.00.` };
  }

  return { answer: formatRevenueForPeriod(range.label, byCurr) };
}

/** Carrier-facing rule: completed = customer payment treated as final; other states = not paid yet (or N/A if cancelled). */
function shipmentPaymentSummary(status: string): string {
  switch (status) {
    case ShipmentStatus.COMPLETED:
      return "The shipment is **completed**, so this amount is treated as **paid** by the customer.";
    case ShipmentStatus.CANCELLED:
      return "The shipment is **cancelled**, so there is **no** customer payment for this load.";
    case ShipmentStatus.PENDING:
      return "It is **not paid** by the customer yet because the shipment is still **pending**.";
    case ShipmentStatus.IN_PROGRESS:
      return "It is **not paid** by the customer yet because the shipment is **in progress**.";
    case ShipmentStatus.DELIVERED:
      return "It is **not paid** by the customer yet—the load is **delivered** but the job is not **completed** (shipper still has to close it).";
    default:
      return `Payment is **not** treated as final yet (shipment status: **${status}**).`;
  }
}

async function answerShipmentScopedQuery(
  carrierProfileId: string,
  referenceCode: string,
  opts: { includeCustomer: boolean; includeInvoices: boolean }
): Promise<{ answer: string }> {
  const cid = new Types.ObjectId(carrierProfileId);
  const code = referenceCode.trim().toUpperCase();
  const shipment = await Shipment.findOne({ referenceCode: code, carrierProfileId: cid })
    .select("_id quoteId referenceCode status customerProfileId revenue currency")
    .lean()
    .exec();

  if (!shipment) {
    return { answer: `Don’t see a **${code}** on your account.` };
  }

  const dealCurrency = (shipment.currency || "USD").toUpperCase();
  const dealAmount = typeof shipment.revenue === "number" ? shipment.revenue : 0;
  const parts: string[] = [];
  if (dealAmount > 0) {
    parts.push(`For shipment **${shipment.referenceCode}**, the amount is **${dealAmount.toFixed(2)} ${dealCurrency}**.`);
  } else {
    parts.push(
      `For shipment **${shipment.referenceCode}**, no deal amount is recorded yet (**0.00 ${dealCurrency}**).`
    );
  }
  parts.push(`**Payment:** ${shipmentPaymentSummary(shipment.status)}`);

  if (opts.includeInvoices) {
    const invFilter: Record<string, unknown> = { carrierProfileId: cid };
    if (shipment.quoteId) {
      invFilter.$or = [{ shipmentId: shipment._id }, { quoteId: shipment.quoteId }];
    } else {
      invFilter.shipmentId = shipment._id;
    }
    const invoices = await Invoice.find(invFilter)
      .select("amount currency paymentStatus invoiceNumber paidAt issuedAt")
      .sort({ issuedAt: -1 })
      .lean()
      .exec();

    if (invoices.length === 0) {
      if (shipment.status !== ShipmentStatus.COMPLETED) {
        parts.push("**Billing:** no invoice on file for this shipment yet.");
      }
    } else {
      const paid = invoices.filter((i) => i.paymentStatus === InvoicePaymentStatus.PAID);
      const pending = invoices.filter((i) => i.paymentStatus === InvoicePaymentStatus.PENDING);
      if (paid.length > 0) {
        const lines = paid.map((inv) => {
          const when = inv.paidAt ? inv.paidAt.toISOString().slice(0, 10) : "—";
          return `${inv.invoiceNumber} **${inv.amount.toFixed(2)} ${inv.currency}** (paid ${when})`;
        });
        parts.push(`**Billing (paid):** ${lines.join("; ")}.`);
      }
      if (pending.length > 0 && shipment.status !== ShipmentStatus.COMPLETED) {
        const lines = pending.map((inv) => {
          const when = inv.issuedAt.toISOString().slice(0, 10);
          return `${inv.invoiceNumber} **${inv.amount.toFixed(2)} ${inv.currency}** (pending, issued ${when})`;
        });
        parts.push(`**Billing (pending):** ${lines.join("; ")}.`);
      }
    }
  }

  if (opts.includeCustomer) {
    const cust = await CustomerProfile.findById(shipment.customerProfileId)
      .select("companyName contactName")
      .lean()
      .exec();
    if (cust) {
      parts.push(`Customer (business): **${cust.companyName}** — contact: **${cust.contactName}**.`);
    } else {
      parts.push("Customer profile could not be loaded.");
    }
  }

  return { answer: parts.join(" ") };
}
