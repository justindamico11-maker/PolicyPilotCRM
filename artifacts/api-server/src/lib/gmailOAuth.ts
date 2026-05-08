/**
 * Per-agent Gmail OAuth 2.0 helpers.
 *
 * Mirrors googleOAuth.ts (Calendar) but keeps Gmail tokens in a
 * separate `user_gmail` table because:
 *   1. The two integrations may be connected with *different* Google
 *      accounts.
 *   2. Gmail needs an extra scope (gmail.readonly) we don't want to
 *      silently bolt onto the Calendar consent screen.
 *
 * Flow:
 *   1. Frontend POSTs /api/gmail/oauth/url (Clerk auth) → we mint a
 *      signed `state` and return the Google consent URL.
 *   2. User is redirected to Google, signs in, grants Gmail readonly,
 *      and Google redirects to /api/gmail/oauth/callback?code=…&state=…
 *   3. We verify the state's HMAC + TTL, exchange the code, fetch the
 *      user's email, and persist the row in `user_gmail`.
 *
 * State scheme (CSRF-safe without server-side store):
 *   state = `gmail.${userId}.${ts}.${hmac(userId+ts)}`
 * The "gmail." prefix lets us share GOOGLE_CLIENT_SECRET as the HMAC
 * key without colliding with the Calendar state format.
 */

import crypto from "crypto";
import { db, userGmail } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "./logger";

const CLIENT_ID = process.env["GOOGLE_CLIENT_ID"] ?? "";
const CLIENT_SECRET = process.env["GOOGLE_CLIENT_SECRET"] ?? "";

const SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/userinfo.email",
];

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
  return `${publicBaseUrl()}/api/gmail/oauth/callback`;
}

export function isOAuthConfigured(): boolean {
  return Boolean(CLIENT_ID && CLIENT_SECRET);
}

const STATE_TTL_MS = 10 * 60 * 1000;
const STATE_PREFIX = "gmail.";

export function buildAuthUrl(userId: string): string {
  const ts = Date.now().toString();
  const payload = `${userId}.${ts}`;
  const sig = crypto.createHmac("sha256", CLIENT_SECRET).update(payload).digest("hex");
  const state = `${STATE_PREFIX}${payload}.${sig}`;
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export function verifyState(state: string): string | null {
  if (!state.startsWith(STATE_PREFIX)) return null;
  const body = state.slice(STATE_PREFIX.length);
  const idx1 = body.indexOf(".");
  const idx2 = body.lastIndexOf(".");
  if (idx1 < 0 || idx1 === idx2) return null;
  const userId = body.slice(0, idx1);
  const ts = body.slice(idx1 + 1, idx2);
  const sig = body.slice(idx2 + 1);
  const expected = crypto
    .createHmac("sha256", CLIENT_SECRET)
    .update(`${userId}.${ts}`)
    .digest("hex");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (Date.now() - Number(ts) > STATE_TTL_MS) return null;
  return userId;
}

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

async function refreshAccessToken(
  refreshToken: string,
): Promise<{ access_token: string; expires_in: number }> {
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

export async function saveUserTokens(
  userId: string,
  tokens: TokenResponse,
  email: string | null,
): Promise<void> {
  const expiresAt = new Date(Date.now() + tokens.expires_in * 1000);
  const [existing] = await db.select().from(userGmail).where(eq(userGmail.userId, userId));
  if (existing) {
    await db
      .update(userGmail)
      .set({
        // Google only sends refresh_token on first consent; keep the
        // old one if a re-auth didn't return a new one.
        refreshToken: tokens.refresh_token ?? existing.refreshToken,
        accessToken: tokens.access_token,
        accessTokenExpiresAt: expiresAt,
        email: email ?? existing.email,
      })
      .where(eq(userGmail.userId, userId));
  } else {
    if (!tokens.refresh_token) {
      throw new Error("Google did not return a refresh_token — re-authorize with prompt=consent");
    }
    await db.insert(userGmail).values({
      userId,
      refreshToken: tokens.refresh_token,
      accessToken: tokens.access_token,
      accessTokenExpiresAt: expiresAt,
      email,
    });
  }
}

export async function getAccessTokenForUser(userId: string): Promise<string | null> {
  if (!isOAuthConfigured()) return null;
  const [row] = await db.select().from(userGmail).where(eq(userGmail.userId, userId));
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
      .update(userGmail)
      .set({ accessToken: refreshed.access_token, accessTokenExpiresAt: expiresAt })
      .where(eq(userGmail.userId, userId));
    return refreshed.access_token;
  } catch (err) {
    logger.warn({ err, userId }, "Gmail access-token refresh failed");
    return null;
  }
}

export async function disconnectUser(userId: string): Promise<void> {
  const [row] = await db.select().from(userGmail).where(eq(userGmail.userId, userId));
  if (row?.refreshToken) {
    try {
      await fetch(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(row.refreshToken)}`,
        { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" } },
      );
    } catch (err) {
      logger.debug({ err, userId }, "Gmail revoke threw (ignored)");
    }
  }
  await db.delete(userGmail).where(eq(userGmail.userId, userId));
}

export async function getUserStatus(userId: string): Promise<{
  configured: boolean;
  connected: boolean;
  email: string | null;
}> {
  if (!isOAuthConfigured()) {
    return { configured: false, connected: false, email: null };
  }
  const [row] = await db.select().from(userGmail).where(eq(userGmail.userId, userId));
  return {
    configured: true,
    connected: Boolean(row),
    email: row?.email ?? null,
  };
}
