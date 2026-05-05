import { Router } from "express";
import { eq, and, desc, inArray, or, isNotNull } from "drizzle-orm";
import { db, leads, leadActivity } from "@workspace/db";
import { getVisibleUserIds } from "../lib/team";

const router = Router();

/**
 * Inbox-style conversation list: one row per visible lead that has at least
 * one SMS in either direction, sorted by the most recent message time.
 *
 * To keep the query simple we pull recent sms_in/sms_out rows for all
 * visible leads (capped at 2000) and reduce them in JS — first row per
 * leadId is the latest message.
 */
router.get("/messages/threads", async (req, res) => {
  try {
    const userId = req.userId!;
    // ?scope=mine restricts to the requester's own leads; default ("team")
    // returns everything they can see (their own + teammates' leads).
    const scope = req.query["scope"] === "mine" ? "mine" : "team";
    const visibleIds =
      scope === "mine" ? [userId] : await getVisibleUserIds(userId);

    const rows = await db
      .select({
        leadId: leadActivity.leadId,
        type: leadActivity.type,
        content: leadActivity.content,
        createdAt: leadActivity.createdAt,
        leadName: leads.name,
        leadPhone: leads.phone,
        leadStage: leads.stage,
        leadOwnerId: leads.userId,
      })
      .from(leadActivity)
      .innerJoin(leads, eq(leads.id, leadActivity.leadId))
      .where(
        and(
          // Explicitly require a non-null owner so the API contract's
          // `leadOwnerId: string` is actually guaranteed (in addition to
          // the inArray filter, which would already drop nulls).
          isNotNull(leads.userId),
          inArray(leads.userId, visibleIds),
          or(eq(leadActivity.type, "sms_in"), eq(leadActivity.type, "sms_out")),
        ),
      )
      .orderBy(desc(leadActivity.createdAt))
      .limit(2000);

    type Thread = {
      leadId: string;
      leadName: string;
      leadPhone: string;
      leadStage: string;
      leadOwnerId: string;
      isMine: boolean;
      lastMessage: string;
      lastDirection: "sms_in" | "sms_out";
      lastAt: string;
      messageCount: number;
      inboundCount: number;
    };

    const byLead = new Map<string, Thread>();
    for (const r of rows) {
      // Defense in depth: the WHERE clause already filters out rows
      // with a null owner. If one slips through, log + skip rather than
      // serving an ambiguous empty owner id to the client.
      if (r.leadOwnerId == null) {
        req.log.warn(
          { leadId: r.leadId },
          "messages/threads: skipping row with null lead owner",
        );
        continue;
      }
      const existing = byLead.get(r.leadId);
      if (!existing) {
        byLead.set(r.leadId, {
          leadId: r.leadId,
          leadName: r.leadName,
          leadPhone: r.leadPhone,
          leadStage: r.leadStage,
          leadOwnerId: r.leadOwnerId,
          isMine: r.leadOwnerId === userId,
          lastMessage: r.content ?? "",
          lastDirection: r.type as "sms_in" | "sms_out",
          lastAt: r.createdAt.toISOString(),
          messageCount: 1,
          inboundCount: r.type === "sms_in" ? 1 : 0,
        });
      } else {
        existing.messageCount += 1;
        if (r.type === "sms_in") existing.inboundCount += 1;
      }
    }

    res.json(Array.from(byLead.values()));
  } catch (err) {
    req.log.error({ err }, "Failed to list message threads");
    res.status(500).json({ error: "Failed to list message threads" });
  }
});

/**
 * Full SMS-only thread for a single lead (oldest → newest), used to render
 * the chat pane. Reuses the same visibility check as the activity endpoint.
 */
router.get("/messages/threads/:leadId", async (req, res) => {
  try {
    const userId = req.userId!;
    const leadId = req.params.leadId;
    const visibleIds = await getVisibleUserIds(userId);

    const [lead] = await db
      .select({ id: leads.id, name: leads.name, phone: leads.phone, stage: leads.stage })
      .from(leads)
      .where(and(eq(leads.id, leadId), inArray(leads.userId, visibleIds)));

    if (!lead) {
      res.status(404).json({ error: "Lead not found" });
      return;
    }

    const rows = await db
      .select({
        id: leadActivity.id,
        type: leadActivity.type,
        content: leadActivity.content,
        createdAt: leadActivity.createdAt,
        success: leadActivity.success,
      })
      .from(leadActivity)
      .where(
        and(
          eq(leadActivity.leadId, leadId),
          or(eq(leadActivity.type, "sms_in"), eq(leadActivity.type, "sms_out")),
        ),
      )
      .orderBy(leadActivity.createdAt)
      .limit(500);

    res.json({
      lead,
      messages: rows.map((r) => ({
        id: r.id,
        direction: r.type as "sms_in" | "sms_out",
        content: r.content ?? "",
        createdAt: r.createdAt.toISOString(),
        success: r.success,
      })),
    });
  } catch (err) {
    req.log.error({ err }, "Failed to load message thread");
    res.status(500).json({ error: "Failed to load message thread" });
  }
});

export default router;
