import { config as loadEnv } from "dotenv";
import { z } from "zod";

loadEnv();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_ACCESS_EXPIRES: z.string().default("15m"),
  JWT_REFRESH_EXPIRES: z.string().default("7d"),
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(14).default(12),
  CORS_ORIGIN: z.string().default("*"),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(200),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
  /** Optional Redis URL for distributed rate limiting and socket adapter (e.g. redis://127.0.0.1:6379). */
  REDIS_URL: z.preprocess((v) => {
    if (v === undefined || v === null || v === "") return undefined;
    const s = String(v).trim();
    return s === "" ? undefined : s;
  }, z.string().url().optional()),
  /** Shared prefix for Redis keys from this backend service. */
  REDIS_KEY_PREFIX: z.string().trim().min(1).default("fsm:"),
  /** Comma-separated DNS servers for Node (fixes some Windows `querySrv ECONNREFUSED` issues with mongodb+srv). Example: 8.8.8.8,1.1.1.1 */
  DNS_SERVERS: z.string().optional(),
  /** Prefer IPv4 (4) or IPv6 (6) for MongoDB connections; try 4 if SRV/connect fails. */
  MONGODB_DNS_FAMILY: z.coerce.number().int().optional(),
  /** Hours after quote receivedAt during which customer may use their one self-edit. */
  CUSTOMER_QUOTE_EDIT_WINDOW_HOURS: z.coerce.number().int().positive().default(48),
  /** Socket.IO path (must match reverse-proxy if path is rewritten). Default /socket.io */
  SOCKET_PATH: z.string().trim().min(1).default("/socket.io"),
  /** Max location points returned in one tracking snapshot (oldest→newest cap). */
  TRACKING_MAX_PINGS_PER_RESPONSE: z.coerce.number().int().positive().default(2500),
  /** Per-user rate limit window for carrier location POST (ms). */
  TRACKING_LOCATION_RATE_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  /** Max carrier location POSTs per user per window. */
  TRACKING_LOCATION_RATE_MAX: z.coerce.number().int().positive().default(45),
  /** Retention of raw shipment location pings in Mongo (days). Keep low for Atlas free tier. */
  TRACKING_PING_RETENTION_DAYS: z.coerce.number().int().positive().default(7),
  /**
   * GPS only: do not store a new ping if it moved less than this from the last stored ping
   * (reduces jitter lines while stationary). Last-known is still refreshed.
   */
  TRACKING_GPS_MIN_MOVE_METERS: z.coerce.number().min(0).default(85),
  /**
   * GPS only: reject readings that imply faster travel than this (m/s) from the last stored ping
   * (~50 m/s ≈ 180 km/h). Cuts many "teleport" glitches from the device.
   */
  TRACKING_GPS_MAX_SPEED_MPS: z.coerce.number().positive().default(50),
  /**
   * GPS only: do not store a ping if it is farther than this from the last stored ping (straight-line m).
   * Stops multi-km "cold start / Wi‑Fi" jumps that can still pass the speed check when the time gap is large.
   * Set to 0 to disable.
   */
  TRACKING_GPS_MAX_SEGMENT_METERS: z.coerce.number().min(0).default(3500),
  /**
   * GPS only: if there is exactly one stored ping and the next reading is farther than this (meters)
   * within `TRACKING_GPS_REPLACE_FIRST_WINDOW_SEC`, delete the first ping and store the new one.
   * Helps when the browser's first fix is wildly wrong, then refines while you are still stationary.
   * Set to 0 to disable.
   */
  TRACKING_GPS_REPLACE_FIRST_JUMP_METERS: z.coerce.number().min(0).default(450),
  TRACKING_GPS_REPLACE_FIRST_WINDOW_SEC: z.coerce.number().int().positive().default(240),
  /** Blind-rating reveal window after carrier marks delivered (hours). */
  SHIPMENT_RATING_REVEAL_HOURS: z.coerce.number().int().positive().default(24),
  /** GPS only: ignore readings with poor accuracy (meters). Set 0 to disable. */
  TRACKING_GPS_MAX_ACCURACY_METERS: z.coerce.number().min(0).default(3000),
  /**
   * Treat first GPS fixes farther than this from quote pickup as "not started on-lane" for
   * ETA/off-route calculations until valid movement is recorded.
   */
  TRACKING_ROUTE_START_MAX_DISTANCE_METERS: z.coerce.number().min(0).default(20_000),
  /**
   * When pickup/delivery area text is empty but pins exist, reverse-geocode via OSM Nominatim
   * and persist `pickupArea` / `deliveryArea` for listings. Set NOMINATIM_REVERSE_ENABLED=0 to disable.
   */
  NOMINATIM_REVERSE_ENABLED: z.preprocess((v) => {
    if (v === undefined || v === null || v === "") return true;
    if (typeof v === "boolean") return v;
    const s = String(v).trim().toLowerCase();
    if (["0", "false", "off", "no"].includes(s)) return false;
    return true;
  }, z.boolean()),
  /** Required by Nominatim: identify your app (include contact URL or email in production). */
  NOMINATIM_USER_AGENT: z.string().trim().min(1).default("FreightShippingManage/1.0"),
  /** Max wall time spent resolving unique coordinates per list/detail enrichment call. */
  NOMINATIM_REVERSE_BUDGET_MS: z.coerce.number().int().positive().default(8000),
  /** Optional OpenAI API key for AI advisory endpoints. */
  OPENAI_API_KEY: z.string().trim().optional(),
  /** Chat model for AI advisory prompts. */
  OPENAI_MODEL: z.string().trim().min(1).default("gpt-4o-mini"),
  /** Embedding model used for FAQ vector retrieval. */
  OPENAI_EMBEDDING_MODEL: z.string().trim().min(1).default("text-embedding-3-small"),
  /** Timeout used when calling OpenAI API. */
  OPENAI_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  /** Whisper model for shipper voice STT. */
  OPENAI_WHISPER_MODEL: z.string().trim().min(1).default("whisper-1"),
  /** TTS model for shipper voice replies (tts-1-hd sounds more natural). */
  OPENAI_TTS_MODEL: z.string().trim().min(1).default("tts-1-hd"),
  /** OpenAI TTS voice — shimmer is a warm, professional female conversational voice. */
  OPENAI_TTS_VOICE: z.string().trim().min(1).default("shimmer"),
  /** Longer timeout for STT/TTS audio calls. */
  OPENAI_VOICE_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
  /** Max uploaded voice clip size (bytes). */
  VOICE_UPLOAD_MAX_BYTES: z.coerce.number().int().positive().default(8_000_000),
  /** Max concurrent OpenAI calls for FAQ assistant in one backend instance. */
  FAQ_OPENAI_MAX_CONCURRENT: z.coerce.number().int().positive().default(8),
  /** Per-user FAQ / LLM assistant rate limit window in ms. */
  FAQ_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  /** Per-user max LLM assistant requests per window (chat send, orchestration mutations). */
  FAQ_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(40),
  /** Per-user assistant read limit window (thread list, message history). */
  ASSISTANT_READ_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  /** Per-user max assistant read requests per window. */
  ASSISTANT_READ_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(180),
  /** Orchestration poll window (GET run status). */
  ORCHESTRATION_POLL_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900_000),
  /** Max orchestration status polls per window (supports ~2.5s polling for 15+ minutes). */
  ORCHESTRATION_POLL_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(500),
  /** Max bytes for uploaded knowledge PDF files. */
  ASSISTANT_KNOWLEDGE_UPLOAD_MAX_BYTES: z.coerce.number().int().positive().default(8_000_000),
  /** Keep latest thread context within this approximate token budget. */
  ASSISTANT_CONTEXT_MAX_TOKENS: z.coerce.number().int().positive().default(2200),
  /** If thread history grows beyond this, summarize older turns into system memory. */
  ASSISTANT_SUMMARY_TRIGGER_TOKENS: z.coerce.number().int().positive().default(3500),
  /** Minimum retrieval score required before answering with grounded content. */
  ASSISTANT_MIN_GROUNDED_SCORE: z.coerce.number().min(0).max(1).default(0.28),
  /** Hybrid retrieval: weight for dense (vector / cosine) score after min-max normalize (0–1). */
  HYBRID_VECTOR_WEIGHT: z.coerce.number().min(0).max(1).default(0.62),
  /** Hybrid retrieval: weight for BM25 score after min-max normalize (0–1). */
  HYBRID_BM25_WEIGHT: z.coerce.number().min(0).max(1).default(0.38),
  /** BM25 k1 (term frequency saturation). */
  BM25_K1: z.coerce.number().positive().default(1.2),
  /** BM25 b (document length normalization). */
  BM25_B: z.coerce.number().min(0).max(1).default(0.75),
  /** Max candidates to pull from dense retrieval before BM25 rerank (cosine fallback path). */
  HYBRID_RERANK_POOL_MAX: z.coerce.number().int().positive().default(80),
  /** Max documents for BM25-only path when query embeddings are unavailable. */
  BM25_FALLBACK_DOC_LIMIT: z.coerce.number().int().positive().default(200),
  /**
   * Python pricing engine base URL (e.g. http://127.0.0.1:8001).
   * If unset, shipper/carrier advisories use Mongo lane history when enough approved deals exist; otherwise they error.
   */
  PRICING_ENGINE_BASE_URL: z.preprocess((v) => {
    if (v === undefined || v === null || v === "") return undefined;
    const s = String(v).trim();
    return s === "" ? undefined : s;
  }, z.string().url().optional()),
  /** Timeout for pricing engine HTTP calls. */
  PRICING_ENGINE_TIMEOUT_MS: z.coerce.number().int().positive().default(8_000),
  /** Set MAPBOX_DIRECTIONS_ENABLED=0 to disable Mapbox route preview endpoints. */
  MAPBOX_DIRECTIONS_ENABLED: z.preprocess((v) => {
    if (v === undefined || v === null || v === "") return true;
    if (typeof v === "boolean") return v;
    const s = String(v).trim().toLowerCase();
    if (["0", "false", "off", "no"].includes(s)) return false;
    return true;
  }, z.boolean()),
  /** Mapbox token used server-side for Directions API calls. */
  MAPBOX_ACCESS_TOKEN: z.string().trim().optional(),
  /** Mapbox profile for route planning (driving, driving-traffic, etc.). */
  MAPBOX_DIRECTIONS_PROFILE: z.string().trim().min(1).default("driving"),
  /** Timeout for Mapbox API calls. */
  MAPBOX_TIMEOUT_MS: z.coerce.number().int().positive().default(8_000),
  /** Enable customer quote → nearby carrier matching. */
  QUOTE_NEARBY_MATCH_ENABLED: z.preprocess((v) => {
    if (v === undefined || v === null || v === "") return true;
    if (typeof v === "boolean") return v;
    const s = String(v).trim().toLowerCase();
    if (["0", "false", "off", "no"].includes(s)) return false;
    return true;
  }, z.boolean()),
  /** Base search radius for nearby carrier matching (km). */
  QUOTE_NEARBY_RADIUS_KM: z.coerce.number().positive().default(80),
  /** Upper bound when progressively widening search radius (km). */
  QUOTE_NEARBY_MAX_RADIUS_KM: z.coerce.number().positive().default(320),
  /** Maximum nearby carriers returned to customer / used for notification targeting. */
  QUOTE_NEARBY_MAX_CARRIERS: z.coerce.number().int().positive().default(50),
  /** LangGraph multi-agent quote orchestration (advisor yes → orchestrate page). */
  QUOTE_ORCHESTRATION_ENABLED: z.preprocess((v) => {
    if (v === undefined || v === null || v === "") return true;
    if (typeof v === "boolean") return v;
    const s = String(v).trim().toLowerCase();
    if (["0", "false", "off", "no"].includes(s)) return false;
    return true;
  }, z.boolean()),
});

export type Env = z.infer<typeof envSchema>;

function parseEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const msg = parsed.error.flatten().fieldErrors;
    throw new Error(`Invalid environment: ${JSON.stringify(msg)}`);
  }
  return parsed.data;
}

export const env = parseEnv();
