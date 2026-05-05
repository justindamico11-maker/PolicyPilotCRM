import { boolean, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const LEAD_STAGES = [
  "New Lead",
  "Contacted",
  "Appt Set",
  "Presented",
  "Closed Won",
  "Not Interested",
] as const;

export type LeadStage = (typeof LEAD_STAGES)[number];

export const leads = pgTable("leads", {
  id: text("id").primaryKey(),
  userId: text("user_id"),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  address: text("address").default("").notNull(),
  mortgageCompany: text("mortgage_company").default("").notNull(),
  loanAmount: text("loan_amount").default("").notNull(),
  stage: text("stage").$type<LeadStage>().default("New Lead").notNull(),
  notes: text("notes").default("").notNull(),
  isContact: boolean("is_contact").default(false).notNull(),
  smsSent: boolean("sms_sent").default(false).notNull(),
  called: boolean("called").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const insertLeadSchema = createInsertSchema(leads).omit({ createdAt: true, updatedAt: true });
export const updateLeadSchema = insertLeadSchema.partial();

export type Lead = typeof leads.$inferSelect;
export type InsertLead = z.infer<typeof insertLeadSchema>;
