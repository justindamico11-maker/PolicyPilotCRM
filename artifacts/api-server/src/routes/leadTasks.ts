import { Router } from "express";
import { eq, and, desc, inArray, lte, isNull, gt } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db, leads, leadTasks } from "@workspace/db";
import { getVisibleUserIds } from "../lib/team";
import { createNotifications } from "../lib/notifications";
import { logger } from "../lib/logger";

const router = Router();

function serialize(t: typeof leadTasks.$inferSelect) {
  return {
    ...t,
    dueAt: t.dueAt.toISOString(),
    completedAt: t.completedAt ? t.completedAt.toISOString() : null,
    createdAt: t.createdAt.toISOString(),
  };
}

router.get("/leads/:id/tasks", async (req, res) => {
  try {
    const userId = req.userId!;
    const leadId = req.params.id;
    const visibleIds = await getVisibleUserIds(userId);

    const [lead] = await db
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.id, leadId), inArray(leads.userId, visibleIds)));
    if (!lead) {
      res.status(404).json({ error: "Lead not found" });
      return;
    }

    const rows = await db
      .select()
      .from(leadTasks)
      .where(eq(leadTasks.leadId, leadId))
      .orderBy(leadTasks.dueAt);
    res.json(rows.map(serialize));
  } catch (err) {
    req.log.error({ err }, "Failed to list lead tasks");
    res.status(500).json({ error: "Failed to list lead tasks" });
  }
});

router.post("/leads/:id/tasks", async (req, res) => {
  try {
    const userId = req.userId!;
    const leadId = req.params.id;
    const title = String(req.body?.title ?? "").trim();
    const dueAtRaw = String(req.body?.dueAt ?? "");
    const notifyMinutesBefore = Number.isFinite(Number(req.body?.notifyMinutesBefore))
      ? Math.max(0, Math.min(10080, Math.trunc(Number(req.body.notifyMinutesBefore))))
      : 15;
    const rawKind = String(req.body?.kind ?? "call").toLowerCase();
    const kind = ["call", "text", "email", "appointment"].includes(rawKind) ? rawKind : "call";
    const notifyUserIds = Array.isArray(req.body?.notifyUserIds)
      ? req.body.notifyUserIds.filter((u: unknown): u is string => typeof u === "string" && u.length > 0).slice(0, 20)
      : [];
    if (!title) {
      res.status(400).json({ error: "Title is required" });
      return;
    }
    const dueAt = new Date(dueAtRaw);
    if (Number.isNaN(dueAt.getTime())) {
      res.status(400).json({ error: "Valid dueAt is required" });
      return;
    }

    const visibleIds = await getVisibleUserIds(userId);
    const [lead] = await db
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.id, leadId), inArray(leads.userId, visibleIds)));
    if (!lead) {
      res.status(404).json({ error: "Lead not found" });
      return;
    }

    const [row] = await db
      .insert(leadTasks)
      .values({
        id: randomUUID(),
        userId,
        leadId,
        title,
        kind,
        dueAt,
        notifyMinutesBefore,
        notifyUserIds,
      })
      .returning();
    res.json(serialize(row!));
  } catch (err) {
    req.log.error({ err }, "Failed to create lead task");
    res.status(500).json({ error: "Failed to create lead task" });
  }
});

router.patch("/leads/:id/tasks/:taskId", async (req, res) => {
  try {
    const userId = req.userId!;
    const leadId = req.params.id;
    const taskId = req.params.taskId;
    const visibleIds = await getVisibleUserIds(userId);

    const [existing] = await db
      .select()
      .from(leadTasks)
      .innerJoin(leads, eq(leadTasks.leadId, leads.id))
      .where(
        and(
          eq(leadTasks.id, taskId),
          eq(leadTasks.leadId, leadId),
          inArray(leads.userId, visibleIds),
        ),
      );
    if (!existing) {
      res.status(404).json({ error: "Task not found" });
      return;
    }

    const patch: Partial<typeof leadTasks.$inferInsert> = {};
    if (typeof req.body?.title === "string") patch.title = req.body.title.trim();
    if (typeof req.body?.dueAt === "string") {
      const d = new Date(req.body.dueAt);
      if (Number.isNaN(d.getTime())) {
        res.status(400).json({ error: "Invalid dueAt" });
        return;
      }
      patch.dueAt = d;
      // Re-arm reminder if rescheduled.
      patch.notificationSent = false;
    }
    if (req.body?.notifyMinutesBefore != null) {
      const n = Number(req.body.notifyMinutesBefore);
      if (Number.isFinite(n)) {
        patch.notifyMinutesBefore = Math.max(0, Math.min(10080, Math.trunc(n)));
        patch.notificationSent = false;
      }
    }
    if ("completed" in (req.body ?? {})) {
      patch.completedAt = req.body.completed ? new Date() : null;
    }

    const [updated] = await db
      .update(leadTasks)
      .set(patch)
      .where(eq(leadTasks.id, taskId))
      .returning();
    res.json(serialize(updated!));
  } catch (err) {
    req.log.error({ err }, "Failed to update lead task");
    res.status(500).json({ error: "Failed to update lead task" });
  }
});

