import { Router } from "express";
import { db, appointments } from "@workspace/db";
import { eq } from "drizzle-orm";
import twilio from "twilio";
import { logger } from "../lib/logger";

const router = Router();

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
    logger.info({ id: appt.id, leadName: appt.leadName }, "Appointment registered");
    scheduleReminders(appt);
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

function scheduleReminders(appt: typeof appointments.$inferSelect) {
  const SID = process.env.TWILIO_ACCOUNT_SID;
  const TOKEN = process.env.TWILIO_AUTH_TOKEN;
  const FROM = process.env.TWILIO_FROM_NUMBER;
  if (!SID || !TOKEN || !FROM) return;

  const apptMs = new Date(appt.date).getTime();
  const now = Date.now();

  const sendAt = (msFromNow: number, msg: string, field: "reminderSent24h" | "reminderSent1h") => {
    if (msFromNow <= 0) return;
    setTimeout(async () => {
      try {
        const client = twilio(SID, TOKEN);
        await client.messages.create({ body: msg, to: appt.phone, from: FROM });
        await db.update(appointments).set({ [field]: true }).where(eq(appointments.id, appt.id));
        logger.info({ id: appt.id, field }, "Reminder sent");
      } catch (err) {
        logger.error({ err }, "Reminder failed");
      }
    }, msFromNow);
  };

  const t = new Date(appt.date).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  sendAt(apptMs - 24 * 3600_000 - now, `Reminder: appointment tomorrow at ${t} with ${appt.leadName}${appt.address ? ` at ${appt.address}` : ""}`, "reminderSent24h");
  sendAt(apptMs - 3600_000 - now, `Reminder: appointment in 1 hour at ${t} with ${appt.leadName}${appt.address ? ` at ${appt.address}` : ""}. Phone: ${appt.phone}`, "reminderSent1h");
}

export default router;
