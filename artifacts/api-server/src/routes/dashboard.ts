import { Router } from "express";
import { and, desc, eq, gte, inArray, isNotNull, lt, or } from "drizzle-orm";
import { db, leads, users } from "@workspace/db";
import { getVisibleUserIds } from "../lib/team";
import { upsertUserFromClerk } from "../lib/users";

const router = Router();

/**
 * Returns the start-of-period boundary the dashboard uses to bucket
 * sales. "day" = midnight today, "week" = Monday 00:00 of the current
 * ISO week, "month" = the 1st of the current month at 00:00. All in
 * the server's local timezone.
 */
function periodStart(period: "day" | "week" | "month"): Date {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period === "day") return start;
  if (period === "week") {
    // ISO week: Monday is day 1. JS getDay(): Sun=0..Sat=6.
    const day = start.getDay();
    const offset = day === 0 ? 6 : day - 1;
    start.setDate(start.getDate() - offset);
    return start;
  }
  // month
  start.setDate(1);
  return start;
}

/**
 * Returns true if the given input parses to a valid Date.
 */
function parseIsoDate(value: unknown): Date | null {
  if (typeof value !== "string" || value.length === 0) return null;
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? d : null;
}

/**
 * GET /api/dashboard/sales?period=day|week|month
 *
 * Aggregates "Leads Sold" and "Cancellations" for the requested
 * window. Visibility follows the standard team rules — solo agents
 * see only their own leads, team members see everything they're
 * allowed to see (same as the Pipeline / Messages tabs).
 *
 * Window selection:
 *   - If both `start` and `end` ISO query params are provided they are
 *     used as the window (start inclusive, end exclusive). This is what
 *     the calendar/month picker on the home page sends so the agent can
 *     scroll back through previous months' activity.
 *   - Otherwise the bucket is computed from `period` (today / this week
 *     / this month) and the window stays open-ended (no upper bound).
 *
 * The response also carries the user's commissionPercent so the
 * "Your cut" tile on the home page can render without a second
 * round-trip.
 */
router.get("/dashboard/sales", async (req, res) => {
  try {
    const userId = req.userId!;
    const periodParam = req.query["period"];
    const period: "day" | "week" | "month" =
      periodParam === "day" || periodParam === "week" || periodParam === "month"
        ? periodParam
        : "week";

    const customStart = parseIsoDate(req.query["start"]);
    const customEnd = parseIsoDate(req.query["end"]);
    // A "custom" window needs both ends. Otherwise we fall through to
    // the period bucket so callers without a picker still work.
    const useCustom = customStart && customEnd && customEnd > customStart;
    const start = useCustom ? customStart! : periodStart(period);
    const end: Date | null = useCustom ? customEnd : null;

    const visibleIds = await getVisibleUserIds(userId);

    // One scan covering everything sold OR cancelled in the period.
    // Cheaper than two queries, and the dataset is small (per-agent).
    // For a custom window we need an upper bound on both timestamps
    // (sold OR cancelled within range); for the open-ended current-
    // period view we only need the lower bound since events can't
    // occur in the future.
    const inRange = end
      ? or(
          and(gte(leads.soldAt, start), lt(leads.soldAt, end)),
          and(gte(leads.cancelledAt, start), lt(leads.cancelledAt, end)),
        )
      : or(gte(leads.soldAt, start), gte(leads.cancelledAt, start));

    const rows = await db
      .select({
        id: leads.id,
        name: leads.name,
        userId: leads.userId,
        annualPremiumCents: leads.annualPremiumCents,
        status: leads.status,
        soldAt: leads.soldAt,
        cancelledAt: leads.cancelledAt,
      })
      .from(leads)
      .where(
        and(
          isNotNull(leads.userId),
          inArray(leads.userId, visibleIds),
          inRange,
        ),
      )
      .orderBy(desc(leads.soldAt));

    let soldCount = 0;
    let cancelledCount = 0;
    let soldPremiumCents = 0;
    let cancelledPremiumCents = 0;
    type SoldEntry = {
      leadId: string;
      leadName: string;
      annualPremium: number; // dollars
      soldAt: string;
      ownerId: string;
      isMine: boolean;
      status: "sold" | "cancelled";
    };
    const recentSold: SoldEntry[] = [];

    // Helper: is this timestamp inside the active window? Used so the
    // counters and the "recent" list both honor the same boundaries.
    const inWindow = (d: Date | null): boolean => {
      if (!d) return false;
      if (d < start) return false;
      if (end && d >= end) return false;
      return true;
    };

    for (const r of rows) {
      const cents = r.annualPremiumCents ?? 0;
      const soldHit = inWindow(r.soldAt ?? null);
      const cancelledHit = inWindow(r.cancelledAt ?? null);
      if (soldHit) {
        soldCount += 1;
        soldPremiumCents += cents;
      }
      if (cancelledHit) {
        cancelledCount += 1;
        cancelledPremiumCents += cents;
      }
      // Show the lead in the recent list using whichever event landed
      // in the active window. If both did, the more recent one wins.
      let sortAt: Date | null = null;
      let entryStatus: "sold" | "cancelled" = "sold";
      if (soldHit && cancelledHit) {
        if ((r.cancelledAt as Date) > (r.soldAt as Date)) {
          sortAt = r.cancelledAt!;
          entryStatus = "cancelled";
        } else {
          sortAt = r.soldAt!;
          entryStatus = "sold";
        }
      } else if (soldHit) {
        sortAt = r.soldAt!;
        entryStatus = "sold";
      } else if (cancelledHit) {
        sortAt = r.cancelledAt!;
        entryStatus = "cancelled";
      }
      if (sortAt) {
        recentSold.push({
          leadId: r.id,
          leadName: r.name,
          annualPremium: cents / 100,
          soldAt: sortAt.toISOString(),
          ownerId: r.userId ?? "",
          isMine: r.userId === userId,
          status: entryStatus,
        });
      }
    }

    recentSold.sort((a, b) => (a.soldAt < b.soldAt ? 1 : -1));

    const profile = await upsertUserFromClerk(userId);
    const commissionPercent = profile.commissionPercent;
    const netPremium = (soldPremiumCents - cancelledPremiumCents) / 100;
    const yourCut = (netPremium * commissionPercent) / 100;

    res.json({
      period: useCustom ? "custom" : period,
      periodStart: start.toISOString(),
      // Always echo the resolved end boundary back so the UI can show a
      // consistent label. For the open-ended current-period view we
      // surface "now" so the client doesn't have to compute it.
      periodEnd: (end ?? new Date()).toISOString(),
      soldCount,
      cancelledCount,
      soldPremium: soldPremiumCents / 100,
      cancelledPremium: cancelledPremiumCents / 100,
      netPremium,
      commissionPercent,
      yourCut,
      recentSold: recentSold.slice(0, 20),
    });
  } catch (err) {
    req.log.error({ err }, "Failed to load sales dashboard");
    res.status(500).json({ error: "Failed to load sales dashboard" });
  }
});

// Mark `users` as referenced for the linter — the import is needed
// because the activity table references it conceptually elsewhere.
void users;
void eq;

export default router;
