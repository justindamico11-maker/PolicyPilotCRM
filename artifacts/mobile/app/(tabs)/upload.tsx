import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import * as Haptics from "expo-haptics";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import * as XLSX from "xlsx";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLeads } from "@/context/LeadsContext";
import { useColors } from "@/hooks/useColors";
import { Lead } from "@/constants/types";
import { useMapColumns } from "@workspace/api-client-react";

interface ColumnMapping {
  header: string;
  field: string;
}

const STANDARD_FIELDS = ["name", "phone", "address", "mortgageCompany", "loanAmount", "unknown"];

const FIELD_LABELS: Record<string, string> = {
  name: "Full Name",
  phone: "Phone Number",
  address: "Property Address",
  mortgageCompany: "Mortgage Company",
  loanAmount: "Loan Amount",
  unknown: "Skip",
};

function genId() {
  return Date.now().toString() + Math.random().toString(36).substr(2, 9);
}

export default function UploadScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { addLeads } = useLeads();
  const mapColumnsMutation = useMapColumns();

  const [step, setStep] = useState<"idle" | "mapping" | "preview" | "done">("idle");
  const [mappings, setMappings] = useState<ColumnMapping[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, string>[]>([]);
  const [importing, setImporting] = useState(false);
  const [importedCount, setImportedCount] = useState(0);

  const topPad = Platform.OS === "web" ? 67 : insets.top;

  const pickFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "application/vnd.ms-excel",
          "*/*",
        ],
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.[0]) return;

      if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

      setImporting(true);
      const asset = result.assets[0];

      let workbook: XLSX.WorkBook;
      if (Platform.OS === "web") {
        const response = await fetch(asset.uri);
        const arrayBuffer = await response.arrayBuffer();
        workbook = XLSX.read(arrayBuffer, { type: "array" });
      } else {
        const response = await fetch(asset.uri);
        const arrayBuffer = await response.arrayBuffer();
        workbook = XLSX.read(arrayBuffer, { type: "array" });
      }

      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows: Record<string, string>[] = XLSX.utils.sheet_to_json(sheet, {
        raw: false,
        defval: "",
      });

      if (rows.length === 0) {
        Alert.alert("Empty File", "No data found in the spreadsheet.");
        setImporting(false);
        return;
      }

      const headers = Object.keys(rows[0]);
      setRawRows(rows);

      try {
        const resp = await mapColumnsMutation.mutateAsync({ data: { headers } });
        const m = resp.mappings.map((item) => ({
          header: item.header,
          field: item.field || "unknown",
        }));
        setMappings(m);
      } catch {
        const autoMap: ColumnMapping[] = headers.map((h) => {
          const lower = h.toLowerCase().replace(/[^a-z]/g, "");
          if (lower.includes("name") || lower.includes("first") || lower.includes("last"))
            return { header: h, field: "name" };
          if (lower.includes("phone") || lower.includes("ph") || lower.includes("tel") || lower.includes("mobile") || lower.includes("cell"))
            return { header: h, field: "phone" };
          if (lower.includes("addr") || lower.includes("street") || lower.includes("city") || lower.includes("prop"))
            return { header: h, field: "address" };
          if (lower.includes("mort") || lower.includes("lend") || lower.includes("bank") || lower.includes("company"))
            return { header: h, field: "mortgageCompany" };
          if (lower.includes("loan") || lower.includes("amount") || lower.includes("balance"))
            return { header: h, field: "loanAmount" };
          return { header: h, field: "unknown" };
        });
        setMappings(autoMap);
      }

      setStep("mapping");
      setImporting(false);
    } catch (e) {
      setImporting(false);
      Alert.alert("Error", "Could not read the file. Make sure it's an Excel (.xlsx) file.");
    }
  };

  const updateMapping = (header: string, field: string) => {
    setMappings((prev) =>
      prev.map((m) => (m.header === header ? { ...m, field } : m))
    );
  };

  const doImport = () => {
    const getField = (row: Record<string, string>, fieldName: string) => {
      const mapping = mappings.find((m) => m.field === fieldName);
      return mapping ? (row[mapping.header] ?? "") : "";
    };

    const leads: Lead[] = rawRows.map((row) => ({
      id: genId(),
      name: getField(row, "name"),
      phone: getField(row, "phone"),
      address: getField(row, "address"),
      mortgageCompany: getField(row, "mortgageCompany"),
      loanAmount: getField(row, "loanAmount"),
      stage: "new" as const,
      notes: "",
      smsSent: false,
      called: false,
      savedToContacts: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })).filter((l) => l.name || l.phone);

    addLeads(leads);
    setImportedCount(leads.length);
    setStep("done");
    if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const reset = () => {
    setStep("idle");
    setMappings([]);
    setRawRows([]);
    setImportedCount(0);
  };

  if (step === "done") {
    return (
      <View style={[styles.container, styles.center, { backgroundColor: colors.background }]}>
        <View style={[styles.successIcon, { backgroundColor: "#10B98118" }]}>
          <Ionicons name="checkmark-circle" size={56} color="#10B981" />
        </View>
        <Text style={[styles.successTitle, { color: colors.foreground }]}>
          {importedCount} leads imported
        </Text>
        <Text style={[styles.successSub, { color: colors.mutedForeground }]}>
          New leads are ready in your CRM pipeline
        </Text>
        <TouchableOpacity
          onPress={reset}
          style={[styles.primaryBtn, { backgroundColor: colors.primary, borderRadius: colors.radius }]}
          testID="import-another"
        >
          <Text style={[styles.primaryBtnText, { color: colors.primaryForeground }]}>
            Import Another File
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (step === "mapping") {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={[styles.header, { paddingTop: topPad + 12, borderBottomColor: colors.border }]}>
          <TouchableOpacity onPress={reset} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={22} color={colors.foreground} />
          </TouchableOpacity>
          <View>
            <Text style={[styles.title, { color: colors.foreground }]}>Map Columns</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
              {rawRows.length} rows found — match your columns
            </Text>
          </View>
        </View>

        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
          <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
            AI detected the following column mappings. Adjust if needed.
          </Text>
          {mappings.map((m) => (
            <View
              key={m.header}
              style={[styles.mappingRow, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}
            >
              <View style={styles.mappingLeft}>
                <Text style={[styles.mappingHeader, { color: colors.foreground }]}>
                  {m.header}
                </Text>
                <Ionicons name="arrow-forward" size={14} color={colors.mutedForeground} />
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.fieldPicker}>
                {STANDARD_FIELDS.map((f) => (
                  <TouchableOpacity
                    key={f}
                    onPress={() => updateMapping(m.header, f)}
                    style={[
                      styles.fieldChip,
                      {
                        backgroundColor:
                          m.field === f ? colors.primary : colors.secondary,
                        borderRadius: 20,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.fieldChipText,
                        { color: m.field === f ? colors.primaryForeground : colors.foreground },
                      ]}
                    >
                      {FIELD_LABELS[f]}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          ))}
        </ScrollView>

        <View style={[styles.footer, { borderTopColor: colors.border, paddingBottom: insets.bottom + 16 }]}>
          <TouchableOpacity
            onPress={doImport}
            style={[styles.primaryBtn, { backgroundColor: colors.primary, borderRadius: colors.radius }]}
            testID="confirm-import"
          >
            <Ionicons name="download-outline" size={18} color={colors.primaryForeground} />
            <Text style={[styles.primaryBtnText, { color: colors.primaryForeground }]}>
              Import {rawRows.length} Leads
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, styles.center, { backgroundColor: colors.background }]}>
      <View style={[styles.uploadArea, { borderColor: colors.border, borderRadius: colors.radius * 2 }]}>
        <View style={[styles.uploadIcon, { backgroundColor: colors.primary + "18" }]}>
          <Ionicons name="cloud-upload-outline" size={48} color={colors.primary} />
        </View>
        <Text style={[styles.uploadTitle, { color: colors.foreground }]}>
          Import Lead Spreadsheet
        </Text>
        <Text style={[styles.uploadSub, { color: colors.mutedForeground }]}>
          Pick an Excel (.xlsx) file with your lead data. AI will automatically map the columns.
        </Text>
        <TouchableOpacity
          onPress={pickFile}
          disabled={importing}
          style={[styles.primaryBtn, { backgroundColor: colors.primary, borderRadius: colors.radius, marginTop: 8 }]}
          testID="pick-file"
        >
          {importing ? (
            <ActivityIndicator color={colors.primaryForeground} size="small" />
          ) : (
            <>
              <Ionicons name="document-outline" size={18} color={colors.primaryForeground} />
              <Text style={[styles.primaryBtnText, { color: colors.primaryForeground }]}>
                Choose File
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      <View style={styles.hints}>
        {["Name and phone number", "Home address", "Mortgage company", "Loan amount"].map((hint) => (
          <View key={hint} style={styles.hintRow}>
            <Ionicons name="checkmark-circle" size={15} color="#10B981" />
            <Text style={[styles.hintText, { color: colors.mutedForeground }]}>{hint}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center", padding: 24 },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  backBtn: { padding: 4 },
  title: { fontSize: 22, fontFamily: "Inter_700Bold" },
  subtitle: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 2 },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 10 },
  sectionLabel: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginBottom: 4,
    lineHeight: 18,
  },
  mappingRow: {
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  mappingLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  mappingHeader: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  fieldPicker: { flexGrow: 0 },
  fieldChip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    marginRight: 6,
  },
  fieldChipText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  footer: {
    padding: 16,
    borderTopWidth: 1,
  },
  uploadArea: {
    borderWidth: 2,
    borderStyle: "dashed",
    padding: 32,
    alignItems: "center",
    gap: 14,
    width: "100%",
    maxWidth: 380,
  },
  uploadIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  uploadTitle: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  uploadSub: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 19,
  },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    paddingHorizontal: 24,
    gap: 8,
    width: "100%",
    maxWidth: 380,
  },
  primaryBtnText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  hints: { marginTop: 24, gap: 10, width: "100%", maxWidth: 380 },
  hintRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  hintText: { fontSize: 13, fontFamily: "Inter_400Regular" },
  successIcon: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  successTitle: { fontSize: 24, fontFamily: "Inter_700Bold" },
  successSub: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 8,
  },
});
