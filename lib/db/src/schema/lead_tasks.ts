import { boolean, integer, pgTable, text, timestamp, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const leadTasks = pgTable(
  "lead_tasks",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    leadId: text("lead_id").notNull(),
    title: text("title").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    notifyMinutesBefore: integer("notify_minutes_before").default(15).notNull(),
    notificationSent: boolean("notification_sent").default(false).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    leadIdx: index("lead_tasks_lead_idx").on(t.leadId),
    userDueIdx: index("lead_tasks_user_due_idx").on(t.userId, t.dueAt),
  }),
);

export const insertLeadTaskSchema = createInsertSchema(leadTasks).omit({ createdAt: true });

export type LeadTask = typeof leadTasks.$inferSelect;
export type InsertLeadTask = z.infer<typeof insertLeadTaskSchema>;
