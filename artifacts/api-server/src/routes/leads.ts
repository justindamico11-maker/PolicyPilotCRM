import { Router } from "express";
import { eq, ilike, or, and } from "drizzle-orm";
import { db, leads } from "@workspace/db";
import { randomUUID } from "crypto";
import { logger } from "../lib/logger";

const router = Router();

router.get("/leads", async (req, res) => {
  try {
    const { stage, search } = req.query as { stage?: string; search?: string };
    let query = db.select().from(leads).$dynamic();
    const conditions = [];
    if (stage) conditions.push(eq(leads.stage, stage as any));
    if (search) {
      conditions.push(or(ilike(leads.name, `%${search}%`), ilike(leads.phone, `%${search}%`), ilike(leads.address, `%${search}%`)));
    }
    if (conditions.length > 0) query = query.where(and(...conditions));
    const result = await query.orderBy(leads.createdAt);
    res.json(result.map(serializeLead));
  } catch (err) {
    req.log.error({ err }, "Failed to list leads");
    res.status(500).json({ error: "Failed to list leads" });
  }
});

router.post("/leads", async (req, res) => {
  try {
    const body = req.body;
    if (!body.name || !body.phone) {
      res.status(400).json({ error: "name and phone are required" });
      return;
    }
    const [lead] = await db.insert(leads).values({
      id: randomUUID(),
      name: body.name,
      phone: body.phone,
      address: body.address ?? "",
      mortgageCompany: body.mortgageCompany ?? "",
      loanAmount: body.loanAmount ?? "",
      stage: body.stage ?? "New Lead",
      notes: body.notes ?? "",
      isContact: body.isContact ?? false,
    }).returning();
    res.status(201).json(serializeLead(lead));
  } catch (err) {
    req.log.error({ err }, "Failed to create lead");
    res.status(500).json({ error: "Failed to create lead" });
  }
});

router.post("/leads/import", async (req, res) => {
  try {
    const { leads: rows } = req.body as { leads: any[] };
    if (!Array.isArray(rows)) {
      res.status(400).json({ error: "leads array is required" });
      return;
    }
    let imported = 0;
    let failed = 0;
    for (const row of rows) {
      try {
        if (!row.name || !row.phone) { failed++; continue; }
        await db.insert(leads).values({
          id: randomUUID(),
          name: row.name,
          phone: row.phone,
          address: row.address ?? "",
          mortgageCompany: row.mortgageCompany ?? "",
          loanAmount: row.loanAmount ?? "",
          stage: row.stage ?? "New Lead",
          notes: row.notes ?? "",
          isContact: row.isContact ?? false,
        });
        imported++;
      } catch { failed++; }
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
    const { leadIds, message } = req.body as { leadIds: string[]; message: string };
    if (!Array.isArray(leadIds) || !message) {
      res.status(400).json({ error: "leadIds and message are required" });
      return;
    }
    const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
    const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
    const TWILIO_FROM_NUMBER = process.env.TWILIO_FROM_NUMBER;
    if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_FROM_NUMBER) {
      res.json({ sent: 0, failed: leadIds.length, error: "Twilio not configured" });
      return;
    }
    const twilio = (await import("twilio")).default;
    const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);
    let sent = 0; let failed = 0;
    for (const leadId of leadIds) {
      try {
        const [lead] = await db.select().from(leads).where(eq(leads.id, leadId));
        if (!lead) { failed++; continue; }
        await client.messages.create({ body: message, to: lead.phone, from: TWILIO_FROM_NUMBER });
        sent++;
      } catch { failed++; }
    }
    res.json({ sent, failed });
  } catch (err) {
    req.log.error({ err }, "Failed bulk SMS");
    res.status(500).json({ error: "Failed bulk SMS" });
  }
});

router.get("/leads/:id", async (req, res) => {
  try {
    const [lead] = await db.select().from(leads).where(eq(leads.id, req.params.id));
    if (!lead) { res.status(404).json({ error: "Lead not found" }); return; }
    res.json(serializeLead(lead));
  } catch (err) {
    req.log.error({ err }, "Failed to get lead");
    res.status(500).json({ error: "Failed to get lead" });
  }
});

router.put("/leads/:id", async (req, res) => {
  try {
    const body = req.body;
    const [lead] = await db.update(leads).set({
      ...(body.name !== undefined && { name: body.name }),
      ...(body.phone !== undefined && { phone: body.phone }),
      ...(body.address !== undefined && { address: body.address }),
      ...(body.mortgageCompany !== undefined && { mortgageCompany: body.mortgageCompany }),
      ...(body.loanAmount !== undefined && { loanAmount: body.loanAmount }),
      ...(body.stage !== undefined && { stage: body.stage }),
      ...(body.notes !== undefined && { notes: body.notes }),
      ...(body.isContact !== undefined && { isContact: body.isContact }),
      updatedAt: new Date(),
    }).where(eq(leads.id, req.params.id)).returning();
    if (!lead) { res.status(404).json({ error: "Lead not found" }); return; }
    res.json(serializeLead(lead));
  } catch (err) {
    req.log.error({ err }, "Failed to update lead");
    res.status(500).json({ error: "Failed to update lead" });
  }
});

router.delete("/leads/:id", async (req, res) => {
  try {
    await db.delete(leads).where(eq(leads.id, req.params.id));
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
