import { Router } from "express";
import { eq } from "drizzle-orm";
import { db, templates } from "@workspace/db";

const router = Router();

const DEFAULT_TEMPLATES = {
  initialOutreach: "Hi {{name}}, this is {{agent}} with MortgageShield. I noticed your mortgage with {{company}} and wanted to reach out about protecting your family's home. Can we chat for a few minutes?",
  followUp: "Hi {{name}}, just following up from my earlier message. I have some information about mortgage protection that could really help your family. When is a good time to connect?",
  appointmentReminder: "Hi {{name}}, this is a reminder about our appointment tomorrow at {{time}}. I'll be at {{address}}. Looking forward to meeting you!",
  appointmentConfirmation: "Hi {{name}}, your appointment is confirmed for {{date}} at {{address}}. See you then!",
};

const SINGLETON_ID = "singleton";

router.get("/templates", async (req, res) => {
  try {
    const [row] = await db.select().from(templates).where(eq(templates.id, SINGLETON_ID));
    if (!row) {
      await db.insert(templates).values({ id: SINGLETON_ID, ...DEFAULT_TEMPLATES });
      res.json(DEFAULT_TEMPLATES);
      return;
    }
    res.json({
      initialOutreach: row.initialOutreach,
      followUp: row.followUp,
      appointmentReminder: row.appointmentReminder,
      appointmentConfirmation: row.appointmentConfirmation,
    });
  } catch (err) {
    req.log.error({ err }, "Failed to get templates");
    res.status(500).json({ error: "Failed to get templates" });
  }
});

router.put("/templates", async (req, res) => {
  try {
    const body = req.body;
    const [existing] = await db.select().from(templates).where(eq(templates.id, SINGLETON_ID));
    if (!existing) {
      const [row] = await db.insert(templates).values({ id: SINGLETON_ID, ...DEFAULT_TEMPLATES, ...body }).returning();
      res.json({ initialOutreach: row.initialOutreach, followUp: row.followUp, appointmentReminder: row.appointmentReminder, appointmentConfirmation: row.appointmentConfirmation });
    } else {
      const [row] = await db.update(templates).set(body).where(eq(templates.id, SINGLETON_ID)).returning();
      res.json({ initialOutreach: row.initialOutreach, followUp: row.followUp, appointmentReminder: row.appointmentReminder, appointmentConfirmation: row.appointmentConfirmation });
    }
  } catch (err) {
    req.log.error({ err }, "Failed to update templates");
    res.status(500).json({ error: "Failed to update templates" });
  }
});

export default router;
