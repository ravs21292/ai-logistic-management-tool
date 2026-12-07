import { NavLink, useLocation } from "react-router-dom";
import clsx from "clsx";
import { PortalLayout } from "@/components/PortalLayout";
import { aiGlowTeal } from "@/lib/uiClasses";

const navCls = ({ isActive }: { isActive: boolean }) =>
  clsx(
    "inline-flex min-h-10 w-full items-center rounded-lg px-3 py-2 text-sm font-medium transition",
    isActive ? "bg-teal-600 text-white" : "text-slate-700 hover:bg-slate-100"
  );

const advisorNavCls = ({ isActive }: { isActive: boolean }) =>
  clsx(navCls({ isActive }), aiGlowTeal);

export function CustomerLayout() {
  const location = useLocation();
  return (
    <PortalLayout
      portalLabel="Shipper portal"
      portalLabelClassName="text-teal-700"
      bellAccentClassName="text-teal-700"
      notificationsPath="/shipper/notifications"
      notificationRole="customer"
      nav={
        <>
          <NavLink to="/shipper" className={navCls} end>
            Dashboard
          </NavLink>
          <NavLink
            to="/shipper/quotes"
            end
            className={({ isActive }) =>
              navCls({
                isActive: isActive || /^\/shipper\/quotes\/[^/]+$/.test(location.pathname),
              })
            }
          >
            My quotes
          </NavLink>
          <NavLink to="/shipper/quotes/new" className={navCls}>
            New quote
          </NavLink>
          <NavLink to="/shipper/password" className={navCls}>
            Change password
          </NavLink>
          <NavLink to="/shipper/deal-requests" className={navCls}>
            Shipment approvals
          </NavLink>
          <NavLink to="/shipper/assistant" className={advisorNavCls}>
            Logistics advisor
          </NavLink>
        </>
      }
    />
  );
}
