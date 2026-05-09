import { boolean, integer, pgTable, text, timestamp, index } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const leadTasks = pgTable(
  "lead_tasks",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    leadId: text("lead_id").notNull(),
    title: text("title").notNull(),
    // Activity kind: "call" | "text" | "email" | "appointment". Drives the
    // icon shown in the follow-up list and which composer the agent might
    // open from the row in future iterations. Defaults to "call" so older
    // rows render sensibly.
    kind: text("kind").default("call").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    notifyMinutesBefore: integer("notify_minutes_before").default(15).notNull(),
    // Optional list of additional Clerk userIds to notify when this task's
    // reminder window opens. The owning user is always notified; this just
    // fans out to teammates the agent tagged at create time.
    notifyUserIds: text("notify_user_ids").array().default(sql`ARRAY[]::text[]`).notNull(),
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
