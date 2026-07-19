import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import * as carrierApi from "@/api/carrierApi";
import type { PortalNotification } from "@/api/types";
import { CarrierBackLink } from "@/components/CarrierBackLink";
import {
  NotificationCategory,
  getCarrierNotificationCtaLabel,
  getCarrierNotificationDestination,
} from "@/lib/notificationDestinations";
import { btnSecondary } from "@/lib/uiClasses";

export function CarrierNotificationsPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<PortalNotification[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (broadcastCount = false) => {
    setLoading(true);
    setErr(null);
    try {
      const res = await carrierApi.getCarrierNotifications(100);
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
      await carrierApi.markAllCarrierNotificationsRead();
      await load(true);
    } catch {
      setErr("Could not mark all as read");
    }
  }

  async function handleOpen(n: PortalNotification) {
    setBusyId(n.id);
    setErr(null);
    try {
      await carrierApi.markCarrierNotificationRead(n.id);
      const dest = getCarrierNotificationDestination(n);
      await load(true);
      navigate(dest.path, { replace: false, state: dest.state });
      if (n.category === NotificationCategory.carrierDealRequestOutcome && n.outcome === "cancelled") {
        toast.success("Marked read. The shipper chose another carrier for that quote — it’s no longer available to you.");
      } else {
        toast.success("Notification marked read.");
      }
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
          <p className="text-sm text-slate-600">New quote requests, deal outcomes, completion confirmations, and chat</p>
        </div>
        {items.length > 0 && (
          <button type="button" onClick={() => void markAllRead()} className={btnSecondary}>
            Mark all read
          </button>
        )}
      </div>

      {err && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}

      <CarrierBackLink to="/carrier">Dashboard</CarrierBackLink>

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
                  className="shrink-0 rounded-md bg-orange-600 px-3 py-1.5 text-sm text-white hover:bg-orange-700 disabled:opacity-50"
                >
                  {busyId === n.id ? "…" : getCarrierNotificationCtaLabel(n)}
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
