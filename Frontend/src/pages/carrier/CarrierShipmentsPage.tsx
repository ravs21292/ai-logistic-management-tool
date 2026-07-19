import { Fragment, useEffect, useState } from "react";
import { toast } from "sonner";
import * as carrierApi from "@/api/carrierApi";
import type { CarrierShipment } from "@/api/types";
import { CarrierBackLink } from "@/components/CarrierBackLink";
import { StarRatingInput } from "@/components/StarRatingInput";
import { ShipmentLiveTrackingCard } from "@/components/ShipmentLiveTrackingCard";
import { btnPrimaryOrange, fieldInput, responsiveDataTableMin, responsiveDataTableShell } from "@/lib/uiClasses";
import clsx from "clsx";

function ShipperRatingPanel({ shipment, onUpdated }: { shipment: CarrierShipment; onUpdated: () => void }) {
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  if (shipment.canRateShipper) {
    return (
      <div className="mt-2 max-w-md space-y-2 rounded-md border border-amber-200 bg-amber-50/60 p-3">
        <p className="text-xs font-medium text-slate-800">Rate the shipper (optional, one time)</p>
        <p className="text-xs text-slate-600">
          After you skip or submit, you cannot change this. If the shipper completes the quote first, this option
          closes.
        </p>
        <StarRatingInput value={stars} onChange={setStars} disabled={busy} size="sm" />
        <textarea
          className={clsx(fieldInput, "text-xs")}
          rows={2}
          value={comment}
          disabled={busy}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Optional comment…"
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              const t = comment.trim();
              if (t && stars === 0) {
                toast.error("Select stars if you add a comment.");
                return;
              }
              if (stars === 0) {
                toast.error("Select a rating or use Skip.");
                return;
              }
              setBusy(true);
              try {
                await carrierApi.rateShipperOnShipment(shipment.id, {
                  stars,
                  comment: t || undefined,
                });
                toast.success("Thanks for your feedback.");
                onUpdated();
              } catch {
                toast.error("Could not save rating.");
              } finally {
                setBusy(false);
              }
            }}
            className={clsx(btnPrimaryOrange, "px-2 py-1 text-xs")}
          >
            Submit rating
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await carrierApi.skipShipperRatingOnShipment(shipment.id);
                toast.success("You can no longer add feedback for this shipment.");
                onUpdated();
              } catch {
                toast.error("Could not skip.");
              } finally {
                setBusy(false);
              }
            }}
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
          >
            Skip feedback
          </button>
        </div>
      </div>
    );
  }

  if (shipment.carrierToShipperRating) {
    return (
      <div className="space-y-1 text-xs text-slate-600">
        <p>
          You rated shipper: {shipment.carrierToShipperRating.stars}★
          {shipment.carrierToShipperRating.comment ? " · with comment" : ""}
        </p>
        {shipment.shipperToCarrierRating ? (
          <p className="text-teal-700">Shipper rated you: {shipment.shipperToCarrierRating.stars}★</p>
        ) : shipment.ratingRevealed ? (
          <p className="text-slate-500">Shipper gave no rating.</p>
        ) : (
          <p className="text-slate-500">
            Shipper feedback is hidden until both sides respond or until{" "}
            {shipment.ratingRevealAt ? new Date(shipment.ratingRevealAt).toLocaleString() : "reveal time"}.
          </p>
        )}
      </div>
    );
  }
  if (shipment.carrierToShipperSkippedAt) {
    if (shipment.shipperToCarrierRating) {
      return (
        <span className="text-xs text-slate-600">
          You skipped. Shipper rated you: {shipment.shipperToCarrierRating.stars}★
        </span>
      );
    }
    return (
      <span className="text-xs text-slate-500">
        {shipment.ratingRevealed
          ? "Feedback skipped. Shipper gave no rating."
          : `Feedback skipped. Shipper feedback unlocks by ${shipment.ratingRevealAt ? new Date(shipment.ratingRevealAt).toLocaleString() : "reveal time"}.`}
      </span>
    );
  }
  if (shipment.shipperToCarrierRating) {
    return <span className="text-xs text-teal-700">Shipper rated you: {shipment.shipperToCarrierRating.stars}★</span>;
  }
  if (!shipment.canRateShipper && shipment.ratingRevealed) {
    return <span className="text-xs text-slate-500">No ratings were submitted.</span>;
  }
  return <span className="text-xs text-slate-400">—</span>;
}

