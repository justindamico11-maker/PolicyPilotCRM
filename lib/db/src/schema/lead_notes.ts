import { pgTable, text, timestamp, serial } from "drizzle-orm/pg-core";

export const leadNotes = pgTable("lead_notes", {
  id: serial("id").primaryKey(),
  leadId: text("lead_id").notNull(),
  authorUserId: text("author_user_id").notNull(),
  authorEmail: text("author_email").notNull(),
  content: text("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export type LeadNote = typeof leadNotes.$inferSelect;
export type InsertLeadNote = typeof leadNotes.$inferInsert;
