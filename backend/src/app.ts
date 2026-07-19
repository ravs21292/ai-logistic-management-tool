import express from "express";
import helmet from "helmet";
import cors from "cors";
import compression from "compression";
import { env } from "./config/env.js";
import { globalLimiter } from "./middleware/rateLimiter.js";
import { v1Routes } from "./routes/v1/index.js";
import { notFoundHandler } from "./middleware/notFound.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { mountSwagger } from "./swagger.js";
import { metricsHandler, metricsMiddleware } from "./observability/metrics.js";

export function createApp(): express.Application {
  const app = express();

  if (env.TRUST_PROXY > 0) {
    app.set("trust proxy", env.TRUST_PROXY);
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "data:", "https:"],
          connectSrc: [
            "'self'",
            "https://a.tile.openstreetmap.org",
            "https://b.tile.openstreetmap.org",
            "https://c.tile.openstreetmap.org",
          ],
        },
      },
    })
  );
  const corsAllowed = env.CORS_ORIGIN === "*" ? null : env.CORS_ORIGIN.split(",").map((s) => s.trim()).filter(Boolean);

  app.use(
    cors({
      credentials: true,
      origin(origin, callback) {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (corsAllowed === null) {
          callback(null, true);
          return;
        }
        if (corsAllowed.includes(origin)) {
          callback(null, true);
          return;
        }
        if (env.NODE_ENV === "development") {
          try {
            const u = new URL(origin);
            if (u.hostname === "localhost" || u.hostname === "127.0.0.1") {
              callback(null, true);
              return;
            }
          } catch {
            /* ignore */
          }
        }
        callback(null, false);
      },
    })
  );
  app.use(compression());
  app.use(express.json({ limit: "1mb" }));

  app.use(metricsMiddleware);
  app.get("/metrics", (req, res, next) => {
    void metricsHandler(req, res).catch(next);
  });

  mountSwagger(app);

  app.use(globalLimiter);

  app.get("/health", (_req, res) => {
    res.status(200).json({ status: "ok", uptime: process.uptime() });
  });

  app.use("/api/v1", v1Routes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
