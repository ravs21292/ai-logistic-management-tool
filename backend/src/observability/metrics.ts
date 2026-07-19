import type { NextFunction, Request, Response } from "express";
import { collectDefaultMetrics, Histogram, Registry } from "prom-client";

const register = new Registry();
collectDefaultMetrics({ register });

const skipPaths = new Set(["/metrics", "/health"]);

const httpRequestDuration = new Histogram({
  name: "http_request_duration_seconds",
  help: "Duration of HTTP requests in seconds",
  labelNames: ["method", "route", "status_code"],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [register],
});

function normalizeSegment(segment: string): string {
  if (/^[a-f0-9]{24}$/i.test(segment)) {
    return ":id";
  }
  if (/^\d+$/.test(segment)) {
    return ":id";
  }
  return segment;
}

export function metricRouteLabel(req: Request): string {
  const path = req.path || "/";
  if (skipPaths.has(path)) {
    return path;
  }
  const explicit = req.route?.path;
  const base = req.baseUrl || "";
  if (explicit) {
    const full = `${base}${explicit}`;
    return full.length > 0 ? full : path;
  }
  const parts = path.split("/").filter(Boolean).map(normalizeSegment);
  return `/${parts.join("/")}` || "/";
}

export function metricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const start = process.hrtime.bigint();
  res.on("finish", () => {
    const p = req.path || "";
    if (skipPaths.has(p)) {
      return;
    }
    const route = metricRouteLabel(req);
    const status = String(res.statusCode);
    const method = req.method;
    const seconds = Number(process.hrtime.bigint() - start) / 1e9;
    httpRequestDuration.labels(method, route, status).observe(seconds);
  });
  next();
}

export async function metricsHandler(_req: Request, res: Response): Promise<void> {
  res.setHeader("Content-Type", register.contentType);
  res.send(await register.metrics());
}

export { register };
