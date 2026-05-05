import { Router } from "express";
import { eq, like, or, and, desc } from "drizzle-orm";
import { randomUUID } from "crypto";
import {
  db,
  leads,
  leadActivity,
  users,
  aiDraftReplies,
  appointments,
} from "@workspace/db";
import { logger } from "../lib/logger";
import { createNotifications, preview } from "../lib/notifications";
import { classifyInbound } from "../lib/aiSms";
import { sendMessage } from "../lib/messageSend";

const router = Router();

/** Strip everything but digits to compare phone tails (last 10 digits). */
function last10(phone: string): string {
  return phone.replace(/\D/g, "").slice(-10);
}

async function findLeadsByPhone(fromPhone: string) {
  const digits = last10(fromPhone);
  if (!digits || digits.length < 7) return [];
  return db.select().from(leads).where(
    or(eq(leads.phone, fromPhone), like(leads.phone, `%${digits}`))
  );
}

/**
 * Inbound webhook from SendBlue. Configure your SendBlue account's "Receive
 * URL" to POST here with JSON body: { from_number, content, ... }.
 *
 * We mirror the Twilio inbound-SMS handler: log the inbound activity row,
 * fire bell notifications, and run AI classification + auto-reply / auto-book
 * for each matched lead.
 *
 * Mounted BEFORE the requireAuth middleware in routes/index.ts because
 * SendBlue's server has no Clerk session.
 */
router.post("/sendblue/inbound", async (req, res) => {
  // SendBlue does not currently sign webhooks, so the best practical defense
  // is to keep the URL secret and optionally check a shared header.
  const expectedToken = process.env["SENDBLUE_WEBHOOK_TOKEN"];
  if (expectedToken) {
    const provided = (req.headers["x-sendblue-token"] as string | undefined) ?? "";
    if (provided !== expectedToken) {
      logger.warn({ path: req.path }, "Rejected SendBlue webhook: invalid token");
      res.status(403).json({ error: "Forbidden" });
      return;
    }
  }

  const fromPhone = String(req.body?.from_number ?? req.body?.fromNumber ?? "").trim();
  const body = String(req.body?.content ?? "").trim();

  logger.info({ from: fromPhone, body }, "Inbound SendBlue message received");

  // Acknowledge SendBlue immediately so a slow OpenAI call can't trigger a
  // webhook timeout / retry storm.
  res.json({ ok: true });

  if (!fromPhone) return;

  void (async () => {
    let matchedLeads: Awaited<ReturnType<typeof findLeadsByPhone>> = [];
    try {
      matchedLeads = await findLeadsByPhone(fromPhone);
    } catch (err) {
      logger.warn({ err }, "Failed to find leads for inbound SendBlue message");
      return;
    }

    // 1. Log inbound activity rows for every match (timeline truth) before
    //    running any AI work that might fail.
    const inboundIds: { leadId: string; activityId: number }[] = [];
    for (const lead of matchedLeads) {
      try {
        const [act] = await db.insert(leadActivity).values({
          leadId: lead.id,
          userId: lead.userId ?? null,
          type: "sms_in",
          content: body,
          fromPhone,
          success: true,
        }).returning({ id: leadActivity.id });
        if (act) inboundIds.push({ leadId: lead.id, activityId: act.id });
      } catch (err) {
        logger.warn({ err, leadId: lead.id }, "Failed to log inbound SendBlue activity");
      }
    }

    // 2. Bell notifications.
    try {
      const leadName = (lead: { name?: string | null; phone?: string | null }) =>
        (lead.name ?? "").trim() || lead.phone || "a lead";
      await createNotifications(
        matchedLeads
          .filter((lead) => !!lead.userId)
          .map((lead) => ({
            userId: lead.userId!,
            type: "sms_in" as const,
            leadId: lead.id,
            title: `New text from ${leadName(lead)}`,
            body: preview(body),
          })),
      );
    } catch (err) {
      logger.warn({ err }, "Failed to fire SendBlue notifications");
    }

    // 3. Per-owner AI handling — dedupe so a phone matching multiple leads
    //    owned by the same agent doesn't trigger N copies of the same reply.
    const seenOwners = new Set<string>();
    const dedupedLeads = matchedLeads.filter((lead) => {
      if (!lead.userId) return false;
      if (seenOwners.has(lead.userId)) return false;
      seenOwners.add(lead.userId);
      return true;
    });

    for (const lead of dedupedLeads) {
      const inboundActivityId =
        inboundIds.find((i) => i.leadId === lead.id)?.activityId ?? 0;
      try {
        await handleInboundForLead(lead, body, inboundActivityId);
      } catch (err) {
        logger.warn({ err, leadId: lead.id }, "AI inbound handling failed (SendBlue)");
      }
    }
  })();
});

