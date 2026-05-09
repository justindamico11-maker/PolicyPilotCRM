import { Router } from "express";
import { and, desc, eq, gte, inArray, isNotNull, lt, or } from "drizzle-orm";
import { db, leads, users, leadOverrides } from "@workspace/db";
import { getVisibleUserIds, getUserEmail } from "../lib/team";
import { upsertUserFromClerk } from "../lib/users";
import { clerkClient } from "@clerk/express";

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
        phone: leads.phone,
        mortgageCompany: leads.mortgageCompany,
        freshness: leads.freshness,
        stage: leads.stage,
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
      phone: string;
      mortgageCompany: string;
      freshness: "fresh" | "aged";
      stage: string;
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
          phone: r.phone ?? "",
          mortgageCompany: r.mortgageCompany ?? "",
          freshness: r.freshness,
          stage: r.stage,
        });
      }
    }

    recentSold.sort((a, b) => (a.soldAt < b.soldAt ? 1 : -1));

    const profile = await upsertUserFromClerk(userId);
    const commissionPercent = profile.commissionPercent;
    const netPremium = (soldPremiumCents - cancelledPremiumCents) / 100;
    const yourCut = (netPremium * commissionPercent) / 100;

    // Override income: rows where I'm the team owner and a member sold
    // a lead in this window. We pull all rows for me up-front (small
    // table, indexed on ownerUserId) and bucket by window — same
    // technique as the leads scan above.
    const overrideRows = await db
      .select()
      .from(leadOverrides)
      .where(eq(leadOverrides.ownerUserId, userId));

    let overrideEarnedCents = 0; // sold-in-window minus cancelled-in-window
    let overrideSoldCents = 0;
    let overrideCancelledCents = 0;
    type OverrideEntry = {
      sellerUserId: string;
      sellerEmail: string;
      teamId: string;
      premium: number;
      override: number;
      overridePercent: number;
      soldAt: string;
      cancelledAt: string | null;
      leadId: string;
    };
    const overridesByTeammate: OverrideEntry[] = [];
    const sellerIds = new Set<string>();

    for (const r of overrideRows) {
      const soldHit = inWindow(r.soldAt);
      const cancelledHit = inWindow(r.cancelledAt ?? null);
      if (soldHit) {
        overrideSoldCents += r.overrideAmountCents;
        overrideEarnedCents += r.overrideAmountCents;
      }
      if (cancelledHit) {
        overrideCancelledCents += r.overrideAmountCents;
        overrideEarnedCents -= r.overrideAmountCents;
      }
      if (soldHit || cancelledHit) {
        sellerIds.add(r.sellerUserId);
        overridesByTeammate.push({
          sellerUserId: r.sellerUserId,
          sellerEmail: "",
          teamId: r.teamId,
          premium: r.premiumCents / 100,
          override: r.overrideAmountCents / 100,
          overridePercent: r.overridePercent,
          soldAt: r.soldAt.toISOString(),
          cancelledAt: r.cancelledAt ? r.cancelledAt.toISOString() : null,
          leadId: r.leadId,
        });
      }
    }
    overridesByTeammate.sort((a, b) => (a.soldAt < b.soldAt ? 1 : -1));

    // Hydrate seller emails so the UI can show "Jane sold $X" without
    // a second round-trip. Best-effort — Clerk lookups can fail; fall
    // back to empty string in that case.
    if (sellerIds.size > 0) {
      const emailById = new Map<string, string>();
      await Promise.all(
        Array.from(sellerIds).map(async (sid) => {
          try {
            const u = await clerkClient.users.getUser(sid);
            emailById.set(sid, u.primaryEmailAddress?.emailAddress ?? "");
          } catch {
            emailById.set(sid, "");
          }
        }),
      );
      for (const e of overridesByTeammate) {
        e.sellerEmail = emailById.get(e.sellerUserId) ?? "";
      }
    }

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
      // Bumped from 20 → 100 so the dashboard's per-tile breakdown
      // dialogs can show the full list of contributing leads, not just
      // the most recent few.
      recentSold: recentSold.slice(0, 100),
      overrideEarned: overrideEarnedCents / 100,
      overrideSold: overrideSoldCents / 100,
      overrideCancelled: overrideCancelledCents / 100,
      overridesByTeammate: overridesByTeammate.slice(0, 50),
    });
  } catch (err) {
    req.log.error({ err }, "Failed to load sales dashboard");
    res.status(500).json({ error: "Failed to load sales dashboard" });
  }
});

