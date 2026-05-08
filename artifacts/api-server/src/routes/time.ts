import { Router } from "express";
import { eq, and, gte, desc, isNull } from "drizzle-orm";
import { db, timeEntries } from "@workspace/db";
import { randomUUID } from "crypto";
import { logger } from "../lib/logger";

const router = Router();

function startOfDayUTC(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function startOfISOWeekUTC(d: Date): Date {
  const day = d.getUTCDay();
  const diff = (day === 0 ? -6 : 1) - day;
  const mon = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + diff));
  return mon;
}

function startOfMonthUTC(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

function startOfYearUTC(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
}

function durationSeconds(start: Date, end: Date): number {
  return Math.max(0, (end.getTime() - start.getTime()) / 1000);
}

function serializeEntry(e: typeof timeEntries.$inferSelect) {
  return {
    ...e,
    clockedIn: e.clockedIn.toISOString(),
    clockedOut: e.clockedOut ? e.clockedOut.toISOString() : null,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  };
}

router.get("/time/current", async (req, res) => {
  try {
    const userId = req.userId!;
    const [open] = await db
      .select()
      .from(timeEntries)
      .where(and(eq(timeEntries.userId, userId), isNull(timeEntries.clockedOut)))
      .orderBy(desc(timeEntries.clockedIn))
      .limit(1);
    res.json(open ? serializeEntry(open) : null);
  } catch (err) {
    logger.error({ err }, "Failed to get current time entry");
    res.status(500).json({ error: "Failed to get current entry" });
  }
});

router.post("/time/clock-in", async (req, res) => {
  try {
    const userId = req.userId!;
    const [existing] = await db
      .select()
      .from(timeEntries)
      .where(and(eq(timeEntries.userId, userId), isNull(timeEntries.clockedOut)))
      .limit(1);
    if (existing) {
      res.status(409).json({ error: "Already clocked in" });
      return;
    }
    const note = req.body?.note ? String(req.body.note).trim() : null;
    const [entry] = await db
      .insert(timeEntries)
      .values({ id: randomUUID(), userId, clockedIn: new Date(), note })
      .returning();
    res.status(201).json(serializeEntry(entry));
  } catch (err) {
    logger.error({ err }, "Failed to clock in");
    res.status(500).json({ error: "Failed to clock in" });
  }
});

router.post("/time/clock-out", async (req, res) => {
  try {
    const userId = req.userId!;
    const now = new Date();
    const [updated] = await db
      .update(timeEntries)
      .set({ clockedOut: now, updatedAt: now })
      .where(and(eq(timeEntries.userId, userId), isNull(timeEntries.clockedOut)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: "Not clocked in" });
      return;
    }
    res.json(serializeEntry(updated));
  } catch (err) {
    logger.error({ err }, "Failed to clock out");
    res.status(500).json({ error: "Failed to clock out" });
  }
});

router.get("/time/summary", async (req, res) => {
  try {
    const userId = req.userId!;
    const now = new Date();
    const yearStart = startOfYearUTC(now);

    const rows = await db
      .select()
      .from(timeEntries)
      .where(and(eq(timeEntries.userId, userId), gte(timeEntries.clockedIn, yearStart)));

    const todayStart = startOfDayUTC(now);
    const weekStart = startOfISOWeekUTC(now);
    const monthStart = startOfMonthUTC(now);

    let todaySeconds = 0;
    let weekSeconds = 0;
    let monthSeconds = 0;
    let yearSeconds = 0;

    for (const e of rows) {
      const end = e.clockedOut ?? now;
      const dur = durationSeconds(e.clockedIn, end);
      yearSeconds += dur;
      if (e.clockedIn >= monthStart) monthSeconds += dur;
      if (e.clockedIn >= weekStart) weekSeconds += dur;
      if (e.clockedIn >= todayStart) todaySeconds += dur;
    }

    res.json({ todaySeconds, weekSeconds, monthSeconds, yearSeconds });
  } catch (err) {
    logger.error({ err }, "Failed to get time summary");
    res.status(500).json({ error: "Failed to get time summary" });
  }
});

router.get("/time/entries", async (req, res) => {
  try {
    const userId = req.userId!;
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const offset = Number(req.query.offset) || 0;
    const rows = await db
      .select()
      .from(timeEntries)
      .where(eq(timeEntries.userId, userId))
      .orderBy(desc(timeEntries.clockedIn))
      .limit(limit)
      .offset(offset);
    res.json(rows.map(serializeEntry));
  } catch (err) {
    logger.error({ err }, "Failed to list time entries");
    res.status(500).json({ error: "Failed to list time entries" });
  }
});

router.patch("/time/entries/:id", async (req, res) => {
  try {
    const userId = req.userId!;
    const { clockedIn, clockedOut } = req.body ?? {};

    const update: { clockedIn?: Date; clockedOut?: Date | null; updatedAt: Date } = {
      updatedAt: new Date(),
    };

    if (clockedIn !== undefined) {
      const d = new Date(clockedIn);
      if (isNaN(d.getTime())) {
        res.status(400).json({ error: "Invalid clockedIn value" });
        return;
      }
      update.clockedIn = d;
    }

    if (clockedOut !== undefined) {
      if (clockedOut === null) {
        update.clockedOut = null;
      } else {
        const d = new Date(clockedOut);
        if (isNaN(d.getTime())) {
          res.status(400).json({ error: "Invalid clockedOut value" });
          return;
        }
        update.clockedOut = d;
      }
    }

    const [row] = await db
      .update(timeEntries)
      .set(update)
      .where(and(eq(timeEntries.id, req.params.id), eq(timeEntries.userId, userId)))
      .returning();

    if (!row) {
      res.status(404).json({ error: "Entry not found" });
      return;
    }

    res.json(serializeEntry(row));
  } catch (err) {
    logger.error({ err }, "Failed to update time entry");
    res.status(500).json({ error: "Failed to update time entry" });
  }
});

router.delete("/time/entries/:id", async (req, res) => {
  try {
    const userId = req.userId!;
    await db
      .delete(timeEntries)
      .where(and(eq(timeEntries.id, req.params.id), eq(timeEntries.userId, userId)));
    res.json({ success: true });
  } catch (err) {
    logger.error({ err }, "Failed to delete time entry");
    res.status(500).json({ error: "Failed to delete time entry" });
  }
});

export default router;
