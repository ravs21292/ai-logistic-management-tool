import { NavLink, Outlet, useNavigate } from "react-router-dom";
import clsx from "clsx";
import { useAppDispatch } from "@/app/hooks";
import { logoutThunk } from "@/app/authSlice";
import { useNotificationCount } from "@/hooks/useNotificationCount";
import { ResponsiveSidebarLayout } from "@/components/ResponsiveSidebarLayout";

const navCls = ({ isActive }: { isActive: boolean }) =>
  clsx(
    "inline-flex min-h-10 w-full items-center rounded-lg px-3 py-2 text-sm font-medium transition",
    isActive ? "bg-indigo-600 text-white" : "text-slate-700 hover:bg-slate-100"
  );

export function AppLayout() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { count: notificationCount } = useNotificationCount("admin");

  async function handleLogout() {
    await dispatch(logoutThunk());
    navigate("/login", { replace: true });
  }

  const nav = (
    <>
      <NavLink to="/dashboard" className={navCls} end>
        Dashboard
      </NavLink>
      <NavLink to="/customers" className={navCls}>
        Customers
      </NavLink>
      <NavLink to="/carriers" className={navCls}>
        Carriers
      </NavLink>
      <NavLink to="/quotes" className={navCls}>
        Quotes
      </NavLink>
      <NavLink to="/quote-requests" className={navCls}>
        Shipper requests
      </NavLink>
      <NavLink to="/ai-knowledge" className={navCls}>
        Knowledge library
      </NavLink>
    </>
  );

  return (
    <ResponsiveSidebarLayout
      upperBrand="Freight Admin"
      upperBrandClassName="text-indigo-600"
      notificationsPath="/notifications"
      notificationCount={notificationCount}
      bellAccentClassName="text-indigo-600"
      notificationRole="admin"
      profilePath="/profile"
      showDropdownHeader
      nav={nav}
      onLogout={handleLogout}
      mainClassName="text-base leading-normal"
    >
      <Outlet />
    </ResponsiveSidebarLayout>
  );
}
