import { useEffect } from "react";
import { useAppDispatch, useAppSelector } from "@/app/hooks";
import { clearAuth } from "@/app/authSlice";
import {
  connectNotificationSocket,
  disconnectNotificationSocket,
} from "@/realtime/notificationSocket";

/**
 * Keeps a Socket.IO connection open while the user has an access token, so notification
 * badges/lists update in real time across browser tabs and devices.
 */
export function NotificationSocketSync() {
  const dispatch = useAppDispatch();
  const accessToken = useAppSelector((s) => s.auth.accessToken);

  useEffect(() => {
    const onForceLogout = () => {
      disconnectNotificationSocket();
      dispatch(clearAuth());
    };
    window.addEventListener("fsm-force-logout", onForceLogout);
    return () => {
      window.removeEventListener("fsm-force-logout", onForceLogout);
    };
  }, [dispatch]);

  useEffect(() => {
    if (!accessToken) {
      disconnectNotificationSocket();
      return;
    }
    connectNotificationSocket(accessToken);
    return () => {
      disconnectNotificationSocket();
    };
  }, [accessToken]);

  return null;
}
