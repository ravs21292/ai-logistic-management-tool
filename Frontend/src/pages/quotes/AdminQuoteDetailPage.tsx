import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import * as adminApi from "@/api/adminApi";
import type { AdminQuoteDetail, InvoiceSummary, RoutePreview } from "@/api/types";
import { QuoteStatusBadge } from "@/components/QuoteStatusBadge";
import { StarsDisplay } from "@/components/StarRatingInput";
import { QuoteRouteMapPicker } from "@/components/QuoteRouteMapPicker";
import { ShipmentLiveTrackingCard } from "@/components/ShipmentLiveTrackingCard";

const STATUSES = ["draft", "submitted", "quoted", "accepted", "rejected", "expired", "cancelled"] as const;

export function AdminQuoteDetailPage() {
  const { quoteId } = useParams<{ quoteId: string }>();
  const navigate = useNavigate();
  const [q, setQ] = useState<AdminQuoteDetail | null>(null);
  const [plannedRoutePreview, setPlannedRoutePreview] = useState<RoutePreview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [invoices, setInvoices] = useState<InvoiceSummary[]>([]);
  const [invoicePreviewUrl, setInvoicePreviewUrl] = useState<string | null>(null);
  const [invoicePreviewName, setInvoicePreviewName] = useState<string>("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const [applyForm, setApplyForm] = useState({
    pickupArea: "",
    deliveryArea: "",
    originSummary: "",
    destinationSummary: "",
    cargoDescription: "",
    amount: "",
    currency: "",
    status: "" as string,
    adminNote: "",
  });

  const load = useCallback(async () => {
    if (!quoteId) return;
    setErr(null);
    try {
      const row = await adminApi.getAdminQuote(quoteId);
      setQ(row);
      if (row.status === "accepted" || row.status === "completed") {
        const inv = await adminApi.listAdminQuoteInvoices(quoteId);
        setInvoices(inv.items);
      } else {
        setInvoices([]);
      }
      setApplyForm({
        pickupArea: row.pickupArea ?? "",
        deliveryArea: row.deliveryArea ?? "",
        originSummary: row.originSummary,
        destinationSummary: row.destinationSummary,
        cargoDescription: row.cargoDescription,
        amount: String(row.amount),
        currency: row.currency,
        status: row.status,
        adminNote: "",
      });
    } catch {
      setErr("Failed to load quote");
      setQ(null);
    }
  }, [quoteId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!q?.pickup || !q?.delivery) {
      setPlannedRoutePreview(null);
      return;
    }
    const pickup = q.pickup;
    const delivery = q.delivery;
    let cancelled = false;
    void (async () => {
      try {
        const route = await adminApi.getAdminRoutePreview({
          pickupLat: pickup.lat,
          pickupLng: pickup.lng,
          deliveryLat: delivery.lat,
          deliveryLng: delivery.lng,
          pickupAt: q.pickupAt ?? undefined,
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
  }, [q?.pickup?.lat, q?.pickup?.lng, q?.delivery?.lat, q?.delivery?.lng, q?.pickupAt]);

  async function approveDelete() {
    if (!q?.pendingDeleteRequest) return;
    setBusy(true);
    try {
      await adminApi.approveQuoteDeleteRequest(q.pendingDeleteRequest.id);
      toast.success("Delete request approved. Quote removed.");
      window.dispatchEvent(new Event("fsm-notifications-changed"));
      navigate("/quotes", { replace: true });
    } catch {
      setErr("Approve delete failed");
    } finally {
      setBusy(false);
    }
  }

  async function rejectDelete() {
    if (!q?.pendingDeleteRequest) return;
    setBusy(true);
    try {
      await adminApi.rejectQuoteDeleteRequest(q.pendingDeleteRequest.id, note.trim() || undefined);
      setNote("");
      toast.success("Delete request declined.");
      window.dispatchEvent(new Event("fsm-notifications-changed"));
      await load();
    } catch {
      setErr("Reject delete failed");
    } finally {
      setBusy(false);
    }
  }

  async function applyEdit() {
    if (!q?.pendingEditRequest) return;
    setBusy(true);
    try {
      const body: Record<string, unknown> = {};
      if (applyForm.pickupArea.trim() !== (q.pickupArea ?? "").trim()) body.pickupArea = applyForm.pickupArea.trim();
      if (applyForm.deliveryArea.trim() !== (q.deliveryArea ?? "").trim()) body.deliveryArea = applyForm.deliveryArea.trim();
      if (applyForm.originSummary !== q.originSummary) body.originSummary = applyForm.originSummary;
      if (applyForm.destinationSummary !== q.destinationSummary) body.destinationSummary = applyForm.destinationSummary;
      if (applyForm.cargoDescription !== q.cargoDescription) body.cargoDescription = applyForm.cargoDescription;
      const amt = Number(applyForm.amount);
      if (!Number.isNaN(amt) && amt !== q.amount) body.amount = amt;
      if (applyForm.currency.trim() && applyForm.currency.toUpperCase() !== q.currency) {
        body.currency = applyForm.currency.trim();
      }
      if (applyForm.status && applyForm.status !== q.status) body.status = applyForm.status;
      if (applyForm.adminNote.trim()) body.adminNote = applyForm.adminNote.trim();
      await adminApi.applyQuoteEditRequest(q.pendingEditRequest.id, body);
      toast.success("Quote request updated successfully.");
      window.dispatchEvent(new Event("fsm-notifications-changed"));
      await load();
    } catch {
      setErr("Apply edit failed");
    } finally {
      setBusy(false);
    }
  }

  async function rejectEdit() {
    if (!q?.pendingEditRequest) return;
    setBusy(true);
    try {
      await adminApi.rejectQuoteEditRequest(q.pendingEditRequest.id, note.trim() || undefined);
      setNote("");
      toast.success("Edit request cancelled.");
      window.dispatchEvent(new Event("fsm-notifications-changed"));
      await load();
    } catch {
      setErr("Reject edit failed");
    } finally {
      setBusy(false);
    }
  }

  async function viewInvoicePdf(invoiceId: string) {
    try {
      const blob = await adminApi.fetchAdminInvoicePdf(invoiceId, false);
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

  async function downloadInvoicePdf(inv: InvoiceSummary) {
    try {
      const blob = await adminApi.fetchAdminInvoicePdf(inv.id, true);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${inv.invoiceNumber}.pdf`;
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
    return <p className="text-slate-600">Missing quote id</p>;
  }

  if (err && !q) {
    return (
      <div className="space-y-4">
        <p className="text-red-600">{err}</p>
        <Link to="/quotes" className="text-indigo-600 hover:underline">
          ← Back to quotes
        </Link>
      </div>
    );
  }

  if (!q) {
    return <p className="text-slate-600">Loading…</p>;
  }

  const cust = q.customer as { companyName?: string; contactName?: string; email?: string } | null;
  const carr = q.carrier as { companyName?: string; contactName?: string; email?: string } | null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link to="/quotes" className="text-sm text-indigo-600 hover:underline">
          ← All quotes
        </Link>
        <h1 className="mt-2 text-xl font-semibold text-slate-900">Quote</h1>
      </div>

      {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}

      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Customer</h2>
        <p className="mt-1 text-slate-900">{cust?.companyName ?? "—"}</p>
        <p className="text-sm text-slate-600">{cust?.contactName}</p>
        <p className="text-sm text-slate-600">{cust?.email}</p>
      </div>

      {q.carrierProfileId && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Carrier</h2>
          <p className="mt-1 text-slate-900">{carr?.companyName ?? "—"}</p>
          <p className="text-sm text-slate-600">{carr?.contactName}</p>
          <p className="text-sm text-slate-600">{carr?.email}</p>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-slate-500">Status</dt>
            <dd className="mt-0.5">
              <QuoteStatusBadge status={q.status} size="md" />
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Received</dt>
            <dd>{new Date(q.receivedAt).toLocaleString()}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Pickup date &amp; time (shipper)</dt>
            <dd>{q.pickupAt ? new Date(q.pickupAt).toLocaleString() : "—"}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Delivery date &amp; time (shipper)</dt>
            <dd>{q.deliveryAt ? new Date(q.deliveryAt).toLocaleString() : "—"}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Pickup city or region</dt>
            <dd>{q.pickupArea?.trim() ? q.pickupArea : "—"}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Delivery city or region</dt>
            <dd>{q.deliveryArea?.trim() ? q.deliveryArea : "—"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-slate-500">Pickup site notes</dt>
            <dd>{q.originSummary?.trim() ? q.originSummary : "—"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-slate-500">Delivery site notes</dt>
            <dd>{q.destinationSummary?.trim() ? q.destinationSummary : "—"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-slate-500">Cargo</dt>
            <dd className="whitespace-pre-wrap">{q.cargoDescription}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Amount</dt>
            <dd>
              {q.amount} {q.currency}
            </dd>
          </div>
          {q.pickup && q.delivery ? (
            <div className="sm:col-span-2">
              <dt className="text-slate-500">Shipper map pins</dt>
              <dd className="mt-2">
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
              </dd>
            </div>
          ) : null}
          <div>
            <dt className="text-slate-500">Shipper self-edit</dt>
            <dd>
              {q.customerSelfEditUsed ? "Used" : "Not used"} · window ends{" "}
              {q.customerEditWindowEndsAt ? new Date(q.customerEditWindowEndsAt).toLocaleString() : "—"}
            </dd>
          </div>
        </dl>
      </div>

      {q.shipment && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Shipment & peer feedback</h2>
          <p className="mt-1 text-xs text-slate-500">
            One-time optional ratings after delivery / completion, stored on this shipment.
          </p>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-slate-500">Shipment reference</dt>
              <dd className="font-medium text-slate-900">{q.shipment.referenceCode}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Shipment status</dt>
              <dd className="capitalize text-slate-800">{q.shipment.status.replace(/_/g, " ")}</dd>
            </div>
            {q.shipment.deliveredAt && (
              <div>
                <dt className="text-slate-500">Delivered (carrier)</dt>
                <dd>{new Date(q.shipment.deliveredAt).toLocaleString()}</dd>
              </div>
            )}
            {q.shipment.completedAt && (
              <div>
                <dt className="text-slate-500">Completed</dt>
                <dd>{new Date(q.shipment.completedAt).toLocaleString()}</dd>
              </div>
            )}
          </dl>

          <div className="mt-5 space-y-5 border-t border-slate-100 pt-5">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Carrier → shipper (customer)
              </h3>
              {q.shipment.carrierToShipperRating ? (
                <div className="mt-2 text-sm text-slate-800">
                  <StarsDisplay stars={q.shipment.carrierToShipperRating.stars} />
                  <span className="ml-2 text-xs text-slate-500">
                    {new Date(q.shipment.carrierToShipperRating.ratedAt).toLocaleString()}
                  </span>
                  {q.shipment.carrierToShipperRating.comment && (
                    <p className="mt-2 whitespace-pre-wrap text-slate-700">{q.shipment.carrierToShipperRating.comment}</p>
                  )}
                </div>
              ) : q.shipment.carrierToShipperSkippedAt ? (
                <p className="mt-2 text-sm text-slate-600">Carrier chose not to leave feedback.</p>
              ) : (
                <p className="mt-2 text-sm text-slate-400">No carrier feedback recorded for this shipment yet.</p>
              )}
            </div>
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Shipper → carrier
              </h3>
              {q.shipment.shipperToCarrierRating ? (
                <div className="mt-2 text-sm text-slate-800">
                  <StarsDisplay stars={q.shipment.shipperToCarrierRating.stars} />
                  <span className="ml-2 text-xs text-slate-500">
                    {new Date(q.shipment.shipperToCarrierRating.ratedAt).toLocaleString()}
                  </span>
                  {q.shipment.shipperToCarrierRating.comment && (
                    <p className="mt-2 whitespace-pre-wrap text-slate-700">{q.shipment.shipperToCarrierRating.comment}</p>
                  )}
                </div>
              ) : q.shipment.shipperToCarrierSkippedAt ? (
                <p className="mt-2 text-sm text-slate-600">Shipper completed the quote without rating the carrier.</p>
              ) : (
                <p className="mt-2 text-sm text-slate-400">No shipper feedback recorded yet (quote may not be completed).</p>
              )}
            </div>
          </div>
          <ShipmentLiveTrackingCard shipmentId={q.shipment.id} portal="admin" />
        </div>
      )}

      {invoices.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Invoices</h2>
          <p className="mt-1 text-xs text-slate-500">Admin can view invoice PDFs inline and download copies for auditing.</p>
          <div className="mt-3 space-y-2">
            {invoices.map((inv) => (
              <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 px-3 py-2 text-sm">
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
                    className="rounded-md border border-indigo-300 px-2.5 py-1 text-xs text-indigo-700 hover:bg-indigo-50"
                  >
                    Download PDF
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {q.pendingDeleteRequest && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-6">
          <h2 className="text-lg font-semibold text-slate-900">Pending delete request</h2>
          <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{q.pendingDeleteRequest.reason}</p>
          <p className="mt-1 text-xs text-slate-500">Submitted {new Date(q.pendingDeleteRequest.createdAt).toLocaleString()}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void approveDelete()}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700 disabled:opacity-50"
            >
              Approve & delete quote
            </button>
          </div>
          <div className="mt-4 border-t border-amber-200 pt-4">
            <label className="block text-sm font-medium text-slate-700">Reject with optional note</label>
            <textarea
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void rejectDelete()}
              className="mt-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm disabled:opacity-50"
            >
              Reject request
            </button>
          </div>
        </div>
      )}

      {q.pendingEditRequest && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-6">
          <h2 className="text-lg font-semibold text-slate-900">Pending edit request</h2>
          <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{q.pendingEditRequest.reason}</p>
          {q.pendingEditRequest.requestedChanges && (
            <pre className="mt-2 overflow-x-auto rounded bg-white p-3 text-xs text-slate-700">
              {JSON.stringify(q.pendingEditRequest.requestedChanges, null, 2)}
            </pre>
          )}
          <p className="mt-1 text-xs text-slate-500">Submitted {new Date(q.pendingEditRequest.createdAt).toLocaleString()}</p>

          <h3 className="mt-6 text-sm font-semibold text-slate-800">Apply changes to quote</h3>
          <p className="text-xs text-slate-600">Adjust fields below, then apply. Only changed fields are sent.</p>
          <div className="mt-3 grid gap-3">
            <label className="block text-xs font-medium text-slate-600">Pickup city or region</label>
            <input
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              value={applyForm.pickupArea}
              onChange={(e) => setApplyForm((f) => ({ ...f, pickupArea: e.target.value }))}
            />
            <label className="block text-xs font-medium text-slate-600">Delivery city or region</label>
            <input
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              value={applyForm.deliveryArea}
              onChange={(e) => setApplyForm((f) => ({ ...f, deliveryArea: e.target.value }))}
            />
            <label className="block text-xs font-medium text-slate-600">Pickup site notes</label>
            <input
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              value={applyForm.originSummary}
              onChange={(e) => setApplyForm((f) => ({ ...f, originSummary: e.target.value }))}
            />
            <label className="block text-xs font-medium text-slate-600">Delivery site notes</label>
            <input
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              value={applyForm.destinationSummary}
              onChange={(e) => setApplyForm((f) => ({ ...f, destinationSummary: e.target.value }))}
            />
            <textarea
              rows={3}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              value={applyForm.cargoDescription}
              onChange={(e) => setApplyForm((f) => ({ ...f, cargoDescription: e.target.value }))}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                value={applyForm.amount}
                onChange={(e) => setApplyForm((f) => ({ ...f, amount: e.target.value }))}
              />
              <input
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                value={applyForm.currency}
                onChange={(e) => setApplyForm((f) => ({ ...f, currency: e.target.value }))}
              />
            </div>
            <select
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              value={applyForm.status}
              onChange={(e) => setApplyForm((f) => ({ ...f, status: e.target.value }))}
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <textarea
              placeholder="Internal note (optional)"
              rows={2}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              value={applyForm.adminNote}
              onChange={(e) => setApplyForm((f) => ({ ...f, adminNote: e.target.value }))}
            />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void applyEdit()}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              Apply edit & close request
            </button>
          </div>
          <div className="mt-4 border-t border-indigo-200 pt-4">
            <label className="block text-sm font-medium text-slate-700">Reject with optional note</label>
            <textarea
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void rejectEdit()}
              className="mt-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm disabled:opacity-50"
            >
              Reject request
            </button>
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
