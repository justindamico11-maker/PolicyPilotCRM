import { Router } from "express";
import { eq, ilike, or, and, inArray } from "drizzle-orm";
import { db, leads, LEAD_STAGES, LEAD_FRESHNESS } from "@workspace/db";
import type { LeadStage, LeadFreshness } from "@workspace/db";
import { randomUUID } from "crypto";
import { logger } from "../lib/logger";
import { getVisibleUserIds } from "../lib/team";

const router = Router();

function validateStage(stage: unknown): stage is LeadStage {
  return typeof stage === "string" && (LEAD_STAGES as readonly string[]).includes(stage);
}

function validateFreshness(value: unknown): value is LeadFreshness {
  return typeof value === "string" && (LEAD_FRESHNESS as readonly string[]).includes(value);
}

router.get("/leads", async (req, res) => {
  try {
    const userId = req.userId!;
    const { stage, search } = req.query as { stage?: string; search?: string };

    if (stage && !validateStage(stage)) {
      res.status(400).json({ error: `Invalid stage: ${stage}` });
      return;
    }

    const visibleIds = await getVisibleUserIds(userId);

    let query = db.select().from(leads).$dynamic();
    const conditions = [inArray(leads.userId, visibleIds)];
    if (stage) conditions.push(eq(leads.stage, stage as LeadStage));
    if (search) {
      conditions.push(
        or(
          ilike(leads.name, `%${search}%`),
          ilike(leads.phone, `%${search}%`),
          ilike(leads.address, `%${search}%`),
        )!,
      );
    }
    query = query.where(and(...conditions));
    const result = await query.orderBy(leads.createdAt);
    res.json(result.map(serializeLead));
  } catch (err) {
    req.log.error({ err }, "Failed to list leads");
    res.status(500).json({ error: "Failed to list leads" });
  }
});

router.post("/leads", async (req, res) => {
  try {
    const userId = req.userId!;
    const body = req.body;
    if (!body.name || !body.phone) {
      res.status(400).json({ error: "name and phone are required" });
      return;
    }
    const stage: LeadStage = validateStage(body.stage) ? body.stage : "New Lead";
    const freshness: LeadFreshness = validateFreshness(body.freshness) ? body.freshness : "fresh";
    const id = body.id && typeof body.id === "string" && body.id.length > 0
      ? body.id
      : randomUUID();
    const [lead] = await db.insert(leads).values({
      id,
      userId,
      name: String(body.name),
      phone: String(body.phone),
      address: body.address ? String(body.address) : "",
      mortgageCompany: body.mortgageCompany ? String(body.mortgageCompany) : "",
      loanAmount: body.loanAmount ? String(body.loanAmount) : "",
      stage,
      freshness,
      notes: body.notes ? String(body.notes) : "",
      isContact: Boolean(body.isContact ?? false),
    }).returning();
    res.status(201).json(serializeLead(lead));
  } catch (err) {
    req.log.error({ err }, "Failed to create lead");
    res.status(500).json({ error: "Failed to create lead" });
  }
});

router.post("/leads/import", async (req, res) => {
  try {
    const userId = req.userId!;
    const { leads: rows } = req.body as { leads: unknown[] };
    if (!Array.isArray(rows)) {
      res.status(400).json({ error: "leads array is required" });
      return;
    }
    let imported = 0;
    let failed = 0;
    for (const row of rows) {
      if (!row || typeof row !== "object") { failed++; continue; }
      const r = row as Record<string, unknown>;
      if (!r.name || !r.phone) { failed++; continue; }
      try {
        const stage: LeadStage = validateStage(r.stage) ? r.stage : "New Lead";
        const freshness: LeadFreshness = validateFreshness(r.freshness) ? r.freshness : "fresh";
        await db.insert(leads).values({
          id: randomUUID(),
          userId,
          name: String(r.name),
          phone: String(r.phone),
          address: r.address ? String(r.address) : "",
          mortgageCompany: r.mortgageCompany ? String(r.mortgageCompany) : "",
          loanAmount: r.loanAmount ? String(r.loanAmount) : "",
          stage,
          freshness,
          notes: r.notes ? String(r.notes) : "",
          isContact: Boolean(r.isContact ?? false),
        });
        imported++;
      } catch {
        failed++;
      }
    }
    logger.info({ imported, failed }, "Lead import completed");
    res.json({ imported, failed });
  } catch (err) {
    req.log.error({ err }, "Failed to import leads");
    res.status(500).json({ error: "Failed to import leads" });
  }
});

