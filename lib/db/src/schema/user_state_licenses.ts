import { pgTable, serial, text, timestamp, index, unique } from "drizzle-orm/pg-core";

export const userStateLicenses = pgTable(
  "user_state_licenses",
  {
    id: serial("id").primaryKey(),
    clerkUserId: text("clerk_user_id").notNull(),
    stateAbbr: text("state_abbr").notNull(),
    stateName: text("state_name").notNull(),
    licenseNumber: text("license_number").default("").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    userIdx: index("user_state_licenses_user_idx").on(t.clerkUserId),
    uniqueUserState: unique("user_state_licenses_unique").on(t.clerkUserId, t.stateAbbr),
  }),
);

export type UserStateLicense = typeof userStateLicenses.$inferSelect;
export type InsertUserStateLicense = typeof userStateLicenses.$inferInsert;
