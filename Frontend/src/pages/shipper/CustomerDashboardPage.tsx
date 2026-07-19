import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import * as customerApi from "@/api/customerApi";
import type { CustomerDashboardStats } from "@/api/types";

export function CustomerDashboardPage() {
  const [stats, setStats] = useState<CustomerDashboardStats | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s = await customerApi.getCustomerDashboard();
        if (!cancelled) setStats(s);
      } catch {
        if (!cancelled) setErr("Failed to load dashboard");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-slate-900 sm:text-xl">Shipper dashboard</h1>
        <p className="text-sm text-slate-600 sm:text-base">Overview of your quote requests</p>
      </div>

      {err && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Total quotes</div>
          <div className="mt-1.5 text-xl font-semibold tabular-nums text-slate-900 sm:text-2xl">{stats?.totalQuotes ?? "—"}</div>
          <p className="mt-1 text-xs text-slate-500">All statuses in My quotes</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">In progress</div>
          <div className="mt-1.5 text-xl font-semibold tabular-nums text-teal-700 sm:text-2xl">{stats?.inProgressQuotes ?? "—"}</div>
          <p className="mt-1 text-xs text-slate-500">Draft, submitted, or quoted</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Completed</div>
          <div className="mt-1.5 text-xl font-semibold tabular-nums text-teal-800 sm:text-2xl">{stats?.completedQuotes ?? "—"}</div>
          <p className="mt-1 text-xs text-slate-500">Completed status in My quotes</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Closed / cancelled</div>
          <div className="mt-1.5 text-xl font-semibold tabular-nums text-slate-700 sm:text-2xl">
            {stats?.incompleteOrCancelledQuotes ?? "—"}
          </div>
          <p className="mt-1 text-xs text-slate-500">Rejected, expired, or cancelled</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Total spendings</div>
          <div className="mt-1.5 text-xl font-semibold tabular-nums text-emerald-700 sm:text-2xl">
            {stats ? stats.totalSpendings.toFixed(2) : "—"}
          </div>
          <p className="mt-1 text-xs text-slate-500">Paid invoices for completed quotes</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Link
          to="/shipper/quotes/new"
          className="inline-flex rounded-md bg-teal-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-700"
        >
          Create a quote
        </Link>
        <Link to="/shipper/quotes" className="text-sm font-medium text-teal-700 hover:underline">
          View all quotes
        </Link>
        <Link to="/shipper/deal-requests" className="text-sm font-medium text-teal-700 hover:underline">
          Pending shipment approvals
        </Link>
      </div>
    </div>
  );
}