export function CarrierShipmentsPage() {
  const PAGE_SIZE = 10;
  const [data, setData] = useState<{
    items: CarrierShipment[];
    page: number;
    totalPages: number;
    total: number;
  } | null>(null);
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [activeSearch, setActiveSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [expandedShipmentId, setExpandedShipmentId] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setErr(null);
    try {
      const res = await carrierApi.listCarrierShipments({
        page,
        limit: PAGE_SIZE,
        search: activeSearch || undefined,
      });
      setData(res);
    } catch {
      setErr("Failed to load shipments");
      setData(null);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, [page, activeSearch]);
  const items = data?.items ?? [];

  async function start(id: string) {
    try {
      await carrierApi.startCarrierShipment(id);
      toast.success("Shipment started. The shipper has been notified.");
      await load();
    } catch {
      toast.error("Could not start shipment.");
    }
  }
  async function markDelivered(id: string) {
    try {
      await carrierApi.deliverCarrierShipment(id);
      toast.success("Marked as delivered. The shipper will confirm completion.");
      await load();
    } catch {
      toast.error("Could not mark as delivered.");
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <CarrierBackLink to="/carrier">Dashboard</CarrierBackLink>
        <h1 className="mt-1.5 text-base font-semibold tracking-tight text-slate-900 sm:text-lg">My shipments</h1>
        <p className="text-xs text-slate-600 sm:text-sm">
          Start the trip, then mark delivered. You may optionally rate the shipper once while waiting for them to
          complete the quote.
        </p>
      </div>

      {err && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              setActiveSearch(searchInput.trim());
              setPage(1);
            }
          }}
          placeholder="Search by shipment reference or status..."
          className="max-w-md rounded-md border border-slate-300 px-3 py-1.5 text-sm"
        />
        <button
          type="button"
          onClick={() => {
            setActiveSearch(searchInput.trim());
            setPage(1);
          }}
          className={clsx(btnPrimaryOrange, "px-3 py-1.5 text-xs")}
        >
          Search
        </button>
        {activeSearch ? (
          <button
            type="button"
            onClick={() => {
              setSearchInput("");
              setActiveSearch("");
              setPage(1);
            }}
            className="text-sm text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline"
          >
            Clear
          </button>
        ) : null}
      </div>

      <div className={responsiveDataTableShell}>
        <table className={responsiveDataTableMin}>
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr>
              <th className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Reference</th>
              <th className="whitespace-nowrap px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Status
              </th>
              <th className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Revenue</th>
              <th className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Shipper feedback</th>
              <th className="px-3 py-2 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-sm text-slate-500">
                  Loading…
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-sm text-slate-500">
                  No shipments yet.
                </td>
              </tr>
            ) : (
              items.map((s) => (
                <Fragment key={s.id}>
                  <tr className="border-b border-slate-100 align-top last:border-0">
                    <td className="px-3 py-2.5 text-sm font-medium text-slate-900">{s.referenceCode}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-sm capitalize text-slate-700">
                      {s.status.replace(/_/g, " ")}
                    </td>
                    <td className="px-3 py-2.5 text-sm text-slate-700">
                      {s.revenue} {s.currency}
                    </td>
                    <td className="max-w-xs px-3 py-2.5">
                      <ShipperRatingPanel shipment={s} onUpdated={() => void load()} />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="flex flex-wrap justify-end gap-2">
                        {s.status !== "pending" && s.status !== "cancelled" ? (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedShipmentId((prev) => (prev === s.id ? null : s.id))
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <span aria-hidden="true">{expandedShipmentId === s.id ? "▴" : "▾"}</span>
                            <span>{expandedShipmentId === s.id ? "Hide tracking" : "Show tracking"}</span>
                          </button>
                        ) : null}
                        {s.status === "pending" && (
                          <button
                            type="button"
                            onClick={() => void start(s.id)}
                            className={clsx(btnPrimaryOrange, "px-3 py-1.5 text-xs")}
                          >
                            Start trip
                          </button>
                        )}
                        {s.status === "in_progress" && (
                          <button
                            type="button"
                            onClick={() => void markDelivered(s.id)}
                            className={clsx(btnPrimaryOrange, "px-3 py-1.5 text-xs")}
                          >
                            Mark delivered
                          </button>
                        )}
                        {s.status === "delivered" && (
                          <span className="text-xs text-slate-500">Awaiting shipper</span>
                        )}
                        {s.status === "completed" && <span className="text-xs text-slate-500">Closed</span>}
                        {s.status === "cancelled" && <span className="text-xs text-slate-500">Cancelled</span>}
                      </div>
                    </td>
                  </tr>
                  {s.status !== "pending" && s.status !== "cancelled" && expandedShipmentId === s.id ? (
                    <tr className="border-b border-slate-100 bg-slate-50/60 last:border-0">
                      <td colSpan={5} className="px-3 py-3">
                        <ShipmentLiveTrackingCard shipmentId={s.id} portal="carrier" />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>
      {data && data.total > PAGE_SIZE ? (
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded border border-slate-300 px-3 py-1 text-sm disabled:opacity-40"
          >
            Previous
          </button>
          <span className="text-sm text-slate-600">
            Page {data.page} of {data.totalPages}
          </span>
          <button
            type="button"
            disabled={page >= data.totalPages}
            onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
            className="rounded border border-slate-300 px-3 py-1 text-sm disabled:opacity-40"
          >
            Next
          </button>
        </div>
      ) : null}
    </div>
  );
}
