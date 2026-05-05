import { pgTable, integer, text, timestamp, serial, uniqueIndex, index } from "drizzle-orm/pg-core";
import { leadNotes } from "./lead_notes";

/**
 * @-mention links: when a note tags a teammate, we record one row here per
 * tagged user. Stored as a separate join table (rather than baked into the
 * note's text) so we can query "notes that mention me", show notification
 * dots, and render mention chips with the live current name even if the
 * teammate later changes it.
 */
export const noteMentions = pgTable(
  "note_mentions",
  {
    id: serial("id").primaryKey(),
    noteId: integer("note_id")
      .notNull()
      .references(() => leadNotes.id, { onDelete: "cascade" }),
    /** Clerk user id of the mentioned teammate. */
    mentionedUserId: text("mentioned_user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    noteUserUnique: uniqueIndex("note_mentions_note_user_unique").on(t.noteId, t.mentionedUserId),
    mentionedIdx: index("note_mentions_mentioned_idx").on(t.mentionedUserId),
  }),
);

export type NoteMention = typeof noteMentions.$inferSelect;
export type InsertNoteMention = typeof noteMentions.$inferInsert;
