import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import * as adminApi from "@/api/adminApi";
import type { Carrier } from "@/api/types";
import { responsiveDataTableMin, responsiveDataTableShell } from "@/lib/uiClasses";

export function CarrierListPage() {
  const [data, setData] = useState<{ items: Carrier[]; total: number; page: number; totalPages: number } | null>(
    null
  );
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
      const res = await adminApi.listCarriers(page, 20, debounced || undefined);
      setData(res);
    } catch {
      setErr("Failed to load carriers");
    } finally {
      setLoading(false);
    }
  }, [page, debounced]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleDelete(id: string, name: string) {
    if (!window.confirm(`Delete carrier "${name}"? This removes trucks and related records.`)) return;
    try {
      await adminApi.deleteCarrier(id);
      void load();
    } catch {
      setErr("Delete failed");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Carriers (transport)</h1>
          <p className="text-slate-600">Manage carrier accounts and compliance fields</p>
        </div>
        <Link
          to="/carriers/new"
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          Create carrier
        </Link>
      </div>

      <div className="flex max-w-md gap-2">
        <input
          type="search"
          placeholder="Search company, name, email…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
      </div>

      {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}

      <div className={responsiveDataTableShell}>
        <table className={responsiveDataTableMin}>
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr>
              <th className="px-4 py-3 font-medium text-slate-700">Company</th>
              <th className="px-4 py-3 font-medium text-slate-700">Contact</th>
              <th className="px-4 py-3 font-medium text-slate-700">DOT / MC</th>
              <th className="px-4 py-3 font-medium text-slate-700">Rating</th>
              <th className="px-4 py-3 font-medium text-slate-700">Status</th>
              <th className="px-4 py-3 font-medium text-slate-700 text-right">Actions</th>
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
                  No carriers found
                </td>
              </tr>
            ) : (
              data.items.map((c) => (
                <tr key={c.id} className="border-b border-slate-100 hover:bg-slate-50/80">
                  <td className="px-4 py-3 font-medium text-slate-900">{c.companyName}</td>
                  <td className="px-4 py-3 text-slate-700">{c.contactName}</td>
                  <td className="px-4 py-3 text-slate-600">
                    {[c.dotNumber, c.mcNumber].filter(Boolean).join(" / ") || "—"}
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {c.ratingCount != null && c.ratingCount > 0 && c.ratingAverage != null ? (
                      <span className="inline-flex items-baseline gap-1 text-sm tabular-nums">
                        <span
                          className="text-amber-500 tracking-tight"
                          title={`Average ${c.ratingAverage.toFixed(2)} / 5`}
                          aria-label={`Average ${c.ratingAverage.toFixed(1)} out of 5 stars`}
                        >
                          {"★".repeat(Math.min(5, Math.max(0, Math.round(c.ratingAverage))))}
                        </span>
                        <span className="text-slate-600">({c.ratingCount})</span>
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                        c.isActive ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700"
                      }`}
                    >
                      {c.isActive ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link to={`/carriers/${c.id}`} className="text-indigo-600 hover:underline">
                      View
                    </Link>
                    <span className="mx-2 text-slate-300">|</span>
                    <Link to={`/carriers/${c.id}/edit`} className="text-indigo-600 hover:underline">
                      Edit
                    </Link>
                    <span className="mx-2 text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => void handleDelete(c.id, c.companyName)}
                      className="text-red-600 hover:underline"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {data && data.totalPages > 1 && (
        <div className="flex items-center justify-between text-sm text-slate-600">
          <span>
            Page {data.page} of {data.totalPages} ({data.total} total)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-slate-300 px-3 py-1 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= data.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded border border-slate-300 px-3 py-1 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
