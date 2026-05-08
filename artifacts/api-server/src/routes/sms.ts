import { Router } from "express";
import { eq, and, inArray } from "drizzle-orm";
import { db, leadActivity, leads } from "@workspace/db";
import { logger } from "../lib/logger";
import { twilioRateLimit } from "../middleware/rateLimit";
import { getVisibleUserIds } from "../lib/team";
import { sendMessage } from "../lib/messageSend";
import { sendMmsViaTwilio } from "../lib/twilioSend";
import { getUserDefaultChannel, normalizeChannel } from "../lib/userChannel";
import { isSendblueConfigured } from "../lib/sendblueSend";

const router = Router();

router.post(
  "/sms",
  twilioRateLimit(30, 60_000),
  async (req, res) => {
    const { to, message, leadId, channel: rawChannel } = req.body as {
      to: string;
      message: string;
      leadId?: string;
      channel?: string;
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

    // Pick the channel: explicit body param wins, otherwise fall back to the
    // caller's saved default (or "twilio" when no row / no preference).
    const explicit = rawChannel ? normalizeChannel(rawChannel) : null;
    const channel = explicit ?? (await getUserDefaultChannel(req.userId!));

    // Twilio is the universal fallback. If the caller wants Twilio specifically
    // and Twilio isn't configured, we have nowhere to go — surface 503 early.
    const twilioConfigured = Boolean(
      process.env["TWILIO_ACCOUNT_SID"] &&
      process.env["TWILIO_AUTH_TOKEN"] &&
      process.env["TWILIO_FROM_NUMBER"],
    );
    if (channel === "twilio" && !twilioConfigured) {
      res.status(503).json({
        error: "Twilio is not configured. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER.",
      });
      return;
    }
    if ((channel === "sendblue" || channel === "auto") && !isSendblueConfigured() && !twilioConfigured) {
      res.status(503).json({
        error: "No messaging channel is configured. Add SendBlue or Twilio credentials in Secrets.",
      });
      return;
    }

    const result = await sendMessage({ to, body: message, channel });

    if (result.success) {
      logger.info(
        { leadId, to, providerId: result.providerId, channel: result.channel, service: result.service, fellBackToTwilio: result.fellBackToTwilio },
        "SMS sent",
      );
      res.json({
        success: true,
        messageSid: result.providerId,
        channel: result.channel,
        service: result.service,
        wasDowngraded: result.wasDowngraded,
        fellBackToTwilio: result.fellBackToTwilio,
      });
    } else {
      logger.error({ leadId, to, err: result.error }, "SMS failed");
      res.status(500).json({ success: false, error: result.error || "Failed to send SMS" });
    }

    // Always log a timeline row so the agent sees attempted sends in context.
    if (leadId) {
      db.insert(leadActivity).values({
        leadId,
        userId: req.userId ?? null,
        type: "sms_out",
        content: message,
        success: result.success,
      }).catch((e: unknown) => logger.warn({ err: e }, "Failed to log SMS activity"));
    }
  },
);

router.post(
  "/sms/mms",
  twilioRateLimit(20, 60_000),
  async (req, res) => {
    const { to, body, mediaUrl, leadId } = req.body as {
      to: string;
      body?: string;
      mediaUrl: string;
      leadId?: string;
    };

    if (!to || !mediaUrl) {
      res.status(400).json({ error: "to and mediaUrl are required" });
      return;
    }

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

    const result = await sendMmsViaTwilio(to, body ?? "", mediaUrl);

    if (result.success) {
      res.json({ success: true, messageSid: result.messageSid });
    } else {
      res.status(500).json({ success: false, error: result.error || "Failed to send MMS" });
    }

    if (leadId && result.success) {
      db.insert(leadActivity).values({
        leadId,
        userId: req.userId ?? null,
        type: "sms_out",
        content: body ? `${body} [attachment]` : "[attachment]",
        success: true,
      }).catch((e: unknown) => logger.warn({ err: e }, "Failed to log MMS activity"));
    }
  },
);

export default router;
