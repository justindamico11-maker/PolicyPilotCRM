import { Router } from "express";
import twilio from "twilio";
import { logger } from "../lib/logger";
import { twilioRateLimit, internalKeyGuard } from "../middleware/rateLimit";

const router = Router();

router.post(
  "/call",
  twilioRateLimit(20, 60_000),
  internalKeyGuard,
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
          "Twilio is not configured. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER, and AGENT_PHONE_NUMBER environment variables.",
      });
      return;
    }

    const webhookBase = process.env["REPLIT_DEV_DOMAIN"]
      ? `https://${process.env["REPLIT_DEV_DOMAIN"]}`
      : `http://localhost:${process.env["PORT"] ?? 3000}`;

    try {
      const client = twilio(accountSid, authToken);
      if (agentPhone) {
        const call = await client.calls.create({
          from: fromNumber,
          to: agentPhone,
          url: `${webhookBase}/api/twilio/connect?leadPhone=${encodeURIComponent(to)}`,
        });
        logger.info({ leadId, to, callSid: call.sid }, "Bridged call initiated to agent");
        res.json({ success: true, callSid: call.sid });
      } else {
        const call = await client.calls.create({
          from: fromNumber,
          to,
          url: `${webhookBase}/api/twilio/voice`,
        });
        logger.info({ leadId, to, callSid: call.sid }, "Direct call initiated");
        res.json({ success: true, callSid: call.sid });
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to initiate call";
      logger.error({ err, leadId, to }, "Call failed");
      res.status(500).json({ error: message });
    }
  },
);

export default router;
