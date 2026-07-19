import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import * as adminApi from "@/api/adminApi";
import type { AdminQuoteListItem } from "@/api/types";
import { QuoteStatusBadge } from "@/components/QuoteStatusBadge";
import { quoteListingRouteTitle } from "@/lib/quoteRouteDisplay";
import { responsiveDataTableMin, responsiveDataTableShell } from "@/lib/uiClasses";

export function AdminQuoteListPage() {
  const PAGE_SIZE = 10;
  const [data, setData] = useState<{
    items: AdminQuoteListItem[];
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
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await adminApi.listAdminQuotes(page, PAGE_SIZE, debounced || undefined);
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
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold text-slate-900 sm:text-xl">Quotes</h1>
        <p className="text-sm text-slate-600 sm:text-base">All quote requests in the system</p>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <input
          type="search"
          placeholder="Search route areas, site notes, cargo…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          className="max-w-md flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <Link to="/quote-requests" className="text-sm font-medium text-indigo-600 hover:underline">
          Pending shipper requests →
        </Link>
      </div>

      {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}

      <div className={responsiveDataTableShell}>
        <table className={responsiveDataTableMin}>
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr>
              <th className="px-4 py-3 font-medium text-slate-700">Customer</th>
              <th className="px-4 py-3 font-medium text-slate-700">Route</th>
              <th className="whitespace-nowrap px-4 py-3 font-medium text-slate-700">Status</th>
              <th className="px-4 py-3 font-medium text-slate-700">Amount</th>
              <th className="px-4 py-3 font-medium text-slate-700">Received</th>
              <th className="px-4 py-3 text-right font-medium text-slate-700">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  Loading…
                </td>
              </tr>
            ) : !data?.items.length ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  No quotes found
                </td>
              </tr>
            ) : (
              data.items.map((q) => (
                <tr key={q.id} className="border-b border-slate-100">
                  <td className="px-4 py-3 text-slate-800">
                    {q.customer?.companyName ?? "—"}
                    <div className="text-xs text-slate-500">{q.customer?.email}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="max-w-xs truncate text-sm text-slate-900">{quoteListingRouteTitle(q)}</div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 align-middle">
                    <QuoteStatusBadge status={q.status} />
                  </td>
                  <td className="px-4 py-3">
                    {q.amount} {q.currency}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{new Date(q.receivedAt).toLocaleString()}</td>
                  <td className="px-4 py-3 text-right">
                    <Link to={`/quotes/${q.id}`} className="text-indigo-600 hover:underline">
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
            onClick={() => setPage((p) => p + 1)}
            className="rounded border border-slate-300 px-3 py-1 text-sm disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
