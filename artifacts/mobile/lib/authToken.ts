/**
 * Module-level JWT storage for use in non-React code (LeadsContext helpers, etc.).
 * AuthContext calls setToken() after login/logout and keeps this in sync.
 */
import { setAuthTokenGetter } from "@workspace/api-client-react";

let _token: string | null = null;

export function setToken(token: string | null): void {
  _token = token;
  // Keep api-client-react hooks in sync automatically
  setAuthTokenGetter(token ? () => token : null);
}

export function getToken(): string | null {
  return _token;
}

export function authHeaders(): Record<string, string> {
  return _token ? { Authorization: `Bearer ${_token}` } : {};
}
