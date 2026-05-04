import { Router } from "express";
import twilio from "twilio";
import { logger } from "../lib/logger";

const router = Router();

interface StoredAppointment {
  id: string;
  leadId: string;
  leadName: string;
  phone: string;
  address: string;
  date: string;
  notes: string;
  agentPhone: string;
  reminderSent24h: boolean;
  reminderSent1h: boolean;
  createdAt: string;
}

// In-memory store
const appointmentsStore = new Map<string, StoredAppointment>();

router.get("/appointments", (_req, res) => {
  res.json(Array.from(appointmentsStore.values()));
});

router.post("/appointments", (req, res) => {
  const body = req.body as StoredAppointment;

  if (!body.id || !body.leadId || !body.date || !body.agentPhone) {
    res.status(400).json({ error: "id, leadId, date, and agentPhone are required" });
    return;
  }

  const appt: StoredAppointment = {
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
    createdAt: new Date().toISOString(),
  };

  appointmentsStore.set(appt.id, appt);
  logger.info({ id: appt.id, leadName: appt.leadName, date: appt.date }, "Appointment registered for reminders");
  res.status(201).json(appt);
});

router.delete("/appointments/:id", (req, res) => {
  const { id } = req.params;
  appointmentsStore.delete(id);
  res.json({ success: true });
});

async function sendReminderSms(agentPhone: string, message: string): Promise<void> {
  const accountSid = process.env["TWILIO_ACCOUNT_SID"];
  const authToken = process.env["TWILIO_AUTH_TOKEN"];
  const fromNumber = process.env["TWILIO_FROM_NUMBER"];

  if (!accountSid || !authToken || !fromNumber) {
    logger.warn("Twilio not configured — skipping reminder SMS");
    return;
  }

  const client = twilio(accountSid, authToken);
  await client.messages.create({ body: message, from: fromNumber, to: agentPhone });
}

// Reminder cron — check every 15 minutes
setInterval(async () => {
  const now = new Date();

  for (const appt of appointmentsStore.values()) {
    const apptDate = new Date(appt.date);
    const msUntil = apptDate.getTime() - now.getTime();
    const hoursUntil = msUntil / (1000 * 60 * 60);

    if (hoursUntil < 0) continue; // past

    try {
      // 24-hour reminder (between 23.5h and 24.5h)
      if (!appt.reminderSent24h && hoursUntil >= 23.5 && hoursUntil <= 24.5) {
        const msg = `Reminder: Appointment tomorrow with ${appt.leadName} at ${apptDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}${appt.address ? ` — ${appt.address}` : ""}`;
        await sendReminderSms(appt.agentPhone, msg);
        appointmentsStore.set(appt.id, { ...appt, reminderSent24h: true });
        logger.info({ id: appt.id }, "24h reminder sent");
      }

      // 1-hour reminder (between 0.75h and 1.25h)
      if (!appt.reminderSent1h && hoursUntil >= 0.75 && hoursUntil <= 1.25) {
        const msg = `Reminder: Appointment in 1 hour with ${appt.leadName} at ${apptDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}${appt.address ? ` — ${appt.address}` : ""}. Phone: ${appt.phone}`;
        await sendReminderSms(appt.agentPhone, msg);
        appointmentsStore.set(appt.id, { ...appt, reminderSent1h: true });
        logger.info({ id: appt.id }, "1h reminder sent");
      }
    } catch (err) {
      logger.error({ err, id: appt.id }, "Failed to send reminder");
    }
  }
}, 15 * 60 * 1000); // every 15 minutes

export default router;
