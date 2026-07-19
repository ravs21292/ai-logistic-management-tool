import type { Server as HttpServer } from "http";
import { Server } from "socket.io";
import { env } from "../config/env.js";
import { attachRedisSocketAdapter } from "../config/redis.js";
import { verifyAccessToken } from "../utils/jwt.js";
import { UserRole } from "../types/roles.js";
import { quoteChatPresenceRoom, SHIPMENT_SUBSCRIPTION_ERROR_EVENT, shipmentTrackingRoom } from "./notificationPush.js";
import { canUserViewShipment } from "../services/shipmentTracking.service.js";

const OBJECT_ID_RE = /^[a-f\d]{24}$/i;

function isOriginAllowed(origin: string | undefined): boolean {
  if (!origin) {
    return true;
  }
  const corsAllowed =
    env.CORS_ORIGIN === "*" ? null : env.CORS_ORIGIN.split(",").map((s) => s.trim()).filter(Boolean);
  if (corsAllowed === null) {
    return true;
  }
  if (corsAllowed.includes(origin)) {
    return true;
  }
  if (env.NODE_ENV === "development") {
    try {
      const u = new URL(origin);
      if (u.hostname === "localhost" || u.hostname === "127.0.0.1") {
        return true;
      }
    } catch {
      /* ignore */
    }
  }
  return false;
}

function extractBearerAuth(header: unknown): string | null {
  if (typeof header !== "string" || !header.startsWith("Bearer ")) {
    return null;
  }
  return header.slice("Bearer ".length).trim() || null;
}

/**
 * Socket.IO on the same HTTP server as Express. Auth: access JWT in `handshake.auth.token`
 * or `Authorization: Bearer <token>`.
 */
export async function attachSocketServer(httpServer: HttpServer): Promise<Server> {
  const io = new Server(httpServer, {
    path: env.SOCKET_PATH,
    cors: {
      origin: (origin, callback) => {
        callback(null, isOriginAllowed(origin));
      },
      credentials: true,
    },
    transports: ["websocket", "polling"],
    allowEIO3: true,
  });

  io.use((socket, next) => {
    const rawAuth = socket.handshake.auth;
    const fromAuth =
      rawAuth && typeof rawAuth === "object" && typeof (rawAuth as { token?: unknown }).token === "string"
        ? (rawAuth as { token: string }).token.trim()
        : null;
    const token =
      fromAuth ||
      extractBearerAuth(socket.handshake.headers.authorization) ||
      (typeof socket.handshake.query.token === "string" ? socket.handshake.query.token : null);
    if (!token) {
      next(new Error("Unauthorized"));
      return;
    }
    try {
      const payload = verifyAccessToken(token);
      socket.data.userId = payload.sub;
      socket.data.role = payload.role;
      next();
    } catch {
      next(new Error("Unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    const { userId, role } = socket.data;
    socket.join(`user:${userId}`);
    if (role === UserRole.ADMIN) {
      socket.join("admins");
    }
    if (role === UserRole.CARRIER) {
      socket.join("carriers");
    }

    /** While the quote chat drawer is open, the client joins this room so we skip DB chat notifications. */
    socket.on("chat:viewing", (payload: unknown) => {
      const qid =
        payload && typeof payload === "object" && "quoteId" in payload && typeof (payload as { quoteId: unknown }).quoteId === "string"
          ? (payload as { quoteId: string }).quoteId.trim()
          : "";
      if (!OBJECT_ID_RE.test(qid)) {
        return;
      }
      socket.join(quoteChatPresenceRoom(qid));
    });

    socket.on("chat:leave", (payload: unknown) => {
      const qid =
        payload && typeof payload === "object" && "quoteId" in payload && typeof (payload as { quoteId: unknown }).quoteId === "string"
          ? (payload as { quoteId: string }).quoteId.trim()
          : "";
      if (!OBJECT_ID_RE.test(qid)) {
        return;
      }
      socket.leave(quoteChatPresenceRoom(qid));
    });

    socket.on("shipment:subscribe", async (payload: unknown) => {
      const sid =
        payload && typeof payload === "object" && "shipmentId" in payload && typeof (payload as { shipmentId: unknown }).shipmentId === "string"
          ? (payload as { shipmentId: string }).shipmentId.trim()
          : "";
      if (!OBJECT_ID_RE.test(sid)) {
        return;
      }
      try {
        const allowed = await canUserViewShipment(String(userId), role, sid);
        if (!allowed) {
          socket.emit(SHIPMENT_SUBSCRIPTION_ERROR_EVENT, { shipmentId: sid, message: "Forbidden" });
          return;
        }
        await socket.join(shipmentTrackingRoom(sid));
      } catch {
        socket.emit(SHIPMENT_SUBSCRIPTION_ERROR_EVENT, { shipmentId: sid, message: "Forbidden" });
      }
    });

    socket.on("shipment:unsubscribe", (payload: unknown) => {
      const sid =
        payload && typeof payload === "object" && "shipmentId" in payload && typeof (payload as { shipmentId: unknown }).shipmentId === "string"
          ? (payload as { shipmentId: string }).shipmentId.trim()
          : "";
      if (!OBJECT_ID_RE.test(sid)) {
        return;
      }
      void socket.leave(shipmentTrackingRoom(sid));
    });
  });

  await attachRedisSocketAdapter(io);
  return io;
}
