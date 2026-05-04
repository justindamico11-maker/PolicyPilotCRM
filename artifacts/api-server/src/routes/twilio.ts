import { Router } from "express";
import type { Request } from "express";
import twilio from "twilio";
import { logger } from "../lib/logger";

const router = Router();

/**
 * Returns the public base URL for Twilio webhook signature verification.
 * Uses PUBLIC_API_BASE_URL (explicit env), then REPLIT_DEV_DOMAIN (dev).
 */
function getWebhookBase(): string {
  if (process.env["PUBLIC_API_BASE_URL"]) {
    return process.env["PUBLIC_API_BASE_URL"];
  }
  if (process.env["REPLIT_DEV_DOMAIN"]) {
    return `https://${process.env["REPLIT_DEV_DOMAIN"]}`;
  }
  // Fall back to localhost — only valid in local dev, not reachable by Twilio
  return `http://localhost:${process.env["PORT"] ?? 3000}`;
}

/**
 * Validates that an inbound webhook request genuinely came from Twilio.
 * Returns true in dev (no TWILIO_AUTH_TOKEN set).
 */
function validateTwilioRequest(req: Request): boolean {
  const authToken = process.env["TWILIO_AUTH_TOKEN"];
  if (!authToken) return true;

  const webhookBase = getWebhookBase();
  const fullUrl = `${webhookBase}${req.originalUrl}`;
  return twilio.validateExpressRequest(req, authToken, { url: fullUrl });
}

// Inbound call webhook — forward to agent's real phone
router.post("/twilio/voice", (req, res) => {
  if (!validateTwilioRequest(req)) {
    logger.warn({ path: req.path }, "Rejected Twilio webhook: invalid signature");
    res.status(403).send("Forbidden");
    return;
  }

  const agentPhone = process.env["AGENT_PHONE_NUMBER"];

  if (!agentPhone) {
    logger.warn("AGENT_PHONE_NUMBER not set — inbound call cannot be forwarded");
    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>This number is not yet configured. Please contact the agent directly.</Say>
</Response>`;
    res.type("text/xml").send(twiml);
    return;
  }

  logger.info({ from: req.body?.From }, "Inbound call — forwarding to agent");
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

  const leadPhone = req.query["leadPhone"] as string;

  if (!leadPhone) {
    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Error: No lead phone number provided.</Say>
</Response>`;
    res.type("text/xml").send(twiml);
    return;
  }

  logger.info({ leadPhone }, "Agent answered — connecting to lead");
  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Connecting you to your lead now.</Say>
  <Dial timeout="30">
    <Number>${leadPhone}</Number>
  </Dial>
</Response>`;
  res.type("text/xml").send(twiml);
});

export default router;
