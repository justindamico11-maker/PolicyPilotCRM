import { Router } from "express";
import twilio from "twilio";
import { logger } from "../lib/logger";
import { twilioRateLimit, jwtGuard } from "../middleware/rateLimit";

const router = Router();

/**
 * POST /api/call
 * Initiates a bridged click-to-call: the agent's phone rings first, then connects to the lead.
 * Requires AGENT_PHONE_NUMBER — returns 503 if not configured (no direct-to-lead fallback).
 */
router.post(
  "/call",
  jwtGuard,
  twilioRateLimit(20, 60_000),
  async (req, res) => {
    const { to, leadId } = req.body as { to: string; leadId?: string };

    if (!to) {
      res.status(400).json({ error: "to is required" });
      return;
    }

    const accountSid = process.env["TWILIO_ACCOUNT_SID"];
    const authToken = process.env["TWILIO_AUTH_TOKEN"];
    const fromNumber = process.env["TWILIO_FROM_NUMBER"];
    const agentPhone = process.env["AGENT_PHONE_NUMBER"];

    if (!accountSid || !authToken || !fromNumber) {
      res.status(503).json({
        error:
          "Twilio is not configured. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER.",
      });
      return;
    }

    if (!agentPhone) {
      res.status(503).json({
        error:
          "AGENT_PHONE_NUMBER is not configured. Bridged click-to-call requires the agent's phone number.",
      });
      return;
    }

    const webhookBase = process.env["REPLIT_DEV_DOMAIN"]
      ? `https://${process.env["REPLIT_DEV_DOMAIN"]}`
      : `http://localhost:${process.env["PORT"] ?? 3000}`;

    try {
      const client = twilio(accountSid, authToken);
      // Bridged call: agent rings first, then connects to lead via /twilio/connect webhook
      const call = await client.calls.create({
        from: fromNumber,
        to: agentPhone,
        url: `${webhookBase}/api/twilio/connect?leadPhone=${encodeURIComponent(to)}`,
      });
      logger.info({ leadId, to, agentPhone, callSid: call.sid }, "Bridged call initiated");
      res.json({ success: true, callSid: call.sid });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : "Failed to initiate call";
      logger.error({ err, leadId, to }, "Call failed");
      res.status(500).json({ error: errMsg });
    }
  },
);

export default router;
