import { pgTable, text } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const templates = pgTable("templates", {
  id: text("id").primaryKey().default("singleton"),
  agentPhone: text("agent_phone"),
  initialOutreach: text("initial_outreach").notNull().default(
    "Hi {{name}}, this is {{agent}} with MortgageShield. I noticed your mortgage with {{company}} and wanted to reach out about protecting your family's home. Can we chat for a few minutes?"
  ),
  followUp: text("follow_up").notNull().default(
    "Hi {{name}}, just following up from my earlier message. I have some information about mortgage protection that could really help your family. When is a good time to connect?"
  ),
  appointmentReminder: text("appointment_reminder").notNull().default(
    "Hi {{name}}, this is a reminder about our appointment tomorrow at {{time}}. I'll be at {{address}}. Looking forward to meeting you!"
  ),
  appointmentConfirmation: text("appointment_confirmation").notNull().default(
    "Hi {{name}}, your appointment is confirmed for {{date}} at {{address}}. See you then!"
  ),
});

export const insertTemplateSchema = createInsertSchema(templates).omit({ id: true });

export type Templates = typeof templates.$inferSelect;
export type InsertTemplates = z.infer<typeof insertTemplateSchema>;
