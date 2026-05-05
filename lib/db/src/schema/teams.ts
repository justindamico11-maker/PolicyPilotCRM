import { pgTable, text, timestamp, serial, integer, real, index, uniqueIndex } from "drizzle-orm/pg-core";

export const teams = pgTable("teams", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  ownerId: text("owner_id").notNull(),
  // % of every member's sale that the owner earns as override income.
  // 0 means overrides are disabled. Snapshotted onto each lead_overrides
  // row at sale time so changing this later doesn't rewrite history.
  overridePercent: real("override_percent").default(0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const teamMembers = pgTable(
  "team_members",
  {
    id: serial("id").primaryKey(),
    teamId: text("team_id").notNull(),
    userId: text("user_id").notNull(),
    email: text("email").notNull(),
    role: text("role").$type<"owner" | "member">().notNull().default("member"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    teamUserUnique: uniqueIndex("team_members_team_user_unique").on(t.teamId, t.userId),
  }),
);

export const teamInvitations = pgTable("team_invitations", {
  id: serial("id").primaryKey(),
  teamId: text("team_id").notNull(),
  email: text("email").notNull(),
  invitedBy: text("invited_by").notNull(),
  status: text("status").$type<"pending" | "accepted" | "declined">().notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * One row per (member sale → team owner) attribution. Inserted by the
 * sale route when a teammate marks a lead Sold; the override % is
 * snapshotted from the team at that moment so later edits to the
 * team's override % don't rewrite past earnings. cancelledAt is set
 * (not deleted) when the seller flips the lead to Cancelled, so the
 * dashboard can subtract it from the owner's net override income
 * inside the cancellation window.
 */
export const leadOverrides = pgTable(
  "lead_overrides",
  {
    id: serial("id").primaryKey(),
    leadId: text("lead_id").notNull(),
    sellerUserId: text("seller_user_id").notNull(),
    ownerUserId: text("owner_user_id").notNull(),
    teamId: text("team_id").notNull(),
    premiumCents: integer("premium_cents").notNull(),
    overridePercent: real("override_percent").notNull(),
    overrideAmountCents: integer("override_amount_cents").notNull(),
    soldAt: timestamp("sold_at", { withTimezone: true }).notNull(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    ownerIdx: index("lead_overrides_owner_idx").on(t.ownerUserId, t.soldAt),
    leadTeamUnique: uniqueIndex("lead_overrides_lead_team_unique").on(t.leadId, t.teamId),
  }),
);

export type Team = typeof teams.$inferSelect;
export type TeamMember = typeof teamMembers.$inferSelect;
export type TeamInvitation = typeof teamInvitations.$inferSelect;
export type LeadOverride = typeof leadOverrides.$inferSelect;
