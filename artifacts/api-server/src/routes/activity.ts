import { Router } from "express";
import { eq, and, desc, inArray } from "drizzle-orm";
import { db, leads, leadActivity, CALL_OUTCOMES, type CallOutcome } from "@workspace/db";
import { getVisibleUserIds } from "../lib/team";
import { getProfilesByIds, formatDisplayName } from "../lib/users";

const router = Router();

router.get("/leads/:id/activity", async (req, res) => {
  try {
    const userId = req.userId!;
    const leadId = req.params.id;
    const visibleIds = await getVisibleUserIds(userId);

    const [lead] = await db
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.id, leadId), inArray(leads.userId, visibleIds)));

    if (!lead) {
      res.status(404).json({ error: "Lead not found" });
      return;
    }

    const rows = await db
      .select()
      .from(leadActivity)
      .where(eq(leadActivity.leadId, leadId))
      .orderBy(desc(leadActivity.createdAt))
      .limit(200);

    // Hydrate `userName` so the timeline can show "Sent by Jane Doe" instead
    // of nothing (or an email). Activity rows can have a null userId (e.g.
    // inbound calls/SMS where we don't know the agent), so guard for that.
    const profileIds = rows
      .map((r) => r.userId)
      .filter((id): id is string => !!id);
    const profileMap = await getProfilesByIds(profileIds);

    res.json(
      rows.map((r) => {
        const p = r.userId ? profileMap.get(r.userId) : undefined;
        const userName = p
          ? p.displayName || formatDisplayName(p)
          : "";
        return {
          ...r,
          createdAt: r.createdAt.toISOString(),
          userName,
        };
      }),
    );
  } catch (err) {
    req.log.error({ err }, "Failed to get lead activity");
    res.status(500).json({ error: "Failed to get lead activity" });
  }
});

/**
 * POST /api/leads/:id/activity/log-call
 *
 * Log a native (device-dialed) outbound call as a call_out activity row
 * without going through Twilio. Used when the agent taps the phone-number
 * tel: link on the lead profile and their Mac/phone handles the call
 * directly — Twilio is never involved, but we still want the dashboard's
 * Phone Calls count to include it.
 *
 * Body (all optional):
 *   { outcome?: CallOutcome }
 */
router.post("/leads/:id/activity/log-call", async (req, res) => {
  try {
    const userId = req.userId!;
    const leadId = req.params.id;
    const visibleIds = await getVisibleUserIds(userId);

    const [lead] = await db
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.id, leadId), inArray(leads.userId, visibleIds)));

    if (!lead) {
      res.status(404).json({ error: "Lead not found" });
      return;
    }

    const rawOutcome = (req.body as { outcome?: unknown })?.outcome ?? null;
    let outcome: CallOutcome | null = null;
    if (rawOutcome && CALL_OUTCOMES.includes(rawOutcome as CallOutcome)) {
      outcome = rawOutcome as CallOutcome;
    }

    const [row] = await db
      .insert(leadActivity)
      .values({ leadId, userId, type: "call_out", success: true, outcome })
      .returning({ id: leadActivity.id });

    res.json({ ok: true, activityId: row?.id ?? null });
  } catch (err) {
    req.log.error({ err }, "Failed to log native call");
    res.status(500).json({ error: "Failed to log call" });
  }
});

/**
 * PATCH /api/leads/:id/activity/:activityId/outcome
 *
 * Tag the outcome of an outbound call so the daily phone-call analytics
 * on the home dashboard can count contacts vs. voicemails vs.
 * appointments. Body: `{ outcome: "contacted" | "voicemail" | ... | null }`.
 * Passing null clears the outcome (used when the agent mis-tagged).
 *
 * Outcome is only meaningful for `call_out` rows; setting it on a
 * non-call row is a 400 because it would silently corrupt the dashboard.
 */
router.patch("/leads/:id/activity/:activityId/outcome", async (req, res) => {
  try {
    const userId = req.userId!;
    const leadId = req.params.id;
    const activityId = Number(req.params.activityId);
    if (!Number.isFinite(activityId)) {
      res.status(400).json({ error: "Invalid activity id" });
      return;
    }
    const raw = (req.body as { outcome?: unknown })?.outcome ?? null;
    let outcome: CallOutcome | null = null;
    if (raw !== null && raw !== undefined && raw !== "") {
      if (!CALL_OUTCOMES.includes(raw as CallOutcome)) {
        res.status(400).json({
          error: `Invalid outcome. Must be one of: ${CALL_OUTCOMES.join(", ")}`,
        });
        return;
      }
      outcome = raw as CallOutcome;
    }

    const visibleIds = await getVisibleUserIds(userId);
    // Confirm the activity belongs to a lead the caller can see and is
    // a call_out row before we mutate it.
    const [row] = await db
      .select({
        id: leadActivity.id,
        type: leadActivity.type,
        leadOwner: leads.userId,
      })
      .from(leadActivity)
      .innerJoin(leads, eq(leads.id, leadActivity.leadId))
      .where(
        and(
          eq(leadActivity.id, activityId),
          eq(leadActivity.leadId, leadId),
          inArray(leads.userId, visibleIds),
        ),
      );
    if (!row) {
      res.status(404).json({ error: "Activity not found" });
      return;
    }
    if (row.type !== "call_out") {
      res.status(400).json({ error: "Outcome is only valid for outbound calls" });
      return;
    }

    const [updated] = await db
      .update(leadActivity)
      .set({ outcome })
      .where(eq(leadActivity.id, activityId))
      .returning();

    res.json({ ...updated, createdAt: updated.createdAt.toISOString() });
  } catch (err) {
    req.log.error({ err }, "Failed to set call outcome");
    res.status(500).json({ error: "Failed to set call outcome" });
  }
});

