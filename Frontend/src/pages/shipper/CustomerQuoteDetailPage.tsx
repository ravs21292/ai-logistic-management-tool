import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { toast } from "sonner";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as customerApi from "@/api/customerApi";
import type {
  ChatMessage,
  CustomerQuote,
  CustomerQuoteChatThread,
  InvoiceSummary,
  QuoteLatLng,
  RoutePreview,
} from "@/api/types";
import { useAppSelector } from "@/app/hooks";
import { QuoteChatMessageList } from "@/components/QuoteChatMessageList";
import { emitQuoteChatLeave, emitQuoteChatViewing } from "@/realtime/chatPresence";
import { quoteEditRequestFormSchema, quoteReasonSchema, shipperQuoteUpdateSchema } from "@/lib/validations";
import type { z } from "zod";
import { QuoteRouteMapPicker } from "@/components/QuoteRouteMapPicker";
import { QuoteStatusBadge } from "@/components/QuoteStatusBadge";
import { ShipmentLiveTrackingCard } from "@/components/ShipmentLiveTrackingCard";
import { ShipperBackLink } from "@/components/ShipperBackLink";
import { StarRatingInput, StarsDisplay } from "@/components/StarRatingInput";
import { btnPrimaryTeal, cardSurface, fieldInput, fieldLabel } from "@/lib/uiClasses";
import clsx from "clsx";

type EditFormIn = z.input<typeof shipperQuoteUpdateSchema>;
type EditFormOut = z.infer<typeof shipperQuoteUpdateSchema>;
type ReasonForm = z.infer<typeof quoteReasonSchema>;
type EditReqForm = z.infer<typeof quoteEditRequestFormSchema>;

function quotePinChanged(next: QuoteLatLng | null, prev: QuoteLatLng | null): boolean {
  if (!next && !prev) {
    return false;
  }
  if (!next || !prev) {
    return true;
  }
  return next.lat !== prev.lat || next.lng !== prev.lng;
}

function isoToDatetimeLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function CustomerQuoteDetailPage() {
  const { quoteId } = useParams<{ quoteId: string }>();
  const location = useLocation();
  const currentUserId = useAppSelector((s) => s.auth.user?.id ?? "");
  const [q, setQ] = useState<CustomerQuote | null>(null);
  const [editPinMode, setEditPinMode] = useState<"pickup" | "delivery">("pickup");
  const [editPickup, setEditPickup] = useState<QuoteLatLng | null>(null);
  const [editDelivery, setEditDelivery] = useState<QuoteLatLng | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [modal, setModal] = useState<"delete" | "edit" | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [chatThreads, setChatThreads] = useState<CustomerQuoteChatThread[]>([]);
  const [activeCarrierProfileId, setActiveCarrierProfileId] = useState<string>("");
  const activeCarrierProfileIdRef = useRef<string>("");
  const [chatOpen, setChatOpen] = useState(false);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [shipperRatingStars, setShipperRatingStars] = useState(0);
  const [shipperRatingComment, setShipperRatingComment] = useState("");
  const [plannedRoutePreview, setPlannedRoutePreview] = useState<RoutePreview | null>(null);
  const [invoices, setInvoices] = useState<InvoiceSummary[]>([]);
  const [invoicePreviewUrl, setInvoicePreviewUrl] = useState<string | null>(null);
  const [invoicePreviewName, setInvoicePreviewName] = useState<string>("");

  useEffect(() => {
    activeCarrierProfileIdRef.current = activeCarrierProfileId;
  }, [activeCarrierProfileId]);

  const fetchChatForCarrier = useCallback(
    async (targetQuoteId: string, carrierProfileId: string) => {
      if (!carrierProfileId) {
        setChat([]);
        return;
      }
      try {
        const c = await customerApi.listCustomerQuoteChat(targetQuoteId, carrierProfileId);
        setChat(c.items);
      } catch {
        setChat([]);
      }
    },
    []
  );

  const load = useCallback(async () => {
    if (!quoteId) return;
    setErr(null);
    try {
      const row = await customerApi.getMyQuote(quoteId);
      setQ(row);
      const threads = await customerApi.listCustomerQuoteChatThreads(quoteId);
      setChatThreads(threads.items);
      const currentActiveCarrierProfileId = activeCarrierProfileIdRef.current;
      const nextActiveCarrierProfileId =
        currentActiveCarrierProfileId && threads.items.some((t) => t.carrierProfileId === currentActiveCarrierProfileId)
          ? currentActiveCarrierProfileId
          : (threads.items[0]?.carrierProfileId ?? "");
      setActiveCarrierProfileId(nextActiveCarrierProfileId);
      await fetchChatForCarrier(quoteId, nextActiveCarrierProfileId);
      if (row.status === "accepted" || row.status === "completed") {
        const inv = await customerApi.listCustomerQuoteInvoices(quoteId);
        setInvoices(inv.items);
      } else {
        setInvoices([]);
      }
    } catch {
      setErr("Failed to load quote");
      setQ(null);
    }
  }, [quoteId, fetchChatForCarrier]);

  useEffect(() => {
    void load();
  }, [load]);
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
  }, [quoteId, load]);

  useEffect(() => {
    let done = false;
    if (!quoteId || !activeCarrierProfileId) {
      setChat([]);
      return;
    }
    void (async () => {
      try {
        const c = await customerApi.listCustomerQuoteChat(quoteId, activeCarrierProfileId);
        if (!done) {
          setChat(c.items);
        }
      } catch {
        if (!done) {
          setChat([]);
        }
      }
    })();
    return () => {
      done = true;
    };
  }, [quoteId, activeCarrierProfileId]);

  useEffect(() => {
    if (!quoteId || !chatOpen) return;
    emitQuoteChatViewing(quoteId);
    return () => {
      emitQuoteChatLeave(quoteId);
    };
  }, [quoteId, chatOpen]);

  const editForm = useForm<EditFormIn, unknown, EditFormOut>({
    resolver: zodResolver(shipperQuoteUpdateSchema),
  });

  useEffect(() => {
    if (q) {
      editForm.reset({
        pickupArea: q.pickupArea ?? "",
        deliveryArea: q.deliveryArea ?? "",
        originSummary: q.originSummary,
        destinationSummary: q.destinationSummary,
        cargoDescription: q.cargoDescription,
        amount: String(q.amount),
        currency: q.currency,
        pickupAt: isoToDatetimeLocal(q.pickupAt),
        deliveryAt: isoToDatetimeLocal(q.deliveryAt),
      });
      setEditPickup(q.pickup);
      setEditDelivery(q.delivery);
    }
  }, [q, editForm]);

  const pickupForRoute = q?.canSelfEdit ? editPickup ?? q.pickup : q?.pickup ?? null;
  const deliveryForRoute = q?.canSelfEdit ? editDelivery ?? q.delivery : q?.delivery ?? null;

  useEffect(() => {
    if (!pickupForRoute || !deliveryForRoute) {
      setPlannedRoutePreview(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const route = await customerApi.getRoutePreview({
          pickupLat: pickupForRoute.lat,
          pickupLng: pickupForRoute.lng,
          deliveryLat: deliveryForRoute.lat,
          deliveryLng: deliveryForRoute.lng,
          pickupAt: q?.pickupAt ?? undefined,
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
  }, [
    pickupForRoute?.lat,
    pickupForRoute?.lng,
    deliveryForRoute?.lat,
    deliveryForRoute?.lng,
    q?.pickupAt,
    q?.canSelfEdit,
  ]);

  const deleteReasonForm = useForm<ReasonForm>({ resolver: zodResolver(quoteReasonSchema) });
  const editRequestForm = useForm<EditReqForm>({ resolver: zodResolver(quoteEditRequestFormSchema) });
  const chatForm = useForm<{ message: string }>({ defaultValues: { message: "" } });

  async function onSelfEdit(values: EditFormOut) {
    if (!quoteId) return;
    setActionErr(null);
    try {
      const body: Record<string, unknown> = {};
      if (values.pickupArea !== undefined) body.pickupArea = values.pickupArea.trim();
      if (values.deliveryArea !== undefined) body.deliveryArea = values.deliveryArea.trim();
      if (values.originSummary !== undefined) body.originSummary = values.originSummary;
      if (values.destinationSummary !== undefined) body.destinationSummary = values.destinationSummary;
      if (values.cargoDescription !== undefined) body.cargoDescription = values.cargoDescription;
      if (values.amount !== undefined) body.amount = values.amount;
      if (values.currency !== undefined) body.currency = values.currency;
      if (q && quotePinChanged(editPickup, q.pickup)) {
        if (editPickup) {
          body.pickup = editPickup;
        }
      }
      if (q && quotePinChanged(editDelivery, q.delivery)) {
        if (editDelivery) {
          body.delivery = editDelivery;
        }
      }
      if (values.pickupAt !== undefined && values.pickupAt.trim() !== "") {
        body.pickupAt = new Date(values.pickupAt.trim()).toISOString();
      }
      if (values.deliveryAt !== undefined && values.deliveryAt.trim() !== "") {
        body.deliveryAt = new Date(values.deliveryAt.trim()).toISOString();
      }
      const updated = await customerApi.updateMyQuote(quoteId, body);
      setQ(updated);
      toast.success("Quote updated successfully.");
      editForm.reset({
        pickupArea: updated.pickupArea ?? "",
        deliveryArea: updated.deliveryArea ?? "",
        originSummary: updated.originSummary,
        destinationSummary: updated.destinationSummary,
        cargoDescription: updated.cargoDescription,
        amount: String(updated.amount),
        currency: updated.currency,
        pickupAt: isoToDatetimeLocal(updated.pickupAt),
        deliveryAt: isoToDatetimeLocal(updated.deliveryAt),
      });
    } catch (e: unknown) {
      setActionErr("Update failed. You may have no self-edit left, or the edit window expired.");
    }
  }

  async function onDeleteRequest(values: ReasonForm) {
    if (!quoteId) return;
    setActionErr(null);
    try {
      const updated = await customerApi.requestQuoteDelete(quoteId, values.reason);
      setQ(updated);
      toast.success("Delete request submitted successfully.");
      setModal(null);
      deleteReasonForm.reset();
    } catch {
      setActionErr("Could not submit delete request.");
    }
  }

  async function onEditRequest(values: EditReqForm) {
    if (!quoteId) return;
    setActionErr(null);
    try {
      const requestedChanges =
        values.requestedChangesText && values.requestedChangesText.trim().length > 0
          ? { description: values.requestedChangesText.trim() }
          : undefined;
      const updated = await customerApi.requestQuoteEdit(quoteId, values.reason, requestedChanges);
      setQ(updated);
      toast.success("Edit request submitted successfully.");
      setModal(null);
      editRequestForm.reset();
    } catch {
      setActionErr("Could not submit edit request.");
    }
  }

  async function onSendChat(values: { message: string }) {
    if (!quoteId) return;
    if (!activeCarrierProfileId) {
      toast.error("Select a carrier thread first.");
      return;
    }
    try {
      await customerApi.sendCustomerQuoteChat(quoteId, values.message, activeCarrierProfileId);
      toast.success("Message sent.");
      const c = await customerApi.listCustomerQuoteChat(quoteId, activeCarrierProfileId);
      const threads = await customerApi.listCustomerQuoteChatThreads(quoteId);
      setChat(c.items);
      setChatThreads(threads.items);
      chatForm.reset({ message: "" });
    } catch {
      setActionErr("Could not send message. Please refresh and try again.");
      toast.error("Message send failed.");
    }
  }

  async function onClearChat() {
    if (!quoteId) return;
    if (!activeCarrierProfileId) return;
    await customerApi.clearCustomerQuoteChat(quoteId, activeCarrierProfileId);
    const c = await customerApi.listCustomerQuoteChat(quoteId, activeCarrierProfileId);
    const threads = await customerApi.listCustomerQuoteChatThreads(quoteId);
    setChat(c.items);
    setChatThreads(threads.items);
    if (!threads.items.some((t) => t.carrierProfileId === activeCarrierProfileId)) {
      setActiveCarrierProfileId(threads.items[0]?.carrierProfileId ?? "");
    }
    toast.success("Chat hidden from your view. The other party still sees the full thread until they hide it.");
  }

  async function onConfirmComplete() {
    if (!quoteId) return;
    const trimmed = shipperRatingComment.trim();
    if (trimmed && shipperRatingStars === 0) {
      toast.error("Select a star rating if you add a comment.");
      return;
    }
    setConfirmBusy(true);
    setActionErr(null);
    try {
      const body =
        shipperRatingStars > 0
          ? { rateCarrier: { stars: shipperRatingStars, comment: trimmed || undefined } }
          : {};
      const updated = await customerApi.confirmQuoteComplete(quoteId, body);
      setQ(updated);
      const inv = await customerApi.listCustomerQuoteInvoices(quoteId);
      setInvoices(inv.items);
      setShipperRatingStars(0);
      setShipperRatingComment("");
      toast.success("Quote marked complete.");
    } catch {
      setActionErr("Could not confirm completion. The carrier must mark the shipment as delivered first.");
      toast.error("Could not confirm completion.");
    } finally {
      setConfirmBusy(false);
    }
  }

  async function viewInvoicePdf(invoiceId: string) {
    if (!quoteId) return;
    try {
      const blob = await customerApi.fetchCustomerInvoicePdf(quoteId, invoiceId, false);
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
      const blob = await customerApi.fetchCustomerInvoicePdf(quoteId, invoice.id, true);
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

  if (!quoteId) {
    return <p className="text-slate-600">Missing quote</p>;
  }

  if (err || !q) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-red-600">{err ?? "Not found"}</p>
        <ShipperBackLink to="/shipper/quotes">Back to quotes</ShipperBackLink>
      </div>
    );
  }

  const canDeleteRequest = q.status !== "cancelled" && !q.pendingDeleteRequest;
  const canEditRequest =
    !q.canSelfEdit && !q.pendingEditRequest && q.status !== "accepted" && q.status !== "cancelled";
  const selectedThread = chatThreads.find((t) => t.carrierProfileId === activeCarrierProfileId) ?? null;
  const canStillRateCarrier =
    q.shipment?.status === "delivered" &&
    q.status === "accepted" &&
    Boolean(q.shipment) &&
    !q.shipment.shipperToCarrierRating &&
    !q.shipment.shipperToCarrierSkippedAt &&
    !q.shipment.ratingRevealed;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <ShipperBackLink to="/shipper/quotes">Back to quotes</ShipperBackLink>
        <h1 className="mt-1.5 text-lg font-semibold tracking-tight text-slate-900">Quote detail</h1>
      </div>

      {actionErr && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{actionErr}</div>}

      <div className={clsx(cardSurface, "p-4")}>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium text-slate-500">Status</dt>
            <dd className="mt-0.5">
              <QuoteStatusBadge status={q.status} size="md" />
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Received</dt>
            <dd className="text-slate-800">{new Date(q.receivedAt).toLocaleString()}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Pickup date &amp; time</dt>
            <dd className="text-slate-800">{q.pickupAt ? new Date(q.pickupAt).toLocaleString() : "—"}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Delivery date &amp; time</dt>
            <dd className="text-slate-800">{q.deliveryAt ? new Date(q.deliveryAt).toLocaleString() : "—"}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Pickup city or region</dt>
            <dd className="text-slate-800">{q.pickupArea?.trim() ? q.pickupArea : "—"}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Delivery city or region</dt>
            <dd className="text-slate-800">{q.deliveryArea?.trim() ? q.deliveryArea : "—"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs font-medium text-slate-500">Pickup site notes</dt>
            <dd className="text-slate-800">{q.originSummary?.trim() ? q.originSummary : "—"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs font-medium text-slate-500">Delivery site notes</dt>
            <dd className="text-slate-800">{q.destinationSummary?.trim() ? q.destinationSummary : "—"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs font-medium text-slate-500">Cargo</dt>
            <dd className="whitespace-pre-wrap text-slate-800">{q.cargoDescription}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Amount</dt>
            <dd className="text-slate-800">
              {q.amount} {q.currency}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Self-edit window ends</dt>
            <dd className="text-slate-800">{new Date(q.customerEditWindowEndsAt).toLocaleString()}</dd>
          </div>
        </dl>
        {q.pickup && q.delivery ? (
          <div className="mt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Pinned pickup → delivery</h3>
            <p className="mt-0.5 text-xs text-slate-500">Planned driving route is shown when available.</p>
            <div className="mt-2">
              <QuoteRouteMapPicker
                pickup={q.pickup}
                delivery={q.delivery}
                plannedRoadRoute={plannedRoutePreview?.geometry ?? null}
                interactive={false}
                markerStyle="pin"
                pickupLabel={q.pickupArea ?? null}
                deliveryLabel={q.deliveryArea ?? null}
                heightClass="h-[220px]"
              />
            </div>
          </div>
        ) : null}
        <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-600">
          {q.customerSelfEditUsed && <span className="rounded bg-slate-100 px-2 py-1">Self-edit used</span>}
          {q.pendingDeleteRequest && <span className="rounded bg-amber-100 px-2 py-1">Delete request pending</span>}
          {q.pendingEditRequest && <span className="rounded bg-amber-100 px-2 py-1">Edit request pending</span>}
        </div>
      </div>

      {q.carrier && (q.status === "accepted" || q.status === "completed") && (
        <div className={clsx(cardSurface, "p-4")}>
          <h2 className="text-sm font-semibold text-slate-900">Carrier</h2>
          <p className="mt-0.5 text-xs text-slate-500">Assigned carrier after you approved the shipment request.</p>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium text-slate-500">Company</dt>
              <dd className="text-slate-800">{q.carrier.companyName ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Contact</dt>
              <dd className="text-slate-800">{q.carrier.contactName ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Phone</dt>
              <dd className="text-slate-800">{q.carrier.phone ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Email</dt>
              <dd className="break-all text-slate-800">{q.carrier.email ?? "—"}</dd>
            </div>
            {(q.carrier.dotNumber || q.carrier.mcNumber) && (
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-slate-500">DOT / MC</dt>
                <dd className="text-slate-800">
                  {[q.carrier.dotNumber && `DOT ${q.carrier.dotNumber}`, q.carrier.mcNumber && `MC ${q.carrier.mcNumber}`]
                    .filter(Boolean)
                    .join(" · ") || "—"}
                </dd>
              </div>
            )}
            <div className="sm:col-span-2">
              <dt className="text-xs font-medium text-slate-500">Address</dt>
              <dd className="text-slate-800">
                {[
                  q.carrier.addressLine1,
                  q.carrier.addressLine2,
                  [q.carrier.city, q.carrier.stateOrRegion, q.carrier.postalCode].filter(Boolean).join(", "),
                  q.carrier.country,
                ]
                  .filter(Boolean)
                  .join(", ") || "—"}
              </dd>
            </div>
          </dl>
        </div>
      )}

      {q.approvedDealRequest && (
        <div className={clsx(cardSurface, "p-4")}>
          <h2 className="text-sm font-semibold text-slate-900">Approved shipment plan</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Pickup and delivery timing follows the dates you set on this quote; the carrier confirms price, route, and
            vehicle details below.
          </p>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium text-slate-500">Agreed price</dt>
              <dd className="text-slate-800">
                {q.approvedDealRequest.agreedPrice} {q.approvedDealRequest.currency}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs font-medium text-slate-500">Route</dt>
              <dd className="text-slate-800">{q.approvedDealRequest.routeSummary}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Truck</dt>
              <dd className="text-slate-800">{q.approvedDealRequest.truckNumberPlate}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Driver</dt>
              <dd className="text-slate-800">{q.approvedDealRequest.driverName}</dd>
            </div>
          </dl>
        </div>
      )}

      {q.shipment && (
        <div className={clsx(cardSurface, "p-4")}>
          <h2 className="text-sm font-semibold text-slate-900">Shipment</h2>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium text-slate-500">Reference</dt>
              <dd className="font-medium text-slate-900">{q.shipment.referenceCode}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Status</dt>
              <dd className="capitalize text-slate-800">{q.shipment.status.replace(/_/g, " ")}</dd>
            </div>
            {q.shipment.startedAt && (
              <div>
                <dt className="text-xs font-medium text-slate-500">Started</dt>
                <dd className="text-slate-800">{new Date(q.shipment.startedAt).toLocaleString()}</dd>
              </div>
            )}
            {q.shipment.deliveredAt && (
              <div>
                <dt className="text-xs font-medium text-slate-500">Delivered (carrier)</dt>
                <dd className="text-slate-800">{new Date(q.shipment.deliveredAt).toLocaleString()}</dd>
              </div>
            )}
            {q.shipment.completedAt && (
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-slate-500">Completed</dt>
                <dd className="text-slate-800">{new Date(q.shipment.completedAt).toLocaleString()}</dd>
              </div>
            )}
            {q.shipment.ratingRevealed ? (
              q.shipment.carrierToShipperRating ? (
                <div className="sm:col-span-2 rounded-md border border-slate-100 bg-slate-50/80 p-3">
                  <dt className="text-xs font-medium text-slate-500">Carrier feedback</dt>
                  <dd className="mt-1 text-slate-800">
                    <span className="mr-2 inline-flex items-center gap-1 align-middle">
                      <StarsDisplay stars={q.shipment.carrierToShipperRating.stars} />
                    </span>
                    <span className="text-sm text-slate-600">
                      {new Date(q.shipment.carrierToShipperRating.ratedAt).toLocaleString()}
                    </span>
                    {q.shipment.carrierToShipperRating.comment && (
                      <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
                        {q.shipment.carrierToShipperRating.comment}
                      </p>
                    )}
                  </dd>
                </div>
              ) : (
                <div className="sm:col-span-2 rounded-md border border-slate-200 bg-slate-50 p-3">
                  <dt className="text-xs font-medium text-slate-500">Carrier feedback</dt>
                  <dd className="mt-1 text-sm text-slate-700">Carrier did not leave a rating.</dd>
                </div>
              )
            ) : null}
            {q.shipment.status === "completed" && q.shipment.shipperToCarrierRating && (
              <div className="sm:col-span-2 rounded-md border border-teal-100 bg-teal-50/40 p-3">
                <dt className="text-xs font-medium text-slate-500">Your rating for the carrier</dt>
                <dd className="mt-1 text-slate-800">
                  <StarsDisplay stars={q.shipment.shipperToCarrierRating.stars} />
                  {q.shipment.shipperToCarrierRating.comment && (
                    <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
                      {q.shipment.shipperToCarrierRating.comment}
                    </p>
                  )}
                </dd>
              </div>
            )}
          </dl>
          <ShipmentLiveTrackingCard shipmentId={q.shipment.id} portal="customer" />
        </div>
      )}

      {invoices.length > 0 && (
        <div className={clsx(cardSurface, "p-4")}>
          <h2 className="text-sm font-semibold text-slate-900">Invoices</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Pending invoice is created when you approve a carrier request. Paid invoice is generated when you mark shipment complete.
          </p>
          <div className="mt-3 space-y-2">
            {invoices.map((inv) => (
              <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm">
                <div>
                  <p className="font-medium text-slate-900">{inv.invoiceNumber}</p>
                  <p className="text-xs text-slate-600">
                    {inv.paymentStatus === "paid" ? "Payment: Paid" : "Payment: Pending"} · {inv.amount.toFixed(2)} {inv.currency} · issued{" "}
                    {new Date(inv.issuedAt).toLocaleString()}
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
                    className="rounded-md border border-teal-300 px-2.5 py-1 text-xs text-teal-700 hover:bg-teal-50"
                  >
                    Download PDF
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {q.shipment?.status === "delivered" && q.status === "accepted" && (
        <div className="rounded-lg border border-teal-200 bg-teal-50/60 p-4">
          <h2 className="text-sm font-semibold text-slate-900">Confirm completion</h2>
          <p className="mt-1 text-sm text-slate-600">
            The carrier marked this shipment as delivered. Close the quote now, or optionally leave a rating before{" "}
            {q.shipment?.ratingRevealAt ? new Date(q.shipment.ratingRevealAt).toLocaleString() : "the rating deadline"}.
          </p>
          {canStillRateCarrier ? (
            <div className="mt-4 space-y-2">
              <p className="text-xs font-medium text-slate-600">Rate the carrier (optional)</p>
              <StarRatingInput value={shipperRatingStars} onChange={setShipperRatingStars} disabled={confirmBusy} />
              <label className={fieldLabel}>Comment (optional)</label>
              <textarea
                className={fieldInput}
                rows={2}
                value={shipperRatingComment}
                disabled={confirmBusy}
                onChange={(e) => setShipperRatingComment(e.target.value)}
                placeholder="Share feedback about this carrier…"
              />
            </div>
          ) : (
            <p className="mt-3 text-xs text-slate-600">
              Rating is no longer available because the rating window ended.
            </p>
          )}
          <button
            type="button"
            disabled={confirmBusy}
            onClick={() => void onConfirmComplete()}
            className={clsx(btnPrimaryTeal, "mt-4 disabled:opacity-50")}
          >
            {confirmBusy ? "…" : "Mark quote complete"}
          </button>
        </div>
      )}

      {q.canSelfEdit && (
        <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-4">
          <h2 className="text-sm font-semibold text-slate-900">Your one self-service edit</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            You can update this quote once while it is in draft or submitted status and before the window above ends.
          </p>
          <form onSubmit={editForm.handleSubmit(onSelfEdit)} className="mt-3 space-y-3">
            {q.pickup && q.delivery ? (
              <div>
                <p className="mb-2 text-xs text-slate-600">Adjust map pins if needed (counts toward your one edit).</p>
                <QuoteRouteMapPicker
                  pickup={editPickup}
                  delivery={editDelivery}
                  plannedRoadRoute={plannedRoutePreview?.geometry ?? null}
                  interactive
                  activePin={editPinMode}
                  onActivePinChange={setEditPinMode}
                  onPlace={(which, pt) => {
                    if (which === "pickup") {
                      setEditPickup(pt);
                    } else {
                      setEditDelivery(pt);
                    }
                    const areaField = which === "pickup" ? "pickupArea" : "deliveryArea";
                    void (async () => {
                      try {
                        const label = await customerApi.reverseGeocodePlaceName(pt.lat, pt.lng);
                        if (label) {
                          editForm.setValue(areaField, label, { shouldDirty: true, shouldValidate: true });
                        }
                      } catch {
                        /* keep existing area if geocode fails */
                      }
                    })();
                  }}
                  heightClass="h-[240px]"
                />
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={fieldLabel}>Pickup city or region</label>
                <input className={fieldInput} {...editForm.register("pickupArea")} />
              </div>
              <div>
                <label className={fieldLabel}>Delivery city or region</label>
                <input className={fieldInput} {...editForm.register("deliveryArea")} />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={fieldLabel}>Pickup date &amp; time</label>
                <input type="datetime-local" className={fieldInput} {...editForm.register("pickupAt")} />
              </div>
              <div>
                <label className={fieldLabel}>Delivery date &amp; time</label>
                <input type="datetime-local" className={fieldInput} {...editForm.register("deliveryAt")} />
              </div>
            </div>
            <div>
              <label className={fieldLabel}>Pickup site notes</label>
              <input className={fieldInput} {...editForm.register("originSummary")} />
            </div>
            <div>
              <label className={fieldLabel}>Delivery site notes</label>
              <input className={fieldInput} {...editForm.register("destinationSummary")} />
            </div>
            <div>
              <label className={fieldLabel}>Cargo</label>
              <textarea rows={3} className={fieldInput} {...editForm.register("cargoDescription")} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={fieldLabel}>Amount</label>
                <input type="number" step="any" className={fieldInput} {...editForm.register("amount")} />
              </div>
              <div>
                <label className={fieldLabel}>Currency</label>
                <input className={fieldInput} {...editForm.register("currency")} />
              </div>
            </div>
            <button type="submit" className={btnPrimaryTeal}>
              Save my one edit
            </button>
          </form>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {canDeleteRequest && (
          <button
            type="button"
            onClick={() => {
              setActionErr(null);
              setModal("delete");
            }}
            className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-sm text-red-700 hover:bg-red-50"
          >
            Request deletion (admin review)
          </button>
        )}
        {canEditRequest && (
          <button
            type="button"
            onClick={() => {
              setActionErr(null);
              setModal("edit");
            }}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 hover:bg-slate-50"
          >
            Request changes from admin
          </button>
        )}
        <button
          type="button"
          onClick={() => setChatOpen(true)}
          className="rounded-md border border-teal-300 bg-white px-3 py-1.5 text-sm text-teal-700 hover:bg-teal-50"
        >
          Open chat
        </button>
      </div>
      {chatOpen && (
        <div className="fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/30" onClick={() => setChatOpen(false)} />
          <aside className="absolute right-0 top-0 h-full w-full max-w-5xl border-l border-slate-200 bg-white shadow-2xl">
            <div className="border-b border-slate-200 px-4 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-slate-900">Quote chat</h2>
                  <p className="mt-0.5 truncate text-xs text-slate-600">
                    {selectedThread
                      ? `${selectedThread.contactName || selectedThread.companyName} (${selectedThread.companyName})`
                      : "Select a carrier conversation"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <button type="button" onClick={() => void onClearChat()} className="text-sm text-slate-500 hover:underline">
                    Clear
                  </button>
                  <button type="button" onClick={() => setChatOpen(false)} className="text-sm text-slate-600">
                    Close
                  </button>
                </div>
              </div>
            </div>
            <div className="grid h-[calc(100%-9rem)] grid-cols-1 md:grid-cols-[1fr_280px]">
              <div className="flex min-h-0 flex-col bg-slate-100">
                <div className="flex-1 overflow-auto p-3">
                  {chatThreads.length === 0 ? (
                    <p className="text-sm text-slate-500">
                      No carrier conversation yet. Once carriers message you on this quote, each carrier thread appears here.
                    </p>
                  ) : chat.length === 0 ? (
                    <p className="text-sm text-slate-500">No messages yet in this conversation.</p>
                  ) : (
                    <QuoteChatMessageList messages={chat} currentUserId={currentUserId} variant="teal" />
                  )}
                </div>
                <form onSubmit={chatForm.handleSubmit(onSendChat)} className="border-t border-slate-200 bg-white p-3">
                  <div className="flex gap-2">
                    <input
                      className="flex-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                      placeholder={
                        selectedThread
                          ? `Message ${selectedThread.contactName || selectedThread.companyName}...`
                          : "Select a carrier conversation"
                      }
                      disabled={!selectedThread}
                      {...chatForm.register("message", { required: true })}
                    />
                    <button type="submit" className={btnPrimaryTeal} disabled={!selectedThread}>
                      Send
                    </button>
                  </div>
                </form>
              </div>
              <div className="min-h-0 border-l border-slate-200 bg-white">
                <div className="border-b border-slate-200 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Carriers
                </div>
                <div className="h-[calc(100%-33px)] overflow-auto p-2">
                  {chatThreads.length === 0 ? (
                    <p className="p-2 text-xs text-slate-500">No carrier threads yet.</p>
                  ) : (
                    chatThreads.map((t) => {
                      const active = t.carrierProfileId === activeCarrierProfileId;
                      return (
                        <button
                          key={t.carrierProfileId}
                          type="button"
                          onClick={() => setActiveCarrierProfileId(t.carrierProfileId)}
                          className={clsx(
                            "mb-1.5 w-full rounded-md border px-2.5 py-2 text-left",
                            active
                              ? "border-teal-300 bg-teal-50"
                              : "border-slate-200 bg-white hover:bg-slate-50"
                          )}
                        >
                          <p className="truncate text-sm font-medium text-slate-900">
                            {t.contactName || t.companyName}
                          </p>
                          <p className="truncate text-xs text-slate-600">{t.companyName}</p>
                          <p className="mt-1 truncate text-xs text-slate-500">{t.lastMessagePreview}</p>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}

      {modal === "delete" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-4 shadow-lg">
            <h3 className="text-sm font-semibold text-slate-900">Request quote deletion</h3>
            <p className="mt-1 text-sm text-slate-600">An administrator will review your reason before removing the quote.</p>
            <form onSubmit={deleteReasonForm.handleSubmit(onDeleteRequest)} className="mt-3 space-y-3">
              <textarea
                rows={4}
                placeholder="Reason (min. 10 characters)"
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                {...deleteReasonForm.register("reason")}
              />
              {deleteReasonForm.formState.errors.reason && (
                <p className="text-xs text-red-600">{deleteReasonForm.formState.errors.reason.message}</p>
              )}
              <div className="flex justify-end gap-2">
                <button type="button" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm" onClick={() => setModal(null)}>
                  Cancel
                </button>
                <button type="submit" className="rounded-md bg-red-600 px-3 py-1.5 text-sm text-white">
                  Submit request
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {modal === "edit" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-4 shadow-lg">
            <h3 className="text-sm font-semibold text-slate-900">Request admin to edit quote</h3>
            <p className="mt-1 text-sm text-slate-600">
              Your one self-edit is no longer available. Describe what needs to change.
            </p>
            <form onSubmit={editRequestForm.handleSubmit(onEditRequest)} className="mt-3 space-y-3">
              <textarea
                rows={3}
                placeholder="Reason (min. 10 characters)"
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                {...editRequestForm.register("reason")}
              />
              {editRequestForm.formState.errors.reason && (
                <p className="text-xs text-red-600">{editRequestForm.formState.errors.reason.message}</p>
              )}
              <textarea
                rows={3}
                placeholder="Describe desired changes (optional)"
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                {...editRequestForm.register("requestedChangesText")}
              />
              <div className="flex justify-end gap-2">
                <button type="button" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm" onClick={() => setModal(null)}>
                  Cancel
                </button>
                <button type="submit" className={btnPrimaryTeal}>
                  Submit request
                </button>
              </div>
            </form>
          </div>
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
