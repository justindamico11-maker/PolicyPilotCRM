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
 * Returns the [start, end) window for the requested period:
 *   - day:   today 00:00 → tomorrow 00:00
 *   - week:  Monday 00:00 → next Monday 00:00 (ISO week)
 *   - month: 1st 00:00 → next month's 1st 00:00
 * All in the server's local timezone, matching the rest of the dashboard.
 */
function periodWindow(
  period: "day" | "week" | "month",
  now: Date,
): { start: Date; end: Date } {
  if (period === "day") {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return { start, end };
  }
  if (period === "week") {
    const start = weekStartOf(now);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    return { start, end };
  }
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return { start, end };
}

/**
 * GET /api/dashboard/activity?period=day|week|month  (default: week)
 *
 * Aggregated activity numbers used by the home dashboard, all bucketed
 * by the requested window:
 *   - leadsContacted: distinct leads touched by call_out OR sms_out
 *     within the window (deduped per lead so multiple touches don't
 *     inflate the count).
 *   - calls: outbound-call breakdown by outcome within the window.
 *   - leadsAdded: leads created within the window.
 *   - spend: sum of weekly lead-spend records whose week *overlaps*
 *     the window. For period=day this picks up the current week's
 *     row; for period=month it picks up every week intersecting the
 *     month. Cost-per-lead = spend / leadsAdded (or 0 when no leads
 *     to avoid div/0).
 */
