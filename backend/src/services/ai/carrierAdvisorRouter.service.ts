import { z } from "zod";
import { env } from "../../config/env.js";

/**
 * One structured routing call: carrier question → either RAG/knowledge path or account-data path.
 * Avoids maintaining long keyword lists; the model disambiguates (e.g. delivered vs cancelled).
 */

const timeSchema = z.object({
  type: z.enum(["all_time", "last_month", "this_month", "last_n_days", "between"]),
  n_days: z.number().int().min(1).max(366).optional(),
  between_from: z.string().max(80).optional(),
  between_to: z.string().max(80).optional(),
});

const shipmentLookupSchema = z.object({
  reference: z.string().max(64).optional(),
  include_customer: z.boolean().optional(),
  include_invoices: z.boolean().optional(),
});

const accountKindSchema = z.enum([
  "delivered_shipment_count",
  "cancelled_shipment_count",
  "completed_deliveries_count",
  "active_trips_count",
  "quotes_routed_count",
  "quotes_by_location_count",
  "revenue_paid_invoices",
  "pending_customer_acceptance_count",
  "shipment_lookup",
]);

const rawRoutingSchema = z.object({
  route: z.enum(["rag_only", "account_data"]),
  kind: accountKindSchema.optional(),
  time: timeSchema.optional(),
  shipment_lookup: shipmentLookupSchema.optional(),
});

export type CarrierAccountKind = NonNullable<z.infer<typeof rawRoutingSchema>["kind"]>;
export type CarrierTimeSpec = z.infer<typeof timeSchema>;
export type CarrierShipmentLookupSpec = z.infer<typeof shipmentLookupSchema>;

export type CarrierRoutingDecision =
  | { route: "rag_only" }
  | {
      route: "account_data";
      kind: CarrierAccountKind;
      time: CarrierTimeSpec | null;
      shipment_lookup: CarrierShipmentLookupSpec | null;
    };

export async function routeCarrierAssistantQuestion(userMessage: string): Promise<CarrierRoutingDecision> {
  if (!env.OPENAI_API_KEY?.trim()) {
    return { route: "rag_only" };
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
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: `You route messages for a CARRIER using a freight logistics web app chat assistant.

Return a single JSON object with this shape:
{
  "route": "rag_only" | "account_data",
  "kind": "delivered_shipment_count" | "cancelled_shipment_count" | "completed_deliveries_count" | "active_trips_count" | "quotes_routed_count" | "quotes_by_location_count" | "revenue_paid_invoices" | "pending_customer_acceptance_count" | "shipment_lookup" | null,
  "time": { "type": "all_time"|"last_month"|"this_month"|"last_n_days"|"between", "n_days"?: number, "between_from"?: string, "between_to"?: string } | null,
  "shipment_lookup": { "reference"?: string, "include_customer"?: boolean, "include_invoices"?: boolean } | null
}

Rules:
- route "rag_only": product help, policies, FAQs, how-to, definitions, general logistics advice, greetings, chit-chat, or anything NOT asking for this user's own account facts from the app database.
- route "account_data": they want their OWN operational/billing facts from the app.

Kinds (account_data only):
- "delivered_shipment_count": how many loads they marked delivered (delivered timestamp). NOT cancelled. NOT the same as "completed deliveries" on the dashboard.
- "cancelled_shipment_count": how many shipments are cancelled.
- "completed_deliveries_count": finished shipments (status completed) — matches dashboard "Completed deliveries".
- "active_trips_count": active pipeline trips — matches dashboard "Shipments in progress" (pending + in progress + delivered, waiting on shipper).
- "quotes_routed_count": how many quotes are listed / available to them — matches dashboard "Quotes for you".
- "quotes_by_location_count": how many quotes they have that match a city/region mentioned in the question (e.g. "How many quotes do I have for Toronto?"). This should use the same general text matching as the quotes list search.
- "revenue_paid_invoices": paid invoice totals (paid date) for a period, or all-time if they say total revenue with no month.
- "pending_customer_acceptance_count": carrier proposals/deal requests that are waiting on the customer (status pending). Use for: "has customer not accepted my proposal?", "any proposal pending?", "how many are awaiting shipper approval?".
- "shipment_lookup": one shipment by reference (e.g. SH-…). Use for any request for shipment info/details/summary/status/amount for that code (e.g. "give me information for shipment SH-…", "tell me about SH-…"). Set shipment_lookup fields from the question.

Time: use "time" for delivered/cancelled/revenue when they give a period. If they do NOT mention any timeframe (no "this month", "last month", dates, etc.), use all_time for shipment counts — never assume "this month".

For quotes_routed_count and active_trips_count, time is ignored on the server.

Be strict: cancelled vs delivered vs completed vs active trips are different metrics.

Important:
- If the user mentions a specific city/region (e.g. "for London", "in Toronto"), choose "quotes_by_location_count" (not "quotes_routed_count").

Output JSON only, no markdown.`,
          },
          { role: "user", content: userMessage.trim().slice(0, 4000) },
        ],
      }),
      signal: ctrl.signal,
    });

    if (!resp.ok) return { route: "rag_only" };

    const raw = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const txt = raw.choices?.[0]?.message?.content;
    if (!txt) return { route: "rag_only" };

    let parsed: unknown;
    try {
      parsed = JSON.parse(txt);
    } catch {
      return { route: "rag_only" };
    }

    const safe = rawRoutingSchema.safeParse(parsed);
    if (!safe.success || safe.data.route === "rag_only") {
      return { route: "rag_only" };
    }

    const kind = safe.data.kind;
    if (!kind) return { route: "rag_only" };

    return {
      route: "account_data",
      kind,
      time: safe.data.time ?? null,
      shipment_lookup: safe.data.shipment_lookup ?? null,
    };
  } catch {
    return { route: "rag_only" };
  } finally {
    clearTimeout(timer);
  }
}
