import { useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import * as adminApi from "@/api/adminApi";
import * as customerApi from "@/api/customerApi";
import * as carrierApi from "@/api/carrierApi";

export function useNotificationCount(kind: "admin" | "customer" | "carrier") {
  const [count, setCount] = useState(0);
  const location = useLocation();

  const refresh = useCallback(async () => {
    try {
      const res =
        kind === "admin"
          ? await adminApi.getAdminNotificationsCount()
          : kind === "customer"
            ? await customerApi.getCustomerNotificationsCount()
            : await carrierApi.getCarrierNotificationsCount();
      setCount(res.total);
    } catch {
      setCount(0);
    }
  }, [kind]);

  useEffect(() => {
    void refresh();
  }, [refresh, location.pathname]);

  useEffect(() => {
    const onExternal = () => void refresh();
    window.addEventListener("fsm-notifications-changed", onExternal);
    return () => window.removeEventListener("fsm-notifications-changed", onExternal);
  }, [refresh]);

  useEffect(() => {
    /* Fallback if WebSocket disconnects; primary updates come from Socket.IO. */
    const id = window.setInterval(() => void refresh(), 120_000);
    return () => window.clearInterval(id);
  }, [refresh]);

  return { count, refresh };
}
