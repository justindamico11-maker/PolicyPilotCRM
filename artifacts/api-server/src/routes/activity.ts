import { Router } from "express";
import { eq, and, desc } from "drizzle-orm";
import { db, leads, leadActivity } from "@workspace/db";

const router = Router();

router.get("/leads/:id/activity", async (req, res) => {
  try {
    const userId = req.userId!;
    const leadId = req.params.id;

    const [lead] = await db
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.id, leadId), eq(leads.userId, userId)));

    if (!lead) {
      res.status(404).json({ error: "Lead not found" });
      return;
    }

    const rows = await db
      .select()
      .from(leadActivity)
      .where(eq(leadActivity.leadId, leadId))
      .orderBy(desc(leadActivity.createdAt))
      .limit(200);

    res.json(rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })));
  } catch (err) {
    req.log.error({ err }, "Failed to get lead activity");
    res.status(500).json({ error: "Failed to get lead activity" });
  }
});

export default router;
