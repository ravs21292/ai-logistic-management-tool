import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAppSelector } from "@/app/hooks";

type NewQuotePayload = {
  quoteId: string;
  routeHint: string;
  shipperCompany: string;
};

const TOAST_ID = "fsm-new-quotes-staff";
/** After the last quote event, wait this long then show one batched toast. */
const QUIET_MS = 550;
/** If quotes keep arriving, still flush at least once within this window (burst / scale). */
const FORCE_FLUSH_MS = 1_800;
/** Time the toast stays visible after it appears. */
const TOAST_DURATION_MS = 4_200;

/**
 * New quote alerts for admin + carrier: batched (one toast per burst), short-lived,
 * and styled to match each portal (indigo vs orange). Avoids toast floods when many
 * shippers submit in a short period.
 */
export function NewQuoteToastListener() {
  const navigate = useNavigate();
  const role = useAppSelector((s) => s.auth.user?.role);
  const navigateRef = useRef(navigate);
  const roleRef = useRef(role);
  navigateRef.current = navigate;
  roleRef.current = role;

  useEffect(() => {
    const queue: NewQuotePayload[] = [];
    let quietTimer: ReturnType<typeof setTimeout> | null = null;
    let forceTimer: ReturnType<typeof setTimeout> | null = null;

    function clearTimers() {
      if (quietTimer) {
        clearTimeout(quietTimer);
        quietTimer = null;
      }
      if (forceTimer) {
        clearTimeout(forceTimer);
        forceTimer = null;
      }
    }

    function flush() {
      clearTimers();
      if (queue.length === 0) {
        return;
      }
      const batch = queue.splice(0, queue.length);
      const r = roleRef.current;
      const nav = navigateRef.current;
      const listPath = r === "carrier" ? "/carrier/quotes" : "/quotes";
      const n = batch.length;
      const last = batch[n - 1];
      const uniqCompanies = [...new Set(batch.map((b) => b.shipperCompany))];
      const preview = uniqCompanies.slice(0, 2).join(" · ");
      const moreShippers = uniqCompanies.length > 2 ? ` +${uniqCompanies.length - 2} more` : "";

      const isCarrier = r === "carrier";
      const toastSurface = isCarrier
        ? "!border-orange-200 !bg-orange-50 !text-slate-900 shadow-sm"
        : "!border-indigo-200 !bg-indigo-50 !text-slate-900 shadow-sm";
      const actionBtn = isCarrier
        ? "!bg-orange-600 !text-white hover:!bg-orange-700"
        : "!bg-indigo-600 !text-white hover:!bg-indigo-700";

      const title = n === 1 ? "New quote request" : `${n} new quote requests`;
      const description =
        n === 1
          ? `${last.shipperCompany}: ${last.routeHint}`
          : `${preview}${moreShippers} · Latest: ${last.shipperCompany} — ${last.routeHint}`;

      const detailPath = r === "carrier" ? `/carrier/quotes/${last.quoteId}` : `/quotes/${last.quoteId}`;

      toast.message(title, {
        id: TOAST_ID,
        description,
        duration: TOAST_DURATION_MS,
        icon: null,
        classNames: {
          toast: `rounded-lg border ${toastSurface}`,
          title: "text-sm font-semibold text-slate-900",
          description: "text-xs leading-snug text-slate-600",
          actionButton: `rounded-md text-xs font-semibold ${actionBtn}`,
        },
        action: {
          label: n === 1 ? "View" : "View quotes",
          onClick: () => nav(n === 1 ? detailPath : listPath),
        },
      });
    }

    function onStaffQuote(e: Event) {
      const d = (e as CustomEvent<NewQuotePayload>).detail;
      if (!d?.quoteId) {
        return;
      }
      queue.push(d);

      if (quietTimer) {
        clearTimeout(quietTimer);
      }
      quietTimer = setTimeout(flush, QUIET_MS);

      if (queue.length === 1) {
        forceTimer = setTimeout(() => {
          forceTimer = null;
          if (quietTimer) {
            clearTimeout(quietTimer);
            quietTimer = null;
          }
          flush();
        }, FORCE_FLUSH_MS);
      }
    }

    window.addEventListener("fsm-new-quote-staff", onStaffQuote);
    return () => {
      window.removeEventListener("fsm-new-quote-staff", onStaffQuote);
      clearTimers();
      toast.dismiss(TOAST_ID);
    };
  }, []);

  return null;
}
