import { Router } from "express";
import twilio from "twilio";
import { eq, and, inArray } from "drizzle-orm";
import { db, leadActivity, leads } from "@workspace/db";
import { logger } from "../lib/logger";
import { twilioRateLimit } from "../middleware/rateLimit";
import { getVisibleUserIds } from "../lib/team";

const router = Router();

router.post(
  "/sms",
  twilioRateLimit(30, 60_000),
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

    // If a leadId is provided, verify the caller can act on that lead
    if (leadId) {
      const userId = req.userId!;
      const visibleIds = await getVisibleUserIds(userId);
      const [lead] = await db
        .select({ id: leads.id })
        .from(leads)
        .where(and(eq(leads.id, leadId), inArray(leads.userId, visibleIds)));
      if (!lead) {
        res.status(404).json({ error: "Lead not found" });
        return;
      }
    }

    const accountSid = process.env["TWILIO_ACCOUNT_SID"];
    const authToken = process.env["TWILIO_AUTH_TOKEN"];
    const fromNumber = process.env["TWILIO_FROM_NUMBER"];

    if (!accountSid || !authToken || !fromNumber) {
      res.status(503).json({
        error: "Twilio is not configured. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER.",
      });
      return;
    }

    let success = false;
    let messageSid: string | undefined;

    try {
      const client = twilio(accountSid, authToken);
      const msg = await client.messages.create({ body: message, from: fromNumber, to });
      messageSid = msg.sid;
      success = true;
      logger.info({ leadId, to, messageSid }, "SMS sent");
      res.json({ success: true, messageSid });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : "Failed to send SMS";
      logger.error({ err, leadId, to }, "SMS failed");
      res.status(500).json({ error: errMsg });
    } finally {
      if (leadId) {
        db.insert(leadActivity).values({
          leadId,
          userId: req.userId ?? null,
          type: "sms_out",
          content: message,
          success,
        }).catch((e: unknown) => logger.warn({ err: e }, "Failed to log SMS activity"));
      }
    }
  },
);

export default router;