router.delete("/leads/:id/tasks/:taskId", async (req, res) => {
  try {
    const userId = req.userId!;
    const leadId = req.params.id;
    const taskId = req.params.taskId;
    const visibleIds = await getVisibleUserIds(userId);

    const [existing] = await db
      .select({ id: leadTasks.id })
      .from(leadTasks)
      .innerJoin(leads, eq(leadTasks.leadId, leads.id))
      .where(
        and(
          eq(leadTasks.id, taskId),
          eq(leadTasks.leadId, leadId),
          inArray(leads.userId, visibleIds),
        ),
      );
    if (!existing) {
      res.status(404).json({ error: "Task not found" });
      return;
    }
    await db.delete(leadTasks).where(eq(leadTasks.id, taskId));
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Failed to delete lead task");
    res.status(500).json({ error: "Failed to delete lead task" });
  }
});

// ─── Background poller: drop a bell notification when a task's reminder
//     window opens. Runs every 60 seconds. Idempotent — sets
//     notificationSent so the same task only fires once. ─────────────────────
async function checkTaskReminders(): Promise<void> {
  try {
    const now = new Date();
    // Find any task that:
    //   - has not been notified yet
    //   - is not completed
    //   - is still upcoming (dueAt > now)
    //   - is within its notify window (dueAt - notifyMinutes <= now)
    // We do the window check in JS so we don't have to express interval
    // arithmetic in the where clause.
    const candidates = await db
      .select()
      .from(leadTasks)
      .where(
        and(
          eq(leadTasks.notificationSent, false),
          isNull(leadTasks.completedAt),
          gt(leadTasks.dueAt, now),
          lte(leadTasks.dueAt, new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)),
        ),
      );

    for (const t of candidates) {
      const fireAt = t.dueAt.getTime() - t.notifyMinutesBefore * 60_000;
      if (now.getTime() < fireAt) continue;

      const minutesUntil = Math.max(0, Math.round((t.dueAt.getTime() - now.getTime()) / 60_000));
      const whenLabel =
        minutesUntil < 1 ? "now" :
        minutesUntil < 60 ? `in ${minutesUntil} min` :
        minutesUntil < 1440 ? `in ${Math.round(minutesUntil / 60)}h` :
        `on ${t.dueAt.toLocaleDateString()}`;

      // Always notify the task owner; fan out to any tagged teammates too.
      // De-duplicate so the owner doesn't get two pings if they tagged
      // themselves accidentally.
      const recipientIds = Array.from(new Set<string>([t.userId, ...(t.notifyUserIds ?? [])]));
      await createNotifications(
        recipientIds.map((uid) => ({
          userId: uid,
          type: "task_due" as const,
          leadId: t.leadId,
          title: `Follow-up due ${whenLabel}`,
          body: t.title,
        })),
      );
      await db
        .update(leadTasks)
        .set({ notificationSent: true })
        .where(eq(leadTasks.id, t.id));
      logger.info({ id: t.id, title: t.title }, "task reminder notification sent");
    }
  } catch (err) {
    logger.error({ err }, "Task reminder check failed");
  }
}

void checkTaskReminders();
setInterval(() => { void checkTaskReminders(); }, 60_000);

// Order by due date desc helper used only to silence unused-import warnings in
// case desc isn't otherwise used after future edits.
void desc;

export default router;
