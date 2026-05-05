import { Router } from "express";
import twilio from "twilio";
import { eq, and, inArray } from "drizzle-orm";
import { db, leadActivity, templates, leads } from "@workspace/db";
import { logger } from "../lib/logger";
import { twilioRateLimit } from "../middleware/rateLimit";
import { getVisibleUserIds } from "../lib/team";

const router = Router();

function getWebhookBase(): string | null {
  if (process.env["PUBLIC_API_BASE_URL"]) return process.env["PUBLIC_API_BASE_URL"];
  if (process.env["REPLIT_DEV_DOMAIN"]) return `https://${process.env["REPLIT_DEV_DOMAIN"]}`;
  return null;
}

router.post(
  "/call",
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

    if (!accountSid || !authToken || !fromNumber) {
      res.status(503).json({
        error: "Twilio is not configured. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER.",
      });
      return;
    }

    // Prefer per-user agentPhone from DB, fall back to env var
    const userId = req.userId!;

    // If a leadId is provided, verify the caller can act on that lead
    if (leadId) {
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

    const [userSettings] = await db.select({ agentPhone: templates.agentPhone }).from(templates).where(eq(templates.id, userId));
    const agentPhone = userSettings?.agentPhone || process.env["AGENT_PHONE_NUMBER"];

    if (!agentPhone) {
      res.status(503).json({
        error: "No agent phone number configured. Add your phone number in Settings.",
      });
      return;
    }

    const webhookBase = getWebhookBase();
    if (!webhookBase) {
      res.status(503).json({
        error: "Webhook base URL is not configured. Set PUBLIC_API_BASE_URL or REPLIT_DEV_DOMAIN.",
      });
      return;
    }

    let success = false;

    try {
      const client = twilio(accountSid, authToken);
      const call = await client.calls.create({
        from: fromNumber,
        to: agentPhone,
        url: `${webhookBase}/api/twilio/connect?leadPhone=${encodeURIComponent(to)}`,
      });
      success = true;
      logger.info({ leadId, to, agentPhone, callSid: call.sid }, "Bridged call initiated");
      res.json({ success: true, callSid: call.sid });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : "Failed to initiate call";
      logger.error({ err, leadId, to }, "Call failed");
      res.status(500).json({ error: errMsg });
    } finally {
      if (leadId) {
        db.insert(leadActivity).values({
          leadId,
          userId: req.userId ?? null,
          type: "call_out",
          success,
        }).catch((e: unknown) => logger.warn({ err: e }, "Failed to log call activity"));
      }
    }
  },
);

export default router;