/**
 * PATCH /api/leads/:id/activity/:activityId/status
 *
 * Edit a logged status_change row (e.g. fix a "Marked as In Progress"
 * that should have been "Marked as Sold"). Body:
 *   { status: "sold" | "in_progress" | "dead" | null }
 * `null` writes an empty content string ("Status cleared").
 *
 * Note: this only rewrites the historical activity row's content — it
 * does NOT change the lead's current `status` field. Use the lead
 * status endpoint for that. This is intentional so the agent can
 * correct a typo in the audit log without retroactively flipping the
 * lead's live state.
 */
const STATUS_VALUES = ["sold", "in_progress", "dead"] as const;
type StatusValue = (typeof STATUS_VALUES)[number];

router.patch("/leads/:id/activity/:activityId/status", async (req, res) => {
  try {
    const userId = req.userId!;
    const leadId = req.params.id;
    const activityId = Number(req.params.activityId);
    if (!Number.isFinite(activityId)) {
      res.status(400).json({ error: "Invalid activity id" });
      return;
    }
    const raw = (req.body as { status?: unknown })?.status ?? null;
    let nextContent = "";
    if (raw !== null && raw !== undefined && raw !== "") {
      if (!STATUS_VALUES.includes(raw as StatusValue)) {
        res.status(400).json({
          error: `Invalid status. Must be one of: ${STATUS_VALUES.join(", ")}`,
        });
        return;
      }
      nextContent = raw as StatusValue;
    }

    const visibleIds = await getVisibleUserIds(userId);
    const [row] = await db
      .select({ id: leadActivity.id, type: leadActivity.type })
      .from(leadActivity)
      .innerJoin(leads, eq(leads.id, leadActivity.leadId))
      .where(
        and(
          eq(leadActivity.id, activityId),
          eq(leadActivity.leadId, leadId),
          inArray(leads.userId, visibleIds),
        ),
      );
    if (!row) {
      res.status(404).json({ error: "Activity not found" });
      return;
    }
    if (row.type !== "status_change") {
      res.status(400).json({ error: "Only status_change rows can be edited here" });
      return;
    }

    const [updated] = await db
      .update(leadActivity)
      .set({ content: nextContent })
      .where(eq(leadActivity.id, activityId))
      .returning();

    res.json({ ...updated, createdAt: updated.createdAt.toISOString() });
  } catch (err) {
    req.log.error({ err }, "Failed to edit status activity");
    res.status(500).json({ error: "Failed to edit status activity" });
  }
});

/**
 * DELETE /api/leads/:id/activity/:activityId
 *
 * Remove a status_change row from the activity log. Restricted to
 * status_change rows so we don't accidentally let the UI delete call
 * or SMS history (those are immutable communication records).
 */
router.delete("/leads/:id/activity/:activityId", async (req, res) => {
  try {
    const userId = req.userId!;
    const leadId = req.params.id;
    const activityId = Number(req.params.activityId);
    if (!Number.isFinite(activityId)) {
      res.status(400).json({ error: "Invalid activity id" });
      return;
    }

    const visibleIds = await getVisibleUserIds(userId);
    const [row] = await db
      .select({ id: leadActivity.id, type: leadActivity.type })
      .from(leadActivity)
      .innerJoin(leads, eq(leads.id, leadActivity.leadId))
      .where(
        and(
          eq(leadActivity.id, activityId),
          eq(leadActivity.leadId, leadId),
          inArray(leads.userId, visibleIds),
        ),
      );
    if (!row) {
      res.status(404).json({ error: "Activity not found" });
      return;
    }
    if (
      row.type !== "status_change" &&
      row.type !== "policy_status_change" &&
      row.type !== "stage_change" &&
      row.type !== "call_out" &&
      row.type !== "call_in"
    ) {
      res.status(400).json({ error: "This row type cannot be deleted" });
      return;
    }

    await db.delete(leadActivity).where(eq(leadActivity.id, activityId));
    res.json({ ok: true });
  } catch (err) {
    req.log.error({ err }, "Failed to delete status activity");
    res.status(500).json({ error: "Failed to delete status activity" });
  }
});

