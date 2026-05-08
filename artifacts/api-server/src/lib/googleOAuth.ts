/**
 * Google OAuth 2.0 helpers for per-agent calendar sign-in.
 *
 * Flow:
 *   1. Frontend POSTs /api/google-calendar/oauth/url (Clerk auth) →
 *      we mint a signed `state` and return the Google consent URL.
 *   2. User is redirected to Google, signs in, grants Calendar
 *      access, and Google redirects to
 *      /api/google-calendar/oauth/callback?code=…&state=…
 *   3. We verify the state's HMAC + TTL, exchange the code for an
 *      access+refresh token pair, fetch the user's email, and persist
 *      the row in `user_google_calendar`.
 *
 * The HMAC scheme keeps state CSRF-safe without needing a shared
 * server-side store: state = `${userId}.${ts}.${hmac(userId+ts)}`.
 * We reuse `GOOGLE_CLIENT_SECRET` as the signing key — anything that
 * already knows the secret can mint tokens, so it can also sign state.
 */

import crypto from "crypto";
import { db, userGoogleCalendar } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "./logger";

const CLIENT_ID = process.env["GOOGLE_CLIENT_ID"] ?? "";
const CLIENT_SECRET = process.env["GOOGLE_CLIENT_SECRET"] ?? "";

/** Minimum scopes: read/write the user's Calendar + read their email so we can show it in the UI. */
const SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/userinfo.email",
];

/** Public base URL of the Repl (or custom prod domain).
 *
 * Priority:
 *  1. PUBLIC_BASE_URL — explicit override (set this once you've pointed
 *     pilotpolicyai.com at the deployment so OAuth lands on the brand
 *     domain instead of the .replit.app one).
 *  2. REPLIT_DOMAINS — set on Replit *deployments* (production). May be
 *     a comma-separated list; we take the first entry.
 *  3. REPLIT_DEV_DOMAIN — set in the dev workspace only.
 *  4. localhost fallback (last resort, only useful for local CLI runs).
 */
function publicBaseUrl(): string {
  if (process.env["PUBLIC_BASE_URL"]) return process.env["PUBLIC_BASE_URL"]!;
  const prod = process.env["REPLIT_DOMAINS"];
  if (prod) {
    const first = prod.split(",")[0]?.trim();
    if (first) return `https://${first}`;
  }
  const dev = process.env["REPLIT_DEV_DOMAIN"];
  if (dev) return `https://${dev}`;
  return "http://localhost:8080";
}

function redirectUri(): string {
  return `${publicBaseUrl()}/api/google-calendar/oauth/callback`;
}

export function isOAuthConfigured(): boolean {
  return Boolean(CLIENT_ID && CLIENT_SECRET);
}

// ─── State signing (CSRF protection) ──────────────────────────────────────────

const STATE_TTL_MS = 10 * 60 * 1000; // 10 min

export function buildAuthUrl(userId: string): string {
  const ts = Date.now().toString();
  const payload = `${userId}.${ts}`;
  const sig = crypto
    .createHmac("sha256", CLIENT_SECRET)
    .update(payload)
    .digest("hex");
  const state = `${payload}.${sig}`;

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    // `consent` forces Google to return a fresh refresh_token even if
    // the user has previously authorized us — important on reconnect.
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export function verifyState(state: string): string | null {
  const idx1 = state.indexOf(".");
  const idx2 = state.lastIndexOf(".");
  if (idx1 < 0 || idx1 === idx2) return null;
  const userId = state.slice(0, idx1);
  const ts = state.slice(idx1 + 1, idx2);
  const sig = state.slice(idx2 + 1);
  const expected = crypto
    .createHmac("sha256", CLIENT_SECRET)
    .update(`${userId}.${ts}`)
    .digest("hex");
  // timingSafeEqual requires equal-length buffers
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (Date.now() - Number(ts) > STATE_TTL_MS) return null;
  return userId;
}

// ─── Token endpoints ──────────────────────────────────────────────────────────

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope: string;
  token_type: string;
};

export async function exchangeCode(code: string): Promise<TokenResponse> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      redirect_uri: redirectUri(),
      grant_type: "authorization_code",
    }).toString(),
  });
  if (!res.ok) {
    throw new Error(`token exchange failed: ${res.status} ${await res.text()}`);
  }
  return (await res.json()) as TokenResponse;
}

