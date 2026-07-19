import rateLimit from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { env } from "../config/env.js";
import { getLimiterRedisSendCommand } from "../config/redis.js";

const windowMs = env.RATE_LIMIT_WINDOW_MS;
const sendCommand = getLimiterRedisSendCommand();

function storeFor(prefixSuffix: string): RedisStore | undefined {
  if (!sendCommand) {
    return undefined;
  }
  return new RedisStore({
    sendCommand,
    prefix: `${env.REDIS_KEY_PREFIX}rl:${prefixSuffix}:`,
  });
}

export const globalLimiter = rateLimit({
  windowMs,
  max: env.RATE_LIMIT_MAX,
  store: storeFor("global"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many requests, please try again later." },
});

export const authLimiter = rateLimit({
  windowMs,
  max: env.AUTH_RATE_LIMIT_MAX,
  store: storeFor("auth"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many authentication attempts, please try again later." },
});

/** Carrier GPS / manual location pings per authenticated user (not only IP). */
export const carrierShipmentLocationLimiter = rateLimit({
  windowMs: env.TRACKING_LOCATION_RATE_WINDOW_MS,
  max: env.TRACKING_LOCATION_RATE_MAX,
  store: storeFor("tracking_loc"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many location updates. Please slow down and try again shortly." },
  keyGenerator: (req) => {
    const uid = (req as { userId?: string }).userId;
    return uid && uid.length > 0 ? `tracking-loc:${uid}` : req.ip ?? "unknown";
  },
});

function userKey(prefix: string) {
  return (req: { userId?: string; ip?: string }) => {
    const uid = req.userId;
    return uid && uid.length > 0 ? `${prefix}:${uid}` : req.ip ?? "unknown";
  };
}

/** Lightweight reads: thread list, message history (no LLM). */
export const assistantReadLimiter = rateLimit({
  windowMs: env.ASSISTANT_READ_RATE_LIMIT_WINDOW_MS,
  max: env.ASSISTANT_READ_RATE_LIMIT_MAX,
  store: storeFor("assistant_read"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many requests. Please try again shortly." },
  keyGenerator: userKey("assistant-read"),
});

/** Orchestration status polling (GET run) — separate from chat/LLM limits. */
export const orchestrationPollLimiter = rateLimit({
  windowMs: env.ORCHESTRATION_POLL_RATE_LIMIT_WINDOW_MS,
  max: env.ORCHESTRATION_POLL_RATE_LIMIT_MAX,
  store: storeFor("orch_poll"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many orchestration status checks. Please try again shortly." },
  keyGenerator: userKey("orch-poll"),
});

/** FAQ / assistant LLM calls per authenticated user (falls back to IP when missing auth context). */
export const faqAssistantLimiter = rateLimit({
  windowMs: env.FAQ_RATE_LIMIT_WINDOW_MS,
  max: env.FAQ_RATE_LIMIT_MAX,
  store: storeFor("faq"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many FAQ assistant requests. Please try again shortly." },
  keyGenerator: userKey("faq"),
});
