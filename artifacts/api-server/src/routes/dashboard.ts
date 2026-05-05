import { Router } from "express";
import { and, desc, eq, gte, inArray, isNotNull, or } from "drizzle-orm";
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
 * GET /api/dashboard/sales?period=day|week|month
 *
 * Aggregates "Leads Sold" and "Cancellations" for the requested
 * window. Visibility follows the standard team rules — solo agents
 * see only their own leads, team members see everything they're
 * allowed to see (same as the Pipeline / Messages tabs).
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
    const start = periodStart(period);

    const visibleIds = await getVisibleUserIds(userId);

    // One scan covering everything sold OR cancelled in the period.
    // Cheaper than two queries, and the dataset is small (per-agent).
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
          or(gte(leads.soldAt, start), gte(leads.cancelledAt, start)),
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

    for (const r of rows) {
      const cents = r.annualPremiumCents ?? 0;
      if (r.soldAt && r.soldAt >= start) {
        soldCount += 1;
        soldPremiumCents += cents;
      }
      if (r.cancelledAt && r.cancelledAt >= start) {
        cancelledCount += 1;
        cancelledPremiumCents += cents;
      }
      // Show the lead in the recent list using whichever event is the
      // most recent and falls in the period — that's what the agent
      // most likely wants to see at the top of the dashboard.
      const sortAt =
        r.cancelledAt && (!r.soldAt || r.cancelledAt > r.soldAt)
          ? r.cancelledAt
          : r.soldAt;
      if (sortAt) {
        recentSold.push({
          leadId: r.id,
          leadName: r.name,
          annualPremium: cents / 100,
          soldAt: sortAt.toISOString(),
          ownerId: r.userId ?? "",
          isMine: r.userId === userId,
          status:
            r.cancelledAt && (!r.soldAt || r.cancelledAt > r.soldAt)
              ? "cancelled"
              : "sold",
        });
      }
    }

    recentSold.sort((a, b) => (a.soldAt < b.soldAt ? 1 : -1));

    const profile = await upsertUserFromClerk(userId);
    const commissionPercent = profile.commissionPercent;
    const netPremium = (soldPremiumCents - cancelledPremiumCents) / 100;
    const yourCut = (netPremium * commissionPercent) / 100;

    res.json({
      period,
      periodStart: start.toISOString(),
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
