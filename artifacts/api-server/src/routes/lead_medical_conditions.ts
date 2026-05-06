import { Router } from "express";
import { eq, and, inArray } from "drizzle-orm";
import { db, leads, leadMedicalConditions } from "@workspace/db";
import { randomUUID } from "crypto";
import { getVisibleUserIds } from "../lib/team";

const router = Router();

async function assertLeadVisible(userId: string, leadId: string) {
  const visibleIds = await getVisibleUserIds(userId);
  const [lead] = await db
    .select({ id: leads.id })
    .from(leads)
    .where(and(eq(leads.id, leadId), inArray(leads.userId, visibleIds)));
  return lead ?? null;
}

/** GET /api/leads/:id/medical-conditions */
router.get("/leads/:id/medical-conditions", async (req, res) => {
  try {
    const lead = await assertLeadVisible(req.userId!, req.params.id);
    if (!lead) { res.status(404).json({ error: "Lead not found" }); return; }

    const rows = await db
      .select()
      .from(leadMedicalConditions)
      .where(eq(leadMedicalConditions.leadId, req.params.id))
      .orderBy(leadMedicalConditions.createdAt);

    res.json(rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })));
  } catch (err) {
    req.log.error({ err }, "Failed to list medical conditions");
    res.status(500).json({ error: "Failed to list medical conditions" });
  }
});

/** POST /api/leads/:id/medical-conditions */
router.post("/leads/:id/medical-conditions", async (req, res) => {
  try {
    const lead = await assertLeadVisible(req.userId!, req.params.id);
    if (!lead) { res.status(404).json({ error: "Lead not found" }); return; }

    const { conditionName = "", diagnosisDate = "", notes = "" } =
      req.body as Partial<{ conditionName: string; diagnosisDate: string; notes: string }>;

    const [row] = await db
      .insert(leadMedicalConditions)
      .values({ id: randomUUID(), leadId: req.params.id, conditionName, diagnosisDate, notes })
      .returning();

    res.status(201).json({ ...row, createdAt: row.createdAt.toISOString() });
  } catch (err) {
    req.log.error({ err }, "Failed to create medical condition");
    res.status(500).json({ error: "Failed to create medical condition" });
  }
});

/** PUT /api/leads/:id/medical-conditions/:conditionId */
router.put("/leads/:id/medical-conditions/:conditionId", async (req, res) => {
  try {
    const lead = await assertLeadVisible(req.userId!, req.params.id);
    if (!lead) { res.status(404).json({ error: "Lead not found" }); return; }

    const { conditionName, diagnosisDate, notes } =
      req.body as Partial<{ conditionName: string; diagnosisDate: string; notes: string }>;

    const patch: Record<string, string> = {};
    if (conditionName !== undefined) patch.conditionName = conditionName;
    if (diagnosisDate !== undefined) patch.diagnosisDate = diagnosisDate;
    if (notes !== undefined) patch.notes = notes;

    const [updated] = await db
      .update(leadMedicalConditions)
      .set(patch)
      .where(
        and(
          eq(leadMedicalConditions.id, req.params.conditionId),
          eq(leadMedicalConditions.leadId, req.params.id),
        ),
      )
      .returning();

    if (!updated) { res.status(404).json({ error: "Condition not found" }); return; }
    res.json({ ...updated, createdAt: updated.createdAt.toISOString() });
  } catch (err) {
    req.log.error({ err }, "Failed to update medical condition");
    res.status(500).json({ error: "Failed to update medical condition" });
  }
});

/** DELETE /api/leads/:id/medical-conditions/:conditionId */
router.delete("/leads/:id/medical-conditions/:conditionId", async (req, res) => {
  try {
    const lead = await assertLeadVisible(req.userId!, req.params.id);
    if (!lead) { res.status(404).json({ error: "Lead not found" }); return; }

    await db
      .delete(leadMedicalConditions)
      .where(
        and(
          eq(leadMedicalConditions.id, req.params.conditionId),
          eq(leadMedicalConditions.leadId, req.params.id),
        ),
      );

    res.json({ ok: true });
  } catch (err) {
    req.log.error({ err }, "Failed to delete medical condition");
    res.status(500).json({ error: "Failed to delete medical condition" });
  }
});

export default router;
