import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { leads } from "./leads";

/**
 * One row per diagnosed medical condition for a lead.
 * Stores the condition name, when it was diagnosed, and optional notes.
 * Separate from the free-text `medicalConditions` column on leads (kept
 * for backward compat / catch-all notes).
 */
export const leadMedicalConditions = pgTable("lead_medical_conditions", {
  id: text("id").primaryKey(),
  leadId: text("lead_id")
    .notNull()
    .references(() => leads.id, { onDelete: "cascade" }),
  conditionName: text("condition_name").default("").notNull(),
  diagnosisDate: text("diagnosis_date").default("").notNull(),
  notes: text("notes").default("").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export type LeadMedicalCondition = typeof leadMedicalConditions.$inferSelect;
export type InsertLeadMedicalCondition = typeof leadMedicalConditions.$inferInsert;
