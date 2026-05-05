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

export const LEAD_FRESHNESS = ["fresh", "aged"] as const;
export type LeadFreshness = (typeof LEAD_FRESHNESS)[number];

/** Outcome label that lives next to the pipeline stage. Nullable because a
 *  brand-new lead has no outcome yet — agents only flip this once they know
 *  whether the lead went sold, dead, or is actively being worked. */
export const LEAD_STATUSES = ["sold", "in_progress", "dead"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const leads = pgTable("leads", {
  id: text("id").primaryKey(),
  userId: text("user_id"),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  address: text("address").default("").notNull(),
  mortgageCompany: text("mortgage_company").default("").notNull(),
  loanAmount: text("loan_amount").default("").notNull(),
  stage: text("stage").$type<LeadStage>().default("New Lead").notNull(),
  freshness: text("freshness").$type<LeadFreshness>().default("fresh").notNull(),
  // Nullable color-coded outcome label (sold/in_progress/dead). Tracked
  // separately from `stage` because it represents a deliberate agent
  // decision, not pipeline progression — and because we want to be able to
  // un-set it (toggle off) without losing the pipeline position.
  status: text("status").$type<LeadStatus>(),
  notes: text("notes").default("").notNull(),
  isContact: boolean("is_contact").default(false).notNull(),
  smsSent: boolean("sms_sent").default(false).notNull(),
  called: boolean("called").default(false).notNull(),

  // ── Customer details ─────────────────────────────────────────────
  dateOfBirth: text("date_of_birth").default("").notNull(),
  email: text("email").default("").notNull(),
  secondaryPhone: text("secondary_phone").default("").notNull(),
  gender: text("gender").default("").notNull(),
  maritalStatus: text("marital_status").default("").notNull(),
  occupation: text("occupation").default("").notNull(),
  employer: text("employer").default("").notNull(),
  annualIncome: text("annual_income").default("").notNull(),
  ssnLast4: text("ssn_last4").default("").notNull(),

  // ── Beneficiary ──────────────────────────────────────────────────
  beneficiaryName: text("beneficiary_name").default("").notNull(),
  beneficiaryRelationship: text("beneficiary_relationship").default("").notNull(),
  beneficiaryDob: text("beneficiary_dob").default("").notNull(),

  // ── Policy info ──────────────────────────────────────────────────
  policyNumber: text("policy_number").default("").notNull(),
  carrier: text("carrier").default("").notNull(),
  productType: text("product_type").default("").notNull(),
  coverageAmount: text("coverage_amount").default("").notNull(),
  premiumAmount: text("premium_amount").default("").notNull(),
  premiumFrequency: text("premium_frequency").default("").notNull(),
  effectiveDate: text("effective_date").default("").notNull(),
  expirationDate: text("expiration_date").default("").notNull(),
  applicationDate: text("application_date").default("").notNull(),

  // ── Health & medical ─────────────────────────────────────────────
  height: text("height").default("").notNull(),
  weight: text("weight").default("").notNull(),
  tobaccoUse: text("tobacco_use").default("").notNull(),
  medicalConditions: text("medical_conditions").default("").notNull(),
  medications: text("medications").default("").notNull(),
  priorSurgeries: text("prior_surgeries").default("").notNull(),
  familyMedicalHistory: text("family_medical_history").default("").notNull(),
  doctorName: text("doctor_name").default("").notNull(),
  doctorPhone: text("doctor_phone").default("").notNull(),
  lastPhysicalDate: text("last_physical_date").default("").notNull(),

  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const insertLeadSchema = createInsertSchema(leads).omit({ createdAt: true, updatedAt: true });
export const updateLeadSchema = insertLeadSchema.partial();

export type Lead = typeof leads.$inferSelect;
export type InsertLead = z.infer<typeof insertLeadSchema>;
