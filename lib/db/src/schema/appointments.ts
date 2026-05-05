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
 * Singleton-style table that holds the incremental sync token for the
 * connected Google Calendar. We poll Google every few minutes and use
 * this token so we only fetch *changes* since the last poll instead of
 * re-downloading the entire calendar every time.
 *
 * One row per (calendarId) — we always operate on `primary` for v1, but
 * the schema is ready for multi-calendar support.
 */
export const googleCalendarState = pgTable("google_calendar_state", {
  calendarId: text("calendar_id").primaryKey(),
  syncToken: text("sync_token"),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  // Which Replit/Clerk userId "owns" appointments pulled from Google
  // (rows that don't already exist in the CRM). Defaults to the first
  // agent who hits the connect endpoint.
  ownerUserId: text("owner_user_id"),
});

export const insertAppointmentSchema = createInsertSchema(appointments).omit({ createdAt: true });

export type Appointment = typeof appointments.$inferSelect;
export type InsertAppointment = z.infer<typeof insertAppointmentSchema>;
