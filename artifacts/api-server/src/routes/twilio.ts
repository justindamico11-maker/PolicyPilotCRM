import { Router } from "express";
import type { Request } from "express";
import twilio from "twilio";
import { eq, like, or, and, desc } from "drizzle-orm";
import { randomUUID } from "crypto";
import {
  db,
  leads,
  leadActivity,
  users,
  aiDraftReplies,
  appointments,
  callSessions,
} from "@workspace/db";
import { logger } from "../lib/logger";
import { createNotifications, preview } from "../lib/notifications";
import { classifyInbound } from "../lib/aiSms";
import { sendMessage } from "../lib/messageSend";
import { getUserDefaultChannel } from "../lib/userChannel";

const router = Router();

function getWebhookBase(): string {
  if (process.env["PUBLIC_API_BASE_URL"]) return process.env["PUBLIC_API_BASE_URL"];
  if (process.env["REPLIT_DEV_DOMAIN"]) return `https://${process.env["REPLIT_DEV_DOMAIN"]}`;
  return `http://localhost:${process.env["PORT"] ?? 3000}`;
}

function validateTwilioRequest(req: Request): boolean {
  const authToken = process.env["TWILIO_AUTH_TOKEN"];
  if (!authToken) {
    logger.warn("TWILIO_AUTH_TOKEN not set — rejecting webhook for safety");
    return false;
  }
  const webhookBase = getWebhookBase();
  const fullUrl = `${webhookBase}${req.originalUrl}`;
  return twilio.validateExpressRequest(req, authToken, { url: fullUrl });
}

/** Strip everything except digits, +, and leading + for safe TwiML embedding */
function sanitizePhone(phone: string): string {
  return phone.replace(/[^\d+\-().\s]/g, "").trim();
}

/** Extract last 10 digits from any phone string for fuzzy matching */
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

