import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import clsx from "clsx";
import * as carrierApi from "@/api/carrierApi";
import * as customerApi from "@/api/customerApi";
import type { PortalNotification } from "@/api/types";
import {
  getCarrierNotificationCtaLabel,
  getCarrierNotificationDestination,
  getShipperNotificationDestination,
  NotificationCategory,
} from "@/lib/notificationDestinations";

function BellIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

type Kind = "carrier" | "customer";

export function NotificationBellDropdown({
  kind,
  count,
  accentClass = "text-indigo-600",
  viewAllPath,
}: {
  kind: Kind;
  count: number;
  accentClass?: string;
  /** Existing notifications page route (kept). */
  viewAllPath: string;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<PortalNotification[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const label = count > 0 ? `${count} unread notifications` : "Notifications";

  const listLimit = 12;

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const res =
        kind === "carrier"
          ? await carrierApi.getCarrierNotifications(listLimit)
          : await customerApi.getCustomerNotifications(listLimit);
      setItems(res.items);
    } catch {
      setErr("Failed to load notifications");
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [kind]);

  useEffect(() => {
    if (!open) return;
    void load();
  }, [open, load]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node | null;
      if (!t) return;
      if (panelRef.current?.contains(t)) return;
      if (btnRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    const onExternal = () => {
      if (open) void load();
    };
    window.addEventListener("fsm-notifications-changed", onExternal);
    return () => window.removeEventListener("fsm-notifications-changed", onExternal);
  }, [open, load]);

  const surfaceClasses = useMemo(
    () =>
      clsx(
        "relative inline-flex min-h-[2.75rem] min-w-[2.75rem] items-center justify-center rounded-lg p-2",
        accentClass,
        "hover:bg-slate-100"
      ),
    [accentClass]
  );

  async function markReadAndNavigate(n: PortalNotification) {
    setErr(null);
    try {
      if (kind === "carrier") {
        await carrierApi.markCarrierNotificationRead(n.id);
      } else {
        await customerApi.markCustomerNotificationRead(n.id);
      }
      window.dispatchEvent(new Event("fsm-notifications-changed"));

      const dest =
        kind === "carrier" ? getCarrierNotificationDestination(n) : getShipperNotificationDestination(n);
      setOpen(false);
      navigate(dest.path, { replace: false, state: dest.state });
    } catch {
      setErr("Could not update notification");
    }
  }

  async function markAllRead() {
    setErr(null);
    try {
      if (kind === "carrier") {
        await carrierApi.markAllCarrierNotificationsRead();
      } else {
        await customerApi.markAllCustomerNotificationsRead();
      }
      window.dispatchEvent(new Event("fsm-notifications-changed"));
      await load();
    } catch {
      setErr("Could not mark all as read");
    }
  }

  return (
    <div className="relative">
      <button
        ref={btnRef}
        type="button"
        className={surfaceClasses}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <BellIcon className="h-5 w-5" />
        {count > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 flex h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
            {count > 99 ? "99+" : count}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          ref={panelRef}
          role="menu"
          aria-label="Notifications"
          className="absolute right-0 top-[calc(100%+0.5rem)] z-50 w-[min(26rem,92vw)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-2">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900">Notifications</div>
              <div className="text-xs text-slate-500">{count} unread</div>
            </div>
            <div className="flex items-center gap-2">
              {items.length > 0 ? (
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Mark all read
                </button>
              ) : null}
              <Link
                to={viewAllPath}
                className="rounded-md bg-slate-900 px-2 py-1 text-xs font-semibold text-white hover:bg-slate-800"
                onClick={() => setOpen(false)}
              >
                View all
              </Link>
            </div>
          </div>

          {err ? <div className="bg-red-50 px-3 py-2 text-xs text-red-700">{err}</div> : null}

          <div className="max-h-[22rem] overflow-auto">
            {loading ? (
              <div className="px-3 py-3 text-sm text-slate-500">Loading…</div>
            ) : items.length === 0 ? (
              <div className="px-3 py-6 text-center text-sm text-slate-500">No unread notifications.</div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {items.map((n) => {
                  const cta =
                    kind === "carrier"
                      ? getCarrierNotificationCtaLabel(n)
                      : n.category === NotificationCategory.customerChatMessage
                        ? "Mark read & open chat"
                        : "Mark read & open";
                  return (
                    <li key={n.id} className="px-3 py-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-slate-900">{n.title}</div>
                          {n.body ? (
                            <div className="mt-0.5 line-clamp-2 text-xs text-slate-600">{n.body}</div>
                          ) : null}
                          <div className="mt-1 text-[11px] text-slate-400">
                            {new Date(n.createdAt).toLocaleString()}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void markReadAndNavigate(n)}
                          className={clsx(
                            "shrink-0 rounded-md px-2.5 py-1.5 text-xs font-semibold text-white",
                            kind === "carrier" ? "bg-orange-600 hover:bg-orange-700" : "bg-teal-600 hover:bg-teal-700"
                          )}
                        >
                          {cta}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

