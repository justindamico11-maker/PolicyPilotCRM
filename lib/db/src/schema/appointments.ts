import { boolean, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const appointments = pgTable("appointments", {
  id: text("id").primaryKey(),
  userId: text("user_id"),
  leadId: text("lead_id").notNull(),
  leadName: text("lead_name").notNull(),
  phone: text("phone").notNull(),
  address: text("address").default("").notNull(),
  date: text("date").notNull(),
  notes: text("notes").default("").notNull(),
  agentPhone: text("agent_phone").notNull(),
  // Optional meeting URL (Zoom / Google Meet / custom). Surfaced as a
  // clickable link on the appointment row and pushed to Google Calendar
  // so the same link is present on both sides.
  meetingLink: text("meeting_link").default("").notNull(),
  // When set, the agent has manually checked the appointment off as
  // done. Stays nullable so we can also use it as a sort key
  // ("completed at 3:14pm yesterday") for activity timelines.
  completedAt: timestamp("completed_at", { withTimezone: true }),
  reminderSent24h: boolean("reminder_sent_24h").default(false).notNull(),
  reminderSent1h: boolean("reminder_sent_1h").default(false).notNull(),
  // Google Calendar sync — googleEventId is set once we've successfully
  // pushed this appointment to the connected Google Calendar so we can
  // PATCH/DELETE the same event later instead of creating duplicates.
  googleEventId: text("google_event_id"),
  googleSyncedAt: timestamp("google_synced_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Per-agent Google Calendar OAuth state.
 *
 * One row per Clerk `userId` who has signed in with Google. We store
 * the long-lived `refreshToken` (only Google ever sees it again) plus
 * the most recent short-lived `accessToken` so we don't have to round-
 * trip a refresh on every API call. `syncToken` is the incremental
 * sync cursor — saved on each successful pull so the next poll only
 * fetches deltas.
 *
 * Disconnecting an agent simply deletes their row (and we revoke at
 * Google for good measure).
 */
export const userGoogleCalendar = pgTable("user_google_calendar", {
  userId: text("user_id").primaryKey(),
  refreshToken: text("refresh_token").notNull(),
  accessToken: text("access_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  calendarEmail: text("calendar_email"),
  syncToken: text("sync_token"),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  connectedAt: timestamp("connected_at", { withTimezone: true }).defaultNow().notNull(),
});

export const insertAppointmentSchema = createInsertSchema(appointments).omit({ createdAt: true });

export type Appointment = typeof appointments.$inferSelect;
export type InsertAppointment = z.infer<typeof insertAppointmentSchema>;
