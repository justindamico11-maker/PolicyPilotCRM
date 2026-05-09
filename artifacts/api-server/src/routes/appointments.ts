import { Router } from "express";
import { db, appointments, leadActivity, leads } from "@workspace/db";
import { eq, gte, and, inArray } from "drizzle-orm";
import twilio from "twilio";
import { logger } from "../lib/logger";
import { twilioRateLimit } from "../middleware/rateLimit";
import { getVisibleUserIds } from "../lib/team";
import {
  pushAppointment,
  deleteAppointmentFromGoogle,
  pullChangesForAllUsers,
} from "../lib/googleCalendar";

const router = Router();

// ─── HTTP handlers ───────────────────────────────────────────────────────────

router.get("/appointments", async (req, res) => {
  try {
    const userId = req.userId!;
    const visibleIds = await getVisibleUserIds(userId);
    const rows = await db.select().from(appointments)
      .where(inArray(appointments.userId, visibleIds))
      .orderBy(appointments.date);
    res.json(rows.map(serialize));
  } catch (err) {
    logger.error({ err }, "Failed to list appointments");
    res.status(500).json({ error: "Failed to list appointments" });
  }
});

router.post(
  "/appointments",
  twilioRateLimit(20, 60_000),
  async (req, res) => {
    try {
      const userId = req.userId!;
      const body = req.body;
      // leadId is optional now: standalone "tasks" (huddles, breaks,
      // training blocks) get an empty leadId. Lead-linked appointments
      // still send a real id from the LeadDetail flow.
      if (!body.id || !body.date || !body.agentPhone) {
        res.status(400).json({ error: "id, date, and agentPhone are required" });
        return;
      }
      const [appt] = await db.insert(appointments).values({
        id: body.id,
        userId,
        leadId: body.leadId ?? "",
        leadName: body.leadName ?? "",
        phone: body.phone ?? "",
        address: body.address ?? "",
        date: body.date,
        notes: body.notes ?? "",
        agentPhone: body.agentPhone,
        meetingLink: body.meetingLink ?? "",
        reminderSent24h: false,
        reminderSent1h: false,
      }).returning();
      logger.info({ id: appt.id, leadName: appt.leadName }, "Appointment created");

      // Drop a row into the lead's activity timeline so the agent sees
      // "Appointment set for ..." right alongside the calls/texts/notes.
      // Only logged when the appointment is tied to a real lead — the
      // standalone task variant (huddles, breaks) skips this.
      if (appt.leadId) {
        const apptDate = new Date(appt.date);
        const dateLabel = Number.isNaN(apptDate.getTime())
          ? appt.date
          : apptDate.toLocaleString([], {
              weekday: "short",
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            });
        db.insert(leadActivity).values({
          leadId: appt.leadId,
          userId,
          type: "appointment_set",
          content: dateLabel,
          success: true,
        }).catch((err) =>
          logger.warn({ err, leadId: appt.leadId }, "Failed to log appointment_set activity"),
        );

        // Auto-bump pipeline stage to "Appt Set" on the lead. Done here
        // (server-side, with no extra stage_change activity row) so the
        // single "Appointment set for ..." entry is the only thing that
        // lands in the timeline — the frontend used to also call
        // PATCH /leads with stage="Appt Set" which double-logged.
        db.update(leads)
          .set({ stage: "Appt Set", updatedAt: new Date() })
          .where(eq(leads.id, appt.leadId))
          .catch((err) =>
            logger.warn({ err, leadId: appt.leadId }, "Failed to bump lead stage to Appt Set"),
          );
      }

      // Best-effort Google Calendar push. Wrapped so a Google outage
      // (or a user who hasn't connected yet) never blocks the create.
      pushAppointment(appt).catch((err) =>
        logger.warn({ err, id: appt.id }, "Google Calendar push failed (background)"),
      );

      res.status(201).json(serialize(appt));
    } catch (err) {
      logger.error({ err }, "Failed to create appointment");
      res.status(500).json({ error: "Failed to create appointment" });
    }
  },
);

// Partial update. Only the fields the client actually sends are
// touched; everything else is left intact. After a successful write
// we re-push to Google so the connected calendar mirrors the change.
router.patch("/appointments/:id", async (req, res) => {
  try {
    const userId = req.userId!;
    const id = String(req.params["id"]);
    const visibleIds = await getVisibleUserIds(userId);
    const body = req.body ?? {};

    const patch: Partial<typeof appointments.$inferInsert> = {};
    if (typeof body.date === "string") patch.date = body.date;
    if (typeof body.address === "string") patch.address = body.address;
    if (typeof body.notes === "string") patch.notes = body.notes;
    if (typeof body.meetingLink === "string") patch.meetingLink = body.meetingLink;
    if (typeof body.leadName === "string") patch.leadName = body.leadName;
    if (typeof body.phone === "string") patch.phone = body.phone;
    if (typeof body.agentPhone === "string") patch.agentPhone = body.agentPhone;
    // `completed` is a convenience boolean: true stamps now, false
    // clears the timestamp. Lets the UI just send `{ completed: true }`
    // when the agent ticks the checkbox.
    if (typeof body.completed === "boolean") {
      patch.completedAt = body.completed ? new Date() : null;
    }

    if (Object.keys(patch).length === 0) {
      res.status(400).json({ error: "No updatable fields supplied" });
      return;
    }

    // If the appointment date moved forward we should give the
    // reminder cron another chance to fire — otherwise an event
    // that was rescheduled past its original 1h/24h window would
    // never re-alert. Reset the flags whenever date changes.
    if (patch.date) {
      patch.reminderSent24h = false;
      patch.reminderSent1h = false;
    }

    const [updated] = await db
      .update(appointments)
      .set(patch)
      .where(and(eq(appointments.id, id), inArray(appointments.userId, visibleIds)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: "Appointment not found" });
      return;
    }

    // Mirror the edit into Google Calendar (best-effort; same
    // pattern as create).
    pushAppointment(updated).catch((err) =>
      logger.warn({ err, id: updated.id }, "Google Calendar push (update) failed (background)"),
    );

    res.json(serialize(updated));
  } catch (err) {
    logger.error({ err }, "Failed to update appointment");
    res.status(500).json({ error: "Failed to update appointment" });
  }
});

