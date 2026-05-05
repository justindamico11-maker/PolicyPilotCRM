import { boolean, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const ACTIVITY_TYPES = [
  "call_out",
  "call_in",
  "sms_out",
  "sms_in",
  // Logged whenever an agent flips the colored Sold/Dead/In-Progress label
  // on a lead. `content` carries the new value (e.g. "sold", "cleared").
  "status_change",
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const leadActivity = pgTable("lead_activity", {
  id: serial("id").primaryKey(),
  leadId: text("lead_id").notNull(),
  userId: text("user_id"),
  type: text("type").notNull().$type<ActivityType>(),
  content: text("content"),
  fromPhone: text("from_phone"),
  success: boolean("success").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export type LeadActivity = typeof leadActivity.$inferSelect;
export type InsertLeadActivity = typeof leadActivity.$inferInsert;
