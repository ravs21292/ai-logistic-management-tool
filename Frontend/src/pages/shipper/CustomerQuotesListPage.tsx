import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import * as customerApi from "@/api/customerApi";
import type { CustomerQuote } from "@/api/types";
import { QuoteStatusBadge } from "@/components/QuoteStatusBadge";
import { quoteListingRouteTitle } from "@/lib/quoteRouteDisplay";
import { responsiveDataTableMin, responsiveDataTableShell } from "@/lib/uiClasses";

export function CustomerQuotesListPage() {
  const PAGE_SIZE = 10;
  const [data, setData] = useState<{
    items: CustomerQuote[];
    total: number;
    page: number;
    totalPages: number;
  } | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await customerApi.listMyQuotes(page, PAGE_SIZE, debounced || undefined);
      setData(res);
    } catch {
      setErr("Failed to load quotes");
    } finally {
      setLoading(false);
    }
  }, [page, debounced]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold tracking-tight text-slate-900 sm:text-lg">My quotes</h1>
          <p className="text-xs text-slate-600 sm:text-sm">Quotes you created or submitted for review</p>
        </div>
        <Link
          to="/shipper/quotes/new"
          className="rounded-md bg-teal-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-700"
        >
          New quote
        </Link>
      </div>
      <input
        type="search"
        placeholder="Search by route or cargo..."
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setPage(1);
        }}
        className="max-w-md rounded-lg border border-slate-300 px-3 py-2 text-sm"
      />

      {err && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}

      <div className={responsiveDataTableShell}>
        <table className={responsiveDataTableMin}>
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr>
              <th className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Route</th>
              <th className="whitespace-nowrap px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Status
              </th>
              <th className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Amount</th>
              <th className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Received</th>
              <th className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Flags</th>
              <th className="px-3 py-2 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-sm text-slate-500">
                  Loading…
                </td>
              </tr>
            ) : !data?.items.length ? (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-sm text-slate-500">
                  No quotes yet.{" "}
                  <Link to="/shipper/quotes/new" className="text-teal-700 hover:underline">
                    Create one
                  </Link>
                </td>
              </tr>
            ) : (
              data.items.map((q) => (
                <tr key={q.id} className="border-b border-slate-100">
                  <td className="px-3 py-2.5 text-slate-800">
                    <div className="max-w-xs truncate text-sm font-medium">{quoteListingRouteTitle(q)}</div>
                    <div className="max-w-xs truncate text-xs text-slate-500">{q.cargoDescription}</div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 align-middle">
                    <QuoteStatusBadge status={q.status} />
                  </td>
                  <td className="px-3 py-2.5 text-sm text-slate-800">
                    {q.amount} {q.currency}
                  </td>
                  <td className="px-3 py-2.5 text-sm text-slate-600">{new Date(q.receivedAt).toLocaleString()}</td>
                  <td className="px-3 py-2.5 text-xs text-slate-600">
                    {q.pendingDeleteRequest && <span className="mr-1 rounded bg-amber-100 px-1.5 py-0.5">Delete req.</span>}
                    {q.pendingEditRequest && <span className="rounded bg-amber-100 px-1.5 py-0.5">Edit req.</span>}
                    {!q.pendingDeleteRequest && !q.pendingEditRequest && "—"}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <Link to={`/shipper/quotes/${q.id}`} className="text-sm font-medium text-teal-700 hover:underline">
                      View
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {data && data.total > PAGE_SIZE && (
        <div className="flex flex-wrap items-center gap-2">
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
      )}
    </div>
  );
}
