import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import * as carrierApi from "@/api/carrierApi";
export function CarrierDashboardPage() {
  const [quotesTotal, setQuotesTotal] = useState<number | null>(null);
  const [shipmentSummary, setShipmentSummary] = useState<{
    total: number;
    inProgress: number;
    completed: number;
    totalRevenue: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [qRes, sRes] = await Promise.all([
          carrierApi.searchCarrierQuotes({ page: 1, limit: 1 }),
          carrierApi.getCarrierShipmentsSummary(),
        ]);
        if (!cancelled) {
          setQuotesTotal(qRes.total);
          setShipmentSummary(sRes);
          setErr(null);
        }
      } catch {
        if (!cancelled) setErr("Failed to load dashboard");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const inProgress = shipmentSummary?.inProgress ?? 0;
  const completed = shipmentSummary?.completed ?? 0;
  const totalRevenue = shipmentSummary?.totalRevenue ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-slate-900 sm:text-xl">Carrier dashboard</h1>
        <p className="text-sm text-slate-600 sm:text-base">Overview of available freight and your shipments</p>
      </div>

      {err && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Quotes for you</div>
          <div className="mt-1.5 text-xl font-semibold tabular-nums text-slate-900 sm:text-2xl">
            {loading ? "—" : (quotesTotal ?? "—")}
          </div>
          <p className="mt-1 text-xs text-slate-500">Routed to your carrier profile</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Shipments in progress</div>
          <div className="mt-1.5 text-xl font-semibold tabular-nums text-orange-700 sm:text-2xl">
            {loading ? "—" : inProgress}
          </div>
          <p className="mt-1 text-xs text-slate-500">Active trips</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Completed deliveries</div>
          <div className="mt-1.5 text-xl font-semibold tabular-nums text-slate-700 sm:text-2xl">
            {loading ? "—" : completed}
          </div>
          <p className="mt-1 text-xs text-slate-500">Finished shipments</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Total revenue</div>
          <div className="mt-1.5 text-xl font-semibold tabular-nums text-emerald-700 sm:text-2xl">
            {loading ? "—" : totalRevenue.toFixed(2)}
          </div>
          <p className="mt-1 text-xs text-slate-500">Paid invoices from completed shipments</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Link
          to="/carrier/quotes"
          className="inline-flex rounded-md bg-orange-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-700"
        >
          View your quotes
        </Link>
        <Link to="/carrier/shipments" className="text-sm font-medium text-orange-700 hover:underline">
          View shipments
        </Link>
        <Link to="/carrier/profile" className="text-sm font-medium text-orange-700 hover:underline">
          Profile
        </Link>
      </div>
    </div>
  );
}
