import { useState, useEffect } from "react";
import { ChevronDown, Save, User, Heart, FileText, Stethoscope, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  customFetch,
  getGetLeadQueryKey,
  getListLeadsQueryKey,
} from "@workspace/api-client-react";

type AnyRecord = Record<string, unknown>;

const FIELDS = {
  customer: [
    "dateOfBirth",
    "email",
    "secondaryPhone",
    "gender",
    "maritalStatus",
    "occupation",
    "employer",
    "annualIncome",
    "ssnLast4",
  ],
  beneficiary: ["beneficiaryName", "beneficiaryRelationship", "beneficiaryDob"],
  currentInsurance: [
    "hasCurrentInsurance",
    "currentInsuranceCarrier",
    "currentInsuranceType",
    "currentInsuranceMonthlyPayment",
    "currentInsuranceAnnualPremium",
  ],
  policy: [
    "policyNumber",
    "carrier",
    "productType",
    "coverageAmount",
    "premiumAmount",
    "premiumFrequency",
    "effectiveDate",
    "expirationDate",
    "applicationDate",
  ],
  health: [
    "height",
    "weight",
    "tobaccoUse",
    "medicalConditions",
    "medications",
    "priorSurgeries",
    "familyMedicalHistory",
    "doctorName",
    "doctorPhone",
    "lastPhysicalDate",
  ],
} as const;

const ALL_FIELDS = [
  ...FIELDS.customer,
  ...FIELDS.beneficiary,
  ...FIELDS.currentInsurance,
  ...FIELDS.policy,
  ...FIELDS.health,
] as const;

function getStr(obj: AnyRecord, key: string): string {
  const v = obj[key];
  return typeof v === "string" ? v : "";
}

/**
 * Compute age in years from a free-form date-of-birth string. Returns
 * null if the string is empty, unparseable, or outside a sane range
 * (so callers can simply render nothing for missing/bad data).
 */
function ageFromDob(dob: string): number | null {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age > 0 && age < 130 ? age : null;
}

function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  /** Optional small text rendered right of the label (e.g. computed age). */
  hint?: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <Label className="text-xs text-muted-foreground">{label}</Label>
        {hint ? (
          <span className="text-[11px] font-medium text-foreground tabular-nums">
            {hint}
          </span>
        ) : null}
      </div>
      {children}
    </div>
  );
}

