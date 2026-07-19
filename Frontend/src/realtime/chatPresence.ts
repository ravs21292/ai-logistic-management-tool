import { getNotificationSocket } from "./notificationSocket";

/** Must match backend `socketServer` event names. */
export function emitQuoteChatViewing(quoteId: string): void {
  const s = getNotificationSocket();
  if (!s) return;
  s.emit("chat:viewing", { quoteId });
}

export function emitQuoteChatLeave(quoteId: string): void {
  const s = getNotificationSocket();
  if (!s) return;
  s.emit("chat:leave", { quoteId });
}
