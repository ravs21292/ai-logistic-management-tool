import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import * as adminApi from "@/api/adminApi";
import type { PortalNotification } from "@/api/types";

export function AdminNotificationsPage() {
  const [items, setItems] = useState<PortalNotification[]>([]);
  const [total, setTotal] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await adminApi.getAdminNotifications(100);
      setItems(res.items);
      setTotal(res.total);
    } catch {
      setErr("Failed to load notifications");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Notifications</h1>
        <p className="text-slate-600">
          Pending shipper delete or edit requests. Each item clears automatically after you approve, reject, or apply the
          request.
        </p>
      </div>

      {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}

      <div className="flex gap-3">
        <Link to="/quote-requests" className="text-sm font-medium text-indigo-600 hover:underline">
          Shipper requests queue
        </Link>
        <Link to="/quotes" className="text-sm text-slate-600 hover:underline">
          All quotes
        </Link>
      </div>

      {loading ? (
        <p className="text-slate-500">Loading…</p>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">
          No pending notifications. You are all caught up.
        </p>
      ) : (
        <ul className="space-y-3">
          {items.map((n) => (
            <li key={n.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium text-slate-900">{n.title}</p>
                  {n.body && <p className="mt-1 text-sm text-slate-600">{n.body}</p>}
                  <p className="mt-2 text-xs text-slate-400">
                    {n.requestKind === "delete" ? "Delete request" : "Edit request"} ·{" "}
                    {new Date(n.createdAt).toLocaleString()}
                  </p>
                </div>
                <Link
                  to={`/quotes/${n.quoteId}`}
                  className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm text-white hover:bg-indigo-700"
                >
                  Open quote
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}

      {!loading && total > 0 && (
        <p className="text-xs text-slate-500">
          Showing {items.length} of {total} notification{total === 1 ? "" : "s"}.
        </p>
      )}
    </div>
  );
}
