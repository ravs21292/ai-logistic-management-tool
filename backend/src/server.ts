import http from "http";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { connectDatabase } from "./config/database.js";
import { attachSocketServer } from "./realtime/socketServer.js";
import { closeRedisConnections } from "./config/redis.js";
import { setNotificationIo } from "./realtime/notificationPush.js";
import { ensureKnowledgeSeeded } from "./services/ai/assistantChat.service.js";

async function main(): Promise<void> {
  await connectDatabase();
  await ensureKnowledgeSeeded();
  const app = createApp();
  const httpServer = http.createServer(app);
  const io = await attachSocketServer(httpServer);
  setNotificationIo(io);

  httpServer.listen(env.PORT, () => {
    // eslint-disable-next-line no-console
    console.log(`API + Socket.IO listening on port ${env.PORT} (${env.NODE_ENV})`);
  });

  const shutdown = (signal: string) => {
    // eslint-disable-next-line no-console
    console.log(`${signal} received, closing HTTP server`);
    io.close(() => {
      httpServer.close(() => {
        void closeRedisConnections().finally(() => process.exit(0));
      });
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error("Fatal startup error", err);
  process.exit(1);
});
