import { Router } from "express";
import twilio from "twilio";
import { logger } from "../lib/logger";
import { twilioRateLimit, internalKeyGuard } from "../middleware/rateLimit";

const router = Router();

router.post(
  "/sms",
  twilioRateLimit(30, 60_000),
  internalKeyGuard,
  async (req, res) => {
    const { to, message, leadId } = req.body as {
      to: string;
      message: string;
      leadId?: string;
    };

    if (!to || !message) {
      res.status(400).json({ error: "to and message are required" });
      return;
    }

    const accountSid = process.env["TWILIO_ACCOUNT_SID"];
    const authToken = process.env["TWILIO_AUTH_TOKEN"];
    const fromNumber = process.env["TWILIO_FROM_NUMBER"];

    if (!accountSid || !authToken || !fromNumber) {
      res.status(503).json({
        error:
          "Twilio is not configured. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER environment variables.",
      });
      return;
    }

    try {
      const client = twilio(accountSid, authToken);
      const msg = await client.messages.create({ body: message, from: fromNumber, to });
      logger.info({ leadId, to, messageSid: msg.sid }, "SMS sent");
      res.json({ success: true, messageSid: msg.sid });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to send SMS";
      logger.error({ err, leadId, to }, "SMS failed");
      res.status(500).json({ error: message });
    }
  },
);

export default router;
