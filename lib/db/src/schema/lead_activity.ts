import { boolean, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const ACTIVITY_TYPES = [
  "call_out",
  "call_in",
  "sms_out",
  "sms_in",
  // Logged whenever an agent flips the colored Sold/Dead/In-Progress label
  // on a lead. `content` carries the new value (e.g. "sold", "cleared").
  "status_change",
  // Pipeline stage flip ("New Lead" → "Appt Set" etc). `content` carries
  // the new stage label.
  "stage_change",
  // Carrier-side underwriting label flip (issued_paid / approved /
  // underwriting / denied / cancelled). `content` carries the new label
  // or "cleared" when the agent untoggles it.
  "policy_status_change",
  // Logged when an agent schedules an appointment from the lead profile.
  // `content` carries the human-readable appointment date/time so the
  // timeline reads "Appointment set for Fri, May 9 · 2:30 PM".
  "appointment_set",
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

/** Outcome the agent tags on an outbound call after it ends. Used by the
 *  daily phone-call analytics on the home dashboard ("of 24 calls today,
 *  9 contacted, 11 voicemail, 3 booked appointments"). Null until the
 *  agent classifies the call. */
export const CALL_OUTCOMES = [
  "contacted",
  "voicemail",
  "no_answer",
  "appointment_set",
  "wrong_number",
] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

export const leadActivity = pgTable("lead_activity", {
  id: serial("id").primaryKey(),
  leadId: text("lead_id").notNull(),
  userId: text("user_id"),
  type: text("type").notNull().$type<ActivityType>(),
  content: text("content"),
  fromPhone: text("from_phone"),
  success: boolean("success").default(true).notNull(),
  // Only meaningful for `call_out` rows. Nullable so an unclassified
  // call doesn't get falsely counted in the dashboard breakdown.
  outcome: text("outcome").$type<CallOutcome>(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export type LeadActivity = typeof leadActivity.$inferSelect;
export type InsertLeadActivity = typeof leadActivity.$inferInsert;
