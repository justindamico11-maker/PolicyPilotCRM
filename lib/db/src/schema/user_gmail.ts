import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Per-agent Gmail OAuth state. One row per Clerk userId who has signed
 * in with their Google account and granted gmail.readonly. We keep the
 * long-lived refresh token (only Google ever sees it again) plus the
 * short-lived access token so we don't have to refresh on every call.
 *
 * Disconnecting an agent simply deletes their row (and we revoke at
 * Google for good measure).
 */
export const userGmail = pgTable("user_gmail", {
  userId: text("user_id").primaryKey(),
  refreshToken: text("refresh_token").notNull(),
  accessToken: text("access_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  email: text("email"),
  connectedAt: timestamp("connected_at", { withTimezone: true }).defaultNow().notNull(),
});

export type UserGmail = typeof userGmail.$inferSelect;
