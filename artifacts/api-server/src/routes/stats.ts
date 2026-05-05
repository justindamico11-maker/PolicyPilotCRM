import { Router } from "express";
import { db, leads, appointments } from "@workspace/db";
import { inArray } from "drizzle-orm";
import { getVisibleUserIds } from "../lib/team";

const router = Router();

router.get("/stats", async (req, res) => {
  try {
    const userId = req.userId!;
    const visibleIds = await getVisibleUserIds(userId);
    const allLeads = await db
      .select({ stage: leads.stage, isContact: leads.isContact })
      .from(leads)
      .where(inArray(leads.userId, visibleIds));
    const total = allLeads.length;
    const byStage: Record<string, number> = {};
    let contacts = 0;
    for (const l of allLeads) {
      byStage[l.stage] = (byStage[l.stage] ?? 0) + 1;
      if (l.isContact) contacts++;
    }
    const weekFromNow = new Date();
    weekFromNow.setDate(weekFromNow.getDate() + 7);
    const today = new Date().toISOString().split("T")[0];
    const appts = await db
      .select({ date: appointments.date })
      .from(appointments)
      .where(inArray(appointments.userId, visibleIds));
    const appointmentsThisWeek = appts.filter(a => {
      const d = a.date.split("T")[0];
      return d >= today && d <= weekFromNow.toISOString().split("T")[0];
    }).length;
    res.json({ total, byStage, contacts, appointmentsThisWeek });
  } catch (err) {
    req.log.error({ err }, "Failed to get stats");
    res.status(500).json({ error: "Failed to get stats" });
  }
});

export default router;
