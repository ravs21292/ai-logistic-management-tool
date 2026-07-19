import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as customerApi from "@/api/customerApi";
import type { PortalNotification } from "@/api/types";
import { ShipperBackLink } from "@/components/ShipperBackLink";
import { getShipperNotificationDestination } from "@/lib/notificationDestinations";
import { btnSecondary } from "@/lib/uiClasses";

export function CustomerNotificationsPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<PortalNotification[]>([]);
  const [total, setTotal] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (broadcastCount = false) => {
    setLoading(true);
    setErr(null);
    try {
      const res = await customerApi.getCustomerNotifications(100);
      setItems(res.items);
      setTotal(res.total);
    } catch {
      setErr("Failed to load notifications");
    } finally {
      setLoading(false);
    }
    if (broadcastCount) {
      window.dispatchEvent(new Event("fsm-notifications-changed"));
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  async function markAllRead() {
    try {
      await customerApi.markAllCustomerNotificationsRead();
      await load(true);
    } catch {
      setErr("Could not mark all as read");
    }
  }

  async function handleOpen(n: PortalNotification) {
    setBusyId(n.id);
    setErr(null);
    try {
      await customerApi.markCustomerNotificationRead(n.id);
      const dest = getShipperNotificationDestination(n);
      await load(true);
      navigate(dest.path, { replace: false, state: dest.state });
    } catch {
      setErr("Could not update notification");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">Notifications</h1>
          <p className="text-sm text-slate-600">
            Shipment approvals, trip start and delivery updates, admin decisions, and quote chat.
          </p>
        </div>
        {items.length > 0 && (
          <button type="button" onClick={() => void markAllRead()} className={btnSecondary}>
            Mark all read
          </button>
        )}
      </div>

      {err && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}

      <ShipperBackLink to="/shipper">Dashboard</ShipperBackLink>

      {loading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : items.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-500 shadow-sm">
          No unread notifications.
        </p>
      ) : (
        <ul className="space-y-2">
          {items.map((n) => (
            <li key={n.id} className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-slate-900">{n.title}</p>
                  {n.body && <p className="mt-0.5 text-sm text-slate-600">{n.body}</p>}
                  <p className="mt-1.5 text-xs text-slate-400">{new Date(n.createdAt).toLocaleString()}</p>
                </div>
                <button
                  type="button"
                  disabled={busyId === n.id}
                  onClick={() => void handleOpen(n)}
                  className="shrink-0 rounded-md bg-teal-600 px-3 py-1.5 text-sm text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  {busyId === n.id ? "…" : "Mark read & open"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {!loading && total > 0 && (
        <p className="text-xs text-slate-500">
          {total} unread notification{total === 1 ? "" : "s"}.
        </p>
      )}
    </div>
  );
}
