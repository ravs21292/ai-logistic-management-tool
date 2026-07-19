import { useEffect, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import * as carrierApi from "@/api/carrierApi";
import type { CarrierPricingInsight, ChatMessage, CustomerQuote, InvoiceSummary, RoutePreview } from "@/api/types";
import { useAppSelector } from "@/app/hooks";
import { QuoteChatMessageList } from "@/components/QuoteChatMessageList";
import { emitQuoteChatLeave, emitQuoteChatViewing } from "@/realtime/chatPresence";
import { CarrierBackLink } from "@/components/CarrierBackLink";
import { QuoteRouteMapPicker } from "@/components/QuoteRouteMapPicker";
import { quoteListingRouteTitle } from "@/lib/quoteRouteDisplay";
import { QuoteStatusBadge } from "@/components/QuoteStatusBadge";
import { btnPrimaryOrange, cardSurface, fieldInput, fieldLabel } from "@/lib/uiClasses";
import { getAxiosErrorMessage } from "@/lib/getAxiosErrorMessage";
import clsx from "clsx";

export function CarrierQuoteDetailPage() {
  const { quoteId } = useParams<{ quoteId: string }>();
  const location = useLocation();
  const currentUserId = useAppSelector((s) => s.auth.user?.id ?? "");
  const [quote, setQuote] = useState<CustomerQuote | null>(null);
  const [pricingInsight, setPricingInsight] = useState<CarrierPricingInsight | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [plannedRoutePreview, setPlannedRoutePreview] = useState<RoutePreview | null>(null);
  const [invoices, setInvoices] = useState<InvoiceSummary[]>([]);
  const [invoicePreviewUrl, setInvoicePreviewUrl] = useState<string | null>(null);
  const [invoicePreviewName, setInvoicePreviewName] = useState<string>("");
  const chatForm = useForm<{ message: string }>({ defaultValues: { message: "" } });
  const dealForm = useForm<{
    agreedPrice: number;
    routeSummary: string;
    truckNumberPlate: string;
    driverName: string;
  }>();
  const agreedPriceWatch = dealForm.watch("agreedPrice");

  async function load() {
    if (!quoteId) return;
    try {
      const [q, c] = await Promise.all([
        carrierApi.getCarrierQuote(quoteId),
        carrierApi.listCarrierQuoteChat(quoteId),
      ]);
      setQuote(q);
      setChat(c.items);
      if (q.status === "accepted" || q.status === "completed") {
        // Invoice exists only for awarded carrier after shipper approval / completion.
        try {
          const inv = await carrierApi.listCarrierQuoteInvoices(quoteId);
          setInvoices(inv.items);
        } catch {
          setInvoices([]);
        }
      } else {
        setInvoices([]);
      }
      setErr(null);
    } catch {
      setErr("Failed to load quote");
    }
  }
  useEffect(() => {
    void load();
  }, [quoteId]);

  useEffect(() => {
    if (!quoteId) return;
    void (async () => {
      try {
        const p = await carrierApi.getCarrierQuotePricingInsight(quoteId);
        setPricingInsight(p);
      } catch {
        setPricingInsight(null);
      }
    })();
  }, [quoteId, quote?.weightKg, quote?.shipmentType, quote?.vehicleType, quote?.urgencyLevel]);
  useEffect(() => {
    if (!quote?.pickup || !quote?.delivery) {
      setPlannedRoutePreview(null);
      return;
    }
    const pickup = quote.pickup;
    const delivery = quote.delivery;
    let cancelled = false;
    void (async () => {
      try {
        const route = await carrierApi.getCarrierRoutePreview({
          pickupLat: pickup.lat,
          pickupLng: pickup.lng,
          deliveryLat: delivery.lat,
          deliveryLng: delivery.lng,
          pickupAt: quote.pickupAt ?? undefined,
        });
        if (!cancelled) {
          setPlannedRoutePreview(route);
        }
      } catch {
        if (!cancelled) {
          setPlannedRoutePreview(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [quote?.pickup?.lat, quote?.pickup?.lng, quote?.delivery?.lat, quote?.delivery?.lng, quote?.pickupAt]);
  useEffect(() => {
    const st = location.state as { openChat?: boolean } | null;
    if (st?.openChat) {
      setChatOpen(true);
    }
  }, [location.state]);
  useEffect(() => {
    const handler = (e: Event) => {
      const d = (e as CustomEvent<{ quoteId?: string }>).detail;
      if (quoteId && d?.quoteId === quoteId) {
        void load();
      }
    };
    window.addEventListener("fsm-chat-message", handler);
    return () => window.removeEventListener("fsm-chat-message", handler);
  }, [quoteId]);

  useEffect(() => {
    const handler = (e: Event) => {
      const d = (e as CustomEvent<{ quoteId?: string }>).detail;
      if (quoteId && d?.quoteId === quoteId) {
        void load();
      }
    };
    window.addEventListener("fsm-carrier-deal-outcome", handler);
    return () => window.removeEventListener("fsm-carrier-deal-outcome", handler);
  }, [quoteId]);

  useEffect(() => {
    if (!quoteId || !chatOpen) return;
    emitQuoteChatViewing(quoteId);
    return () => {
      emitQuoteChatLeave(quoteId);
    };
  }, [quoteId, chatOpen]);

  async function sendMessage(v: { message: string }) {
    if (!quoteId) return;
    await carrierApi.sendCarrierQuoteChat(quoteId, v.message);
    chatForm.reset({ message: "" });
    toast.success("Message sent.");
    await load();
  }
  async function clearChat() {
    if (!quoteId) return;
    await carrierApi.clearCarrierQuoteChat(quoteId);
    await load();
    toast.success("Chat hidden from your view. The other party still sees the full thread until they hide it.");
  }

  async function requestDeal(v: {
    agreedPrice: number;
    routeSummary: string;
    truckNumberPlate: string;
    driverName: string;
  }) {
    if (!quoteId) return;
    try {
      await carrierApi.createCarrierDealRequest(quoteId, {
        ...v,
        currency: quote?.currency ?? "USD",
      });
      toast.success("Shipment approval request sent to shipper.");
      dealForm.reset();
      await load();
    } catch (e) {
      toast.error(getAxiosErrorMessage(e, "Could not send approval request."));
    }
  }

  async function viewInvoicePdf(invoiceId: string) {
    if (!quoteId) return;
    try {
      const blob = await carrierApi.fetchCarrierInvoicePdf(quoteId, invoiceId, false);
      if (invoicePreviewUrl) {
        URL.revokeObjectURL(invoicePreviewUrl);
      }
      const row = invoices.find((r) => r.id === invoiceId);
      const url = URL.createObjectURL(blob);
      setInvoicePreviewUrl(url);
      setInvoicePreviewName(row?.invoiceNumber ?? "Invoice");
    } catch {
      toast.error("Could not open invoice PDF.");
    }
  }

  async function downloadInvoicePdf(invoice: InvoiceSummary) {
    if (!quoteId) return;
    try {
      const blob = await carrierApi.fetchCarrierInvoicePdf(quoteId, invoice.id, true);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${invoice.invoiceNumber}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Could not download invoice PDF.");
    }
  }

  function closeInvoicePreview() {
    if (invoicePreviewUrl) {
      URL.revokeObjectURL(invoicePreviewUrl);
    }
    setInvoicePreviewUrl(null);
    setInvoicePreviewName("");
  }

  const dealBlocked =
    !!quote &&
    (quote.myDealRequestStatus === "pending" ||
      quote.myDealRequestStatus === "rejected" ||
      quote.myDealRequestStatus === "cancelled" ||
      quote.myDealRequestStatus === "approved" ||
      quote.status === "accepted");

  if (!quoteId) return null;
  return (
    <div className="space-y-4">
      <div>
        <CarrierBackLink to="/carrier/quotes">Back to quotes</CarrierBackLink>
      </div>

      {err && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}

      {quote && (
        <div className={clsx(cardSurface, "p-4")}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-lg font-semibold tracking-tight text-slate-900">
                {quoteListingRouteTitle(quote)}
              </h1>
              <p className="mt-1.5 text-sm leading-snug text-slate-600">{quote.cargoDescription}</p>
              <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium text-slate-500">Amount</dt>
                  <dd className="text-sm font-medium text-slate-900">
                    {quote.amount} {quote.currency}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Status</dt>
                  <dd className="mt-0.5 flex flex-col gap-1.5">
                    <QuoteStatusBadge status={quote.displayStatus ?? quote.status} size="md" />
                    {quote.myDealRequestStatus === "rejected" ? (
                      <span className="inline-flex w-fit rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-800">
                        Your proposal was rejected by the shipper
                      </span>
                    ) : null}
                    {quote.myDealRequestStatus === "cancelled" ? (
                      <span className="inline-flex w-fit rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-800">
                        Another carrier was selected — you cannot submit again for this quote
                      </span>
                    ) : null}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Shipper pickup</dt>
                  <dd className="text-sm text-slate-800">
                    {quote.pickupAt ? new Date(quote.pickupAt).toLocaleString() : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Shipper delivery</dt>
                  <dd className="text-sm text-slate-800">
                    {quote.deliveryAt ? new Date(quote.deliveryAt).toLocaleString() : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Cargo weight (kg)</dt>
                  <dd className="text-sm text-slate-800">{quote.weightKg != null ? quote.weightKg : "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Shipment / vehicle / urgency</dt>
                  <dd className="text-sm text-slate-800">
                    {[quote.shipmentType, quote.vehicleType, quote.urgencyLevel].filter(Boolean).join(" · ") || "—"}
                  </dd>
                </div>
              </dl>
              {pricingInsight &&
              (pricingInsight.status === "model" || pricingInsight.status === "lane_history") &&
              pricingInsight.predicted_price != null ? (
                <div className="mt-4 rounded-md border border-teal-200 bg-teal-50/80 p-3 text-sm text-slate-800">
                  <p className="font-medium text-slate-900">
                    {pricingInsight.status === "model" ? "AI recommended price" : "Fair price band (lane history)"}
                  </p>
                  <p className="mt-1">
                    Suggested band:{" "}
                    <strong>
                      {pricingInsight.min_price?.toFixed(0)} – {pricingInsight.max_price?.toFixed(0)}
                    </strong>{" "}
                    {quote.currency} (center {pricingInsight.predicted_price.toFixed(0)} {quote.currency})
                  </p>
                  {typeof agreedPriceWatch === "number" && Number.isFinite(agreedPriceWatch) ? (
                    <p className="mt-1 text-xs text-slate-600">
                      Your draft bid {agreedPriceWatch.toFixed(0)} {quote.currency}{" "}
                      {agreedPriceWatch <= (pricingInsight.max_price ?? agreedPriceWatch) &&
                      agreedPriceWatch >= (pricingInsight.min_price ?? agreedPriceWatch)
                        ? "falls inside the band."
                        : "is outside the band — adjust if you want to align with this range."}
                    </p>
                  ) : (
                    <p className="mt-1 text-xs text-slate-600">Enter an agreed price below to compare to this band.</p>
                  )}
                  <p className="mt-1 text-xs text-slate-500">
                    {pricingInsight.status === "model" ? (
                      <>
                        Model {pricingInsight.model_version} · dataset {pricingInsight.dataset_version}
                        {pricingInsight.distance_km != null ? (
                          <>
                            {" · "}
                            {pricingInsight.distance_km.toFixed(1)} km
                            {pricingInsight.distance_source === "road_routing"
                              ? " (planned driving route, same basis as shipper map)"
                              : pricingInsight.distance_source === "haversine"
                                ? " (straight-line — enable Mapbox for driving distance)"
                                : ""}
                          </>
                        ) : null}
                      </>
                    ) : (
                      <>
                        From approved deal prices on this lane in your database
                        {pricingInsight.distance_km != null ? (
                          <>
                            {" · "}
                            {pricingInsight.distance_km.toFixed(1)} km
                            {pricingInsight.distance_source === "road_routing"
                              ? " (planned driving route)"
                              : pricingInsight.distance_source === "haversine"
                                ? " (straight-line)"
                                : ""}
                          </>
                        ) : null}
                      </>
                    )}
                  </p>
                </div>
              ) : pricingInsight?.status === "unavailable" ? (
                <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
                  <p className="font-medium text-slate-900">Model fair price</p>
                  <p className="mt-1 text-xs">{pricingInsight.reason ?? "Unavailable."}</p>
                </div>
              ) : null}
              {quote.pickup && quote.delivery ? (
                <div className="mt-4">
                  <p className="text-xs font-medium text-slate-500">Shipper pinned route (planned road path)</p>
                  <QuoteRouteMapPicker
                    pickup={quote.pickup}
                    delivery={quote.delivery}
                    plannedRoadRoute={plannedRoutePreview?.geometry ?? null}
                    interactive={false}
                    markerStyle="pin"
                    pickupLabel={quote.pickupArea ?? null}
                    deliveryLabel={quote.deliveryArea ?? null}
                    heightClass="h-[220px]"
                  />
                </div>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setChatOpen(true)}
              className={clsx(btnPrimaryOrange, "shrink-0")}
            >
              Open chat
            </button>
          </div>
        </div>
      )}

      <div className={clsx(cardSurface, "p-4")}>
        <h2 className="text-sm font-semibold text-slate-900">Request shipment approval</h2>
        <p className="mt-0.5 text-sm text-slate-600">
          Send price, route, and truck details for approval. Pickup and delivery timing uses the shipper&apos;s dates
          shown above.
        </p>
        {quote?.myDealRequestStatus === "pending" ? (
          <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            You already submitted an approval request for this quote. You can still chat with the shipper while they
            review it.
          </p>
        ) : null}
        {quote?.myDealRequestStatus === "rejected" ? (
          <p className="mt-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
            The shipper declined your proposal. You cannot send another approval request for this quote.
          </p>
        ) : null}
        {quote?.myDealRequestStatus === "cancelled" ? (
          <p className="mt-2 rounded-md border border-slate-200 bg-slate-100 px-3 py-2 text-sm text-slate-800">
            The shipper chose a different carrier for this quote. You cannot submit another proposal here.
          </p>
        ) : null}
        <form
          onSubmit={dealForm.handleSubmit(requestDeal)}
          className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          <div>
            <label className={fieldLabel}>Agreed price</label>
            <input
              type="number"
              step="any"
              className={fieldInput}
              disabled={dealBlocked}
              {...dealForm.register("agreedPrice", { required: true, valueAsNumber: true })}
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className={fieldLabel}>Route summary</label>
            <input className={fieldInput} disabled={dealBlocked} {...dealForm.register("routeSummary", { required: true })} />
          </div>
          <div>
            <label className={fieldLabel}>Truck number plate</label>
            <input className={fieldInput} disabled={dealBlocked} {...dealForm.register("truckNumberPlate", { required: true })} />
          </div>
          <div>
            <label className={fieldLabel}>Driver name</label>
            <input className={fieldInput} disabled={dealBlocked} {...dealForm.register("driverName", { required: true })} />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <button
              type="submit"
              disabled={dealBlocked}
              className={clsx(btnPrimaryOrange, dealBlocked && "cursor-not-allowed opacity-50")}
            >
              Send approval request
            </button>
          </div>
        </form>
      </div>

      {invoices.length > 0 && (
        <div className={clsx(cardSurface, "p-4")}>
          <h2 className="text-sm font-semibold text-slate-900">Invoices</h2>
          <p className="mt-0.5 text-xs text-slate-500">You can view or download invoices for this approved shipment.</p>
          <div className="mt-3 space-y-2">
            {invoices.map((inv) => (
              <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm">
                <div>
                  <p className="font-medium text-slate-900">{inv.invoiceNumber}</p>
                  <p className="text-xs text-slate-600">
                    {inv.paymentStatus === "paid" ? "Payment: Paid" : "Payment: Pending"} · {inv.amount.toFixed(2)} {inv.currency}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void viewInvoicePdf(inv.id)}
                    className="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
                  >
                    View PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => void downloadInvoicePdf(inv)}
                    className="rounded-md border border-orange-300 px-2.5 py-1 text-xs text-orange-700 hover:bg-orange-50"
                  >
                    Download PDF
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {chatOpen && (
        <div className="fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/30" onClick={() => setChatOpen(false)} />
          <aside className="absolute right-0 top-0 h-full w-full max-w-md border-l border-slate-200 bg-white shadow-2xl">
            <div className="border-b border-slate-200 px-4 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-slate-900">Quote chat</h2>
                  <p className="mt-0.5 truncate text-xs text-slate-600">
                    {quote?.customer?.contactName || quote?.customer?.companyName || "Shipper"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <button type="button" onClick={() => void clearChat()} className="text-sm text-slate-500 hover:underline">
                    Clear
                  </button>
                  <button type="button" onClick={() => setChatOpen(false)} className="text-sm text-slate-600">
                    Close
                  </button>
                </div>
              </div>
            </div>
            <div className="h-[calc(100%-9rem)] overflow-auto bg-slate-100 p-3">
              {chat.length === 0 ? (
                <p className="text-sm text-slate-500">No messages yet.</p>
              ) : (
                <QuoteChatMessageList messages={chat} currentUserId={currentUserId} variant="orange" />
              )}
            </div>
            <form onSubmit={chatForm.handleSubmit(sendMessage)} className="border-t border-slate-200 p-3">
              <div className="flex gap-2">
                <input
                  className="flex-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                  placeholder="Type message…"
                  {...chatForm.register("message", { required: true })}
                />
                <button type="submit" className={btnPrimaryOrange}>
                  Send
                </button>
              </div>
            </form>
          </aside>
        </div>
      )}

      {invoicePreviewUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="h-[88vh] w-full max-w-5xl overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
              <h3 className="text-sm font-semibold text-slate-900">{invoicePreviewName} (Preview)</h3>
              <button
                type="button"
                onClick={closeInvoicePreview}
                className="rounded-md border border-slate-300 px-3 py-1 text-sm text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
            <iframe title="Invoice Preview" src={invoicePreviewUrl} className="h-[calc(88vh-52px)] w-full" />
          </div>
        </div>
      )}
    </div>
  );
}
