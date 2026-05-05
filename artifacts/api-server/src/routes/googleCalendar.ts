/**
 * REST endpoints for the Google Calendar sync feature.
 *
 *  GET  /api/google-calendar/status   → { connected, ownerUserId, lastSyncedAt }
 *  POST /api/google-calendar/connect  → claim ownership for the current user
 *  POST /api/google-calendar/sync     → kick off an incremental pull right now
 */

import { Router } from "express";
import {
  getCalendarStatus,
  pullChanges,
  setCalendarOwner,
} from "../lib/googleCalendar";
import { logger } from "../lib/logger";

const router = Router();

router.get("/google-calendar/status", async (_req, res) => {
  try {
    const status = await getCalendarStatus();
    res.json(status);
  } catch (err) {
    logger.error({ err }, "Google Calendar status failed");
    res.status(500).json({ error: "status_failed" });
  }
});

router.post("/google-calendar/connect", async (req, res) => {
  try {
    const userId = req.userId!;
    // First-claim-wins. If someone else already owns the calendar
    // we surface that without changing anything.
    const result = await setCalendarOwner(userId);
    if (!result.claimed) {
      res.status(409).json({
        error: "already_claimed",
        ownerUserId: result.ownerUserId,
      });
      return;
    }
    // Kick off an immediate pull so the new owner sees results right away.
    const stats = await pullChanges();
    res.json({ ok: true, stats });
  } catch (err) {
    logger.error({ err }, "Google Calendar connect failed");
    res.status(500).json({ error: "connect_failed" });
  }
});

router.post("/google-calendar/sync", async (_req, res) => {
  try {
    const stats = await pullChanges();
    res.json({ ok: true, stats });
  } catch (err) {
    logger.error({ err }, "Google Calendar sync failed");
    res.status(500).json({ error: "sync_failed" });
  }
});

export default router;
