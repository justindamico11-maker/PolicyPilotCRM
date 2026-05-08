import { pgTable, serial, text, integer, timestamp, index } from "drizzle-orm/pg-core";

/**
 * In-app notifications shown in the sidebar bell. We create one row per
 * recipient (so a note that mentions three teammates produces three rows).
 *
 * `type` discriminates the source:
 *   - "mention": someone tagged you in a lead note (`noteId` set)
 *   - "sms_in":  one of your leads replied via SMS (`leadId` set)
 *
 * `readAt` is null until the user opens the dropdown and we mark it read,
 * which is what drives the unread count badge.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    /** Clerk user id of the recipient. */
    userId: text("user_id").notNull(),
    type: text("type", { enum: ["mention", "sms_in", "task_due"] }).notNull(),
    leadId: text("lead_id"),
    noteId: integer("note_id"),
    title: text("title").default("").notNull(),
    body: text("body").default("").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    userCreatedIdx: index("notifications_user_created_idx").on(t.userId, t.createdAt),
    userUnreadIdx: index("notifications_user_unread_idx").on(t.userId, t.readAt),
  }),
);

export type Notification = typeof notifications.$inferSelect;
export type InsertNotification = typeof notifications.$inferInsert;
