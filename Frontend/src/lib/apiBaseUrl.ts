/**
 * Base URL for REST, assistant streaming `fetch`, and Socket.IO (when not overridden).
 * - Non-empty `VITE_API_BASE_URL`: use that host (production or explicit local API).
 * - Vite dev with unset/empty env: same-origin empty string → `/api` and `/socket.io` go through `vite.config` proxy.
 * - Production build without env: default local API (e.g. static hosting next to Express).
 */
export function getApiBaseUrl(): string {
  const raw = import.meta.env.VITE_API_BASE_URL?.trim();
  if (raw) {
    return raw.replace(/\/$/, "");
  }
  if (import.meta.env.DEV) {
    return "";
  }
  return "http://localhost:4000";
}

/** Display string for errors (never empty in browser). */
export function getApiBaseUrlForErrors(): string {
  const b = getApiBaseUrl();
  if (b) return b;
  if (typeof window !== "undefined" && window.location?.origin) {
    return `${window.location.origin} (proxied to backend — see vite.config server.proxy)`;
  }
  return "this app origin (dev proxy)";
}
