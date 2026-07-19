import { NavLink } from "react-router-dom";
import clsx from "clsx";
import { PortalLayout } from "@/components/PortalLayout";
import { aiGlowOrange } from "@/lib/uiClasses";

const navCls = ({ isActive }: { isActive: boolean }) =>
  clsx(
    "inline-flex min-h-10 w-full items-center rounded-lg px-3 py-2 text-sm font-medium transition",
    isActive ? "bg-orange-600 text-white" : "text-slate-700 hover:bg-slate-100"
  );

const advisorNavCls = ({ isActive }: { isActive: boolean }) =>
  clsx(navCls({ isActive }), aiGlowOrange);

export function CarrierLayout() {
  return (
    <PortalLayout
      portalLabel="Carrier portal"
      portalLabelClassName="text-orange-700"
      bellAccentClassName="text-orange-700"
      notificationsPath="/carrier/notifications"
      notificationRole="carrier"
      nav={
        <>
          <NavLink to="/carrier" className={navCls} end>
            Dashboard
          </NavLink>
          <NavLink to="/carrier/quotes" className={navCls}>
            Quotes
          </NavLink>
          <NavLink to="/carrier/shipments" className={navCls}>
            Shipments
          </NavLink>
          <NavLink to="/carrier/assistant" className={advisorNavCls}>
            Logistics advisor
          </NavLink>
        </>
      }
    />
  );
}
