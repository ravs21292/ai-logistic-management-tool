import type { ReactNode } from "react";
import { Outlet, useNavigate } from "react-router-dom";
import { useAppDispatch } from "@/app/hooks";
import { logoutThunk } from "@/app/authSlice";
import { useNotificationCount } from "@/hooks/useNotificationCount";
import { ResponsiveSidebarLayout } from "@/components/ResponsiveSidebarLayout";

type NotificationRole = "carrier" | "customer";

/**
 * Shared shell for Carrier and Shipper portals — one markup so typography and density cannot drift.
 */
export function PortalLayout({
  portalLabel,
  portalLabelClassName,
  bellAccentClassName,
  notificationsPath,
  notificationRole,
  nav,
}: {
  portalLabel: string;
  portalLabelClassName: string;
  bellAccentClassName: string;
  notificationsPath: string;
  notificationRole: NotificationRole;
  nav: ReactNode;
}) {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { count: notificationCount } = useNotificationCount(notificationRole);

  async function handleLogout() {
    await dispatch(logoutThunk());
    navigate("/login", { replace: true });
  }

  return (
    <ResponsiveSidebarLayout
      upperBrand={portalLabel}
      upperBrandClassName={portalLabelClassName}
      notificationsPath={notificationsPath}
      notificationCount={notificationCount}
      bellAccentClassName={bellAccentClassName}
      notificationRole={notificationRole}
      profilePath={notificationRole === "carrier" ? "/carrier/profile" : "/shipper/profile"}
      showDropdownHeader
      nav={nav}
      onLogout={handleLogout}
    >
      <Outlet />
    </ResponsiveSidebarLayout>
  );
}
