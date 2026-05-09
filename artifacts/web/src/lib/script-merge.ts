/**
 * Merge-tag substitution for call scripts.
 *
 * Scripts are authored with placeholders like `{name}`, `{first_name}`,
 * `{coverage_amount}`, etc. When the agent opens a script from a lead
 * profile we swap those tokens for the lead's actual values so they
 * can read it verbatim instead of mentally substituting on the fly.
 *
 * Supported syntaxes (case-insensitive, underscores or spaces):
 *   {name}     {{name}}     [name]     {{ first name }}
 *
 * Unknown tokens are left as-is so authors can tell at a glance which
 * fields were actually filled in.
 */

import type { UserProfile } from "@/lib/api-users";

type LeadLike = {
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  dateOfBirth?: string | null;
  mortgageCompany?: string | null;
  loanAmount?: string | null;
  carrier?: string | null;
  productType?: string | null;
  coverageAmount?: string | null;
  premiumAmount?: string | null;
  premiumFrequency?: string | null;
  policyNumber?: string | null;
  beneficiaryName?: string | null;
  beneficiaryRelationship?: string | null;
  occupation?: string | null;
  employer?: string | null;
  annualIncome?: string | null;
  gender?: string | null;
  maritalStatus?: string | null;
  hasCurrentInsurance?: string | null;
  currentInsuranceCarrier?: string | null;
  currentInsuranceMonthlyPayment?: string | null;
  tobaccoUse?: string | null;
};

function ageFromDob(dob: string | null | undefined): string {
  if (!dob) return "";
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return "";
  const today = new Date();
  let age = today.getFullYear() - d.getFullYear();
  const m = today.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < d.getDate())) age--;
  return age >= 0 && age < 130 ? String(age) : "";
}

function splitName(full: string | null | undefined): { first: string; last: string } {
  if (!full) return { first: "", last: "" };
  const parts = full.trim().split(/\s+/);
  if (parts.length === 0) return { first: "", last: "" };
  if (parts.length === 1) return { first: parts[0], last: "" };
  return { first: parts[0], last: parts.slice(1).join(" ") };
}

/**
 * Pulls just the street portion from a free-form address — drops apt/
 * suite, city, state, zip so a script can naturally read "your home on
 * {{street_name}}". e.g. "300 W Tyler St Apt 2008, Austin, TX 78701"
 * → "300 W Tyler St".
 */
