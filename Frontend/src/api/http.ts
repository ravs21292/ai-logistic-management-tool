import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";
import type { Store } from "@reduxjs/toolkit";
import * as tokenStorage from "@/lib/tokenStorage";
import { notifyTokensUpdated } from "@/api/tokenBridge";
import { getApiBaseUrl } from "@/lib/apiBaseUrl";

const baseURL = getApiBaseUrl();

export const rawPost = async <T>(path: string, body: unknown): Promise<{ data: T }> => {
  const prefix = baseURL || "";
  return axios.post<T>(`${prefix}${path}`, body, {
    headers: { "Content-Type": "application/json" },
  });
};

export const api = axios.create({
  baseURL,
  headers: { "Content-Type": "application/json" },
});

let storeRef: Store | null = null;

export function injectHttpStore(store: Store): void {
  storeRef = store;
}

function getAccess(): string | null {
  const s = storeRef?.getState() as { auth?: { accessToken: string | null } } | undefined;
  return s?.auth?.accessToken ?? tokenStorage.getAccessToken();
}

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = getAccess();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let refreshPromise: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  const refresh = tokenStorage.getRefreshToken();
  if (!refresh) return null;
  try {
    const { data } = await rawPost<{
      accessToken: string;
      refreshToken: string;
    }>("/api/v1/auth/refresh", { refreshToken: refresh });
    tokenStorage.setTokens(data.accessToken, data.refreshToken);
    notifyTokensUpdated(data.accessToken, data.refreshToken);
    return data.accessToken;
  } catch {
    tokenStorage.clearTokens();
    const { clearAuth } = await import("@/app/authSlice");
    storeRef?.dispatch(clearAuth());
    return null;
  }
}

api.interceptors.response.use(
  (res) => res,
  async (error: AxiosError) => {
    const original = error.config as InternalAxiosRequestConfig & { _retry?: boolean };
    const status = error.response?.status;

    if (status !== 401 || original._retry) {
      return Promise.reject(error);
    }

    const url = original.url ?? "";
    if (url.includes("/auth/login") || url.includes("/auth/refresh")) {
      return Promise.reject(error);
    }

    original._retry = true;

    if (!refreshPromise) {
      refreshPromise = refreshAccessToken().finally(() => {
        refreshPromise = null;
      });
    }

    const newAccess = await refreshPromise;
    if (!newAccess) {
      return Promise.reject(error);
    }

    original.headers.Authorization = `Bearer ${newAccess}`;
    return api(original);
  }
);

/**
 * fetch() with the same Bearer + 401 refresh behavior as axios `api`.
 * Used by streaming / multipart voice endpoints that cannot use axios easily.
 */
export async function authFetch(input: string, init: RequestInit = {}, retried = false): Promise<Response> {
  const headers = new Headers(init.headers);
  const access = getAccess();
  if (access && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${access}`);
  }
  const resp = await fetch(input, { ...init, headers });
  if (resp.status !== 401 || retried) return resp;

  if (!refreshPromise) {
    refreshPromise = refreshAccessToken().finally(() => {
      refreshPromise = null;
    });
  }
  const newAccess = await refreshPromise;
  if (!newAccess) return resp;

  const retryHeaders = new Headers(init.headers);
  retryHeaders.set("Authorization", `Bearer ${newAccess}`);
  return authFetch(input, { ...init, headers: retryHeaders }, true);
}
