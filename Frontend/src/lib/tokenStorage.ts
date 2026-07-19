/**
 * Tokens in sessionStorage: tab-scoped, cleared when the tab closes.
 * For stricter production setups, move refresh to an httpOnly cookie (backend change).
 */
const ACCESS = "fs_at";
const REFRESH = "fs_rt";

export function getAccessToken(): string | null {
  return sessionStorage.getItem(ACCESS);
}

export function getRefreshToken(): string | null {
  return sessionStorage.getItem(REFRESH);
}

export function setTokens(accessToken: string, refreshToken: string): void {
  sessionStorage.setItem(ACCESS, accessToken);
  sessionStorage.setItem(REFRESH, refreshToken);
}

export function clearTokens(): void {
  sessionStorage.removeItem(ACCESS);
  sessionStorage.removeItem(REFRESH);
}
