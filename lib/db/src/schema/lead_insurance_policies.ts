import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { leads } from "./leads";

/**
 * Each row represents one insurance policy the lead currently holds
 * with an existing carrier — separate from the policy we are writing
 * for them (which lives on the leads table's `carrier`/`policyNumber`
 * columns). Supports multiple carriers per lead.
 */
export const leadInsurancePolicies = pgTable("lead_insurance_policies", {
  id: text("id").primaryKey(),
  leadId: text("lead_id")
    .notNull()
    .references(() => leads.id, { onDelete: "cascade" }),
  companyName: text("company_name").default("").notNull(),
  policyType: text("policy_type").default("").notNull(),
  policyNumber: text("policy_number").default("").notNull(),
  policyStatus: text("policy_status").default("").notNull(),
  monthlyPayment: text("monthly_payment").default("").notNull(),
  annualPremium: text("annual_premium").default("").notNull(),
  dateIssued: text("date_issued").default("").notNull(),
  expirationDate: text("expiration_date").default("").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export type LeadInsurancePolicy = typeof leadInsurancePolicies.$inferSelect;
export type InsertLeadInsurancePolicy = typeof leadInsurancePolicies.$inferInsert;
