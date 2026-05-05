import { Router } from "express";
import type { Request } from "express";
import twilio from "twilio";
import { eq, like, or } from "drizzle-orm";
import { db, leads, leadActivity } from "@workspace/db";
import { logger } from "../lib/logger";
import { createNotifications, preview } from "../lib/notifications";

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
router.post("/twilio/connect", (req, res) => {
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
  // and play a recording-consent disclosure first (required in two-party-consent states).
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
    consentSay = `<Say>This call is being transcribed and may be recorded for quality and training purposes. Connecting you now.</Say>`;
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

// Inbound SMS webhook — log reply from lead
router.post("/twilio/sms", async (req, res) => {
  if (!validateTwilioRequest(req)) {
    logger.warn({ path: req.path }, "Rejected Twilio webhook: invalid signature");
    res.status(403).send("Forbidden");
    return;
  }

  const fromPhone = (req.body?.From as string) ?? "";
  const body = (req.body?.Body as string) ?? "";

  logger.info({ from: fromPhone, body }, "Inbound SMS received");

  if (fromPhone) {
    findLeadsByPhone(fromPhone)
      .then(async (matchedLeads) => {
        await Promise.all(
          matchedLeads.map((lead) =>
            db.insert(leadActivity).values({
              leadId: lead.id,
              userId: lead.userId ?? null,
              type: "sms_in",
              content: body,
              fromPhone,
              success: true,
            }),
          ),
        );
        // Fire bell notifications for every owned matching lead so the agent
        // sees inbound texts the moment they land in the CRM.
        const leadName = (lead: { firstName?: string | null; lastName?: string | null; phone?: string | null }) =>
          [lead.firstName, lead.lastName].filter(Boolean).join(" ").trim() || lead.phone || "a lead";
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
      })
      .catch((e: unknown) => logger.warn({ err: e }, "Failed to log inbound SMS"));
  }

  res.type("text/xml").send(`<?xml version="1.0" encoding="UTF-8"?><Response></Response>`);
});

export default router;