router.post("/leads/bulk-sms", async (req, res) => {
  try {
    const userId = req.userId!;
    const { leadIds, message } = req.body as { leadIds: string[]; message: string };
    if (!Array.isArray(leadIds) || leadIds.length === 0 || !message) {
      res.status(400).json({ error: "leadIds and message are required" });
      return;
    }
    if (leadIds.length > 500) {
      res.status(400).json({ error: "Cannot send to more than 500 leads at once" });
      return;
    }
    const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
    const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
    const TWILIO_FROM_NUMBER = process.env.TWILIO_FROM_NUMBER;
    if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_FROM_NUMBER) {
      res.json({ sent: 0, failed: leadIds.length, error: "Twilio not configured" });
      return;
    }
    const visibleIds = await getVisibleUserIds(userId);
    const twilio = (await import("twilio")).default;
    const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);
    let sent = 0;
    let failed = 0;
    const sentLeadIds: string[] = [];
    for (const leadId of leadIds) {
      try {
        const [lead] = await db.select().from(leads).where(
          and(eq(leads.id, leadId), inArray(leads.userId, visibleIds))
        );
        if (!lead) { failed++; continue; }
        await client.messages.create({ body: message, to: lead.phone, from: TWILIO_FROM_NUMBER });
        sent++;
        sentLeadIds.push(leadId);
      } catch {
        failed++;
      }
    }
    logger.info({ sent, failed }, "Bulk SMS completed");
    res.json({ sent, failed, sentLeadIds });
  } catch (err) {
    req.log.error({ err }, "Failed bulk SMS");
    res.status(500).json({ error: "Failed bulk SMS" });
  }
});

router.get("/leads/:id", async (req, res) => {
  try {
    const userId = req.userId!;
    const visibleIds = await getVisibleUserIds(userId);
    const [lead] = await db.select().from(leads).where(
      and(eq(leads.id, req.params.id), inArray(leads.userId, visibleIds))
    );
    if (!lead) { res.status(404).json({ error: "Lead not found" }); return; }
    res.json(serializeLead(lead));
  } catch (err) {
    req.log.error({ err }, "Failed to get lead");
    res.status(500).json({ error: "Failed to get lead" });
  }
});

router.put("/leads/:id", async (req, res) => {
  try {
    const userId = req.userId!;
    const body = req.body;
    if (body.stage !== undefined && !validateStage(body.stage)) {
      res.status(400).json({ error: `Invalid stage: ${body.stage}` });
      return;
    }
    if (body.freshness !== undefined && !validateFreshness(body.freshness)) {
      res.status(400).json({ error: `Invalid freshness: ${body.freshness}` });
      return;
    }
    const update: Partial<typeof leads.$inferInsert> & { updatedAt: Date } = {
      updatedAt: new Date(),
    };
    if (body.name !== undefined) update.name = String(body.name);
    if (body.phone !== undefined) update.phone = String(body.phone);
    if (body.address !== undefined) update.address = String(body.address);
    if (body.mortgageCompany !== undefined) update.mortgageCompany = String(body.mortgageCompany);
    if (body.loanAmount !== undefined) update.loanAmount = String(body.loanAmount);
    if (body.stage !== undefined) update.stage = body.stage as LeadStage;
    if (body.freshness !== undefined) update.freshness = body.freshness as LeadFreshness;
    if (body.notes !== undefined) update.notes = String(body.notes);
    if (body.isContact !== undefined) update.isContact = Boolean(body.isContact);
    if (body.smsSent !== undefined) update.smsSent = Boolean(body.smsSent);
    if (body.called !== undefined) update.called = Boolean(body.called);

    // Customer / Beneficiary / Policy / Health fields (all optional text)
    const TEXT_FIELDS = [
      "dateOfBirth", "email", "secondaryPhone", "gender", "maritalStatus",
      "occupation", "employer", "annualIncome", "ssnLast4",
      "beneficiaryName", "beneficiaryRelationship", "beneficiaryDob",
      "policyNumber", "carrier", "productType", "coverageAmount",
      "premiumAmount", "premiumFrequency", "effectiveDate",
      "expirationDate", "applicationDate",
      "height", "weight", "tobaccoUse", "medicalConditions", "medications",
      "priorSurgeries", "familyMedicalHistory",
      "doctorName", "doctorPhone", "lastPhysicalDate",
    ] as const;
    for (const f of TEXT_FIELDS) {
      if (body[f] !== undefined) (update as Record<string, unknown>)[f] = String(body[f] ?? "");
    }

    const visibleIds = await getVisibleUserIds(userId);
    const [lead] = await db
      .update(leads)
      .set(update)
      .where(and(eq(leads.id, req.params.id), inArray(leads.userId, visibleIds)))
      .returning();
    if (!lead) { res.status(404).json({ error: "Lead not found" }); return; }
    res.json(serializeLead(lead));
  } catch (err) {
    req.log.error({ err }, "Failed to update lead");
    res.status(500).json({ error: "Failed to update lead" });
  }
});

router.delete("/leads/:id", async (req, res) => {
  try {
    const userId = req.userId!;
    const visibleIds = await getVisibleUserIds(userId);
    await db.delete(leads).where(
      and(eq(leads.id, req.params.id), inArray(leads.userId, visibleIds))
    );
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Failed to delete lead");
    res.status(500).json({ error: "Failed to delete lead" });
  }
});

function serializeLead(lead: typeof leads.$inferSelect) {
  return {
    ...lead,
    createdAt: lead.createdAt.toISOString(),
    updatedAt: lead.updatedAt.toISOString(),
  };
}

export default router;
