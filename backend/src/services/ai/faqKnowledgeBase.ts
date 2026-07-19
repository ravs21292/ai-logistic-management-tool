export type FaqAudience = "carrier" | "customer" | "shared";

export type FaqDoc = {
  id: string;
  title: string;
  audience: FaqAudience;
  tags: string[];
  content: string;
};

export const FAQ_DOCS: FaqDoc[] = [
  {
    id: "shared-quote-lifecycle",
    title: "Quote lifecycle in this app",
    audience: "shared",
    tags: ["quote", "status", "workflow", "shipment", "deal request"],
    content:
      "A shipment usually starts as a quote created by a shipper. Carriers can review open quotes and submit deal requests. The shipper approves or rejects those requests. Once approved, the system creates a shipment and both portals can track progress until delivery and completion.",
  },
  {
    id: "shared-pricing-ai",
    title: "How pricing AI works",
    audience: "shared",
    tags: ["pricing", "ai", "recommendation", "fair band"],
    content:
      "Pricing advisories combine model predictions with lane history fallback. If the model service is available and required fields are present, it returns a suggested fair range. If unavailable, lane history from approved deals on the same pickup and delivery areas can be used as fallback.",
  },
  {
    id: "customer-create-quote",
    title: "How shipper should create better quotes",
    audience: "customer",
    tags: ["shipper", "customer", "new quote", "pickup", "delivery", "cargo"],
    content:
      "To get better responses from carriers, include clear pickup and delivery pins, realistic windows, accurate weight, shipment type, vehicle type, and urgency. Better quote data improves carrier confidence and improves advisory quality for price recommendation.",
  },
  {
    id: "customer-deal-approvals",
    title: "Shipper shipment approvals",
    audience: "customer",
    tags: ["shipper", "approval", "deal request", "approve", "reject"],
    content:
      "Shippers can review pending deal requests in Shipment approvals. Use advisory information with your business constraints, then approve or reject each request. Approval converts the quote into a shipment workflow.",
  },
  {
    id: "carrier-quote-search",
    title: "Carrier quote search and bidding",
    audience: "carrier",
    tags: ["carrier", "quotes", "deal request", "bidding"],
    content:
      "Carriers browse open shipper quotes, inspect quote details, and submit deal requests with proposed terms. A complete quote with route and cargo context can provide a pricing insight band to help carriers judge competitiveness.",
  },
  {
    id: "carrier-shipment-progress",
    title: "Carrier shipment progress and tracking",
    audience: "carrier",
    tags: ["carrier", "shipment", "tracking", "start", "deliver"],
    content:
      "After a deal request is approved, the shipment appears in the carrier shipment list. Carrier can start and deliver shipment from portal actions, and tracking updates can be posted for route visibility in both portals.",
  },
];
