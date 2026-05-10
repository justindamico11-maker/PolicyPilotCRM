import { Router } from "express";
import { eq, ilike, or, and, inArray, sql } from "drizzle-orm";
import { db, leads, callScripts, leadActivity, LEAD_STAGES, LEAD_FRESHNESS, LEAD_STATUSES, LEAD_POLICY_STATUSES } from "@workspace/db";
import type { LeadStage, LeadFreshness, LeadStatus, LeadPolicyStatus } from "@workspace/db";
import { randomUUID } from "crypto";
import { logger } from "../lib/logger";
import { getVisibleUserIds, getUserTeamIds } from "../lib/team";
import { applySaleOverrides, cancelSaleOverrides, clearSaleOverrides } from "../lib/overrides";
import { personalize } from "../lib/personalize";
import { sendMessage } from "../lib/messageSend";
import { getUserDefaultChannel } from "../lib/userChannel";

/** Load a script ONLY if it's owned by the requester or shared on a team
 *  they belong to. Prevents bulk-sms from leaking another tenant's script
 *  body into a sender's outbound activity log via a guessed scriptId. */
async function loadVisibleScript(userId: string, scriptId: string) {
  const teamIds = await getUserTeamIds(userId);
  const visibilityConditions = [eq(callScripts.ownerUserId, userId)];
  if (teamIds.length > 0) visibilityConditions.push(inArray(callScripts.teamId, teamIds));
  const [row] = await db
    .select({ id: callScripts.id, content: callScripts.content })
    .from(callScripts)
    .where(and(eq(callScripts.id, scriptId), or(...visibilityConditions)));
  return row ?? null;
}

const router = Router();

function validateStage(stage: unknown): stage is LeadStage {
  return typeof stage === "string" && (LEAD_STAGES as readonly string[]).includes(stage);
}

function validateFreshness(value: unknown): value is LeadFreshness {
  return typeof value === "string" && (LEAD_FRESHNESS as readonly string[]).includes(value);
}

function validateStatus(value: unknown): value is LeadStatus {
  return typeof value === "string" && (LEAD_STATUSES as readonly string[]).includes(value);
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
      // Global lead search — used by the Pipeline filter input and the
      // Dashboard top-right search bar. We match across the most common
      // "I know one thing about this lead" lookups: name, phone, address,
      // policy number, and last-4 SSN.
      //
      // For phone numbers, strip non-digits from both the query and the
      // stored value so "(555) 123-4567" is found by typing "5551234567".
      // ssnLast4 is matched as ILIKE so a partial "12" still hits.
      const digitsOnly = search.replace(/\D+/g, "");
      const phoneClause = digitsOnly.length >= 3
        ? sql`regexp_replace(${leads.phone}, '\\D', '', 'g') ILIKE ${`%${digitsOnly}%`}`
        : ilike(leads.phone, `%${search}%`);
      conditions.push(
        or(
          ilike(leads.name, `%${search}%`),
          phoneClause,
          ilike(leads.address, `%${search}%`),
          ilike(leads.policyNumber, `%${search}%`),
          ilike(leads.ssnLast4, `%${search}%`),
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

/** Parse a free-text dollar amount like "$723.00", "1,200", "  $1234.5"
 *  into whole cents. Returns null when the value isn't a recognisable
 *  number — caller decides whether to skip or store as text only. */
function parseDollarsToCents(raw: string): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^0-9.-]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!isFinite(n)) return null;
  return Math.round(n * 100);
}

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
        // Annual premium is stored in two places: the free-text
        // `premiumAmount` column on the lead (so it shows as-typed in
        // the policy editor), AND the typed `annualPremiumCents` column
        // used by dashboard roll-ups. We parse cents best-effort and
        // skip if unparseable rather than fail the whole row.
        const annualPremiumText = r.annualPremium ? String(r.annualPremium) : "";
        const annualPremiumCents = annualPremiumText
          ? parseDollarsToCents(annualPremiumText)
          : null;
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
          // ── New: extra columns the importer can now pull in ─────
          carrier: r.carrier ? String(r.carrier) : "",
          productType: r.productType ? String(r.productType) : "",
          premiumAmount: annualPremiumText,
          premiumFrequency: annualPremiumText ? "annually" : "",
          applicationDate: r.applicationDate ? String(r.applicationDate) : "",
          age: r.age ? String(r.age) : "",
          ...(annualPremiumCents !== null ? { annualPremiumCents } : {}),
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

