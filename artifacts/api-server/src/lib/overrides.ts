import { eq, and, ne, isNull, notInArray } from "drizzle-orm";
import {
  db,
  teams,
  teamMembers,
  leadOverrides,
} from "@workspace/db";

/**
 * When a member marks a lead Sold, snapshot one override row per team
 * the seller belongs to that they are NOT the owner of. The override %
 * is captured from the team at this moment so future edits don't
 * rewrite history.
 *
 * Idempotent on (leadId, teamId): if the seller flips the lead from
 * Sold → Cancelled → Sold, the existing row is reused (its premium /
 * override % are refreshed to the new sale's snapshot, and any prior
 * cancelledAt is cleared).
 */
export async function applySaleOverrides(args: {
  leadId: string;
  sellerUserId: string;
  premiumCents: number;
  soldAt: Date;
}): Promise<void> {
  const { leadId, sellerUserId, premiumCents, soldAt } = args;

  // Find every team the seller is a member of where someone *else* is
  // the owner — those owners are the override beneficiaries.
  const memberTeams = await db
    .select({
      teamId: teams.id,
      ownerId: teams.ownerId,
      overridePercent: teams.overridePercent,
    })
    .from(teamMembers)
    .innerJoin(teams, eq(teams.id, teamMembers.teamId))
    .where(and(eq(teamMembers.userId, sellerUserId), ne(teams.ownerId, sellerUserId)));

  // Prune any pre-existing override rows for this lead whose teamId is
  // NOT one of the seller's *current* override-eligible teams. This
  // covers the membership-change case: the lead was sold under Team A,
  // the seller later left Team A and was added to Team B, then the
  // sale was re-applied. Without this, owner A would keep seeing
  // override income that no longer corresponds to a real attribution.
  const currentTeamIds = memberTeams.map((t) => t.teamId);
  if (currentTeamIds.length > 0) {
    await db
      .delete(leadOverrides)
      .where(
        and(
          eq(leadOverrides.leadId, leadId),
          notInArray(leadOverrides.teamId, currentTeamIds),
        ),
      );
  } else {
    // Seller belongs to no override-eligible teams anymore — wipe all
    // existing rows for this lead.
    await db.delete(leadOverrides).where(eq(leadOverrides.leadId, leadId));
  }

  for (const t of memberTeams) {
    // Skip teams whose override % is 0 — no income to attribute, no
    // reason to clutter the table.
    if (!t.overridePercent || t.overridePercent <= 0) continue;
    const overrideAmountCents = Math.round(premiumCents * (t.overridePercent / 100));
    await db
      .insert(leadOverrides)
      .values({
        leadId,
        sellerUserId,
        ownerUserId: t.ownerId,
        teamId: t.teamId,
        premiumCents,
        overridePercent: t.overridePercent,
        overrideAmountCents,
        soldAt,
        cancelledAt: null,
      })
      .onConflictDoUpdate({
        target: [leadOverrides.leadId, leadOverrides.teamId],
        set: {
          sellerUserId,
          ownerUserId: t.ownerId,
          premiumCents,
          overridePercent: t.overridePercent,
          overrideAmountCents,
          soldAt,
          cancelledAt: null,
        },
      });
  }
}

/**
 * The seller marked the sale as cancelled. Stamp cancelledAt on every
 * override row for this lead so the dashboard can subtract it inside
 * the cancellation window. We *don't* delete because the owner needs
 * historical visibility into "this sale happened then was cancelled".
 */
export async function cancelSaleOverrides(args: {
  leadId: string;
  cancelledAt: Date;
}): Promise<void> {
  await db
    .update(leadOverrides)
    .set({ cancelledAt: args.cancelledAt })
    .where(and(eq(leadOverrides.leadId, args.leadId), isNull(leadOverrides.cancelledAt)));
}

/**
 * The seller cleared the sale (status → null). The lead is no longer
 * counted as sold *or* cancelled, so override rows should disappear
 * entirely — they were never real income.
 */
export async function clearSaleOverrides(args: {
  leadId: string;
}): Promise<void> {
  await db.delete(leadOverrides).where(eq(leadOverrides.leadId, args.leadId));
}
