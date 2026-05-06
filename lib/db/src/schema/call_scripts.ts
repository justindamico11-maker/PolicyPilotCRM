import { pgTable, text, timestamp, index, boolean, integer } from "drizzle-orm/pg-core";

export const SCRIPT_CATEGORIES = [
  "general",
  "fresh_outreach",
  "aged_outreach",
  "auto_reply_system",
] as const;
export type ScriptCategory = (typeof SCRIPT_CATEGORIES)[number];

export const callScripts = pgTable(
  "call_scripts",
  {
    id: text("id").primaryKey(),
    ownerUserId: text("owner_user_id").notNull(),
    teamId: text("team_id"),
    name: text("name").notNull(),
    content: text("content").default("").notNull(),
    category: text("category").$type<ScriptCategory>().default("general").notNull(),
    // When true, this script is the agent's chosen "primary" script for its
    // category — surfaced as the default in the live-call coach picker. Only
    // one row per (owner_user_id, category) should be primary at a time;
    // enforced at the route layer rather than via a partial unique index.
    isPrimary: boolean("is_primary").default(false).notNull(),
    // Manual ordering within a (owner, category) group. Lower values
    // render first; ties fall back to createdAt. Set automatically when
    // a script is created (max+1) and updated by the reorder endpoint.
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    ownerIdx: index("call_scripts_owner_idx").on(t.ownerUserId),
    teamIdx: index("call_scripts_team_idx").on(t.teamId),
    categoryIdx: index("call_scripts_category_idx").on(t.category),
  }),
);

export type CallScript = typeof callScripts.$inferSelect;
