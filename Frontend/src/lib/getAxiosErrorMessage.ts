import { isAxiosError } from "axios";
import { getApiBaseUrlForErrors } from "@/lib/apiBaseUrl";

function apiBase(): string {
  return getApiBaseUrlForErrors();
}

function zodFlattenSummary(details: unknown): string | null {
  if (!details || typeof details !== "object") {
    return null;
  }
  const fe = (details as { fieldErrors?: Record<string, string[]> }).fieldErrors;
  if (!fe || typeof fe !== "object") {
    return null;
  }
  const parts: string[] = [];
  for (const [key, msgs] of Object.entries(fe)) {
    if (Array.isArray(msgs) && msgs[0]) {
      parts.push(`${key}: ${msgs[0]}`);
    }
    if (parts.length >= 3) {
      break;
    }
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

/**
 * Turns axios errors into a user-visible string (wrong password vs network vs CORS).
 */
export function getAxiosErrorMessage(error: unknown, fallback: string): string {
  if (!isAxiosError(error)) {
    return fallback;
  }

  const data = error.response?.data;
  if (data && typeof data === "object" && "message" in data) {
    const row = data as { message: unknown; code?: unknown; details?: unknown };
    const m = row.message;
    if (typeof m === "string" && m.trim()) {
      if (row.code === "VALIDATION_ERROR") {
        const z = zodFlattenSummary(row.details);
        if (z) {
          return `${m}: ${z}`;
        }
      }
      return m;
    }
  }

  if (error.response) {
    return `Request failed (${error.response.status})`;
  }

  if (
    error.code === "ERR_NETWORK" ||
    error.message === "Network Error" ||
    !error.response
  ) {
    return `Cannot reach API (${apiBase()}). Start the backend (npm run dev in /backend). In dev, leave VITE_API_BASE_URL unset so Vite proxies /api to port 4000, or set it to your API URL and add your app origin to backend CORS_ORIGIN (e.g. http://localhost:5173).`;
  }

  return error.message || fallback;
}
