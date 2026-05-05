import { integer, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

/**
 * Per-user, per-week record of how much the agent spent acquiring
 * leads (Facebook ads, lead-vendor invoice, mailers, etc). Drives the
 * "Lead Spend This Week" card on the home dashboard, which divides
 * spend by the number of leads added during the same week to compute
 * cost-per-lead.
 *
 * `weekStart` is stored as a UTC timestamp at Monday 00:00 of the
 * agent's local ISO week (the same boundary the rest of the dashboard
 * uses) so equality lookups are trivial. The unique index on
 * (userId, weekStart) makes the API a simple upsert.
 */
export const leadSpend = pgTable(
  "lead_spend",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    weekStart: timestamp("week_start", { withTimezone: true }).notNull(),
    amountCents: integer("amount_cents").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    userWeekUnique: uniqueIndex("lead_spend_user_week_unique").on(t.userId, t.weekStart),
  }),
);

export type LeadSpend = typeof leadSpend.$inferSelect;
export type InsertLeadSpend = typeof leadSpend.$inferInsert;
