/**
 * AI draft replies inbox.
 *
 * GET    /ai/drafts            — list pending drafts owned by current user
 * POST   /ai/drafts/:id/send   — send (optionally edited) draft via Twilio,
 *                                 mark draft sent, log outbound activity
 * POST   /ai/drafts/:id/dismiss — mark dismissed, no SMS
 * POST   /ai/drafts/:id/book    — accept the proposed appointment time and
 *                                 create the appointment (also marks sent)
 */
import { Router } from "express";
import { and, desc, eq, inArray } from "drizzle-orm";
import {
  db,
  aiDraftReplies,
  leads,
  leadActivity,
  appointments,
  users,
} from "@workspace/db";
import { randomUUID } from "crypto";
import { sendMessage } from "../lib/messageSend";
import { getUserDefaultChannel } from "../lib/userChannel";
import { classifyInbound, draftFirstTouch } from "../lib/aiSms";

const router = Router();

/** Look up the agent's display name for AI prompts (falls back to email). */
async function getAgentName(clerkUserId: string): Promise<string | null> {
  const [u] = await db
    .select({ firstName: users.firstName, lastName: users.lastName, email: users.email })
    .from(users)
    .where(eq(users.clerkUserId, clerkUserId));
  if (!u) return null;
  const full = `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim();
  return full || u.email || null;
}

router.get("/ai/drafts", async (req, res) => {
  try {
    const userId = req.userId!;
    const status = String(req.query["status"] ?? "pending");
    const rows = await db
      .select({
        draft: aiDraftReplies,
        leadName: leads.name,
        leadPhone: leads.phone,
      })
      .from(aiDraftReplies)
      .leftJoin(leads, eq(aiDraftReplies.leadId, leads.id))
      .where(
        and(
          eq(aiDraftReplies.userId, userId),
          eq(aiDraftReplies.status, status as "pending" | "sent" | "dismissed"),
        ),
      )
      .orderBy(desc(aiDraftReplies.createdAt))
      .limit(100);
    res.json(
      rows.map((r) => ({
        ...r.draft,
        leadName: r.leadName ?? "(unknown)",
        leadPhone: r.leadPhone ?? "",
        createdAt: r.draft.createdAt.toISOString(),
        updatedAt: r.draft.updatedAt.toISOString(),
      })),
    );
  } catch (err) {
    req.log.error({ err }, "Failed to list AI drafts");
    res.status(500).json({ error: "Failed to list drafts" });
  }
});

router.post("/ai/drafts/:id/send", async (req, res) => {
  try {
    const userId = req.userId!;
    const id = String(req.params["id"]);
    const editedMessage = String(req.body?.message ?? "").trim();

    // Atomically claim the draft: only succeeds if it's still pending. This
    // prevents a stale UI / double-click from sending the same text twice.
    const claimed = await db
      .update(aiDraftReplies)
      .set({ status: "sent", updatedAt: new Date() })
      .where(and(
        eq(aiDraftReplies.id, id),
        eq(aiDraftReplies.userId, userId),
        eq(aiDraftReplies.status, "pending"),
      ))
      .returning();
    if (claimed.length === 0) {
      res.status(409).json({ error: "Draft is no longer pending — refresh the inbox." });
      return;
    }
    const draft = claimed[0]!;

    const [lead] = await db.select().from(leads).where(eq(leads.id, draft.leadId));
    if (!lead) { res.status(404).json({ error: "Lead not found" }); return; }

    const body = editedMessage || draft.draftMessage;
    if (!body) { res.status(400).json({ error: "Draft is empty" }); return; }

    const channel = await getUserDefaultChannel(userId);
    const result = await sendMessage({ to: lead.phone, body, channel });
    if (!result.success) {
      // Roll the claim back so the agent can retry.
      await db.update(aiDraftReplies)
        .set({ status: "pending", updatedAt: new Date() })
        .where(eq(aiDraftReplies.id, id));
      res.status(502).json({ error: result.error || "Send failed" });
      return;
    }

    await db.insert(leadActivity).values({
      leadId: lead.id,
      userId,
      type: "sms_out",
      content: body,
      success: true,
    });

    // Persist the (possibly edited) text alongside the now-sent status.
    await db.update(aiDraftReplies)
      .set({ draftMessage: body, updatedAt: new Date() })
      .where(eq(aiDraftReplies.id, id));

    res.json({ success: true, messageSid: result.providerId });
  } catch (err) {
    req.log.error({ err }, "Failed to send AI draft");
    res.status(500).json({ error: "Failed to send draft" });
  }
});

router.post("/ai/drafts/:id/dismiss", async (req, res) => {
  try {
    const userId = req.userId!;
    const id = String(req.params["id"]);
    // Idempotent: only flips status if the draft was still pending. We don't
    // mind if it was already dismissed (treat as success); we do mind if it
    // was already sent (refuse, so the UI can refresh).
    const updated = await db
      .update(aiDraftReplies)
      .set({ status: "dismissed", updatedAt: new Date() })
      .where(and(
        eq(aiDraftReplies.id, id),
        eq(aiDraftReplies.userId, userId),
        eq(aiDraftReplies.status, "pending"),
      ))
      .returning({ id: aiDraftReplies.id });
    if (updated.length === 0) {
      // Either not ours, doesn't exist, or already in a terminal state.
      const [existing] = await db.select({ status: aiDraftReplies.status })
        .from(aiDraftReplies)
        .where(and(eq(aiDraftReplies.id, id), eq(aiDraftReplies.userId, userId)));
      if (!existing) { res.status(404).json({ error: "Draft not found" }); return; }
      if (existing.status === "dismissed") { res.json({ success: true }); return; }
      res.status(409).json({ error: `Draft already ${existing.status}` });
      return;
    }
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Failed to dismiss draft");
    res.status(500).json({ error: "Failed to dismiss" });
  }
});

/** Accept a proposed appointment from a "picked_time" draft, create the
 *  appointment row, move the lead to "Appt Set", and send a confirmation SMS.
 *
 *  Idempotency: claims the draft (status pending → sent) atomically before
 *  doing any of the downstream side effects so a stale UI / double-click can
 *  never insert two appointments or send two confirmations for the same
 *  inbound text. */
router.post("/ai/drafts/:id/book", async (req, res) => {
  try {
    const userId = req.userId!;
    const id = String(req.params["id"]);
    const overrideAt = String(req.body?.appointmentAt ?? "").trim();
    const agentPhone = String(req.body?.agentPhone ?? "").trim();
    if (!agentPhone) {
      res.status(400).json({ error: "Your phone number is required to book — set it in Settings." });
      return;
    }

    // Atomic claim: only proceed if the draft is currently pending.
    const claimed = await db
      .update(aiDraftReplies)
      .set({ status: "sent", updatedAt: new Date() })
      .where(and(
        eq(aiDraftReplies.id, id),
        eq(aiDraftReplies.userId, userId),
        eq(aiDraftReplies.status, "pending"),
      ))
      .returning();
    if (claimed.length === 0) {
      res.status(409).json({ error: "Draft is no longer pending — refresh the inbox." });
      return;
    }
    const draft = claimed[0]!;

    const apptIso = overrideAt || draft.proposedAppointmentAt;
    if (!apptIso) {
      // Roll the claim back so the agent can edit the draft or pick a time.
      await db.update(aiDraftReplies)
        .set({ status: "pending", updatedAt: new Date() })
        .where(eq(aiDraftReplies.id, id));
      res.status(400).json({ error: "No appointment time available" });
      return;
    }

    const [lead] = await db.select().from(leads).where(eq(leads.id, draft.leadId));
    if (!lead) {
      await db.update(aiDraftReplies)
        .set({ status: "pending", updatedAt: new Date() })
        .where(eq(aiDraftReplies.id, id));
      res.status(404).json({ error: "Lead not found" });
      return;
    }

    // Insert the appointment.
    await db.insert(appointments).values({
      id: randomUUID(),
      userId,
      leadId: lead.id,
      leadName: lead.name,
      phone: lead.phone,
      address: lead.address ?? "",
      date: apptIso,
      notes: `Booked from inbound text reply.`,
      agentPhone,
      reminderSent24h: false,
      reminderSent1h: false,
    });

    // Move the lead to Appt Set so the pipeline reflects the booking.
    await db.update(leads).set({ stage: "Appt Set", updatedAt: new Date() })
      .where(eq(leads.id, lead.id));

    // Send a confirmation back so the lead has the time in writing.
    const when = new Date(apptIso).toLocaleString();
    const confirm = `Confirmed for ${when}. I'll text a reminder. Reply with any address or a link if you'd prefer to do this virtually.`;
    const channel = await getUserDefaultChannel(userId);
    const result = await sendMessage({ to: lead.phone, body: confirm, channel });
    if (result.success) {
      await db.insert(leadActivity).values({
        leadId: lead.id, userId, type: "sms_out", content: confirm, success: true,
      });
      await db.update(aiDraftReplies)
        .set({ draftMessage: confirm, updatedAt: new Date() })
        .where(eq(aiDraftReplies.id, id));
    }

    res.json({ success: true, appointmentAt: apptIso });
  } catch (err) {
    req.log.error({ err }, "Failed to book from draft");
    res.status(500).json({ error: "Failed to book appointment" });
  }
});

/**
 * Generate (but don't send) an AI suggestion for the next outbound text on
 * a thread. If the lead has any prior inbound messages, we draft a REPLY
 * to the most recent one. If not, we draft a FIRST-touch outreach.
 *
 * Used by the "Reply with AI" / "Draft with AI" button on the Messages page
 * — fills the composer so the agent can edit and send themselves.
 */
router.post("/ai/drafts/suggest", async (req, res) => {
  try {
    const userId = req.userId!;
    const leadId = String(req.body?.leadId ?? "");
    if (!leadId) { res.status(400).json({ error: "leadId is required" }); return; }

    const [lead] = await db.select().from(leads).where(eq(leads.id, leadId));
    if (!lead) { res.status(404).json({ error: "Lead not found" }); return; }

    // Pull recent activity to find the latest inbound and build context.
    const recent = await db
      .select({ type: leadActivity.type, content: leadActivity.content, createdAt: leadActivity.createdAt })
      .from(leadActivity)
      .where(eq(leadActivity.leadId, leadId))
      .orderBy(desc(leadActivity.createdAt))
      .limit(20);

    const lastInbound = recent.find((r) => r.type === "sms_in");
    const agentName = await getAgentName(userId);

    if (!lastInbound) {
      const message = await draftFirstTouch({ lead, agentName });
      res.json({ message, mode: "first_touch" });
      return;
    }

    const history = recent
      .filter((r) => r.type === "sms_in" || r.type === "sms_out")
      .reverse()
      .map((r) => ({
        role: r.type === "sms_in" ? ("lead" as const) : ("agent" as const),
        text: r.content ?? "",
        at: r.createdAt,
      }));

    const result = await classifyInbound({
      message: lastInbound.content ?? "",
      lead,
      agentName,
      history,
    });
    res.json({ message: result.draftReply, mode: "reply", intent: result.intent });
  } catch (err) {
    req.log.error({ err }, "Failed to suggest AI draft");
    res.status(500).json({ error: "Failed to draft reply" });
  }
});

/**
 * Auto-blast the FIRST AI text to every "New Lead" stage lead the agent
 * owns that has zero prior outbound activity. Throttled at ~1/sec so we
 * stay under Twilio's per-account TPS even on large lists. Returns counts
 * the UI can show in a toast.
 */
router.post("/ai/drafts/blast-new-leads", async (req, res) => {
  try {
    const userId = req.userId!;
    const agentName = await getAgentName(userId);
    const channel = await getUserDefaultChannel(userId);

    // Only the agent's own "New Lead" rows — never blast a teammate's leads.
    const candidates = await db
      .select()
      .from(leads)
      .where(and(eq(leads.userId, userId), eq(leads.stage, "New Lead")));

    if (candidates.length === 0) {
      res.json({ sent: 0, failed: 0, skipped: 0, total: 0 });
      return;
    }

    // Filter out leads that already have an outbound text — we don't want to
    // accidentally double-text someone we already reached out to.
    const ids = candidates.map((l) => l.id);
    const alreadyTexted = ids.length
      ? await db
          .select({ leadId: leadActivity.leadId })
          .from(leadActivity)
          .where(and(inArray(leadActivity.leadId, ids), eq(leadActivity.type, "sms_out")))
      : [];
    const textedSet = new Set(alreadyTexted.map((r) => r.leadId));
    const targets = candidates.filter((l) => !textedSet.has(l.id) && l.phone);
    const skipped = candidates.length - targets.length;

    let sent = 0;
    let failed = 0;
    for (const lead of targets) {
      try {
        const body = await draftFirstTouch({ lead, agentName });
        const result = await sendMessage({ to: lead.phone, body, channel });
        if (result.success) {
          sent++;
          await db.insert(leadActivity).values({
            leadId: lead.id, userId, type: "sms_out", content: body, success: true,
          }).catch(() => undefined);
          // Bump the lead to "Contacted" once they've received our opener.
          await db.update(leads)
            .set({ stage: "Contacted", updatedAt: new Date() })
            .where(eq(leads.id, lead.id))
            .catch(() => undefined);
        } else {
          failed++;
        }
        // ~1 msg/sec — safely below Twilio's free-tier throughput cap.
        await new Promise((r) => setTimeout(r, 1000));
      } catch {
        failed++;
      }
    }

    res.json({ sent, failed, skipped, total: candidates.length });
  } catch (err) {
    req.log.error({ err }, "Failed to blast new-lead first texts");
    res.status(500).json({ error: "Failed to blast first texts" });
  }
});

export default router;