router.get("/dashboard/activity", async (req, res) => {
  try {
    const userId = req.userId!;
    const visibleIds = await getVisibleUserIds(userId);

    const periodParam = req.query["period"];
    const period: "day" | "week" | "month" =
      periodParam === "day" || periodParam === "week" || periodParam === "month"
        ? periodParam
        : "week";

    const now = new Date();
    const { start, end } = periodWindow(period, now);

    // Distinct leads contacted in the window. Outbound only (inbound
    // replies are the lead reaching out to us, not the agent's effort).
    const contactedRows = await db
      .selectDistinct({ leadId: leadActivity.leadId })
      .from(leadActivity)
      .innerJoin(leads, eq(leads.id, leadActivity.leadId))
      .where(
        and(
          isNotNull(leads.userId),
          inArray(leads.userId, visibleIds),
          inArray(leadActivity.type, ["call_out", "sms_out"]),
          gte(leadActivity.createdAt, start),
          lt(leadActivity.createdAt, end),
        ),
      );
    const leadsContacted = contactedRows.length;

    // Outbound-call breakdown for the window. Pull rows in one scan
    // and bucket in JS — per-agent volume is small enough that a
    // GROUP BY isn't worth the round trip.
    const callRows = await db
      .select({ outcome: leadActivity.outcome })
      .from(leadActivity)
      .innerJoin(leads, eq(leads.id, leadActivity.leadId))
      .where(
        and(
          isNotNull(leads.userId),
          inArray(leads.userId, visibleIds),
          eq(leadActivity.type, "call_out"),
          gte(leadActivity.createdAt, start),
          lt(leadActivity.createdAt, end),
        ),
      );
    const calls = {
      total: callRows.length,
      contacted: 0,
      voicemail: 0,
      noAnswer: 0,
      appointmentSet: 0,
      wrongNumber: 0,
      untagged: 0,
    };
    for (const r of callRows) {
      switch (r.outcome) {
        case "contacted": calls.contacted += 1; break;
        case "voicemail": calls.voicemail += 1; break;
        case "no_answer": calls.noAnswer += 1; break;
        case "appointment_set": calls.appointmentSet += 1; break;
        case "wrong_number": calls.wrongNumber += 1; break;
        default: calls.untagged += 1;
      }
    }

    // Leads added (created) in the window — fallback when the agent
    // hasn't recorded a manual import count for the week(s).
    const [leadsAddedRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(leads)
      .where(
        and(
          isNotNull(leads.userId),
          inArray(leads.userId, visibleIds),
          gte(leads.createdAt, start),
          lt(leads.createdAt, end),
        ),
      );
    const autoLeadsAdded = Number(leadsAddedRow?.count ?? 0);

    // Spend — sum of weekly rows whose week [weekStart, weekStart+7)
    // overlaps the window, prorated by the overlap so a single day
    // gets 1/7 of the week's spend, a full week gets 100%, and a month
    // sums all overlapping weeks (boundary weeks at fractional weight).
    // Lead spend is a personal cost so we don't aggregate across the
    // team. We compute "weekStart + 7 days" in SQL via interval
    // arithmetic so the index on week_start can still be used for the
    // `< end` clause. `leadsCount` rides along so a manually-entered
    // import can override the auto-count (also prorated).
    const spendRows = await db
      .select({
        weekStart: leadSpend.weekStart,
        amountCents: leadSpend.amountCents,
        leadsCount: leadSpend.leadsCount,
      })
      .from(leadSpend)
      .where(
        and(
          eq(leadSpend.userId, userId),
          lt(leadSpend.weekStart, end),
          sql`${leadSpend.weekStart} + interval '7 days' > ${start}`,
        ),
      );

    const MS_PER_DAY = 24 * 60 * 60 * 1000;
    /** Fraction of the week [ws, ws+7) that lies inside [start, end). */
    const weekOverlapFraction = (ws: Date): number => {
      const weekEnd = new Date(ws.getTime() + 7 * MS_PER_DAY);
      const overlapStart = ws < start ? start : ws;
      const overlapEnd = weekEnd > end ? end : weekEnd;
      const overlapMs = overlapEnd.getTime() - overlapStart.getTime();
      if (overlapMs <= 0) return 0;
      return overlapMs / (7 * MS_PER_DAY);
    };

    let spendCents = 0;
    let manualLeadsProrated = 0;
    let anyManual = false;
    for (const r of spendRows) {
      const f = weekOverlapFraction(r.weekStart);
      spendCents += (r.amountCents ?? 0) * f;
      if (typeof r.leadsCount === "number") {
        anyManual = true;
        manualLeadsProrated += r.leadsCount * f;
      }
    }
    const spend = spendCents / 100;
    // If any overlapping week has a manually-entered count, the manual
    // numbers win (also prorated). Otherwise fall back to the auto-
    // count from the leads table. Never mix the two so cost-per-lead
    // stays meaningful. Round at the end so the UI shows whole leads.
    const leadsAdded = anyManual
      ? Math.round(manualLeadsProrated)
      : autoLeadsAdded;
    const costPerLead = leadsAdded > 0 ? spend / leadsAdded : 0;

    res.json({
      period,
      periodStart: start.toISOString(),
      periodEnd: end.toISOString(),
      leadsContacted,
      calls,
      leadsAdded,
      spend,
      costPerLead,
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
      leadsCount: row?.leadsCount ?? null,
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
    const body = (req.body ?? {}) as {
      weekStart?: unknown;
      amountDollars?: unknown;
      leadsCount?: unknown;
    };
    const ws = parseWeekStart(body.weekStart) ?? weekStartOf(new Date());
    const dollars = Number(body.amountDollars);
    if (!Number.isFinite(dollars) || dollars < 0) {
      res.status(400).json({ error: "amountDollars must be a non-negative number" });
      return;
    }
    const cents = Math.round(dollars * 100);

    // leadsCount is optional. Three valid shapes:
    //   - omitted entirely      → don't touch the existing column.
    //   - explicit `null`       → clear the manual override.
    //   - non-negative integer  → set the manual override.
    let leadsCountUpdate: number | null | undefined;
    if (body.leadsCount === undefined) {
      leadsCountUpdate = undefined;
    } else if (body.leadsCount === null) {
      leadsCountUpdate = null;
    } else {
      const n = Number(body.leadsCount);
      if (!Number.isInteger(n) || n < 0) {
        res
          .status(400)
          .json({ error: "leadsCount must be a non-negative integer or null" });
        return;
      }
      leadsCountUpdate = n;
    }

    // Atomic upsert via the (userId, weekStart) unique index.
    const updateSet: Record<string, unknown> = {
      amountCents: cents,
      updatedAt: new Date(),
    };
    if (leadsCountUpdate !== undefined) {
      updateSet["leadsCount"] = leadsCountUpdate;
    }
    await db
      .insert(leadSpend)
      .values({
        userId,
        weekStart: ws,
        amountCents: cents,
        leadsCount: leadsCountUpdate ?? null,
      })
      .onConflictDoUpdate({
        target: [leadSpend.userId, leadSpend.weekStart],
        set: updateSet,
      });

    // Echo back the row we just wrote so the client can sync without
    // a second round-trip.
    const [row] = await db
      .select()
      .from(leadSpend)
      .where(and(eq(leadSpend.userId, userId), eq(leadSpend.weekStart, ws)));
    res.json({
      weekStart: ws.toISOString(),
      amountDollars: (row?.amountCents ?? cents) / 100,
      leadsCount: row?.leadsCount ?? null,
    });
  } catch (err) {
    req.log.error({ err }, "Failed to save lead spend");
    res.status(500).json({ error: "Failed to save lead spend" });
  }
});

export default router;
