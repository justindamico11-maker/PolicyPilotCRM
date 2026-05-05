import { Router } from "express";
import { eq, and, desc, isNull, sql } from "drizzle-orm";
import { db, notifications } from "@workspace/db";

const router = Router();

router.get("/notifications", async (req, res) => {
  try {
    const userId = req.userId!;
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt))
      .limit(30);
    res.json(
      rows.map((n) => ({
        ...n,
        createdAt: n.createdAt.toISOString(),
        readAt: n.readAt ? n.readAt.toISOString() : null,
      })),
    );
  } catch (err) {
    req.log.error({ err }, "Failed to list notifications");
    res.status(500).json({ error: "Failed to list notifications" });
  }
});

router.get("/notifications/unread-count", async (req, res) => {
  try {
    const userId = req.userId!;
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
    res.json({ count: row?.count ?? 0 });
  } catch (err) {
    req.log.error({ err }, "Failed to load unread count");
    res.status(500).json({ error: "Failed to load unread count" });
  }
});

router.post("/notifications/mark-all-read", async (req, res) => {
  try {
    const userId = req.userId!;
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Failed to mark notifications read");
    res.status(500).json({ error: "Failed to mark notifications read" });
  }
});

router.post("/notifications/:id/read", async (req, res) => {
  try {
    const userId = req.userId!;
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: "Invalid notification id" });
      return;
    }
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.id, id), eq(notifications.userId, userId)));
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Failed to mark notification read");
    res.status(500).json({ error: "Failed to mark notification read" });
  }
});

export default router;