async function refreshAccessToken(refreshToken: string): Promise<{ access_token: string; expires_in: number }> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      grant_type: "refresh_token",
    }).toString(),
  });
  if (!res.ok) {
    throw new Error(`refresh failed: ${res.status} ${await res.text()}`);
  }
  return (await res.json()) as { access_token: string; expires_in: number };
}

export async function fetchUserEmail(accessToken: string): Promise<string | null> {
  try {
    const res = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { email?: string };
    return data.email ?? null;
  } catch {
    return null;
  }
}

// ─── Persistence ──────────────────────────────────────────────────────────────

/**
 * Store (or replace) tokens for a user after the OAuth callback. We
 * always re-upsert to handle the "user reconnects with a different
 * Google account" case cleanly.
 */
export async function saveUserTokens(
  userId: string,
  tokens: TokenResponse,
  email: string | null,
): Promise<void> {
  const expiresAt = new Date(Date.now() + tokens.expires_in * 1000);
  const [existing] = await db
    .select()
    .from(userGoogleCalendar)
    .where(eq(userGoogleCalendar.userId, userId));

  if (existing) {
    await db
      .update(userGoogleCalendar)
      .set({
        // Google only sends refresh_token on the first consent; keep
        // the old one if a re-authorization didn't return a new one.
        refreshToken: tokens.refresh_token ?? existing.refreshToken,
        accessToken: tokens.access_token,
        accessTokenExpiresAt: expiresAt,
        calendarEmail: email ?? existing.calendarEmail,
        // Reset incremental sync — a reconnect may be a different
        // Google account, so we need to seed from scratch.
        syncToken: null,
      })
      .where(eq(userGoogleCalendar.userId, userId));
  } else {
    if (!tokens.refresh_token) {
      throw new Error(
        "Google did not return a refresh_token — re-authorize with prompt=consent",
      );
    }
    await db.insert(userGoogleCalendar).values({
      userId,
      refreshToken: tokens.refresh_token,
      accessToken: tokens.access_token,
      accessTokenExpiresAt: expiresAt,
      calendarEmail: email,
      syncToken: null,
    });
  }
}

/**
 * Returns a usable access token for `userId`, refreshing it via the
 * stored refresh token if it's expired (or about to be). Returns null
 * if the user hasn't connected Google Calendar.
 */
export async function getAccessTokenForUser(userId: string): Promise<string | null> {
  if (!isOAuthConfigured()) return null;
  const [row] = await db
    .select()
    .from(userGoogleCalendar)
    .where(eq(userGoogleCalendar.userId, userId));
  if (!row) return null;

  const stillFresh =
    row.accessToken &&
    row.accessTokenExpiresAt &&
    row.accessTokenExpiresAt.getTime() > Date.now() + 60_000;
  if (stillFresh) return row.accessToken!;

  try {
    const refreshed = await refreshAccessToken(row.refreshToken);
    const expiresAt = new Date(Date.now() + refreshed.expires_in * 1000);
    await db
      .update(userGoogleCalendar)
      .set({ accessToken: refreshed.access_token, accessTokenExpiresAt: expiresAt })
      .where(eq(userGoogleCalendar.userId, userId));
    return refreshed.access_token;
  } catch (err) {
    logger.warn({ err, userId }, "Google access-token refresh failed");
    return null;
  }
}

/**
 * Disconnect a user: revoke at Google (best-effort) and delete the
 * local row so the poller stops touching their calendar.
 */
export async function disconnectUser(userId: string): Promise<void> {
  const [row] = await db
    .select()
    .from(userGoogleCalendar)
    .where(eq(userGoogleCalendar.userId, userId));
  if (row?.refreshToken) {
    try {
      await fetch(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(row.refreshToken)}`,
        { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" } },
      );
    } catch (err) {
      logger.debug({ err, userId }, "Google revoke threw (ignored)");
    }
  }
  await db.delete(userGoogleCalendar).where(eq(userGoogleCalendar.userId, userId));
}

/** UI status snapshot for a single user. */
export async function getUserStatus(userId: string): Promise<{
  configured: boolean;
  connected: boolean;
  email: string | null;
  lastSyncedAt: string | null;
}> {
  if (!isOAuthConfigured()) {
    return { configured: false, connected: false, email: null, lastSyncedAt: null };
  }
  const [row] = await db
    .select()
    .from(userGoogleCalendar)
    .where(eq(userGoogleCalendar.userId, userId));
  return {
    configured: true,
    connected: Boolean(row),
    email: row?.calendarEmail ?? null,
    lastSyncedAt: row?.lastSyncedAt ? row.lastSyncedAt.toISOString() : null,
  };
}
