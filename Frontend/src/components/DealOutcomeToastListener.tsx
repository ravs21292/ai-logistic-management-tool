import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAppSelector } from "@/app/hooks";

type DealOutcomeDetail = {
  quoteId?: string;
  title?: string;
  body?: string | null;
  outcome?: string;
};

/**
 * In-app toast when a carrier's deal request is approved, rejected, or closed because
 * the shipper picked someone else (mirrors persisted notification + list refresh).
 */
export function DealOutcomeToastListener() {
  const navigate = useNavigate();
  const role = useAppSelector((s) => s.auth.user?.role);
  const navigateRef = useRef(navigate);
  const roleRef = useRef(role);
  navigateRef.current = navigate;
  roleRef.current = role;

  useEffect(() => {
    function onDeal(e: Event) {
      if (roleRef.current !== "carrier") {
        return;
      }
      const d = (e as CustomEvent<DealOutcomeDetail>).detail;
      if (!d?.quoteId || !d.title) {
        return;
      }
      const nav = navigateRef.current;
      const toastId = `fsm-deal-outcome-${d.quoteId}`;
      const isWin = d.outcome === "approved";
      const surface = isWin
        ? "!border-emerald-200 !bg-emerald-50 !text-slate-900 shadow-sm"
        : "!border-amber-200 !bg-amber-50 !text-slate-900 shadow-sm";
      const actionBtn = isWin
        ? "!bg-emerald-600 !text-white hover:!bg-emerald-700"
        : "!bg-amber-700 !text-white hover:!bg-amber-800";

      toast.message(d.title, {
        id: toastId,
        description: d.body?.trim() || undefined,
        duration: 7_000,
        icon: null,
        classNames: {
          toast: `rounded-lg border ${surface}`,
          title: "text-sm font-semibold text-slate-900",
          description: "text-xs leading-snug text-slate-600",
          actionButton: `rounded-md text-xs font-semibold ${actionBtn}`,
        },
        action: {
          label: "View quote",
          onClick: () => nav(`/carrier/quotes/${d.quoteId}`),
        },
      });
    }

    window.addEventListener("fsm-carrier-deal-outcome", onDeal);
    return () => window.removeEventListener("fsm-carrier-deal-outcome", onDeal);
  }, []);

  return null;
}
