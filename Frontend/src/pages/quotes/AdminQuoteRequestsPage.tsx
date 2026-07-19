import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import * as adminApi from "@/api/adminApi";
import type { PendingQuoteRequests, QuoteRequestRow } from "@/api/types";
import { responsiveDataTableMinCompact, responsiveDataTableShell } from "@/lib/uiClasses";

export function AdminQuoteRequestsPage() {
  const [data, setData] = useState<PendingQuoteRequests | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await adminApi.getPendingQuoteRequests();
      setData(res);
    } catch {
      setErr("Failed to load requests");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function customerLabel(row: QuoteRequestRow) {
    const c = row.customer;
    return c?.companyName ?? c?.email ?? row.customerProfileId;
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Shipper requests</h1>
          <p className="text-slate-600">Pending delete and edit requests on quotes</p>
        </div>
        <Link to="/quotes" className="text-sm text-indigo-600 hover:underline">
          ← All quotes
        </Link>
      </div>

      {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}

      {loading ? (
        <p className="text-slate-600">Loading…</p>
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-slate-900">Delete requests</h2>
            {!data?.deleteRequests.length ? (
              <p className="text-sm text-slate-500">None pending</p>
            ) : (
              <div className={responsiveDataTableShell}>
                <table className={responsiveDataTableMinCompact}>
                  <thead className="border-b border-slate-200 bg-slate-50">
                    <tr>
                      <th className="px-4 py-3 font-medium text-slate-700">Customer</th>
                      <th className="px-4 py-3 font-medium text-slate-700">Quote</th>
                      <th className="px-4 py-3 font-medium text-slate-700">Reason</th>
                      <th className="px-4 py-3 text-right font-medium text-slate-700">Open</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.deleteRequests.map((r) => (
                      <tr key={r.id} className="border-b border-slate-100">
                        <td className="px-4 py-3">{customerLabel(r)}</td>
                        <td className="px-4 py-3 text-slate-600">
                          {r.quote?.originSummary ?? r.quoteId}
                        </td>
                        <td className="max-w-md px-4 py-3 text-slate-700">
                          <span className="line-clamp-2">{r.reason}</span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link to={`/quotes/${r.quoteId}`} className="text-indigo-600 hover:underline">
                            Review quote
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-slate-900">Edit requests</h2>
            {!data?.editRequests.length ? (
              <p className="text-sm text-slate-500">None pending</p>
            ) : (
              <div className={responsiveDataTableShell}>
                <table className={responsiveDataTableMinCompact}>
                  <thead className="border-b border-slate-200 bg-slate-50">
                    <tr>
                      <th className="px-4 py-3 font-medium text-slate-700">Customer</th>
                      <th className="px-4 py-3 font-medium text-slate-700">Quote</th>
                      <th className="px-4 py-3 font-medium text-slate-700">Reason</th>
                      <th className="px-4 py-3 text-right font-medium text-slate-700">Open</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.editRequests.map((r) => (
                      <tr key={r.id} className="border-b border-slate-100">
                        <td className="px-4 py-3">{customerLabel(r)}</td>
                        <td className="px-4 py-3 text-slate-600">
                          {r.quote?.originSummary ?? r.quoteId}
                        </td>
                        <td className="max-w-md px-4 py-3 text-slate-700">
                          <span className="line-clamp-2">{r.reason}</span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link to={`/quotes/${r.quoteId}`} className="text-indigo-600 hover:underline">
                            Review quote
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