/**
 * GET /api/dashboard/history
 *
 * Returns rolling weekly + monthly history of premium and commission
 * across every lead the user can see, so the History page can show
 * (and let the user download as CSV) every past period at a glance.
 *
 * Notes:
 *   - Weeks are Monday 00:00 → next-Monday 00:00, matching the rest
 *     of the dashboard's "this week" tile.
 *   - Commission is computed using the user's *current* commissionPercent
 *     applied to each historical net-premium row. We do not store the
 *     historical commission rate at the time of sale, so this is the
 *     best we can do without a schema change.
 *   - A row is emitted for every week/month that had any activity
 *     (a sale or a cancellation), sorted most-recent first.
 */
router.get("/dashboard/history", async (req, res) => {
  try {
    const userId = req.userId!;
    const visibleIds = await getVisibleUserIds(userId);
    const profile = await upsertUserFromClerk(userId);
    const commissionPercent = profile.commissionPercent;

    const rows = await db
      .select({
        annualPremiumCents: leads.annualPremiumCents,
        soldAt: leads.soldAt,
        cancelledAt: leads.cancelledAt,
      })
      .from(leads)
      .where(
        and(
          isNotNull(leads.userId),
          inArray(leads.userId, visibleIds),
          or(isNotNull(leads.soldAt), isNotNull(leads.cancelledAt)),
        ),
      );

    type Bucket = {
      key: string;
      start: Date;
      end: Date;
      soldCount: number;
      cancelledCount: number;
      soldPremiumCents: number;
      cancelledPremiumCents: number;
    };
    const weekBuckets = new Map<string, Bucket>();
    const monthBuckets = new Map<string, Bucket>();

    function weekStart(d: Date): Date {
      const start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      const day = start.getDay();
      const offset = day === 0 ? 6 : day - 1;
      start.setDate(start.getDate() - offset);
      return start;
    }
    function weekKeyOf(d: Date): { key: string; start: Date; end: Date } {
      const start = weekStart(d);
      const end = new Date(start);
      end.setDate(end.getDate() + 7);
      const key = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
      return { key, start, end };
    }
    function monthKeyOf(d: Date): { key: string; start: Date; end: Date } {
      const start = new Date(d.getFullYear(), d.getMonth(), 1);
      const end = new Date(d.getFullYear(), d.getMonth() + 1, 1);
      const key = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}`;
      return { key, start, end };
    }

    function bump(
      map: Map<string, Bucket>,
      info: { key: string; start: Date; end: Date },
      kind: "sold" | "cancelled",
      cents: number,
    ) {
      let b = map.get(info.key);
      if (!b) {
        b = {
          key: info.key,
          start: info.start,
          end: info.end,
          soldCount: 0,
          cancelledCount: 0,
          soldPremiumCents: 0,
          cancelledPremiumCents: 0,
        };
        map.set(info.key, b);
      }
      if (kind === "sold") {
        b.soldCount += 1;
        b.soldPremiumCents += cents;
      } else {
        b.cancelledCount += 1;
        b.cancelledPremiumCents += cents;
      }
    }

    for (const r of rows) {
      const cents = r.annualPremiumCents ?? 0;
      if (r.soldAt) {
        bump(weekBuckets, weekKeyOf(r.soldAt), "sold", cents);
        bump(monthBuckets, monthKeyOf(r.soldAt), "sold", cents);
      }
      if (r.cancelledAt) {
        bump(weekBuckets, weekKeyOf(r.cancelledAt), "cancelled", cents);
        bump(monthBuckets, monthKeyOf(r.cancelledAt), "cancelled", cents);
      }
    }

    function shape(b: Bucket) {
      const netPremium = (b.soldPremiumCents - b.cancelledPremiumCents) / 100;
      const yourCut = (netPremium * commissionPercent) / 100;
      return {
        key: b.key,
        start: b.start.toISOString(),
        end: b.end.toISOString(),
        soldCount: b.soldCount,
        cancelledCount: b.cancelledCount,
        soldPremium: b.soldPremiumCents / 100,
        cancelledPremium: b.cancelledPremiumCents / 100,
        netPremium,
        yourCut,
      };
    }

    const weeks = Array.from(weekBuckets.values())
      .sort((a, b) => (a.start < b.start ? 1 : -1))
      .map(shape);
    const months = Array.from(monthBuckets.values())
      .sort((a, b) => (a.start < b.start ? 1 : -1))
      .map(shape);

    res.json({ commissionPercent, weeks, months });
  } catch (err) {
    req.log.error({ err }, "Failed to load history");
    res.status(500).json({ error: "Failed to load history" });
  }
});

// Mark `users` / `getUserEmail` as referenced for the linter.
void users;
void getUserEmail;

export default router;
