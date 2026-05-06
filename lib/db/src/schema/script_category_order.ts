import { pgTable, text, integer, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

/**
 * Per-user ordering of the top-level "main script" tabs on the Scripts
 * page (Fresh Call, Aged Lead, custom categories, etc.). Each row pins a
 * single (userId, category) to a sortOrder int — the UI sorts by this
 * ascending and falls back to the built-in default order for categories
 * with no row.
 */
export const scriptCategoryOrder = pgTable(
  "script_category_order",
  {
    userId: text("user_id").notNull(),
    category: text("category").notNull(),
    sortOrder: integer("sort_order").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    userCategoryUnique: uniqueIndex("script_category_order_user_cat_unique").on(
      t.userId,
      t.category,
    ),
  }),
);

export type ScriptCategoryOrderRow = typeof scriptCategoryOrder.$inferSelect;