// Inbound call webhook — forward to agent's real phone + log callback
router.post("/twilio/voice", async (req, res) => {
  if (!validateTwilioRequest(req)) {
    logger.warn({ path: req.path }, "Rejected Twilio webhook: invalid signature");
    res.status(403).send("Forbidden");
    return;
  }

  const fromPhone = (req.body?.From as string) ?? "";
  const agentPhone = process.env["AGENT_PHONE_NUMBER"];

  // Log inbound call against any matching lead
  if (fromPhone) {
    findLeadsByPhone(fromPhone)
      .then((matchedLeads) => {
        return Promise.all(
          matchedLeads.map((lead) =>
            db.insert(leadActivity).values({
              leadId: lead.id,
              userId: lead.userId ?? null,
              type: "call_in",
              fromPhone,
              success: true,
            })
          )
        );
      })
      .catch((e: unknown) => logger.warn({ err: e }, "Failed to log inbound call"));
  }

  if (!agentPhone) {
    logger.warn("AGENT_PHONE_NUMBER not set — inbound call cannot be forwarded");
    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>This number is not yet configured. Please contact the agent directly.</Say>
</Response>`;
    res.type("text/xml").send(twiml);
    return;
  }

  logger.info({ from: fromPhone }, "Inbound call — forwarding to agent");
  const fromNumber = req.body?.To ?? process.env["TWILIO_FROM_NUMBER"] ?? "";
  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Dial timeout="30" callerId="${fromNumber}">
    <Number>${agentPhone}</Number>
  </Dial>
</Response>`;
  res.type("text/xml").send(twiml);
});

// Bridged call connect — agent answered, now connect to lead
router.post("/twilio/connect", async (req, res) => {
  if (!validateTwilioRequest(req)) {
    logger.warn({ path: req.path }, "Rejected Twilio webhook: invalid signature");
    res.status(403).send("Forbidden");
    return;
  }

  const rawLeadPhone = req.query["leadPhone"] as string;
  const leadPhone = rawLeadPhone ? sanitizePhone(rawLeadPhone) : "";
  const sessionId = (req.query["sessionId"] as string | undefined)?.trim() ?? "";

  if (!leadPhone) {
    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Error: No lead phone number provided.</Say>
</Response>`;
    res.type("text/xml").send(twiml);
    return;
  }

  // If a coaching session is attached, stream both audio tracks to our Media WebSocket
  // and (by default) play a recording-consent disclosure first — required in two-party-
  // consent states. The agent can suppress the disclosure via a per-user setting if
  // they've already obtained consent another way.
  let streamBlock = "";
  let consentSay = "<Say>Connecting you to your lead now.</Say>";
  if (sessionId) {
    const wsBase = getWebhookBase().replace(/^https?:/, "wss:").replace(/^http?:/, "ws:");
    streamBlock = `
  <Start>
    <Stream url="${wsBase}/api/twilio/media" track="both_tracks">
      <Parameter name="sessionId" value="${sessionId}" />
    </Stream>
  </Start>`;
    let skipDisclosure = false;
    try {
      const [session] = await db
        .select({ userId: callSessions.userId })
        .from(callSessions)
        .where(eq(callSessions.id, sessionId))
        .limit(1);
      if (session?.userId) {
        const [agent] = await db
          .select({ skip: users.skipRecordingDisclosure })
          .from(users)
          .where(eq(users.clerkUserId, session.userId))
          .limit(1);
        skipDisclosure = !!agent?.skip;
      }
    } catch (err) {
      logger.warn({ err, sessionId }, "Failed to read recording-disclosure preference; defaulting to ON");
    }
    consentSay = skipDisclosure
      ? "<Say>Connecting you now.</Say>"
      : `<Say>This call is being transcribed and may be recorded for quality and training purposes. Connecting you now.</Say>`;
  }

  logger.info({ leadPhone, sessionId }, "Agent answered — connecting to lead");
  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>${streamBlock}
  ${consentSay}
  <Dial timeout="30">
    <Number>${leadPhone}</Number>
  </Dial>
</Response>`;
  res.type("text/xml").send(twiml);
});

/**
 * Inbound SMS webhook — log reply from lead, then for every matched lead:
 *   1. Classify the message (intent + draft reply + maybe a parsed time)
 *   2. Insert an `ai_draft_replies` row (status="pending" by default)
 *   3. If owner has `aiAutoReplyEnabled`: send the draft via Twilio and
 *      mark draft "sent" + log outbound activity.
 *   4. If intent="picked_time" AND owner has `aiAutoBookEnabled`: insert the
 *      appointment, move lead → "Appt Set", send confirmation, mark draft sent.
 *   5. If intent="not_interested": tag lead off contacts and append [AI] note.
 *
 * All AI/auto-action steps are best-effort: a thrown classifier or send is
 * logged but never breaks the webhook (Twilio retries are noisy and we still
 * want the inbound activity row). The webhook returns immediately so Twilio
 * sees a quick 200 — heavy work is intentionally async.
 */
router.post("/twilio/sms", async (req, res) => {
  if (!validateTwilioRequest(req)) {
    logger.warn({ path: req.path }, "Rejected Twilio webhook: invalid signature");
    res.status(403).send("Forbidden");
    return;
  }

  const fromPhone = (req.body?.From as string) ?? "";
  const body = (req.body?.Body as string) ?? "";

  logger.info({ from: fromPhone, body }, "Inbound SMS received");

  // Acknowledge Twilio immediately — do all the heavy AI work in the background
  // so a slow OpenAI call can't trigger Twilio's webhook timeout / retries.
  res.type("text/xml").send(`<?xml version="1.0" encoding="UTF-8"?><Response></Response>`);

  if (!fromPhone) return;

  // Run everything below as a fire-and-forget chain.
  void (async () => {
    let matchedLeads: Awaited<ReturnType<typeof findLeadsByPhone>> = [];
    try {
      matchedLeads = await findLeadsByPhone(fromPhone);
    } catch (err) {
      logger.warn({ err }, "Failed to find leads for inbound SMS");
      return;
    }

    // 1. Always log the inbound activity row first so the timeline is correct
    //    even if AI bits below fail.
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
        logger.warn({ err, leadId: lead.id }, "Failed to log inbound SMS activity");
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
      logger.warn({ err }, "Failed to fire SMS notifications");
    }

    // 3. Per-lead AI handling. Drop unowned leads — there's no agent to settle
    //    auto-reply preferences against. CRITICAL: when the same phone matches
    //    multiple leads owned by the same agent (duplicates from imports),
    //    only fire AI auto-reply / auto-book against ONE of them. Otherwise the
    //    lead receives N copies of the same SMS and may end up with N appts.
    //    Inbound activity logging above already happened for ALL matches so
    //    every duplicate's timeline still shows the inbound text.
    const seenOwners = new Set<string>();
    const dedupedLeads = matchedLeads.filter((lead) => {
      if (!lead.userId) return false;
      // Prefer the most recently updated lead per owner — usually the active
      // record after re-imports. db query orders by primary key so we reduce
      // by lexicographically newest createdAt-equivalent: just first-wins is
      // acceptable here as lead phone duplicates are rare.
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
        logger.warn({ err, leadId: lead.id }, "AI inbound handling failed");
      }
    }
  })();
});

/** Classify the inbound text for a lead, persist a draft, and apply the
 *  owner's auto-reply / auto-book preferences. */
async function handleInboundForLead(
  lead: typeof leads.$inferSelect,
  inbound: string,
  inboundActivityId: number,
): Promise<void> {
  const ownerId = lead.userId!;
  // Look up the owner's prefs + display name.
  const [owner] = await db.select().from(users).where(eq(users.clerkUserId, ownerId));
  const autoReply = owner?.aiAutoReplyEnabled ?? false;
  const autoBook = owner?.aiAutoBookEnabled ?? false;

  // Pull recent conversation for grounding the AI.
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

  // Persist a draft row regardless of auto settings — agents always have a
  // visible audit trail of every AI-generated suggestion.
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

  // STOP / not interested → always honour, even when auto-reply is off.
  if (classified.intent === "not_interested") {
    await db.update(leads).set({
      isContact: false,
      notes: ((lead.notes ?? "") + `\n[AI ${new Date().toISOString().slice(0, 10)}] Lead replied not interested: "${inbound.slice(0, 140)}"`).trim(),
      updatedAt: new Date(),
    }).where(eq(leads.id, lead.id));
  }

  // Auto-reply: send the drafted text now.
  // Skip free-form questions ("asking_question") even when auto-reply is on —
  // those need a human to answer accurately.
  const shouldAutoSend =
    autoReply &&
    classified.intent !== "asking_question" &&
    classified.draftReply.trim().length > 0;

  let sentBody = "";
  if (shouldAutoSend) {
    // Auto-replies go out the agent's preferred channel (iMessage if set up).
    const channel = await getUserDefaultChannel(ownerId);
    const result = await sendMessage({ to: lead.phone, body: classified.draftReply, channel });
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
      logger.warn({ leadId: lead.id, err: result.error }, "Auto-reply send failed");
    }
  }

  // Auto-book: when the lead picked a parseable time AND auto-book is on.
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

      // If we haven't already sent the AI's draft (because auto-reply is off
      // or the draft is the question itself), still send a clean confirmation
      // so the lead has the time in writing.
      if (!sentBody) {
        const when = new Date(classified.proposedAppointmentAt).toLocaleString();
        const confirm = `Confirmed for ${when}. I'll text a reminder. Reply with any address or a link if you'd prefer to do this virtually.`;
        const channel = await getUserDefaultChannel(ownerId);
        const result = await sendMessage({ to: lead.phone, body: confirm, channel });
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
      logger.warn({ err, leadId: lead.id }, "Auto-book failed");
    }
  }
}

export default router;
