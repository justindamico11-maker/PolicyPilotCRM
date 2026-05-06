import { useState, useEffect } from "react";
import { ChevronDown, Save, User, Heart, FileText, Stethoscope, ShieldCheck, Plus, Pencil, Trash2, Check, X, CreditCard } from "lucide-react";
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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  customFetch,
  getGetLeadQueryKey,
  getListLeadsQueryKey,
} from "@workspace/api-client-react";

type AnyRecord = Record<string, unknown>;

type InsurancePolicy = {
  id: string;
  leadId: string;
  companyName: string;
  policyType: string;
  monthlyPayment: string;
  annualPremium: string;
  dateIssued: string;
  expirationDate: string;
  createdAt: string;
};

const POLICY_TYPES = [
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
] as const;

const FIELDS = {
  customer: [
    "middleName",
    "dateOfBirth",
    "email",
    "secondaryPhone",
    "gender",
    "maritalStatus",
    "occupation",
    "employer",
    "annualIncome",
    "ssn",
  ],
  beneficiary: ["beneficiaryName", "beneficiaryRelationship", "beneficiaryDob"],
  driversLicense: [
    "driversLicenseNumber",
    "driversLicenseState",
    "driversLicenseStatus",
    "driversLicenseIssueDate",
    "driversLicenseExpirationDate",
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
  ...FIELDS.driversLicense,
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
    <div className="bg-card border rounded-xl mb-4 overflow-hidden">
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

/**
 * Masked SSN input. Shows `***-**-XXXX` (last 4 visible) when idle.
 * Clicking the pencil icon switches to an editable text input with the
 * full value. Auto-formats as the agent types (XXX-XX-XXXX). Changes
 * are pushed into the parent `edits` map so the section's SaveButton
 * picks them up automatically.
 */
function SsnField({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const [editing, setEditing] = useState(false);

  /** Extract the last 4 digits of the SSN for the masked display. */
  const last4 = value.replace(/\D/g, "").slice(-4).padStart(4, "X");
  const masked = value ? `***-**-${last4}` : "";

  /** Auto-format digits as XXX-XX-XXXX while typing. */
  const handleChange = (raw: string) => {
    const digits = raw.replace(/\D/g, "").slice(0, 9);
    let formatted = digits;
    if (digits.length > 5) {
      formatted = `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`;
    } else if (digits.length > 3) {
      formatted = `${digits.slice(0, 3)}-${digits.slice(3)}`;
    }
    onChange(formatted);
  };

  if (editing) {
    return (
      <div className="flex items-center gap-2">
        <Input
          autoFocus
          value={value}
          onChange={(e) => handleChange(e.target.value)}
          placeholder="XXX-XX-XXXX"
          className="font-mono tracking-widest"
          onBlur={() => setEditing(false)}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") setEditing(false); }}
        />
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 h-9 px-3 rounded-md border bg-background text-sm">
      {masked ? (
        <span className="font-mono tracking-widest flex-1 text-foreground select-none">
          {masked}
        </span>
      ) : (
        <span className="flex-1 text-muted-foreground">Not set</span>
      )}
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="shrink-0 text-muted-foreground hover:text-foreground transition-colors"
        title="Edit SSN"
      >
        <Pencil className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

/** Empty draft state for the add/edit form. */
const EMPTY_DRAFT = {
  companyName: "",
  policyType: "",
  monthlyPayment: "",
  annualPremium: "",
  dateIssued: "",
  expirationDate: "",
};

type PolicyDraft = typeof EMPTY_DRAFT;

/**
 * Multi-policy current-insurance list. Fetches from
 * /api/leads/:id/insurance-policies and lets the agent add, edit,
 * and remove individual carrier entries.
 */
function InsurancePoliciesList({ leadId }: { leadId: string }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const qk = ["lead-insurance-policies", leadId];

  const { data: policies = [], isLoading } = useQuery<InsurancePolicy[]>({
    queryKey: qk,
    queryFn: () => customFetch(`/api/leads/${leadId}/insurance-policies`),
  });

  const [addOpen, setAddOpen] = useState(false);
  const [draft, setDraft] = useState<PolicyDraft>(EMPTY_DRAFT);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<PolicyDraft>(EMPTY_DRAFT);

  const addMut = useMutation({
    mutationFn: (data: PolicyDraft) =>
      customFetch(`/api/leads/${leadId}/insurance-policies`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk });
      setDraft(EMPTY_DRAFT);
      setAddOpen(false);
      toast({ title: "Insurance policy added" });
    },
    onError: () => toast({ title: "Failed to add policy", variant: "destructive" }),
  });

  const updateMut = useMutation({
    mutationFn: ({ id, data }: { id: string; data: PolicyDraft }) =>
      customFetch(`/api/leads/${leadId}/insurance-policies/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk });
      setEditingId(null);
      toast({ title: "Policy updated" });
    },
    onError: () => toast({ title: "Failed to update policy", variant: "destructive" }),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) =>
      customFetch(`/api/leads/${leadId}/insurance-policies/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk });
      toast({ title: "Policy removed" });
    },
    onError: () => toast({ title: "Failed to remove policy", variant: "destructive" }),
  });

  const startEdit = (p: InsurancePolicy) => {
    setEditingId(p.id);
    setEditDraft({
      companyName: p.companyName,
      policyType: p.policyType,
      monthlyPayment: p.monthlyPayment,
      annualPremium: p.annualPremium,
      dateIssued: p.dateIssued,
      expirationDate: p.expirationDate,
    });
  };

  const autoFillAnnual = (monthly: string, setter: (k: keyof PolicyDraft, v: string) => void) => {
    setter("monthlyPayment", monthly);
    if (monthly.trim() === "") { setter("annualPremium", ""); return; }
    const n = parseFloat(monthly.replace(/[^\d.]/g, ""));
    if (!Number.isNaN(n)) {
      setter("annualPremium", "$" + (n * 12).toLocaleString("en-US", { maximumFractionDigits: 2 }));
    }
  };

  const PolicyForm = ({
    values,
    onChange,
    onSave,
    onCancel,
    saving,
    saveLabel = "Save",
  }: {
    values: PolicyDraft;
    onChange: (k: keyof PolicyDraft, v: string) => void;
    onSave: () => void;
    onCancel: () => void;
    saving: boolean;
    saveLabel?: string;
  }) => (
    <div className="space-y-3 pt-3 border-t mt-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Insurance Company</Label>
          <Input
            value={values.companyName}
            onChange={(e) => onChange("companyName", e.target.value)}
            placeholder="e.g., State Farm"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Policy Type</Label>
          <Select value={values.policyType || "__none__"} onValueChange={(v) => onChange("policyType", v === "__none__" ? "" : v)}>
            <SelectTrigger><SelectValue placeholder="Select type…" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">—</SelectItem>
              {POLICY_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Monthly Payment</Label>
          <Input
            value={values.monthlyPayment}
            onChange={(e) => autoFillAnnual(e.target.value, onChange)}
            placeholder="$0"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Annual Premium</Label>
          <Input
            value={values.annualPremium}
            onChange={(e) => onChange("annualPremium", e.target.value)}
            placeholder="$0"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Date Issued</Label>
          <Input type="date" value={values.dateIssued} onChange={(e) => onChange("dateIssued", e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Expiration Date</Label>
          <Input type="date" value={values.expirationDate} onChange={(e) => onChange("expirationDate", e.target.value)} />
        </div>
      </div>
      <div className="flex items-center gap-2 pt-1">
        <Button size="sm" onClick={onSave} disabled={saving || !values.companyName.trim()}>
          <Check className="w-3 h-3 mr-1" />
          {saving ? "Saving…" : saveLabel}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={saving}>
          <X className="w-3 h-3 mr-1" />
          Cancel
        </Button>
      </div>
    </div>
  );

  const fmtDate = (d: string) => {
    if (!d) return "—";
    const parsed = new Date(d + "T00:00:00");
    return Number.isNaN(parsed.getTime()) ? d : parsed.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
  };

  return (
    <div>
      {isLoading ? (
        <p className="text-sm text-muted-foreground py-2">Loading…</p>
      ) : policies.length === 0 && !addOpen ? (
        <p className="text-sm text-muted-foreground py-2">No insurance policies on file yet.</p>
      ) : (
        <ul className="space-y-3">
          {policies.map((p) =>
            editingId === p.id ? (
              <li key={p.id} className="rounded-lg border bg-muted/30 p-3">
                <p className="text-xs font-semibold text-foreground mb-1">{p.companyName || "Editing policy…"}</p>
                <PolicyForm
                  values={editDraft}
                  onChange={(k, v) => setEditDraft((prev) => ({ ...prev, [k]: v }))}
                  onSave={() => updateMut.mutate({ id: p.id, data: editDraft })}
                  onCancel={() => setEditingId(null)}
                  saving={updateMut.isPending}
                  saveLabel="Update"
                />
              </li>
            ) : (
              <li key={p.id} className="rounded-lg border bg-card p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground truncate">
                      {p.companyName || <span className="text-muted-foreground italic">Unnamed carrier</span>}
                    </p>
                    {p.policyType && (
                      <p className="text-xs text-muted-foreground mt-0.5">{p.policyType}</p>
                    )}
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                      {p.monthlyPayment && <span><span className="font-medium text-foreground">{p.monthlyPayment}</span>/mo</span>}
                      {p.annualPremium && <span><span className="font-medium text-foreground">{p.annualPremium}</span>/yr</span>}
                      {p.dateIssued && <span>Issued: <span className="font-medium text-foreground">{fmtDate(p.dateIssued)}</span></span>}
                      {p.expirationDate && <span>Expires: <span className="font-medium text-foreground">{fmtDate(p.expirationDate)}</span></span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => startEdit(p)} title="Edit">
                      <Pencil className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-destructive hover:text-destructive"
                      onClick={() => { if (confirm("Remove this insurance policy?")) deleteMut.mutate(p.id); }}
                      title="Remove"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              </li>
            )
          )}
        </ul>
      )}

      {addOpen ? (
        <PolicyForm
          values={draft}
          onChange={(k, v) => setDraft((prev) => ({ ...prev, [k]: v }))}
          onSave={() => addMut.mutate(draft)}
          onCancel={() => { setAddOpen(false); setDraft(EMPTY_DRAFT); }}
          saving={addMut.isPending}
          saveLabel="Add policy"
        />
      ) : (
        <Button size="sm" variant="outline" className="mt-3" onClick={() => setAddOpen(true)}>
          <Plus className="w-3.5 h-3.5 mr-1" />
          Add insurance company
        </Button>
      )}
    </div>
  );
}

type MedCondition = {
  id: string;
  leadId: string;
  conditionName: string;
  diagnosisDate: string;
  notes: string;
  createdAt: string;
};

const EMPTY_COND = { conditionName: "", diagnosisDate: "", notes: "" };
type CondDraft = typeof EMPTY_COND;

function MedicalConditionsList({ leadId }: { leadId: string }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const qk = ["lead-medical-conditions", leadId];

  const { data: conditions = [], isLoading } = useQuery<MedCondition[]>({
    queryKey: qk,
    queryFn: () => customFetch(`/api/leads/${leadId}/medical-conditions`),
  });

  const [addOpen, setAddOpen] = useState(false);
  const [draft, setDraft] = useState<CondDraft>(EMPTY_COND);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<CondDraft>(EMPTY_COND);

  const addMut = useMutation({
    mutationFn: (data: CondDraft) =>
      customFetch(`/api/leads/${leadId}/medical-conditions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk });
      setDraft(EMPTY_COND);
      setAddOpen(false);
      toast({ title: "Condition added" });
    },
    onError: () => toast({ title: "Failed to add condition", variant: "destructive" }),
  });

  const updateMut = useMutation({
    mutationFn: ({ id, data }: { id: string; data: CondDraft }) =>
      customFetch(`/api/leads/${leadId}/medical-conditions/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk });
      setEditingId(null);
      toast({ title: "Condition updated" });
    },
    onError: () => toast({ title: "Failed to update condition", variant: "destructive" }),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) =>
      customFetch(`/api/leads/${leadId}/medical-conditions/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk });
      toast({ title: "Condition removed" });
    },
    onError: () => toast({ title: "Failed to remove condition", variant: "destructive" }),
  });

  const startEdit = (c: MedCondition) => {
    setEditingId(c.id);
    setEditDraft({ conditionName: c.conditionName, diagnosisDate: c.diagnosisDate, notes: c.notes });
  };

  const fmtDate = (d: string) => {
    if (!d) return "";
    const parsed = new Date(d + "T00:00:00");
    return Number.isNaN(parsed.getTime()) ? d : parsed.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
  };

  const CondForm = ({
    values,
    onChange,
    onSave,
    onCancel,
    saving,
    saveLabel = "Save",
  }: {
    values: CondDraft;
    onChange: (k: keyof CondDraft, v: string) => void;
    onSave: () => void;
    onCancel: () => void;
    saving: boolean;
    saveLabel?: string;
  }) => (
    <div className="space-y-3 pt-3 border-t mt-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Condition Name</Label>
          <Input
            value={values.conditionName}
            onChange={(e) => onChange("conditionName", e.target.value)}
            placeholder="e.g., Type 2 Diabetes"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Date Diagnosed</Label>
          <Input
            type="date"
            value={values.diagnosisDate}
            onChange={(e) => onChange("diagnosisDate", e.target.value)}
          />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <Label className="text-xs text-muted-foreground">Notes (optional)</Label>
          <Textarea
            value={values.notes}
            onChange={(e) => onChange("notes", e.target.value)}
            placeholder="Treatment, medications, severity, etc."
            rows={2}
          />
        </div>
      </div>
      <div className="flex items-center gap-2 pt-1">
        <Button size="sm" onClick={onSave} disabled={saving || !values.conditionName.trim()}>
          <Check className="w-3 h-3 mr-1" />
          {saving ? "Saving…" : saveLabel}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={saving}>
          <X className="w-3 h-3 mr-1" />
          Cancel
        </Button>
      </div>
    </div>
  );

  return (
    <div>
      {isLoading ? (
        <p className="text-sm text-muted-foreground py-2">Loading…</p>
      ) : conditions.length === 0 && !addOpen ? (
        <p className="text-sm text-muted-foreground py-2">No conditions recorded yet.</p>
      ) : (
        <ul className="space-y-3">
          {conditions.map((c) =>
            editingId === c.id ? (
              <li key={c.id} className="rounded-lg border bg-muted/30 p-3">
                <p className="text-xs font-semibold text-foreground mb-1">{c.conditionName || "Editing…"}</p>
                <CondForm
                  values={editDraft}
                  onChange={(k, v) => setEditDraft((prev) => ({ ...prev, [k]: v }))}
                  onSave={() => updateMut.mutate({ id: c.id, data: editDraft })}
                  onCancel={() => setEditingId(null)}
                  saving={updateMut.isPending}
                  saveLabel="Update"
                />
              </li>
            ) : (
              <li key={c.id} className="rounded-lg border bg-card p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground truncate">{c.conditionName || <span className="italic text-muted-foreground">Unnamed</span>}</p>
                    {c.diagnosisDate && (
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Diagnosed: <span className="font-medium text-foreground">{fmtDate(c.diagnosisDate)}</span>
                      </p>
                    )}
                    {c.notes && (
                      <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{c.notes}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => startEdit(c)} title="Edit">
                      <Pencil className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-destructive hover:text-destructive"
                      onClick={() => { if (confirm("Remove this condition?")) deleteMut.mutate(c.id); }}
                      title="Remove"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              </li>
            )
          )}
        </ul>
      )}

      {addOpen ? (
        <CondForm
          values={draft}
          onChange={(k, v) => setDraft((prev) => ({ ...prev, [k]: v }))}
          onSave={() => addMut.mutate(draft)}
          onCancel={() => { setAddOpen(false); setDraft(EMPTY_COND); }}
          saving={addMut.isPending}
          saveLabel="Add condition"
        />
      ) : (
        <Button size="sm" variant="outline" className="mt-3" onClick={() => setAddOpen(true)}>
          <Plus className="w-3.5 h-3.5 mr-1" />
          Add condition
        </Button>
      )}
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
          <Field label="Middle Name"><TextInput name="middleName" /></Field>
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
          <Field label="Social Security Number">
            <SsnField value={get("ssn")} onChange={(v) => set("ssn", v)} />
          </Field>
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

      {/* Driver's License */}
      <Section
        title="Driver's License"
        icon={CreditCard}
        filledCount={filledCount(FIELDS.driversLicense)}
        totalCount={FIELDS.driversLicense.length}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="License Number">
            <TextInput name="driversLicenseNumber" placeholder="e.g., D123456789" />
          </Field>
          <Field label="Issuing State">
            <SelectField
              name="driversLicenseState"
              options={[
                "AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA",
                "HI","ID","IL","IN","IA","KS","KY","LA","ME","MD",
                "MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ",
                "NM","NY","NC","ND","OH","OK","OR","PA","RI","SC",
                "SD","TN","TX","UT","VT","VA","WA","WV","WI","WY",
                "DC",
              ]}
            />
          </Field>
          <Field label="Status">
            <SelectField
              name="driversLicenseStatus"
              options={["Active", "Expired", "Suspended", "Revoked", "Other"]}
            />
          </Field>
          <div />
          <Field label="Issue Date">
            <DateInput name="driversLicenseIssueDate" />
          </Field>
          <Field label="Expiration Date">
            <DateInput name="driversLicenseExpirationDate" />
          </Field>
        </div>
        <SaveButton keys={FIELDS.driversLicense} />
      </Section>

      {/* Current Insurance — multi-carrier list stored in its own
          table so the agent can track every policy the lead has. */}
      <Section
        title="Current Insurance"
        icon={ShieldCheck}
        filledCount={0}
        totalCount={0}
        defaultOpen
      >
        <InsurancePoliciesList leadId={leadId} />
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
        <div className="mt-4">
          <Label className="text-xs text-muted-foreground mb-2 block">Diagnosed Conditions</Label>
          <MedicalConditionsList leadId={leadId} />
        </div>
        <div className="grid grid-cols-1 gap-3 mt-4">
          <Field label="Additional Medical Notes">
            <TextArea name="medicalConditions" placeholder="Any other relevant health details…" />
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