/**
 * Bulk SMS — supports two modes:
 *   A) Flat message: pass `message` and the same text goes to every lead.
 *   B) Script-aware: pass `freshScriptId` and/or `agedScriptId` and each lead
 *      gets the script matching its `freshness` label, with placeholders
 *      ({{firstName}}, {{name}}, {{mortgageCompany}}, {{loanAmount}}, etc.)
 *      substituted from that lead's record.
 *
 * Logs every send into lead_activity as `sms_out` so the unified Activity
 * timeline shows the bulk send alongside one-off texts. Throttled to ~5/sec
 * to stay under Twilio's default account TPS.
 */
router.post("/leads/bulk-sms", async (req, res) => {
  try {
    const userId = req.userId!;
    const { leadIds, message, freshScriptId, agedScriptId } = req.body as {
      leadIds: string[];
      message?: string;
      freshScriptId?: string;
      agedScriptId?: string;
    };
    if (!Array.isArray(leadIds) || leadIds.length === 0) {
      res.status(400).json({ error: "leadIds is required" });
      return;
    }
    if (leadIds.length > 500) {
      res.status(400).json({ error: "Cannot send to more than 500 leads at once" });
      return;
    }
    const usingScripts = Boolean(freshScriptId || agedScriptId);
    if (!usingScripts && !message) {
      res.status(400).json({ error: "Provide either message or at least one script id" });
      return;
    }

    // Load scripts up front (one query each) so we don't hit the DB per lead.
    // Crucially, enforce visibility — owner OR same-team — so a guessed
    // scriptId can't be used to read+broadcast another tenant's private content.
    let freshScript: { content: string } | null = null;
    let agedScript: { content: string } | null = null;
    if (freshScriptId) {
      const s = await loadVisibleScript(userId, freshScriptId);
      if (!s) { res.status(404).json({ error: "Fresh script not found" }); return; }
      freshScript = { content: s.content };
    }
    if (agedScriptId) {
      const s = await loadVisibleScript(userId, agedScriptId);
      if (!s) { res.status(404).json({ error: "Aged script not found" }); return; }
      agedScript = { content: s.content };
    }

    const visibleIds = await getVisibleUserIds(userId);
    // Bulk sends honour the agent's default channel (loaded once for the run).
    const channel = await getUserDefaultChannel(userId);
    let sent = 0;
    let failed = 0;
    const sentLeadIds: string[] = [];
    for (const leadId of leadIds) {
      try {
        const [lead] = await db.select().from(leads).where(
          and(eq(leads.id, leadId), inArray(leads.userId, visibleIds))
        );
        if (!lead) { failed++; continue; }

        // Pick the right body for this lead, falling back to flat message.
        let body: string | null = null;
        if (usingScripts) {
          const script = lead.freshness === "aged" ? agedScript : freshScript;
          if (script) body = personalize(script.content, lead);
          else if (message) body = personalize(message, lead);
        } else if (message) {
          body = personalize(message, lead);
        }
        if (!body || !body.trim()) { failed++; continue; }

        const result = await sendMessage({ to: lead.phone, body, channel });
        if (result.success) {
          sent++;
          sentLeadIds.push(leadId);
          // Log into the unified activity timeline so the agent sees what was sent.
          db.insert(leadActivity).values({
            leadId,
            userId,
            type: "sms_out",
            content: body,
            success: true,
          }).catch((e: unknown) => logger.warn({ err: e }, "Failed to log bulk SMS activity"));
        } else {
          failed++;
        }
        // Throttle to ~5 messages/second to stay well under Twilio's
        // default per-account rate limit (1 msg/sec for trial / 10/sec paid).
        await new Promise((r) => setTimeout(r, 200));
      } catch (e) {
        logger.warn({ err: e, leadId }, "Bulk SMS: per-lead send failed");
        failed++;
      }
    }
    logger.info({ sent, failed, usingScripts }, "Bulk SMS completed");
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
    // `status` may be a valid label, an explicit null (toggle off), or
    // omitted entirely (don't touch). Reject anything else.
    if (
      body.status !== undefined &&
      body.status !== null &&
      !validateStatus(body.status)
    ) {
      res.status(400).json({ error: `Invalid status: ${body.status}` });
      return;
    }
    // `sold` / `cancelled` own coordinated fields (annualPremiumCents +
    // soldAt / cancelledAt) that drive the dashboard roll-up, so they
    // MUST go through PATCH /leads/:id/sale. Block them here so the
    // generic update can't silently set the label without the premium
    // and timestamps the dashboard depends on.
    if (body.status === "sold" || body.status === "cancelled") {
      res.status(400).json({
        error:
          "Use PATCH /api/leads/:id/sale to mark a lead as sold or cancelled (it captures the annual premium and stamps soldAt/cancelledAt).",
      });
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
    if (body.status !== undefined) update.status = body.status as LeadStatus | null;
    if (body.policyStatus !== undefined) {
      if (body.policyStatus !== null && !(LEAD_POLICY_STATUSES as readonly string[]).includes(body.policyStatus)) {
        res.status(400).json({ error: `Invalid policyStatus: ${body.policyStatus}` });
        return;
      }
      update.policyStatus = body.policyStatus as LeadPolicyStatus | null;
    }
    if (body.notes !== undefined) update.notes = String(body.notes);
    if (body.isContact !== undefined) update.isContact = Boolean(body.isContact);
    if (body.smsSent !== undefined) update.smsSent = Boolean(body.smsSent);
    if (body.called !== undefined) update.called = Boolean(body.called);

    // Customer / Beneficiary / Policy / Health fields (all optional text)
    const TEXT_FIELDS = [
      "middleName",
      "dateOfBirth", "email", "secondaryPhone", "gender", "maritalStatus",
      "occupation", "employer", "annualIncome", "ssnLast4", "ssn",
      "beneficiaryName", "beneficiaryRelationship", "beneficiaryDob",
      "hasCurrentInsurance", "currentInsuranceCarrier", "currentInsuranceType",
      "currentInsuranceMonthlyPayment", "currentInsuranceAnnualPremium",
      "policyNumber", "carrier", "productType", "coverageAmount",
      "premiumAmount", "premiumFrequency", "effectiveDate",
      "expirationDate", "applicationDate",
      "driversLicenseNumber", "driversLicenseState", "driversLicenseStatus",
      "driversLicenseIssueDate", "driversLicenseExpirationDate",
      "height", "weight", "tobaccoUse", "medicalConditions", "medications",
      "priorSurgeries", "familyMedicalHistory",
      "doctorName", "doctorPhone", "lastPhysicalDate",
    ] as const;
    for (const f of TEXT_FIELDS) {
      if (body[f] !== undefined) (update as Record<string, unknown>)[f] = String(body[f] ?? "");
    }

    const visibleIds = await getVisibleUserIds(userId);
    // Read the previous status / stage / policyStatus BEFORE updating so we
    // can detect real changes and log activity rows only when something
    // actually flipped (avoids spamming the timeline on no-op writes).
    const [prev] = await db
      .select({ status: leads.status, stage: leads.stage, policyStatus: leads.policyStatus })
      .from(leads)
      .where(and(eq(leads.id, req.params.id), inArray(leads.userId, visibleIds)));

    const [lead] = await db
      .update(leads)
      .set(update)
      .where(and(eq(leads.id, req.params.id), inArray(leads.userId, visibleIds)))
      .returning();
    if (!lead) { res.status(404).json({ error: "Lead not found" }); return; }

    // If status was part of this request and the value changed, drop a row
    // into the activity log so the agent's history shows when it flipped
    // and who flipped it. `cleared` for an explicit null toggle-off.
    if (body.status !== undefined && prev && prev.status !== lead.status) {
      const newLabel = lead.status ?? "cleared";
      db.insert(leadActivity).values({
        leadId: lead.id,
        userId,
        type: "status_change",
        content: newLabel,
        success: true,
      }).catch((e: unknown) =>
        logger.warn({ err: e, leadId: lead.id }, "Failed to log status_change activity"));
    }

    // Same idea for pipeline stage flips — surface them in the timeline so
    // the team can see "moved to Appt Set" alongside calls/texts/notes.
    if (body.stage !== undefined && prev && prev.stage !== lead.stage) {
      db.insert(leadActivity).values({
        leadId: lead.id,
        userId,
        type: "stage_change",
        content: lead.stage,
        success: true,
      }).catch((e: unknown) =>
        logger.warn({ err: e, leadId: lead.id }, "Failed to log stage_change activity"));
    }

    // And for the carrier-side underwriting label.
    if (body.policyStatus !== undefined && prev && prev.policyStatus !== lead.policyStatus) {
      db.insert(leadActivity).values({
        leadId: lead.id,
        userId,
        type: "policy_status_change",
        content: lead.policyStatus ?? "cleared",
        success: true,
      }).catch((e: unknown) =>
        logger.warn({ err: e, leadId: lead.id }, "Failed to log policy_status_change activity"));
    }

    res.json(serializeLead(lead));
  } catch (err) {
    req.log.error({ err }, "Failed to update lead");
    res.status(500).json({ error: "Failed to update lead" });
  }
});

/**
 * Mark a lead as Sold or Cancelled (or clear that mark). This is the
 * one entry point used by the dashboard's "Mark Sold / Cancelled" UI
 * and by the same buttons on the lead detail page. It is intentionally
 * separate from `PATCH /leads/:id` because it owns three coordinated
 * fields — `status`, `annualPremiumCents`, and `soldAt` / `cancelledAt`.
 *
 * Body:
 *   - status: "sold" | "cancelled" | null  (required)
 *   - annualPremium: number  (dollars, required when status is sold or
 *     cancelled — converted to cents and stored)
 *
 * Behavior:
 *   - sold      → sets soldAt=now, leaves cancelledAt as-is so we keep
 *                 history if the lead was previously cancelled, updates
 *                 annualPremiumCents.
 *   - cancelled → sets cancelledAt=now, leaves soldAt as-is so the
 *                 dashboard can still attribute the original sale to
 *                 the period it landed in.
 *   - null      → clears status and both timestamps + premium.
 *
 * Writes a status_change row to the activity log so the timeline
 * matches the regular status flow.
 */
router.patch("/leads/:id/sale", async (req, res) => {
  try {
    const userId = req.userId!;
    const visibleIds = await getVisibleUserIds(userId);

    const status = req.body?.status as "sold" | "cancelled" | null | undefined;
    if (status !== "sold" && status !== "cancelled" && status !== null) {
      res.status(400).json({ error: "status must be 'sold', 'cancelled', or null" });
      return;
    }

    let annualPremiumCents: number | null = null;
    if (status === "sold" || status === "cancelled") {
      const dollars = Number(req.body?.annualPremium);
      if (!Number.isFinite(dollars) || dollars < 0) {
        res.status(400).json({ error: "annualPremium must be a non-negative number" });
        return;
      }
      annualPremiumCents = Math.round(dollars * 100);
    }

    const now = new Date();
    const update: Partial<typeof leads.$inferInsert> & { updatedAt: Date } = {
      updatedAt: now,
      status,
    };
    if (status === "sold") {
      update.soldAt = now;
      update.annualPremiumCents = annualPremiumCents;
    } else if (status === "cancelled") {
      update.cancelledAt = now;
      update.annualPremiumCents = annualPremiumCents;
    } else {
      // Clear everything so the lead is no longer counted in either bucket.
      update.soldAt = null;
      update.cancelledAt = null;
      update.annualPremiumCents = null;
    }

    const [lead] = await db
      .update(leads)
      .set(update)
      .where(and(eq(leads.id, req.params.id), inArray(leads.userId, visibleIds)))
      .returning();
    if (!lead) { res.status(404).json({ error: "Lead not found" }); return; }

    db.insert(leadActivity).values({
      leadId: lead.id,
      userId,
      type: "status_change",
      content: status ?? "cleared",
      success: true,
    }).catch((e: unknown) =>
      logger.warn({ err: e, leadId: lead.id }, "Failed to log sale status_change"));

    // Roll override income for the team owner(s) up/down to match the
    // new sale state. Failures here shouldn't block the user-visible
    // sale update, but we do log them so they're visible if a team
    // owner reports missing overrides.
    try {
      if (status === "sold" && lead.userId) {
        await applySaleOverrides({
          leadId: lead.id,
          sellerUserId: lead.userId,
          premiumCents: annualPremiumCents ?? 0,
          soldAt: now,
        });
      } else if (status === "cancelled") {
        await cancelSaleOverrides({ leadId: lead.id, cancelledAt: now });
      } else {
        await clearSaleOverrides({ leadId: lead.id });
      }
    } catch (err) {
      logger.warn({ err, leadId: lead.id }, "Failed to update lead overrides");
    }

    res.json(serializeLead(lead));
  } catch (err) {
    req.log.error({ err }, "Failed to mark lead sale");
    res.status(500).json({ error: "Failed to mark lead sale" });
  }
});

/** Bulk-delete up to 500 leads in one request. Only deletes leads that
 *  belong to the authenticated user (visibility check via getVisibleUserIds). */
router.delete("/leads/bulk", async (req, res) => {
  try {
    const userId = req.userId!;
    req.log.info({ body: req.body, contentType: req.headers["content-type"] }, "bulk-delete request received");
    const { ids } = req.body as { ids?: unknown };
    if (!Array.isArray(ids) || ids.length === 0) {
      res.status(400).json({ error: "ids must be a non-empty array" });
      return;
    }
    if (ids.length > 500) {
      res.status(400).json({ error: "Cannot delete more than 500 leads at once" });
      return;
    }
    const visibleIds = await getVisibleUserIds(userId);
    await db.delete(leads).where(
      and(inArray(leads.id, ids as string[]), inArray(leads.userId, visibleIds))
    );
    res.json({ deleted: ids.length });
  } catch (err) {
    req.log.error({ err }, "Failed to bulk-delete leads");
    res.status(500).json({ error: "Failed to bulk-delete leads" });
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
