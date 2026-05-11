import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useColors } from "@/hooks/useColors";
import {
  createInsurancePolicy,
  deleteInsurancePolicy,
  listInsurancePolicies,
  updateInsurancePolicy,
  type InsurancePolicy,
  type InsurancePolicyDraft,
} from "@/lib/api-extras";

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
];

const POLICY_STATUSES: { value: string; label: string; color: string }[] = [
  { value: "issued_paid", label: "Issued / Paid", color: "#10B981" },
  { value: "approved", label: "Approved", color: "#06B6D4" },
  { value: "underwriting", label: "Underwriting", color: "#F59E0B" },
  { value: "denied", label: "Denied", color: "#EF4444" },
  { value: "cancelled", label: "Cancelled", color: "#6B7280" },
];

const EMPTY: InsurancePolicyDraft = {
  companyName: "",
  policyType: "",
  policyNumber: "",
  policyStatus: "",
  monthlyPayment: "",
  annualPremium: "",
  dateIssued: "",
  expirationDate: "",
};

function fmtDate(d: string): string {
  if (!d) return "";
  const parsed = new Date(d + "T00:00:00");
  return Number.isNaN(parsed.getTime())
    ? d
    : parsed.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

function PolicyForm({
  values,
  onChange,
  onSave,
  onCancel,
  saving,
  saveLabel,
}: {
  values: InsurancePolicyDraft;
  onChange: (k: keyof InsurancePolicyDraft, v: string) => void;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
  saveLabel: string;
}) {
  const colors = useColors();
  const [pickerOpen, setPickerOpen] = useState(false);

  const handleMonthly = (raw: string) => {
    onChange("monthlyPayment", raw);
    if (!raw.trim()) {
      onChange("annualPremium", "");
      return;
    }
    const n = parseFloat(raw.replace(/[^\d.]/g, ""));
    if (!Number.isNaN(n)) {
      onChange("annualPremium", "$" + (n * 12).toLocaleString("en-US", { maximumFractionDigits: 2 }));
    }
  };

  return (
    <View style={[styles.formWrap, { borderTopColor: colors.border }]}>
      <View style={styles.field}>
        <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Insurance Company</Text>
        <TextInput
          value={values.companyName}
          onChangeText={(v) => onChange("companyName", v)}
          placeholder="e.g., State Farm"
          placeholderTextColor={colors.mutedForeground}
          style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary, borderRadius: colors.radius / 2 }]}
        />
      </View>

      <View style={styles.field}>
        <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Policy Type</Text>
        <TouchableOpacity
          onPress={() => setPickerOpen((o) => !o)}
          style={[styles.picker, { backgroundColor: colors.secondary, borderRadius: colors.radius / 2 }]}
        >
          <Text style={{ color: values.policyType ? colors.foreground : colors.mutedForeground, fontFamily: "Inter_400Regular" }}>
            {values.policyType || "Select type…"}
          </Text>
          <Ionicons name="chevron-down" size={14} color={colors.mutedForeground} />
        </TouchableOpacity>
        {pickerOpen && (
          <View style={[styles.pickerList, { backgroundColor: colors.background, borderColor: colors.border, borderRadius: colors.radius / 2 }]}>
            {POLICY_TYPES.map((t) => (
              <TouchableOpacity
                key={t}
                onPress={() => {
                  onChange("policyType", t);
                  setPickerOpen(false);
                }}
                style={[styles.pickerOption, { borderBottomColor: colors.border }]}
              >
                <Text style={{ color: colors.foreground, fontFamily: "Inter_400Regular" }}>{t}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>

      <View style={styles.field}>
        <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Policy Number</Text>
        <TextInput
          value={values.policyNumber}
          onChangeText={(v) => onChange("policyNumber", v)}
          placeholder="e.g., POL-12345678"
          placeholderTextColor={colors.mutedForeground}
          autoCapitalize="characters"
          style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary, borderRadius: colors.radius / 2 }]}
        />
      </View>

      <View style={styles.field}>
        <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Policy Status</Text>
        <View style={styles.statusChips}>
          {POLICY_STATUSES.map((s) => {
            const active = values.policyStatus === s.value;
            return (
              <TouchableOpacity
                key={s.value}
                onPress={() => onChange("policyStatus", active ? "" : s.value)}
                style={[
                  styles.statusChip,
                  {
                    backgroundColor: active ? s.color : s.color + "1A",
                    borderColor: s.color,
                    borderRadius: colors.radius / 2,
                  },
                ]}
                testID={`policy-status-${s.value}`}
              >
                <Text
                  style={[
                    styles.statusChipText,
                    { color: active ? "#fff" : s.color },
                  ]}
                >
                  {s.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <View style={styles.fieldRow}>
        <View style={[styles.field, { flex: 1 }]}>
          <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Monthly Payment</Text>
          <TextInput
            value={values.monthlyPayment}
            onChangeText={handleMonthly}
            placeholder="$0"
            placeholderTextColor={colors.mutedForeground}
            style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary, borderRadius: colors.radius / 2 }]}
            keyboardType="decimal-pad"
          />
        </View>
        <View style={[styles.field, { flex: 1 }]}>
          <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Annual Premium</Text>
          <TextInput
            value={values.annualPremium}
            onChangeText={(v) => onChange("annualPremium", v)}
            placeholder="$0"
            placeholderTextColor={colors.mutedForeground}
            style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary, borderRadius: colors.radius / 2 }]}
          />
        </View>
      </View>

      <View style={styles.fieldRow}>
        <View style={[styles.field, { flex: 1 }]}>
          <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Date Issued</Text>
          <TextInput
            value={values.dateIssued}
            onChangeText={(v) => onChange("dateIssued", v)}
            placeholder="YYYY-MM-DD"
            placeholderTextColor={colors.mutedForeground}
            style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary, borderRadius: colors.radius / 2 }]}
          />
        </View>
        <View style={[styles.field, { flex: 1 }]}>
          <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Expires</Text>
          <TextInput
            value={values.expirationDate}
            onChangeText={(v) => onChange("expirationDate", v)}
            placeholder="YYYY-MM-DD"
            placeholderTextColor={colors.mutedForeground}
            style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary, borderRadius: colors.radius / 2 }]}
          />
        </View>
      </View>

      <View style={styles.formActions}>
        <TouchableOpacity
          onPress={onCancel}
          disabled={saving}
          style={[styles.btn, { backgroundColor: colors.secondary, borderRadius: colors.radius }]}
        >
          <Text style={[styles.btnText, { color: colors.foreground }]}>Cancel</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={onSave}
          disabled={saving || !values.companyName.trim()}
          style={[
            styles.btn,
            {
              backgroundColor: !values.companyName.trim() ? colors.secondary : colors.primary,
              borderRadius: colors.radius,
              flex: 1,
            },
          ]}
        >
          {saving ? (
            <ActivityIndicator size="small" color={colors.primaryForeground} />
          ) : (
            <Text style={[styles.btnText, { color: colors.primaryForeground }]}>{saveLabel}</Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default function InsurancePoliciesList({ leadId }: { leadId: string }) {
  const colors = useColors();
  const qc = useQueryClient();
  const qk = ["lead-insurance-policies", leadId];

  const { data: policies = [], isLoading } = useQuery<InsurancePolicy[]>({
    queryKey: qk,
    queryFn: () => listInsurancePolicies(leadId),
  });

  const [addOpen, setAddOpen] = useState(false);
  const [draft, setDraft] = useState<InsurancePolicyDraft>(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<InsurancePolicyDraft>(EMPTY);

  const addMut = useMutation({
    mutationFn: (data: InsurancePolicyDraft) => createInsurancePolicy(leadId, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk });
      setDraft(EMPTY);
      setAddOpen(false);
    },
  });

  const updateMut = useMutation({
    mutationFn: ({ id, data }: { id: string; data: InsurancePolicyDraft }) =>
      updateInsurancePolicy(leadId, id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk });
      setEditingId(null);
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteInsurancePolicy(leadId, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk }),
  });

  const startEdit = (p: InsurancePolicy) => {
    setEditingId(p.id);
    setEditDraft({
      companyName: p.companyName,
      policyType: p.policyType,
      policyNumber: p.policyNumber,
      policyStatus: p.policyStatus,
      monthlyPayment: p.monthlyPayment,
      annualPremium: p.annualPremium,
      dateIssued: p.dateIssued,
      expirationDate: p.expirationDate,
    });
  };

  const confirmDelete = (p: InsurancePolicy) => {
    Alert.alert("Remove policy?", `Remove ${p.companyName || "this policy"} from this lead?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => deleteMut.mutate(p.id) },
    ]);
  };

  return (
    <View style={styles.wrap}>
      <Text style={[styles.heading, { color: colors.mutedForeground }]}>CURRENT INSURANCE</Text>

      {isLoading ? (
        <ActivityIndicator size="small" color={colors.mutedForeground} style={{ paddingVertical: 12 }} />
      ) : policies.length === 0 && !addOpen ? (
        <Text style={[styles.empty, { color: colors.mutedForeground }]}>
          No insurance policies on file yet.
        </Text>
      ) : (
        policies.map((p) =>
          editingId === p.id ? (
            <View
              key={p.id}
              style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}
            >
              <Text style={[styles.cardEditingTitle, { color: colors.foreground }]}>
                {p.companyName || "Editing policy…"}
              </Text>
              <PolicyForm
                values={editDraft}
                onChange={(k, v) => setEditDraft((cur) => ({ ...cur, [k]: v }))}
                onSave={() => updateMut.mutate({ id: p.id, data: editDraft })}
                onCancel={() => setEditingId(null)}
                saving={updateMut.isPending}
                saveLabel="Update"
              />
            </View>
          ) : (
            <View
              key={p.id}
              style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}
            >
              <View style={styles.cardTop}>
                <View style={{ flex: 1 }}>
                  <View style={styles.titleRow}>
                    <Text style={[styles.cardTitle, { color: colors.foreground }]} numberOfLines={1}>
                      {p.companyName || "Unnamed carrier"}
                    </Text>
                    {!!p.policyStatus && (() => {
                      const def = POLICY_STATUSES.find((s) => s.value === p.policyStatus);
                      const color = def?.color ?? colors.primary;
                      return (
                        <View style={[styles.statusBadge, { backgroundColor: color + "22" }]}>
                          <Text style={[styles.statusBadgeText, { color }]}>
                            {def?.label ?? p.policyStatus}
                          </Text>
                        </View>
                      );
                    })()}
                  </View>
                  {!!p.policyType && (
                    <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
                      {p.policyType}
                    </Text>
                  )}
                  {!!p.policyNumber && (
                    <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
                      Policy #{p.policyNumber}
                    </Text>
                  )}
                </View>
                <View style={styles.cardActions}>
                  <TouchableOpacity onPress={() => startEdit(p)} style={styles.iconBtn}>
                    <Ionicons name="create-outline" size={16} color={colors.mutedForeground} />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => confirmDelete(p)} style={styles.iconBtn}>
                    <Ionicons name="trash-outline" size={16} color={colors.destructive} />
                  </TouchableOpacity>
                </View>
              </View>
              <View style={styles.metaRow}>
                {!!p.monthlyPayment && (
                  <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
                    <Text style={{ color: colors.foreground, fontFamily: "Inter_600SemiBold" }}>
                      {p.monthlyPayment}
                    </Text>
                    /mo
                  </Text>
                )}
                {!!p.annualPremium && (
                  <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
                    <Text style={{ color: colors.foreground, fontFamily: "Inter_600SemiBold" }}>
                      {p.annualPremium}
                    </Text>
                    /yr
                  </Text>
                )}
                {!!p.dateIssued && (
                  <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
                    Issued{" "}
                    <Text style={{ color: colors.foreground, fontFamily: "Inter_600SemiBold" }}>
                      {fmtDate(p.dateIssued)}
                    </Text>
                  </Text>
                )}
                {!!p.expirationDate && (
                  <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
                    Expires{" "}
                    <Text style={{ color: colors.foreground, fontFamily: "Inter_600SemiBold" }}>
                      {fmtDate(p.expirationDate)}
                    </Text>
                  </Text>
                )}
              </View>
            </View>
          )
        )
      )}

      {addOpen ? (
        <View
          style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}
        >
          <Text style={[styles.cardEditingTitle, { color: colors.foreground }]}>New policy</Text>
          <PolicyForm
            values={draft}
            onChange={(k, v) => setDraft((cur) => ({ ...cur, [k]: v }))}
            onSave={() => addMut.mutate(draft)}
            onCancel={() => {
              setAddOpen(false);
              setDraft(EMPTY);
            }}
            saving={addMut.isPending}
            saveLabel="Add policy"
          />
        </View>
      ) : (
        <TouchableOpacity
          onPress={() => setAddOpen(true)}
          style={[
            styles.addBtn,
            { borderColor: colors.border, borderRadius: colors.radius },
          ]}
          testID="add-policy-btn"
        >
          <Ionicons name="add-circle-outline" size={16} color={colors.primary} />
          <Text style={[styles.addBtnText, { color: colors.primary }]}>Add insurance company</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  heading: { fontSize: 11, fontFamily: "Inter_600SemiBold", letterSpacing: 0.8 },
  empty: { fontSize: 13, fontFamily: "Inter_400Regular", paddingVertical: 8 },
  card: { borderWidth: 1, padding: 10, gap: 8 },
  cardTop: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  statusBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 10 },
  statusBadgeText: { fontSize: 10, fontFamily: "Inter_600SemiBold" },
  statusChips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  statusChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
  },
  statusChipText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  cardTitle: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  cardSub: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  cardActions: { flexDirection: "row", gap: 4 },
  iconBtn: { padding: 4 },
  metaRow: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  metaText: { fontSize: 11, fontFamily: "Inter_400Regular" },
  cardEditingTitle: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  formWrap: { gap: 10, paddingTop: 10, borderTopWidth: 1, marginTop: 4 },
  field: { gap: 4 },
  fieldRow: { flexDirection: "row", gap: 10 },
  fieldLabel: { fontSize: 11, fontFamily: "Inter_500Medium" },
  input: { padding: Platform.OS === "ios" ? 10 : 8, fontSize: 13, fontFamily: "Inter_400Regular" },
  picker: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 10,
  },
  pickerList: {
    borderWidth: 1,
    maxHeight: 200,
    overflow: "hidden",
  },
  pickerOption: { padding: 10, borderBottomWidth: 1 },
  formActions: { flexDirection: "row", gap: 8, marginTop: 4 },
  btn: { paddingVertical: 10, paddingHorizontal: 12, alignItems: "center", justifyContent: "center" },
  btnText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  addBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderStyle: "dashed",
    paddingVertical: 10,
  },
  addBtnText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
});
