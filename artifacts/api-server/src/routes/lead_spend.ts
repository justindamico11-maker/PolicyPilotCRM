import { Router } from "express";
import { and, eq, gte, lt, inArray, isNotNull, sql } from "drizzle-orm";
import { db, leadSpend, leads, leadActivity } from "@workspace/db";
import { getVisibleUserIds } from "../lib/team";

const router = Router();

/**
 * Returns the start of the *current* ISO week (Monday 00:00 in the
 * server's local timezone). The home dashboard's "Lead Spend This
 * Week" card and the cost-per-lead computation both pivot on this
 * boundary, and the date is also used as the unique key in the
 * `lead_spend` table so the upsert is trivial.
 */
function weekStartOf(d: Date): Date {
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = start.getDay();
  // ISO week: Monday is day 1. JS getDay(): Sun=0..Sat=6.
  const offset = day === 0 ? 6 : day - 1;
  start.setDate(start.getDate() - offset);
  return start;
}

/**
 * Parse a YYYY-MM-DD or full ISO string, normalize it to the start
 * of *that* week. Returns null on bad input so callers can 400.
 */
function parseWeekStart(value: unknown): Date | null {
  if (typeof value !== "string" || value.length === 0) return null;
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return null;
  return weekStartOf(d);
}

/**
 * GET /api/dashboard/activity
 *
 * Aggregated activity numbers used by the home dashboard:
 *   - totalLeadsContacted: lifetime count of *distinct* leads the
 *     team has called or texted (deduped per lead so multiple touches
 *     to the same lead don't inflate the number — that matches how
 *     agents talk about "leads contacted").
 *   - todayCalls: phone-call breakdown for today (total + each outcome
 *     bucket). Drives the "Phone Calls Today" card.
 *   - weekStart / weekLeadsAdded / weekSpend / weekCostPerLead: lead
 *     spend block. weekSpend is whatever the agent recorded; cost-per-
 *     lead = spend / leads added (or 0 when no leads to avoid div/0).
 */
router.get("/dashboard/activity", async (req, res) => {
  try {
    const userId = req.userId!;
    const visibleIds = await getVisibleUserIds(userId);

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const tomorrowStart = new Date(todayStart);
    tomorrowStart.setDate(tomorrowStart.getDate() + 1);
    const weekStart = weekStartOf(now);
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 7);

    // Lifetime distinct contacted leads. We restrict to outbound rows
    // (call_out / sms_out) since "contacted" implies the agent made
    // the touch — inbound replies don't count toward the agent's
    // outreach effort.
    const contactedRows = await db
      .selectDistinct({ leadId: leadActivity.leadId })
      .from(leadActivity)
      .innerJoin(leads, eq(leads.id, leadActivity.leadId))
      .where(
        and(
          isNotNull(leads.userId),
          inArray(leads.userId, visibleIds),
          inArray(leadActivity.type, ["call_out", "sms_out"]),
        ),
      );
    const totalLeadsContacted = contactedRows.length;

    // Today's outbound-call breakdown by outcome. We pull rows in one
    // scan and bucket in JS — the volume per agent per day is small
    // enough that a GROUP BY isn't worth the round trip.
    const todayCallRows = await db
      .select({ outcome: leadActivity.outcome })
      .from(leadActivity)
      .innerJoin(leads, eq(leads.id, leadActivity.leadId))
      .where(
        and(
          isNotNull(leads.userId),
          inArray(leads.userId, visibleIds),
          eq(leadActivity.type, "call_out"),
          gte(leadActivity.createdAt, todayStart),
          lt(leadActivity.createdAt, tomorrowStart),
        ),
      );
    const todayCalls = {
      total: todayCallRows.length,
      contacted: 0,
      voicemail: 0,
      noAnswer: 0,
      appointmentSet: 0,
      wrongNumber: 0,
      untagged: 0,
    };
    for (const r of todayCallRows) {
      switch (r.outcome) {
        case "contacted": todayCalls.contacted += 1; break;
        case "voicemail": todayCalls.voicemail += 1; break;
        case "no_answer": todayCalls.noAnswer += 1; break;
        case "appointment_set": todayCalls.appointmentSet += 1; break;
        case "wrong_number": todayCalls.wrongNumber += 1; break;
        default: todayCalls.untagged += 1;
      }
    }

    // Leads added this week (created in the user's visible set).
    const [weekLeads] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(leads)
      .where(
        and(
          isNotNull(leads.userId),
          inArray(leads.userId, visibleIds),
          gte(leads.createdAt, weekStart),
          lt(leads.createdAt, weekEnd),
        ),
      );
    const weekLeadsAdded = Number(weekLeads?.count ?? 0);

    // Spend this week — only the caller's own. Lead spend is a
    // personal cost so we don't aggregate across the team.
    const [spendRow] = await db
      .select({ amountCents: leadSpend.amountCents })
      .from(leadSpend)
      .where(and(eq(leadSpend.userId, userId), eq(leadSpend.weekStart, weekStart)));
    const weekSpendCents = spendRow?.amountCents ?? 0;
    const weekSpend = weekSpendCents / 100;
    const weekCostPerLead =
      weekLeadsAdded > 0 ? weekSpendCents / 100 / weekLeadsAdded : 0;

    res.json({
      totalLeadsContacted,
      todayStart: todayStart.toISOString(),
      todayCalls,
      weekStart: weekStart.toISOString(),
      weekEnd: weekEnd.toISOString(),
      weekLeadsAdded,
      weekSpend,
      weekCostPerLead,
    });
  } catch (err) {
    req.log.error({ err }, "Failed to load activity dashboard");
    res.status(500).json({ error: "Failed to load activity dashboard" });
  }
});

