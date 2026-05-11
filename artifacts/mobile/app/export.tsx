import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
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
  {
    key: "dashboard",
    label: "Sales Dashboard",
    description: "KPIs and per-lead breakdown for the selected window",
    icon: "trending-up-outline",
    tint: "#3B82F6",
  },
];

type WindowKey = "all" | "today" | "7d" | "30d" | "mtd" | "ytd" | "custom";

const WINDOW_OPTIONS: { key: WindowKey; label: string }[] = [
  { key: "all", label: "All time" },
  { key: "today", label: "Today" },
  { key: "7d", label: "Last 7 days" },
  { key: "30d", label: "Last 30 days" },
  { key: "mtd", label: "Month to date" },
  { key: "ytd", label: "Year to date" },
  { key: "custom", label: "Custom" },
];

function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function resolveWindow(
  key: WindowKey,
  customStart: string,
  customEnd: string,
): { start?: string; end?: string; label?: string } {
  if (key === "all") return {};
  const now = new Date();
  const today = startOfDay(now);
  if (key === "today") {
    const end = new Date(today);
    end.setDate(end.getDate() + 1);
    return { start: today.toISOString(), end: end.toISOString(), label: "Today" };
  }
  if (key === "7d") {
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    return { start: start.toISOString(), end: now.toISOString(), label: "Last 7 days" };
  }
  if (key === "30d") {
    const start = new Date(today);
    start.setDate(start.getDate() - 29);
    return { start: start.toISOString(), end: now.toISOString(), label: "Last 30 days" };
  }
  if (key === "mtd") {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    return { start: start.toISOString(), end: now.toISOString(), label: "Month to date" };
  }
  if (key === "ytd") {
    const start = new Date(today.getFullYear(), 0, 1);
    return { start: start.toISOString(), end: now.toISOString(), label: "Year to date" };
  }
  if (key === "custom") {
    if (!customStart || !customEnd) return {};
    const s = new Date(customStart);
    const e = new Date(customEnd);
    if (Number.isNaN(s.valueOf()) || Number.isNaN(e.valueOf())) return {};
    return {
      start: s.toISOString(),
      end: e.toISOString(),
      label: `${customStart} – ${customEnd}`,
    };
  }
  return {};
}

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
  const [windowKey, setWindowKey] = useState<WindowKey>("all");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");

  const resolved = useMemo(
    () => resolveWindow(windowKey, customStart, customEnd),
    [windowKey, customStart, customEnd],
  );

  const run = async (item: Item) => {
    setBusy(item.key);
    try {
      const csv = await fetchExportCsv(item.key, {
        start: resolved.start,
        end: resolved.end,
        windowLabel: resolved.label,
      });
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

        {/* Window picker */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: colors.radius,
              flexDirection: "column",
              alignItems: "stretch",
              gap: 10,
            },
          ]}
        >
          <Text style={[styles.label, { color: colors.foreground }]}>Date range</Text>
          <View style={styles.chipsRow}>
            {WINDOW_OPTIONS.map((opt) => {
              const active = windowKey === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  onPress={() => setWindowKey(opt.key)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.primary : colors.secondary,
                      borderRadius: colors.radius,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? colors.primaryForeground : colors.foreground,
                      fontSize: 12,
                      fontFamily: active ? "Inter_700Bold" : "Inter_500Medium",
                    }}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {windowKey === "custom" && (
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={[styles.subLabel, { color: colors.mutedForeground }]}>
                  Start (YYYY-MM-DD)
                </Text>
                <TextInput
                  value={customStart}
                  onChangeText={setCustomStart}
                  placeholder="2026-01-01"
                  placeholderTextColor={colors.mutedForeground}
                  autoCapitalize="none"
                  style={[
                    styles.input,
                    {
                      color: colors.foreground,
                      backgroundColor: colors.secondary,
                      borderRadius: colors.radius,
                    },
                  ]}
                />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={[styles.subLabel, { color: colors.mutedForeground }]}>
                  End (YYYY-MM-DD)
                </Text>
                <TextInput
                  value={customEnd}
                  onChangeText={setCustomEnd}
                  placeholder="2026-12-31"
                  placeholderTextColor={colors.mutedForeground}
                  autoCapitalize="none"
                  style={[
                    styles.input,
                    {
                      color: colors.foreground,
                      backgroundColor: colors.secondary,
                      borderRadius: colors.radius,
                    },
                  ]}
                />
              </View>
            </View>
          )}

          <Text style={[styles.subLabel, { color: colors.mutedForeground }]}>
            {resolved.label
              ? `Window: ${resolved.label}`
              : "No window — exports include all available rows. The Sales Dashboard export honors the selected window."}
          </Text>
        </View>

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
  subLabel: { fontSize: 11, fontFamily: "Inter_500Medium" },
  desc: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  chipsRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 6 },
  input: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    fontFamily: "Inter_400Regular",
  },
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