router.delete("/appointments/:id", async (req, res) => {
  try {
    const userId = req.userId!;
    const id = String(req.params["id"]);
    const visibleIds = await getVisibleUserIds(userId);

    // Look up the row first so we still know its googleEventId after
    // the local delete (otherwise we'd have nothing to remove from
    // Google).
    const [existing] = await db
      .select()
      .from(appointments)
      .where(and(eq(appointments.id, id), inArray(appointments.userId, visibleIds)))
      .limit(1);

    await db.delete(appointments).where(
      and(eq(appointments.id, id), inArray(appointments.userId, visibleIds))
    );

    if (existing?.googleEventId) {
      deleteAppointmentFromGoogle(existing.userId, existing.googleEventId).catch((err) =>
        logger.warn({ err, id }, "Google Calendar delete failed (background)"),
      );
    }

    res.json({ success: true });
  } catch (err) {
    logger.error({ err }, "Failed to delete appointment");
    res.status(500).json({ error: "Failed to delete appointment" });
  }
});

function serialize(a: typeof appointments.$inferSelect) {
  return {
    ...a,
    createdAt: a.createdAt.toISOString(),
    completedAt: a.completedAt ? a.completedAt.toISOString() : null,
  };
}

// ─── Reminder SMS ─────────────────────────────────────────────────────────────

async function sendReminderSms(to: string, message: string): Promise<void> {
  const SID = process.env["TWILIO_ACCOUNT_SID"];
  const TOKEN = process.env["TWILIO_AUTH_TOKEN"];
  const FROM = process.env["TWILIO_FROM_NUMBER"];
  if (!SID || !TOKEN || !FROM) {
    logger.warn("Twilio not configured — skipping reminder");
    return;
  }
  const client = twilio(SID, TOKEN);
  await client.messages.create({ body: message, from: FROM, to });
}

// ─── Cron job: poll every 15 minutes ─────────────────────────────────────────

async function checkReminders(): Promise<void> {
  try {
    const now = new Date();
    const nowMs = now.getTime();

    const upcoming = await db
      .select()
      .from(appointments)
      .where(gte(appointments.date, now.toISOString().split("T")[0]));

    for (const appt of upcoming) {
      const apptMs = new Date(appt.date).getTime();
      if (apptMs < nowMs) continue;

      const hoursUntil = (apptMs - nowMs) / 3_600_000;
      const apptTime = new Date(appt.date).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
      const locationNote = appt.address ? ` at ${appt.address}` : "";

      if (!appt.reminderSent24h && hoursUntil >= 23.5 && hoursUntil <= 24.5) {
        const msg = `Reminder: Appointment tomorrow at ${apptTime} with ${appt.leadName}${locationNote}. Lead phone: ${appt.phone}`;
        try {
          await sendReminderSms(appt.agentPhone, msg);
          await db
            .update(appointments)
            .set({ reminderSent24h: true })
            .where(eq(appointments.id, appt.id));
          logger.info({ id: appt.id, leadName: appt.leadName }, "24h reminder sent to agent");
        } catch (err) {
          logger.error({ err, id: appt.id }, "24h reminder failed");
        }
      }

      if (!appt.reminderSent1h && hoursUntil >= 0.75 && hoursUntil <= 1.25) {
        const msg = `Reminder: Appointment in 1 hour at ${apptTime} with ${appt.leadName}${locationNote}. Lead phone: ${appt.phone}`;
        try {
          await sendReminderSms(appt.agentPhone, msg);
          await db
            .update(appointments)
            .set({ reminderSent1h: true })
            .where(eq(appointments.id, appt.id));
          logger.info({ id: appt.id, leadName: appt.leadName }, "1h reminder sent to agent");
        } catch (err) {
          logger.error({ err, id: appt.id }, "1h reminder failed");
        }
      }
    }
  } catch (err) {
    logger.error({ err }, "Reminder check failed");
  }
}

checkReminders();
setInterval(checkReminders, 15 * 60 * 1000);

// ─── Google Calendar incremental pull (every 60 seconds) ──────────────────────
//
// Pulls anything that changed in the connected Google Calendar since
// the last poll and reconciles it into the appointments table. The
// helper is a no-op until an agent claims ownership via
// POST /api/google-calendar/connect, so this is safe to run on boot.

// Iterates over every connected agent and pulls their personal
// Google Calendar deltas. No-op for users who haven't connected.
setTimeout(() => { pullChangesForAllUsers().catch(() => {}); }, 30_000);
setInterval(() => { pullChangesForAllUsers().catch(() => {}); }, 60 * 1000);

export default router;