/**
 * GET /api/lead-spend?weekStart=ISO  (defaults to current week)
 * Returns the caller's recorded spend for that week (0 if none).
 */
router.get("/lead-spend", async (req, res) => {
  try {
    const userId = req.userId!;
    const requested = parseWeekStart(req.query["weekStart"]) ?? weekStartOf(new Date());
    const [row] = await db
      .select()
      .from(leadSpend)
      .where(and(eq(leadSpend.userId, userId), eq(leadSpend.weekStart, requested)));
    res.json({
      weekStart: requested.toISOString(),
      amountDollars: (row?.amountCents ?? 0) / 100,
    });
  } catch (err) {
    req.log.error({ err }, "Failed to load lead spend");
    res.status(500).json({ error: "Failed to load lead spend" });
  }
});

/**
 * PUT /api/lead-spend  body: { weekStart?: ISO, amountDollars: number }
 * Upserts the caller's spend for the given week (defaults to current).
 */
router.put("/lead-spend", async (req, res) => {
  try {
    const userId = req.userId!;
    const body = (req.body ?? {}) as { weekStart?: unknown; amountDollars?: unknown };
    const ws = parseWeekStart(body.weekStart) ?? weekStartOf(new Date());
    const dollars = Number(body.amountDollars);
    if (!Number.isFinite(dollars) || dollars < 0) {
      res.status(400).json({ error: "amountDollars must be a non-negative number" });
      return;
    }
    const cents = Math.round(dollars * 100);
    // Atomic upsert via the (userId, weekStart) unique index.
    await db
      .insert(leadSpend)
      .values({ userId, weekStart: ws, amountCents: cents })
      .onConflictDoUpdate({
        target: [leadSpend.userId, leadSpend.weekStart],
        set: { amountCents: cents, updatedAt: new Date() },
      });
    res.json({
      weekStart: ws.toISOString(),
      amountDollars: cents / 100,
    });
  } catch (err) {
    req.log.error({ err }, "Failed to save lead spend");
    res.status(500).json({ error: "Failed to save lead spend" });
  }
});

export default router;
