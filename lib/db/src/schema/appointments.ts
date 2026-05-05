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
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const insertAppointmentSchema = createInsertSchema(appointments).omit({ createdAt: true });

export type Appointment = typeof appointments.$inferSelect;
export type InsertAppointment = z.infer<typeof insertAppointmentSchema>;