function streetFromAddress(addr: string | null | undefined): string {
  if (!addr) return "";
  // Stop at the first comma — everything after is city/state/zip.
  const head = addr.split(",")[0]?.trim() ?? "";
  // Strip a trailing unit designator (apt 2008, suite 5, unit b, #4).
  return head.replace(/\s+(apt|apartment|suite|ste|unit|#)\.?\s*\S+$/i, "").trim();
}

/** Build the dictionary of merge tags → value for a given lead + agent. */
export function buildScriptMergeMap(
  lead: LeadLike,
  agent?: UserProfile | null,
): Record<string, string> {
  const { first, last } = splitName(lead.name);
  const agentName = [agent?.firstName, agent?.lastName].filter(Boolean).join(" ").trim();
  const map: Record<string, string> = {
    name: lead.name ?? "",
    full_name: lead.name ?? "",
    client_name: lead.name ?? "",
    first_name: first,
    last_name: last,

    phone: lead.phone ?? "",
    email: lead.email ?? "",
    address: lead.address ?? "",
    property_address: lead.address ?? "",
    home_address: lead.address ?? "",
    street: streetFromAddress(lead.address),
    street_name: streetFromAddress(lead.address),
    dob: lead.dateOfBirth ?? "",
    date_of_birth: lead.dateOfBirth ?? "",
    age: ageFromDob(lead.dateOfBirth),

    mortgage_company: lead.mortgageCompany ?? "",
    lender: lead.mortgageCompany ?? "",
    lender_name: lead.mortgageCompany ?? "",
    bank: lead.mortgageCompany ?? "",
    bank_name: lead.mortgageCompany ?? "",
    // Short alias used by the seeded SMS templates ("...your mortgage
    // with {{company}}..."). Resolves to the lender name.
    company: lead.mortgageCompany ?? "",
    loan_amount: lead.loanAmount ?? "",
    mortgage_amount: lead.loanAmount ?? "",
    original_loan_amount: lead.loanAmount ?? "",

    carrier: lead.carrier ?? "",
    product_type: lead.productType ?? "",
    coverage_amount: lead.coverageAmount ?? "",
    premium_amount: lead.premiumAmount ?? "",
    premium_frequency: lead.premiumFrequency ?? "",
    policy_number: lead.policyNumber ?? "",

    beneficiary_name: lead.beneficiaryName ?? "",
    beneficiary: lead.beneficiaryName ?? "",
    beneficiary_relationship: lead.beneficiaryRelationship ?? "",
    // AI-friendly short aliases — these match the suggestions our
    // script-splitter prompt gives authors and the camelCase tokens
    // baked into the seed scripts.
    coverage: lead.coverageAmount ?? "",
    premium: lead.premiumAmount ?? "",

    occupation: lead.occupation ?? "",
    employer: lead.employer ?? "",
    annual_income: lead.annualIncome ?? "",
    gender: lead.gender ?? "",
    marital_status: lead.maritalStatus ?? "",
    tobacco_use: lead.tobaccoUse ?? "",

    has_current_insurance: lead.hasCurrentInsurance ?? "",
    current_carrier: lead.currentInsuranceCarrier ?? "",
    current_monthly_payment: lead.currentInsuranceMonthlyPayment ?? "",

    agent_name: agentName,
    agent_first_name: agent?.firstName ?? "",
    // Short alias used by the seeded SMS templates ("...this is
    // {{agent}} with PolicyPilot...").
    agent: agentName,
    // Agents commonly write `{{company_name}}` to mean *their*
    // company. We don't store an org name today, so fall back to the
    // agent's display name — better than leaving the placeholder
    // visible mid-call. Authors can swap to {{agent_name}} if they
    // prefer.
    company_name: agentName,
  };
  return map;
}

const TOKEN_RE = /\{\{?\s*([a-zA-Z][a-zA-Z0-9 _-]*)\s*\}?\}|\[\s*([a-zA-Z][a-zA-Z0-9 _-]*)\s*\]/g;

/**
 * Normalize a token to the snake_case key used in the merge map.
 * Handles three common author styles:
 *   - snake_case      (`first_name`)
 *   - camelCase       (`firstName`, `mortgageCompany`)  ← seed-script style
 *   - "Title Case"    (`First Name`, `Mortgage Company`)
 *   - kebab-case      (`first-name`)
 */
function normalizeKey(raw: string): string {
  return raw
    .trim()
    // Insert an underscore at every camelCase boundary so `firstName`
    // becomes `first_Name` before we lowercase.
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

/**
 * Replace merge tags in `content` using the dictionary. Tokens whose
 * key is unknown OR whose value is empty are left untouched so the
 * agent can see at a glance which fields the lead is missing.
 */
export function applyScriptMerge(
  content: string | null | undefined,
  map: Record<string, string>,
): { merged: string; replaced: number; missing: string[] } {
  if (!content) return { merged: "", replaced: 0, missing: [] };
  let replaced = 0;
  const missing = new Set<string>();
  const merged = content.replace(TOKEN_RE, (full, a: string | undefined, b: string | undefined) => {
    const key = normalizeKey((a ?? b ?? "") as string);
    if (key in map) {
      const val = map[key];
      if (val && val.trim()) {
        replaced++;
        return val;
      }
      missing.add(key);
      return full;
    }
    return full;
  });
  return { merged, replaced, missing: Array.from(missing) };
}
