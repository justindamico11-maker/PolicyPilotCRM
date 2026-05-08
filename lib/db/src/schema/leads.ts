import { boolean, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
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
 *  whether the lead went sold, dead, cancelled, or is actively being worked.
 *  `cancelled` represents a previously-sold policy that fell off (chargeback /
 *  cancellation) and is tracked separately so the dashboard can subtract its
 *  annual premium from sold totals. */
export const LEAD_STATUSES = ["sold", "in_progress", "dead", "cancelled"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

/** Underwriting / policy lifecycle label that lives alongside `status`.
 *  Tracks where a sold application sits with the carrier — Underwriting
 *  while paperwork is in review, Approved once the carrier signs off,
 *  Issued Paid once the first premium clears, Denied if the carrier
 *  rejects the application, and Cancelled if a previously-issued policy
 *  falls off. Nullable because most leads never reach a stage where this
 *  applies. */
export const LEAD_POLICY_STATUSES = [
  "issued_paid",
  "approved",
  "underwriting",
  "denied",
  "cancelled",
] as const;
export type LeadPolicyStatus = (typeof LEAD_POLICY_STATUSES)[number];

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
  // Carrier-side policy lifecycle label. See LEAD_POLICY_STATUSES.
  policyStatus: text("policy_status").$type<LeadPolicyStatus>(),
  notes: text("notes").default("").notNull(),
  isContact: boolean("is_contact").default(false).notNull(),
  smsSent: boolean("sms_sent").default(false).notNull(),
  called: boolean("called").default(false).notNull(),

  // ── Customer details ─────────────────────────────────────────────
  middleName: text("middle_name").default("").notNull(),
  dateOfBirth: text("date_of_birth").default("").notNull(),
  // Free-text age — kept independent of dateOfBirth because spreadsheet
  // imports often record "age at the time of sale" without a DOB, and we
  // don't want to fabricate a birthday from an age figure.
  age: text("age").default("").notNull(),
  email: text("email").default("").notNull(),
  secondaryPhone: text("secondary_phone").default("").notNull(),
  gender: text("gender").default("").notNull(),
  maritalStatus: text("marital_status").default("").notNull(),
  occupation: text("occupation").default("").notNull(),
  employer: text("employer").default("").notNull(),
  annualIncome: text("annual_income").default("").notNull(),
  ssnLast4: text("ssn_last4").default("").notNull(),
  // Full SSN — stored as plain text, masked in the UI to show only last 4
  // until the agent actively clicks to reveal/edit it.
  ssn: text("ssn").default("").notNull(),

  // ── Beneficiary ──────────────────────────────────────────────────
  beneficiaryName: text("beneficiary_name").default("").notNull(),
  beneficiaryRelationship: text("beneficiary_relationship").default("").notNull(),
  beneficiaryDob: text("beneficiary_dob").default("").notNull(),

  // ── Current insurance (what the lead already has, if anything) ───
  // These describe coverage the lead is *currently* paying for with
  // another carrier — separate from the policy fields below, which
  // describe the policy we're selling/wrote for them. Used during the
  // call to gauge whether a switch makes sense and to compare premiums.
  // `hasCurrentInsurance` is a free-text "yes" / "no" / "" tri-state so
  // it plays nicely with the existing SelectField pattern (and matches
  // the rest of the lead's all-text columns).
  hasCurrentInsurance: text("has_current_insurance").default("").notNull(),
  currentInsuranceCarrier: text("current_insurance_carrier").default("").notNull(),
  currentInsuranceType: text("current_insurance_type").default("").notNull(),
  currentInsuranceMonthlyPayment: text("current_insurance_monthly_payment").default("").notNull(),
  currentInsuranceAnnualPremium: text("current_insurance_annual_premium").default("").notNull(),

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

  // ── Driver's license ─────────────────────────────────────────────
  driversLicenseNumber: text("drivers_license_number").default("").notNull(),
  driversLicenseState: text("drivers_license_state").default("").notNull(),
  driversLicenseStatus: text("drivers_license_status").default("").notNull(),
  driversLicenseIssueDate: text("drivers_license_issue_date").default("").notNull(),
  driversLicenseExpirationDate: text("drivers_license_expiration_date").default("").notNull(),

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

  // ── Sales tracking ───────────────────────────────────────────────
  // Annual premium in whole cents — typed integer so the dashboard can
  // SUM accurately without parsing free-text. `premiumAmount` above is the
  // free-text raw policy entry; `annualPremiumCents` is the normalized
  // figure used by reports.
  annualPremiumCents: integer("annual_premium_cents"),
  // Set when the lead is marked sold; cleared when un-marked. Used by the
  // dashboard's day/week/month roll-ups.
  soldAt: timestamp("sold_at", { withTimezone: true }),
  // Set when a previously sold policy is cancelled. Kept independent of
  // soldAt so the dashboard can show both totals and the net.
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),

  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const insertLeadSchema = createInsertSchema(leads).omit({ createdAt: true, updatedAt: true });
export const updateLeadSchema = insertLeadSchema.partial();

export type Lead = typeof leads.$inferSelect;
export type InsertLead = z.infer<typeof insertLeadSchema>;