/** Same shape as the Twilio inbound handler — keep behaviour identical so
 *  agents see consistent AI assistance regardless of the inbound channel. */
async function handleInboundForLead(
  lead: typeof leads.$inferSelect,
  inbound: string,
  inboundActivityId: number,
): Promise<void> {
  const ownerId = lead.userId!;
  const [owner] = await db.select().from(users).where(eq(users.clerkUserId, ownerId));
  const autoReply = owner?.aiAutoReplyEnabled ?? false;
  const autoBook = owner?.aiAutoBookEnabled ?? false;

  const history = await db
    .select({ type: leadActivity.type, content: leadActivity.content, createdAt: leadActivity.createdAt })
    .from(leadActivity)
    .where(and(eq(leadActivity.leadId, lead.id), eq(leadActivity.userId, ownerId)))
    .orderBy(desc(leadActivity.createdAt))
    .limit(10);
  const ordered = history.slice().reverse().map((h) => ({
    role: (h.type === "sms_in" ? "lead" : "agent") as "lead" | "agent",
    text: h.content ?? "",
    at: h.createdAt,
  }));

  const classified = await classifyInbound({
    message: inbound,
    lead,
    agentName: owner?.displayName ?? null,
    history: ordered,
  });

  const draftId = randomUUID();
  await db.insert(aiDraftReplies).values({
    id: draftId,
    userId: ownerId,
    leadId: lead.id,
    inboundActivityId,
    inboundMessage: inbound,
    draftMessage: classified.draftReply,
    intent: classified.intent,
    proposedAppointmentAt: classified.proposedAppointmentAt,
    status: "pending",
  });

  if (classified.intent === "not_interested") {
    await db.update(leads).set({
      isContact: false,
      notes: ((lead.notes ?? "") + `\n[AI ${new Date().toISOString().slice(0, 10)}] Lead replied not interested: "${inbound.slice(0, 140)}"`).trim(),
      updatedAt: new Date(),
    }).where(eq(leads.id, lead.id));
  }

  const shouldAutoSend =
    autoReply &&
    classified.intent !== "asking_question" &&
    classified.draftReply.trim().length > 0;

  // Inbound came in via SendBlue → keep the conversation in the same channel
  // (sendblue with Twilio fallback) regardless of the user's saved default.
  let sentBody = "";
  if (shouldAutoSend) {
    const result = await sendMessage({ to: lead.phone, body: classified.draftReply, channel: "sendblue" });
    if (result.success) {
      sentBody = classified.draftReply;
      await db.insert(leadActivity).values({
        leadId: lead.id, userId: ownerId, type: "sms_out",
        content: classified.draftReply, success: true,
      });
      await db.update(aiDraftReplies)
        .set({ status: "sent", updatedAt: new Date() })
        .where(eq(aiDraftReplies.id, draftId));
    } else {
      logger.warn({ leadId: lead.id, err: result.error }, "Auto-reply (SendBlue) failed");
    }
  }

  if (
    autoBook &&
    classified.intent === "picked_time" &&
    classified.proposedAppointmentAt &&
    owner?.phoneNumber
  ) {
    try {
      await db.insert(appointments).values({
        id: randomUUID(),
        userId: ownerId,
        leadId: lead.id,
        leadName: lead.name,
        phone: lead.phone,
        address: lead.address ?? "",
        date: classified.proposedAppointmentAt,
        notes: "Auto-booked from inbound text reply.",
        agentPhone: owner.phoneNumber,
        reminderSent24h: false,
        reminderSent1h: false,
      });
      await db.update(leads).set({ stage: "Appt Set", updatedAt: new Date() })
        .where(eq(leads.id, lead.id));

      if (!sentBody) {
        const when = new Date(classified.proposedAppointmentAt).toLocaleString();
        const confirm = `Confirmed for ${when}. I'll text a reminder. Reply with any address or a link if you'd prefer to do this virtually.`;
        const result = await sendMessage({ to: lead.phone, body: confirm, channel: "sendblue" });
        if (result.success) {
          await db.insert(leadActivity).values({
            leadId: lead.id, userId: ownerId, type: "sms_out",
            content: confirm, success: true,
          });
          await db.update(aiDraftReplies)
            .set({ status: "sent", draftMessage: confirm, updatedAt: new Date() })
            .where(eq(aiDraftReplies.id, draftId));
        }
      }
    } catch (err) {
      logger.warn({ err, leadId: lead.id }, "Auto-book (SendBlue) failed");
    }
  }
}

export default router;
