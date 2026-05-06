import { pgTable, text, timestamp, index, integer } from "drizzle-orm/pg-core";
import { randomUUID } from "crypto";

export const savedLinks = pgTable(
  "saved_links",
  {
    id: text("id").primaryKey().$defaultFn(() => randomUUID()),
    clerkUserId: text("clerk_user_id").notNull(),
    title: text("title").notNull(),
    url: text("url").notNull(),
    description: text("description").default("").notNull(),
    /** "general" (default) or "carrier" — used to group links into sections. */
    category: text("category").default("general").notNull(),
    position: integer("position").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    userIdx: index("saved_links_user_idx").on(t.clerkUserId),
  }),
);

export type SavedLink = typeof savedLinks.$inferSelect;
export type NewSavedLink = typeof savedLinks.$inferInsert;
