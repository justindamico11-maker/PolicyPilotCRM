/**
 * Per-agent Google Calendar OAuth + sync routes.
 *
 *  POST /api/google-calendar/oauth/url   (auth) → { url } — frontend redirects to this Google consent URL
 *  GET  /api/google-calendar/oauth/callback   (no auth — Google calls this)
 *  GET  /api/google-calendar/status      (auth) → { configured, connected, email, lastSyncedAt }
 *  POST /api/google-calendar/sync        (auth) → triggers an incremental pull right now
 *  POST /api/google-calendar/disconnect  (auth) → revokes + deletes the user's tokens
 *
 * The OAuth callback is mounted *before* the global Clerk auth
 * middleware in routes/index.ts so Google's redirect (which has no
 * Authorization header) still reaches us. CSRF protection comes from
 * the HMAC-signed `state` we minted in /oauth/url.
 */

import { Router } from "express";
import {
  buildAuthUrl,
  disconnectUser,
  exchangeCode,
  fetchUserEmail,
  getUserStatus,
  isOAuthConfigured,
  saveUserTokens,
  verifyState,
} from "../lib/googleOAuth";
import { pullChangesForUser } from "../lib/googleCalendar";
import { logger } from "../lib/logger";

// ─── Public router (mounted before requireAuth) ───────────────────────────────
// Google's OAuth callback has no auth header — it MUST be reachable
// without Clerk middleware. CSRF is handled via the HMAC `state`.

export const publicGoogleCalendarRouter = Router();

publicGoogleCalendarRouter.get("/google-calendar/oauth/callback", async (req, res) => {
  const code = String(req.query["code"] ?? "");
  const state = String(req.query["state"] ?? "");
  const errParam = req.query["error"];

  // The frontend lives at the root path; on completion bounce the
  // user back to the appointments page with a status flag.
  const redirect = (status: string) =>
    res.redirect(`/appointments?gcal=${encodeURIComponent(status)}`);

  if (errParam) {
    logger.info({ err: errParam }, "Google OAuth user-cancelled or errored");
    return redirect("denied");
  }
  if (!code || !state) return redirect("missing_code");

  const userId = verifyState(state);
  if (!userId) return redirect("bad_state");

  try {
    const tokens = await exchangeCode(code);
    const email = await fetchUserEmail(tokens.access_token);
    await saveUserTokens(userId, tokens, email);
    // Kick off an immediate background pull so the user sees results
    // as soon as they land back on /appointments.
    pullChangesForUser(userId).catch((err) =>
      logger.warn({ err, userId }, "Initial pull after OAuth failed"),
    );
    return redirect("connected");
  } catch (err) {
    logger.error({ err, userId }, "Google OAuth callback failed");
    return redirect("error");
  }
});

// ─── Authenticated router ─────────────────────────────────────────────────────

const router = Router();

router.get("/google-calendar/status", async (req, res) => {
  try {
    const userId = req.userId!;
    const status = await getUserStatus(userId);
    res.json(status);
  } catch (err) {
    logger.error({ err }, "Google Calendar status failed");
    res.status(500).json({ error: "status_failed" });
  }
});

router.post("/google-calendar/oauth/url", async (req, res) => {
  try {
    if (!isOAuthConfigured()) {
      res.status(503).json({ error: "oauth_not_configured" });
      return;
    }
    const userId = req.userId!;
    const url = buildAuthUrl(userId);
    res.json({ url });
  } catch (err) {
    logger.error({ err }, "Failed to build Google OAuth URL");
    res.status(500).json({ error: "url_failed" });
  }
});

router.post("/google-calendar/sync", async (req, res) => {
  try {
    const userId = req.userId!;
    const stats = await pullChangesForUser(userId);
    res.json({ ok: true, stats });
  } catch (err) {
    logger.error({ err }, "Google Calendar sync failed");
    res.status(500).json({ error: "sync_failed" });
  }
});

router.post("/google-calendar/disconnect", async (req, res) => {
  try {
    const userId = req.userId!;
    await disconnectUser(userId);
    res.json({ ok: true });
  } catch (err) {
    logger.error({ err }, "Google Calendar disconnect failed");
    res.status(500).json({ error: "disconnect_failed" });
  }
});

export default router;
