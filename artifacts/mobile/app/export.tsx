import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppHeader } from "@/components/AppHeader";
import { useColors } from "@/hooks/useColors";
import { fetchExportCsv, type ExportKey } from "@/lib/api-mobile";

type Item = {
  key: ExportKey;
  label: string;
  description: string;
  icon: keyof typeof import("@expo/vector-icons").Ionicons.glyphMap;
  tint: string;
};

const ITEMS: Item[] = [
  {
    key: "leads",
    label: "Leads",
    description: "All lead records with contact info and stage",
    icon: "people-outline",
    tint: "#06B6D4",
  },
  {
    key: "activities",
    label: "Activity Log",
    description: "Calls, messages, notes, and emails across leads",
    icon: "list-outline",
    tint: "#8B5CF6",
  },
  {
    key: "time",
    label: "Time Entries",
    description: "Clock-in/clock-out history with duration",
    icon: "time-outline",
    tint: "#F59E0B",
  },
  {
    key: "summary",
    label: "Pipeline Summary",
    description: "Lead counts by stage and stale lead breakdown",
    icon: "stats-chart-outline",
    tint: "#10B981",
  },
];

function downloadOnWeb(filename: string, csv: string) {
  if (typeof document === "undefined") return;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ExportScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState<ExportKey | null>(null);

  const run = async (item: Item) => {
    setBusy(item.key);
    try {
      const csv = await fetchExportCsv(item.key);
      const ts = new Date().toISOString().slice(0, 10);
      const filename = `policypilot-${item.key}-${ts}.csv`;

      if (Platform.OS === "web") {
        downloadOnWeb(filename, csv);
        Alert.alert("Download started", `${filename} is downloading.`);
      } else {
        await Share.share({
          title: filename,
          message: csv,
        });
      }
    } catch (e) {
      Alert.alert("Export failed", (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader title="Export Data" showBack />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: (Platform.OS === "web" ? 24 : insets.bottom) + 80 },
        ]}
      >
        <Text style={[styles.intro, { color: colors.mutedForeground }]}>
          Pick any data set to export as CSV.
          {Platform.OS === "web"
            ? " The file will download to your device."
            : " The system share sheet will open so you can save the file or send it."}
        </Text>

        {ITEMS.map((item) => (
          <View
            key={item.key}
            style={[
              styles.card,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: colors.radius,
              },
            ]}
          >
            <View style={[styles.icon, { backgroundColor: item.tint + "1A" }]}>
              <Ionicons name={item.icon} size={20} color={item.tint} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.label, { color: colors.foreground }]}>
                {item.label}
              </Text>
              <Text style={[styles.desc, { color: colors.mutedForeground }]}>
                {item.description}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => run(item)}
              disabled={busy != null}
              style={[
                styles.btn,
                {
                  backgroundColor: colors.primary,
                  borderRadius: colors.radius,
                  opacity: busy && busy !== item.key ? 0.4 : 1,
                },
              ]}
            >
              {busy === item.key ? (
                <ActivityIndicator color={colors.primaryForeground} />
              ) : (
                <>
                  <Ionicons
                    name="download-outline"
                    size={14}
                    color={colors.primaryForeground}
                  />
                  <Text
                    style={[styles.btnText, { color: colors.primaryForeground }]}
                  >
                    CSV
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 16, gap: 12 },
  intro: { fontSize: 13, fontFamily: "Inter_400Regular", marginBottom: 4 },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderWidth: 1,
  },
  icon: { width: 38, height: 38, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  label: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  desc: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  btn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minWidth: 70,
    justifyContent: "center",
  },
  btnText: { fontSize: 12, fontFamily: "Inter_700Bold" },
});
