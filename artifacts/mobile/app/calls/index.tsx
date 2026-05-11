import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import React from "react";
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useGetActivityDashboard } from "@workspace/api-client-react";
import { AppHeader } from "@/components/AppHeader";
import { useColors } from "@/hooks/useColors";
import { useActivityDashboardParams } from "@/lib/time-period";

type Bucket = {
  key: string;
  label: string;
  icon: keyof typeof import("@expo/vector-icons/build/Ionicons").default.glyphMap;
  tone: (c: ReturnType<typeof useColors>) => string;
  count: (a: { contacted: number; voicemail: number; noAnswer: number; appointmentSet: number; wrongNumber: number; untagged: number }) => number;
};

const BUCKETS: Bucket[] = [
  { key: "contacted", label: "Contacted", icon: "call", tone: (c) => c.success, count: (a) => a.contacted },
  { key: "appointment_set", label: "Appointments Set", icon: "calendar-outline", tone: (c) => c.warning, count: (a) => a.appointmentSet },
  { key: "voicemail", label: "Voicemail", icon: "recording-outline", tone: (c) => c.primary, count: (a) => a.voicemail },
  { key: "no_answer", label: "No Answer", icon: "call-outline", tone: (c) => c.mutedForeground, count: (a) => a.noAnswer },
  { key: "wrong_number", label: "Wrong Number", icon: "close-circle-outline", tone: (c) => c.destructive, count: (a) => a.wrongNumber },
  { key: "untagged", label: "Untagged", icon: "help-circle-outline", tone: (c) => c.mutedForeground, count: (a) => a.untagged },
];

export default function CallsOverview() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const params = useActivityDashboardParams();

  const { data, isLoading } = useGetActivityDashboard(
    params as unknown as { period: "day" | "week" | "month" },
  );

  const calls = data?.calls;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader title="Calls" showBack showPeriod hideDefaultActions />
      <ScrollView
        contentContainerStyle={[
          styles.body,
          { paddingBottom: (Platform.OS === "web" ? 34 : insets.bottom) + 90 },
        ]}
      >
        <View
          style={[
            styles.summary,
            { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
          ]}
        >
          <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>
            Total calls
          </Text>
          <Text style={[styles.summaryValue, { color: colors.foreground }]}>
            {calls?.total ?? 0}
          </Text>
        </View>

        {isLoading && !calls ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : (
          BUCKETS.map((b) => {
            const tone = b.tone(colors);
            const n = calls ? b.count(calls) : 0;
            return (
              <TouchableOpacity
                key={b.key}
                onPress={() => router.push(`/calls/${b.key}` as never)}
                style={[
                  styles.row,
                  { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
                ]}
                testID={`bucket-${b.key}`}
              >
                <View style={[styles.rowIcon, { backgroundColor: tone + "22" }]}>
                  <Ionicons name={b.icon} size={18} color={tone} />
                </View>
                <Text style={[styles.rowLabel, { color: colors.foreground }]}>
                  {b.label}
                </Text>
                <Text style={[styles.rowCount, { color: tone }]}>{n}</Text>
                <Ionicons name="chevron-forward" size={14} color={colors.mutedForeground} />
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  body: { padding: 16, gap: 10 },
  summary: {
    borderWidth: 1,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  summaryLabel: { fontSize: 13, fontFamily: "Inter_500Medium" },
  summaryValue: { fontSize: 22, fontFamily: "Inter_700Bold" },
  loading: { padding: 24, alignItems: "center" },
  row: {
    borderWidth: 1,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  rowLabel: { fontSize: 14, fontFamily: "Inter_600SemiBold", flex: 1 },
  rowCount: { fontSize: 18, fontFamily: "Inter_700Bold", marginRight: 4 },
});
