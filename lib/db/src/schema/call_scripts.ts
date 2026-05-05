import { pgTable, text, timestamp, index } from "drizzle-orm/pg-core";

export const callScripts = pgTable(
  "call_scripts",
  {
    id: text("id").primaryKey(),
    ownerUserId: text("owner_user_id").notNull(),
    teamId: text("team_id"),
    name: text("name").notNull(),
    content: text("content").default("").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    ownerIdx: index("call_scripts_owner_idx").on(t.ownerUserId),
    teamIdx: index("call_scripts_team_idx").on(t.teamId),
  }),
);

export type CallScript = typeof callScripts.$inferSelect;