/**
 * PATCH /api/leads/:id/activity/:activityId/policy-status
 *
 * Edit a logged policy_status_change row. Body:
 *   { policyStatus: "issued_paid" | "approved" | "underwriting" | "denied" | "cancelled" | null }
 * `null` writes an empty content string ("Policy status cleared").
 *
 * Like the status edit endpoint, this only rewrites the historical
 * audit row — it does NOT touch the lead's current policyStatus field.
 */
const POLICY_STATUS_VALUES = ["issued_paid", "approved", "underwriting", "denied", "cancelled"] as const;
type PolicyStatusValue = (typeof POLICY_STATUS_VALUES)[number];

router.patch("/leads/:id/activity/:activityId/policy-status", async (req, res) => {
  try {
    const userId = req.userId!;
    const leadId = req.params.id;
    const activityId = Number(req.params.activityId);
    if (!Number.isFinite(activityId)) {
      res.status(400).json({ error: "Invalid activity id" });
      return;
    }
    const raw = (req.body as { policyStatus?: unknown })?.policyStatus ?? null;
    let nextContent = "";
    if (raw !== null && raw !== undefined && raw !== "") {
      if (!POLICY_STATUS_VALUES.includes(raw as PolicyStatusValue)) {
        res.status(400).json({
          error: `Invalid policy status. Must be one of: ${POLICY_STATUS_VALUES.join(", ")}`,
        });
        return;
      }
      nextContent = raw as PolicyStatusValue;
    }

    const visibleIds = await getVisibleUserIds(userId);
    const [row] = await db
      .select({ id: leadActivity.id, type: leadActivity.type })
      .from(leadActivity)
      .innerJoin(leads, eq(leads.id, leadActivity.leadId))
      .where(
        and(
          eq(leadActivity.id, activityId),
          eq(leadActivity.leadId, leadId),
          inArray(leads.userId, visibleIds),
        ),
      );
    if (!row) {
      res.status(404).json({ error: "Activity not found" });
      return;
    }
    if (row.type !== "policy_status_change") {
      res.status(400).json({ error: "Only policy_status_change rows can be edited here" });
      return;
    }

    const [updated] = await db
      .update(leadActivity)
      .set({ content: nextContent })
      .where(eq(leadActivity.id, activityId))
      .returning();

    res.json({ ...updated, createdAt: updated.createdAt.toISOString() });
  } catch (err) {
    req.log.error({ err }, "Failed to edit policy status activity");
    res.status(500).json({ error: "Failed to edit policy status activity" });
  }
});

/**
 * PATCH /api/leads/:id/activity/:activityId/stage
 *
 * Edit a logged stage_change row. Body:
 *   { stage: "New Lead" | "Contacted" | "Appt Set" | "Presented" | "Closed Won" | "Not Interested" | null }
 * `null` writes an empty content string ("Stage cleared").
 *
 * Like the other activity edit endpoints, this only rewrites the
 * historical audit row — it does NOT touch the lead's current stage.
 */
const STAGE_VALUES = [
  "New Lead",
  "Contacted",
  "Appt Set",
  "Presented",
  "Closed Won",
  "Not Interested",
] as const;
type StageValue = (typeof STAGE_VALUES)[number];

router.patch("/leads/:id/activity/:activityId/stage", async (req, res) => {
  try {
    const userId = req.userId!;
    const leadId = req.params.id;
    const activityId = Number(req.params.activityId);
    if (!Number.isFinite(activityId)) {
      res.status(400).json({ error: "Invalid activity id" });
      return;
    }
    const raw = (req.body as { stage?: unknown })?.stage ?? null;
    let nextContent = "";
    if (raw !== null && raw !== undefined && raw !== "") {
      if (!STAGE_VALUES.includes(raw as StageValue)) {
        res.status(400).json({
          error: `Invalid stage. Must be one of: ${STAGE_VALUES.join(", ")}`,
        });
        return;
      }
      nextContent = raw as StageValue;
    }

    const visibleIds = await getVisibleUserIds(userId);
    const [row] = await db
      .select({ id: leadActivity.id, type: leadActivity.type })
      .from(leadActivity)
      .innerJoin(leads, eq(leads.id, leadActivity.leadId))
      .where(
        and(
          eq(leadActivity.id, activityId),
          eq(leadActivity.leadId, leadId),
          inArray(leads.userId, visibleIds),
        ),
      );
    if (!row) {
      res.status(404).json({ error: "Activity not found" });
      return;
    }
    if (row.type !== "stage_change") {
      res.status(400).json({ error: "Only stage_change rows can be edited here" });
      return;
    }

    const [updated] = await db
      .update(leadActivity)
      .set({ content: nextContent })
      .where(eq(leadActivity.id, activityId))
      .returning();

    res.json({ ...updated, createdAt: updated.createdAt.toISOString() });
  } catch (err) {
    req.log.error({ err }, "Failed to edit stage activity");
    res.status(500).json({ error: "Failed to edit stage activity" });
  }
});

export default router;
