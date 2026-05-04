import { Router } from "express";
import { db, appointments } from "@workspace/db";
import { eq, gte } from "drizzle-orm";
import twilio from "twilio";
import { logger } from "../lib/logger";

const router = Router();

// ─── HTTP handlers ───────────────────────────────────────────────────────────

router.get("/appointments", async (_req, res) => {
  try {
    const rows = await db.select().from(appointments).orderBy(appointments.date);
    res.json(rows.map(serialize));
  } catch (err) {
    logger.error({ err }, "Failed to list appointments");
    res.status(500).json({ error: "Failed to list appointments" });
  }
});

router.post("/appointments", async (req, res) => {
  try {
    const body = req.body;
    if (!body.id || !body.leadId || !body.date || !body.agentPhone) {
      res.status(400).json({ error: "id, leadId, date, and agentPhone are required" });
      return;
    }
    const [appt] = await db.insert(appointments).values({
      id: body.id,
      leadId: body.leadId,
      leadName: body.leadName ?? "",
      phone: body.phone ?? "",
      address: body.address ?? "",
      date: body.date,
      notes: body.notes ?? "",
      agentPhone: body.agentPhone,
      reminderSent24h: false,
      reminderSent1h: false,
    }).returning();
    logger.info({ id: appt.id, leadName: appt.leadName }, "Appointment created");
    res.status(201).json(serialize(appt));
  } catch (err) {
    logger.error({ err }, "Failed to create appointment");
    res.status(500).json({ error: "Failed to create appointment" });
  }
});

router.delete("/appointments/:id", async (req, res) => {
  try {
    await db.delete(appointments).where(eq(appointments.id, req.params.id));
    res.json({ success: true });
  } catch (err) {
    logger.error({ err }, "Failed to delete appointment");
    res.status(500).json({ error: "Failed to delete appointment" });
  }
});

function serialize(a: typeof appointments.$inferSelect) {
  return { ...a, createdAt: a.createdAt.toISOString() };
}

// ─── Reminder SMS ─────────────────────────────────────────────────────────────

async function sendReminderSms(to: string, message: string): Promise<void> {
  const SID = process.env.TWILIO_ACCOUNT_SID;
  const TOKEN = process.env.TWILIO_AUTH_TOKEN;
  const FROM = process.env.TWILIO_FROM_NUMBER;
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

    // Only load appointments that are in the future (by date string comparison)
    const upcoming = await db
      .select()
      .from(appointments)
      .where(gte(appointments.date, now.toISOString().split("T")[0]));

    for (const appt of upcoming) {
      const apptMs = new Date(appt.date).getTime();
      if (apptMs < nowMs) continue; // already past

      const hoursUntil = (apptMs - nowMs) / 3_600_000;
      const apptTime = new Date(appt.date).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
      const locationNote = appt.address ? ` at ${appt.address}` : "";

      // 24-hour window: between 23.5h and 24.5h before appointment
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

      // 1-hour window: between 0.75h and 1.25h before appointment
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

// Run immediately on startup to recover any missed reminders, then every 15 min
checkReminders();
setInterval(checkReminders, 15 * 60 * 1000);

export default router;
