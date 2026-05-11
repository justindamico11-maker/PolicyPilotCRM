import { Router } from "express";
import { eq, and, inArray } from "drizzle-orm";
import { db, leads, leadInsurancePolicies } from "@workspace/db";
import { randomUUID } from "crypto";
import { getVisibleUserIds } from "../lib/team";

const router = Router();

/** Verify the caller can see the lead and return the lead row (or 404). */
async function assertLeadVisible(userId: string, leadId: string) {
  const visibleIds = await getVisibleUserIds(userId);
  const [lead] = await db
    .select({ id: leads.id })
    .from(leads)
    .where(and(eq(leads.id, leadId), inArray(leads.userId, visibleIds)));
  return lead ?? null;
}

/** GET /api/leads/:id/insurance-policies */
router.get("/leads/:id/insurance-policies", async (req, res) => {
  try {
    const lead = await assertLeadVisible(req.userId!, req.params.id);
    if (!lead) { res.status(404).json({ error: "Lead not found" }); return; }

    const rows = await db
      .select()
      .from(leadInsurancePolicies)
      .where(eq(leadInsurancePolicies.leadId, req.params.id))
      .orderBy(leadInsurancePolicies.createdAt);

    res.json(rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })));
  } catch (err) {
    req.log.error({ err }, "Failed to list insurance policies");
    res.status(500).json({ error: "Failed to list insurance policies" });
  }
});

/** POST /api/leads/:id/insurance-policies */
router.post("/leads/:id/insurance-policies", async (req, res) => {
  try {
    const lead = await assertLeadVisible(req.userId!, req.params.id);
    if (!lead) { res.status(404).json({ error: "Lead not found" }); return; }

    const {
      companyName = "", policyType = "", policyNumber = "", policyStatus = "",
      monthlyPayment = "", annualPremium = "", dateIssued = "", expirationDate = "",
    } = req.body as Partial<{
      companyName: string; policyType: string; policyNumber: string; policyStatus: string;
      monthlyPayment: string; annualPremium: string; dateIssued: string; expirationDate: string;
    }>;

    const [row] = await db
      .insert(leadInsurancePolicies)
      .values({
        id: randomUUID(),
        leadId: req.params.id,
        companyName, policyType, policyNumber, policyStatus,
        monthlyPayment, annualPremium, dateIssued, expirationDate,
      })
      .returning();

    res.status(201).json({ ...row, createdAt: row.createdAt.toISOString() });
  } catch (err) {
    req.log.error({ err }, "Failed to create insurance policy");
    res.status(500).json({ error: "Failed to create insurance policy" });
  }
});

/** PUT /api/leads/:id/insurance-policies/:policyId */
router.put("/leads/:id/insurance-policies/:policyId", async (req, res) => {
  try {
    const lead = await assertLeadVisible(req.userId!, req.params.id);
    if (!lead) { res.status(404).json({ error: "Lead not found" }); return; }

    const {
      companyName, policyType, policyNumber, policyStatus,
      monthlyPayment, annualPremium, dateIssued, expirationDate,
    } = req.body as Partial<{
      companyName: string; policyType: string; policyNumber: string; policyStatus: string;
      monthlyPayment: string; annualPremium: string; dateIssued: string; expirationDate: string;
    }>;

    const patch: Record<string, string> = {};
    if (companyName !== undefined) patch.companyName = companyName;
    if (policyType !== undefined) patch.policyType = policyType;
    if (policyNumber !== undefined) patch.policyNumber = policyNumber;
    if (policyStatus !== undefined) patch.policyStatus = policyStatus;
    if (monthlyPayment !== undefined) patch.monthlyPayment = monthlyPayment;
    if (annualPremium !== undefined) patch.annualPremium = annualPremium;
    if (dateIssued !== undefined) patch.dateIssued = dateIssued;
    if (expirationDate !== undefined) patch.expirationDate = expirationDate;

    const [updated] = await db
      .update(leadInsurancePolicies)
      .set(patch)
      .where(
        and(
          eq(leadInsurancePolicies.id, req.params.policyId),
          eq(leadInsurancePolicies.leadId, req.params.id),
        ),
      )
      .returning();

    if (!updated) { res.status(404).json({ error: "Policy not found" }); return; }
    res.json({ ...updated, createdAt: updated.createdAt.toISOString() });
  } catch (err) {
    req.log.error({ err }, "Failed to update insurance policy");
    res.status(500).json({ error: "Failed to update insurance policy" });
  }
});

/** DELETE /api/leads/:id/insurance-policies/:policyId */
router.delete("/leads/:id/insurance-policies/:policyId", async (req, res) => {
  try {
    const lead = await assertLeadVisible(req.userId!, req.params.id);
    if (!lead) { res.status(404).json({ error: "Lead not found" }); return; }

    await db
      .delete(leadInsurancePolicies)
      .where(
        and(
          eq(leadInsurancePolicies.id, req.params.policyId),
          eq(leadInsurancePolicies.leadId, req.params.id),
        ),
      );

    res.json({ ok: true });
  } catch (err) {
    req.log.error({ err }, "Failed to delete insurance policy");
    res.status(500).json({ error: "Failed to delete insurance policy" });
  }
});

export default router;
