import { io, type Socket } from "socket.io-client";
import { rawPost } from "@/api/http";
import { notifyTokensUpdated } from "@/api/tokenBridge";
import { getApiBaseUrl } from "@/lib/apiBaseUrl";
import * as tokenStorage from "@/lib/tokenStorage";

/** Must match backend `NOTIFICATIONS_REFRESH_EVENT` / server push. */
export const NOTIFICATIONS_REFRESH_EVENT = "notifications:refresh";
/** Must match backend `QUOTE_NEW_STAFF_EVENT`. */
export const QUOTE_NEW_STAFF_EVENT = "quote:new_staff";
/** Must match backend `QUOTE_DEAL_OUTCOME_CARRIER_EVENT`. */
export const QUOTE_DEAL_OUTCOME_CARRIER_EVENT = "quote:deal_outcome_carrier";
export const CHAT_MESSAGE_EVENT = "chat:message";
/** Must match backend `SHIPMENT_TRACKING_EVENT`. */
export const SHIPMENT_TRACKING_EVENT = "shipment:tracking";
export const SHIPMENT_SUBSCRIPTION_ERROR_EVENT = "shipment:subscription_error";

function socketPath(): string {
  const p = import.meta.env.VITE_SOCKET_PATH?.trim();
  return p && p.length > 0 ? p : "/socket.io";
}

let socket: Socket | null = null;
let authRecoveryInFlight: Promise<string | null> | null = null;

function isUnauthorizedConnectError(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return false;
  }
  const msg =
    "message" in err && typeof (err as { message?: unknown }).message === "string"
      ? ((err as { message: string }).message || "").toLowerCase()
      : "";
  const code =
    "data" in err &&
    (err as { data?: unknown }).data &&
    typeof (err as { data?: { code?: unknown } }).data?.code === "string"
      ? String((err as { data: { code: string } }).data.code).toLowerCase()
      : "";
  return (
    msg.includes("unauthorized") ||
    msg.includes("invalid or expired access token") ||
    code === "unauthorized"
  );
}

async function refreshAccessTokenForSocket(): Promise<string | null> {
  const refreshToken = tokenStorage.getRefreshToken();
  if (!refreshToken) {
    return null;
  }
  try {
    const { data } = await rawPost<{ accessToken: string; refreshToken: string }>(
      "/api/v1/auth/refresh",
      { refreshToken }
    );
    tokenStorage.setTokens(data.accessToken, data.refreshToken);
    notifyTokensUpdated(data.accessToken, data.refreshToken);
    return data.accessToken;
  } catch {
    tokenStorage.clearTokens();
    window.dispatchEvent(new Event("fsm-force-logout"));
    return null;
  }
}

async function recoverSocketAuth(s: Socket): Promise<void> {
  if (s !== socket) {
    return;
  }
  if (!authRecoveryInFlight) {
    authRecoveryInFlight = refreshAccessTokenForSocket().finally(() => {
      authRecoveryInFlight = null;
    });
  }
  const nextAccess = await authRecoveryInFlight;
  if (s !== socket) {
    return;
  }
  if (!nextAccess) {
    s.io.opts.reconnection = false;
    s.disconnect();
    return;
  }
  s.auth = { token: nextAccess };
  if (!s.connected) {
    s.connect();
  }
}

export function disconnectNotificationSocket(): void {
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
}

export function getNotificationSocket(): Socket | null {
  return socket;
}

/**
 * Connects to the API host with the current access token. Reuses the same event as the
 * window `fsm-notifications-changed` bridge so existing hooks refetch counts/lists.
 */
export function connectNotificationSocket(accessToken: string, apiBaseUrl?: string): Socket {
  disconnectNotificationSocket();
  const resolved = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/$/, "");
  const baseURL = resolved.length > 0 ? resolved : typeof window !== "undefined" ? window.location.origin : "http://localhost:4000";

  socket = io(baseURL, {
    path: socketPath(),
    auth: { token: accessToken },
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10_000,
    withCredentials: true,
  });

  socket.on(NOTIFICATIONS_REFRESH_EVENT, () => {
    window.dispatchEvent(new Event("fsm-notifications-changed"));
  });
  socket.on(QUOTE_NEW_STAFF_EVENT, (payload: unknown) => {
    window.dispatchEvent(new CustomEvent("fsm-new-quote-staff", { detail: payload }));
  });
  socket.on(QUOTE_DEAL_OUTCOME_CARRIER_EVENT, (payload: unknown) => {
    window.dispatchEvent(new CustomEvent("fsm-carrier-deal-outcome", { detail: payload }));
  });
  socket.on(CHAT_MESSAGE_EVENT, (payload) => {
    window.dispatchEvent(new CustomEvent("fsm-chat-message", { detail: payload }));
    /* Chat notifications are skipped server-side when the recipient has the drawer open;
       unread counts refresh via `notifications:refresh` when a notification row is created. */
  });

  socket.on(SHIPMENT_TRACKING_EVENT, (payload: unknown) => {
    window.dispatchEvent(new CustomEvent("fsm-shipment-tracking", { detail: payload }));
  });
  socket.on(SHIPMENT_SUBSCRIPTION_ERROR_EVENT, (payload: unknown) => {
    window.dispatchEvent(new CustomEvent("fsm-shipment-tracking-error", { detail: payload }));
  });
  socket.on("connect_error", (err: unknown) => {
    if (!isUnauthorizedConnectError(err) || !socket) {
      return;
    }
    void recoverSocketAuth(socket);
  });

  return socket;
}

export function subscribeToShipmentTrackingRoom(shipmentId: string): void {
  const s = getNotificationSocket();
  if (!s) {
    return;
  }
  const run = () => s.emit("shipment:subscribe", { shipmentId });
  if (s.connected) {
    run();
  } else {
    s.once("connect", run);
  }
}

export function unsubscribeFromShipmentTrackingRoom(shipmentId: string): void {
  const s = getNotificationSocket();
  if (!s) {
    return;
  }
  s.emit("shipment:unsubscribe", { shipmentId });
}
