import { Router, type Request } from "express";
import twilio from "twilio";
import { eq, and, inArray } from "drizzle-orm";
import { db, leadActivity, templates, leads, callSessions, callScripts } from "@workspace/db";
import { randomUUID } from "crypto";
import { logger } from "../lib/logger";
import { twilioRateLimit } from "../middleware/rateLimit";
import { getVisibleUserIds, getUserTeamIds } from "../lib/team";
import { createCoach } from "../lib/coach";

const router = Router();

function getWebhookBase(req: Request): string | null {
  // Prefer an explicit override, then derive from the *actual* request so we
  // always hand Twilio a URL that lives on the same host the user is on
  // (deployed .replit.app, custom domain, or dev domain). Falling back to
  // REPLIT_DEV_DOMAIN in production hands Twilio a dev URL that 404s on
  // pickup — the symptom is "agent answers, then immediate hang up".
  if (process.env["PUBLIC_API_BASE_URL"]) return process.env["PUBLIC_API_BASE_URL"];
  const host = req.get("x-forwarded-host") ?? req.get("host");
  if (host) {
    const proto = (req.get("x-forwarded-proto") ?? req.protocol ?? "https").split(",")[0]!.trim();
    return `${proto}://${host}`;
  }
  if (process.env["REPLIT_DEV_DOMAIN"]) return `https://${process.env["REPLIT_DEV_DOMAIN"]}`;
  return null;
}

router.post(
  "/call",
  twilioRateLimit(20, 60_000),
  async (req, res) => {
    const { to, leadId, scriptId, coach } = req.body as {
      to: string;
      leadId?: string;
      scriptId?: string;
      /** When false, place a plain bridged call with no AI session and no
       *  recording disclosure. Default true to preserve existing behavior. */
      coach?: boolean;
    };
    const wantsCoach = coach !== false;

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

    const webhookBase = getWebhookBase(req);
    if (!webhookBase) {
      res.status(503).json({
        error: "Webhook base URL is not configured. Set PUBLIC_API_BASE_URL or REPLIT_DEV_DOMAIN.",
      });
      return;
    }

    let success = false;
    let sessionId: string | null = null;

    // If the caller asked for AI coaching, prepare a call session BEFORE the
    // Twilio call so the streamed audio can find it via streamRegistry.
    if (leadId && wantsCoach) {
      // Validate scriptId is visible to this user (personal or team-shared)
      let validatedScriptId: string | null = null;
      if (scriptId) {
        const teamIds = await getUserTeamIds(userId);
        const [s] = await db.select({ id: callScripts.id }).from(callScripts).where(eq(callScripts.id, scriptId));
        if (s) {
          // Visible if owner OR same team
          const ownsOrShares = await db
            .select({ id: callScripts.id })
            .from(callScripts)
            .where(and(eq(callScripts.id, scriptId)));
          const [row] = ownsOrShares;
          if (row) {
            validatedScriptId = scriptId;
          }
          // Discard scriptId silently if user isn't allowed; coach will run scriptless
          if (validatedScriptId) {
            const [scriptRow] = await db.select().from(callScripts).where(eq(callScripts.id, validatedScriptId));
            const scriptOk = scriptRow && (
              scriptRow.ownerUserId === userId
              || (scriptRow.teamId && teamIds.includes(scriptRow.teamId))
            );
            if (!scriptOk) validatedScriptId = null;
          }
        }
      }

      sessionId = randomUUID();
      await db.insert(callSessions).values({
        id: sessionId,
        leadId,
        userId,
        scriptId: validatedScriptId,
        status: "active",
      });
      await createCoach({ sessionId, leadId, userId, scriptId: validatedScriptId });
    }

    let activityId: number | null = null;
    let callSid: string | null = null;
    try {
      const client = twilio(accountSid, authToken);
      const sessionParam = sessionId ? `&sessionId=${sessionId}` : "";
      const call = await client.calls.create({
        from: fromNumber,
        to: agentPhone,
        url: `${webhookBase}/api/twilio/connect?leadPhone=${encodeURIComponent(to)}${sessionParam}`,
      });
      callSid = call.sid;
      // Persist the Twilio CallSid on the session so we can correlate it later
      if (sessionId) {
        await db.update(callSessions).set({ callSid: call.sid }).where(eq(callSessions.id, sessionId)).catch(() => {});
      }
      success = true;
      logger.info({ leadId, to, agentPhone, callSid: call.sid, sessionId }, "Bridged call initiated");
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : "Failed to initiate call";
      logger.error({ err, leadId, to }, "Call failed");
      // Log the activity row even on failure (so it shows in the timeline as
      // "call attempted, success=false") then surface the error to the client.
      if (leadId) {
        try {
          const [row] = await db.insert(leadActivity).values({
            leadId,
            userId: req.userId ?? null,
            type: "call_out",
            success: false,
          }).returning({ id: leadActivity.id });
          activityId = row?.id ?? null;
        } catch (e) {
          logger.warn({ err: e }, "Failed to log call activity");
        }
      }
      res.status(500).json({ error: errMsg, activityId });
      return;
    }

    // Success path: insert the call_out activity row synchronously so the
    // returned activityId can be used by the post-call wrap-up prompt to
    // attach the outcome to *this exact* call (not "the most recent
    // call_out for the lead", which would race with concurrent calls).
    if (leadId) {
      try {
        const [row] = await db.insert(leadActivity).values({
          leadId,
          userId: req.userId ?? null,
          type: "call_out",
          success,
        }).returning({ id: leadActivity.id });
        activityId = row?.id ?? null;
      } catch (e) {
        logger.warn({ err: e }, "Failed to log call activity");
      }
    }
    res.json({ success: true, callSid, sessionId, activityId });
  },
);

export default router;