function Section({
  title,
  icon: Icon,
  children,
  defaultOpen = false,
  filledCount,
  totalCount,
}: {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
  defaultOpen?: boolean;
  filledCount: number;
  totalCount: number;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="bg-white border rounded-xl mb-4 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between p-4 hover:bg-muted/30 transition-colors"
      >
        <div className="flex items-center gap-2">
          <Icon className="w-4 h-4 text-primary" />
          <h3 className="text-sm font-semibold text-foreground uppercase tracking-wide">
            {title}
          </h3>
          {filledCount > 0 && (
            <span className="text-xs text-muted-foreground">
              ({filledCount}/{totalCount})
            </span>
          )}
        </div>
        <ChevronDown
          className={`w-4 h-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && <div className="px-4 pb-4 border-t pt-4">{children}</div>}
    </div>
  );
}

export default function InsurancePolicyEditor({ lead }: { lead: AnyRecord }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const leadId = String(lead.id);

  const [edits, setEdits] = useState<Record<string, string>>({});

  // When lead refetches, drop stale unsaved edits for fields that match server
  useEffect(() => {
    setEdits((current) => {
      const next: Record<string, string> = {};
      for (const [k, v] of Object.entries(current)) {
        if (getStr(lead, k) !== v) next[k] = v;
      }
      return next;
    });
  }, [lead]);

  const get = (key: string) =>
    edits[key] !== undefined ? edits[key] : getStr(lead, key);

  const set = (key: string, value: string) =>
    setEdits((prev) => ({ ...prev, [key]: value }));

  const save = useMutation({
    mutationFn: (sectionKeys: readonly string[]) => {
      const body: Record<string, string> = {};
      for (const k of sectionKeys) {
        if (edits[k] !== undefined && edits[k] !== getStr(lead, k)) {
          body[k] = edits[k];
        }
      }
      return customFetch(`/api/leads/${leadId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    },
    onSuccess: (_d, sectionKeys) => {
      toast({ title: "Saved" });
      // Drop saved fields from edits
      setEdits((prev) => {
        const next = { ...prev };
        for (const k of sectionKeys) delete next[k];
        return next;
      });
      qc.invalidateQueries({ queryKey: getGetLeadQueryKey(leadId) });
      qc.invalidateQueries({ queryKey: getListLeadsQueryKey() });
    },
    onError: () =>
      toast({ title: "Failed to save", variant: "destructive" }),
  });

  const dirtyIn = (keys: readonly string[]) =>
    keys.some((k) => edits[k] !== undefined && edits[k] !== getStr(lead, k));

  const filledCount = (keys: readonly string[]) =>
    keys.filter((k) => get(k).trim() !== "").length;

  // Quick textual input
  const TextInput = ({ name, placeholder }: { name: string; placeholder?: string }) => (
    <Input
      value={get(name)}
      onChange={(e) => set(name, e.target.value)}
      placeholder={placeholder}
    />
  );

  const DateInput = ({ name }: { name: string }) => (
    <Input
      type="date"
      value={get(name)}
      onChange={(e) => set(name, e.target.value)}
    />
  );

  const TextArea = ({ name, placeholder, rows = 3 }: { name: string; placeholder?: string; rows?: number }) => (
    <Textarea
      rows={rows}
      value={get(name)}
      onChange={(e) => set(name, e.target.value)}
      placeholder={placeholder}
      className="resize-none text-sm"
    />
  );

  const SelectField = ({
    name,
    options,
    placeholder = "Select...",
  }: {
    name: string;
    options: readonly string[];
    placeholder?: string;
  }) => (
    <Select
      value={get(name) || "__none__"}
      onValueChange={(v) => set(name, v === "__none__" ? "" : v)}
    >
      <SelectTrigger>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="__none__">—</SelectItem>
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const SaveButton = ({ keys }: { keys: readonly string[] }) =>
    dirtyIn(keys) ? (
      <Button
        size="sm"
        className="mt-4"
        onClick={() => save.mutate(keys)}
        disabled={save.isPending}
      >
        <Save className="w-3 h-3 mr-1" />
        {save.isPending ? "Saving..." : "Save changes"}
      </Button>
    ) : null;

  // Keep at least one section open by default if any data is filled in it
  const hasAnyData = filledCount(ALL_FIELDS) > 0;

  return (
    <>
      {/* Customer Details */}
      <Section
        title="Customer Details"
        icon={User}
        defaultOpen={!hasAnyData || filledCount(FIELDS.customer) > 0}
        filledCount={filledCount(FIELDS.customer)}
        totalCount={FIELDS.customer.length}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field
            label="Date of Birth"
            hint={(() => {
              const a = ageFromDob(get("dateOfBirth"));
              return a !== null ? `Age ${a}` : null;
            })()}
          >
            <DateInput name="dateOfBirth" />
          </Field>
          <Field label="Email"><TextInput name="email" placeholder="email@example.com" /></Field>
          <Field label="Secondary Phone"><TextInput name="secondaryPhone" placeholder="+1 555 000 0000" /></Field>
          <Field label="Gender">
            <SelectField
              name="gender"
              options={["Male", "Female", "Non-binary", "Prefer not to say"]}
            />
          </Field>
          <Field label="Marital Status">
            <SelectField
              name="maritalStatus"
              options={["Single", "Married", "Divorced", "Widowed", "Separated", "Domestic Partner"]}
            />
          </Field>
          <Field label="Occupation"><TextInput name="occupation" /></Field>
          <Field label="Employer"><TextInput name="employer" /></Field>
          <Field label="Annual Income"><TextInput name="annualIncome" placeholder="$0" /></Field>
          <Field label="SSN (last 4)"><TextInput name="ssnLast4" placeholder="XXXX" /></Field>
        </div>
        <SaveButton keys={FIELDS.customer} />
      </Section>

      {/* Beneficiary */}
      <Section
        title="Beneficiary"
        icon={Heart}
        filledCount={filledCount(FIELDS.beneficiary)}
        totalCount={FIELDS.beneficiary.length}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Full Name"><TextInput name="beneficiaryName" /></Field>
          <Field label="Relationship">
            <SelectField
              name="beneficiaryRelationship"
              options={["Spouse", "Child", "Parent", "Sibling", "Domestic Partner", "Estate", "Trust", "Other"]}
            />
          </Field>
          <Field
            label="Date of Birth"
            hint={(() => {
              const a = ageFromDob(get("beneficiaryDob"));
              return a !== null ? `Age ${a}` : null;
            })()}
          >
            <DateInput name="beneficiaryDob" />
          </Field>
        </div>
        <SaveButton keys={FIELDS.beneficiary} />
      </Section>

      {/* Current Insurance — what the lead already has, separate
          from the policy we're selling them. Carrier / monthly /
          annual fields only render when "Has Current Insurance" is
          set to "Yes" so the form stays compact for the common case
          where the lead is uninsured. */}
      <Section
        title="Current Insurance"
        icon={ShieldCheck}
        filledCount={filledCount(FIELDS.currentInsurance)}
        totalCount={FIELDS.currentInsurance.length}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Has Current Insurance">
            <SelectField
              name="hasCurrentInsurance"
              options={["Yes", "No"]}
            />
          </Field>
          {get("hasCurrentInsurance") === "Yes" && (
            <>
              <Field label="Insurance Company">
                <TextInput
                  name="currentInsuranceCarrier"
                  placeholder="e.g., State Farm"
                />
              </Field>
              <Field label="Policy Type">
                <SelectField
                  name="currentInsuranceType"
                  options={[
                    "Term Life",
                    "Whole Life",
                    "Universal Life",
                    "Indexed Universal Life",
                    "Variable Life",
                    "Final Expense",
                    "Mortgage Protection",
                    "Accidental Death",
                    "Group / Employer",
                    "Other",
                  ]}
                />
              </Field>
              <Field label="Monthly Payment">
                <Input
                  value={get("currentInsuranceMonthlyPayment")}
                  onChange={(e) => {
                    const v = e.target.value;
                    set("currentInsuranceMonthlyPayment", v);
                    // Auto-fill the Annual Premium (= monthly × 12)
                    // so the agent doesn't have to math during a call.
                    // Empty input clears annual; unparseable input is
                    // left alone so a half-typed value (e.g. "$") doesn't
                    // wipe a previously computed annual.
                    if (v.trim() === "") {
                      set("currentInsuranceAnnualPremium", "");
                      return;
                    }
                    const n = parseFloat(v.replace(/[^\d.]/g, ""));
                    if (!Number.isNaN(n)) {
                      const annual = n * 12;
                      set(
                        "currentInsuranceAnnualPremium",
                        "$" +
                          annual.toLocaleString("en-US", {
                            maximumFractionDigits: 2,
                          }),
                      );
                    }
                  }}
                  placeholder="$0"
                />
              </Field>
              <Field label="Annual Premium">
                <TextInput
                  name="currentInsuranceAnnualPremium"
                  placeholder="$0"
                />
              </Field>
            </>
          )}
        </div>
        <SaveButton keys={FIELDS.currentInsurance} />
      </Section>

      {/* Policy Info */}
      <Section
        title="Policy Information"
        icon={FileText}
        filledCount={filledCount(FIELDS.policy)}
        totalCount={FIELDS.policy.length}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Policy Number"><TextInput name="policyNumber" /></Field>
          <Field label="Carrier"><TextInput name="carrier" placeholder="e.g., MetLife" /></Field>
          <Field label="Product Type">
            <SelectField
              name="productType"
              options={[
                "Term Life",
                "Whole Life",
                "Universal Life",
                "Indexed Universal Life",
                "Variable Life",
                "Final Expense",
                "Mortgage Protection",
                "Accidental Death",
                "Other",
              ]}
            />
          </Field>
          <Field label="Coverage Amount"><TextInput name="coverageAmount" placeholder="$0" /></Field>
          <Field label="Premium Amount"><TextInput name="premiumAmount" placeholder="$0" /></Field>
          <Field label="Premium Frequency">
            <SelectField
              name="premiumFrequency"
              options={["Monthly", "Quarterly", "Semi-Annual", "Annual", "Single Pay"]}
            />
          </Field>
          <Field label="Application Date"><DateInput name="applicationDate" /></Field>
          <Field label="Effective Date"><DateInput name="effectiveDate" /></Field>
          <Field label="Expiration Date"><DateInput name="expirationDate" /></Field>
        </div>
        <SaveButton keys={FIELDS.policy} />
      </Section>

      {/* Health & Medical */}
      <Section
        title="Health & Medical"
        icon={Stethoscope}
        filledCount={filledCount(FIELDS.health)}
        totalCount={FIELDS.health.length}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Height"><TextInput name="height" placeholder={`e.g., 5'10"`} /></Field>
          <Field label="Weight (lbs)"><TextInput name="weight" placeholder="e.g., 175" /></Field>
          <Field label="Tobacco Use">
            <SelectField
              name="tobaccoUse"
              options={["Never", "Former (>12 mo)", "Former (<12 mo)", "Current"]}
            />
          </Field>
          <Field label="Last Physical Date"><DateInput name="lastPhysicalDate" /></Field>
          <Field label="Doctor Name"><TextInput name="doctorName" /></Field>
          <Field label="Doctor Phone"><TextInput name="doctorPhone" placeholder="+1 555 000 0000" /></Field>
        </div>
        <div className="grid grid-cols-1 gap-3 mt-3">
          <Field label="Medical Conditions">
            <TextArea name="medicalConditions" placeholder="Diabetes, high blood pressure, etc." />
          </Field>
          <Field label="Current Medications">
            <TextArea name="medications" placeholder="Name, dosage, frequency" />
          </Field>
          <Field label="Prior Surgeries / Hospitalizations">
            <TextArea name="priorSurgeries" placeholder="Type, year" />
          </Field>
          <Field label="Family Medical History">
            <TextArea
              name="familyMedicalHistory"
              placeholder="Heart disease, cancer, stroke, etc. — relation and age of onset"
            />
          </Field>
        </div>
        <SaveButton keys={FIELDS.health} />
      </Section>
    </>
  );
}
