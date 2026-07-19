/** Bridges http refresh to Redux without importing authSlice from http (avoids circular deps). */
type Listener = (access: string, refresh: string) => void;

let listener: Listener | null = null;

export function registerTokenSync(cb: Listener): void {
  listener = cb;
}

export function notifyTokensUpdated(access: string, refresh: string): void {
  listener?.(access, refresh);
}
