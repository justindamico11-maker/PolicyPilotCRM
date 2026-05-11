import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import React from "react";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  useGetActivityCalls,
  type GetActivityCallsOutcome,
} from "@workspace/api-client-react";
import { AppHeader } from "@/components/AppHeader";
import { useColors } from "@/hooks/useColors";
import { useActivityDashboardParams } from "@/lib/time-period";

const OUTCOME_LABEL: Record<string, string> = {
  contacted: "Contacted",
  voicemail: "Voicemail",
  no_answer: "No Answer",
  appointment_set: "Appointment Set",
  wrong_number: "Wrong Number",
  untagged: "Untagged",
};

const VALID_OUTCOMES = new Set([
  "contacted",
  "voicemail",
  "no_answer",
  "appointment_set",
  "wrong_number",
  "untagged",
]);

export default function CallsBreakdown() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { outcome } = useLocalSearchParams<{ outcome: string }>();
  const params = useActivityDashboardParams();

  const outcomeKey = VALID_OUTCOMES.has(outcome ?? "")
    ? (outcome as GetActivityCallsOutcome)
    : undefined;

  const title = outcomeKey ? OUTCOME_LABEL[outcomeKey] : "Calls";

  const { data, isLoading } = useGetActivityCalls(
    (outcomeKey ? { ...params, outcome: outcomeKey } : params) as unknown as {
      period: "day" | "week" | "month";
      outcome?: GetActivityCallsOutcome;
    },
  );

  const calls = data?.calls ?? [];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader title={title} showBack showPeriod hideDefaultActions />
      <FlatList
        data={calls}
        keyExtractor={(c) => String(c.activityId)}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={[styles.headline, { color: colors.foreground }]}>
              {calls.length} call{calls.length === 1 ? "" : "s"}
            </Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
              Tap a call to open the lead.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            onPress={() => router.push(`/lead/${item.leadId}` as never)}
            style={[
              styles.row,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: colors.radius,
              },
            ]}
            testID={`call-${item.activityId}`}
          >
            <View style={styles.rowLeft}>
              <Text
                style={[styles.name, { color: colors.foreground }]}
                numberOfLines={1}
              >
                {item.leadName}
              </Text>
              <Text
                style={[styles.meta, { color: colors.mutedForeground }]}
                numberOfLines={1}
              >
                {item.stage}
                {item.mortgageCompany ? ` · ${item.mortgageCompany}` : ""}
              </Text>
            </View>
            <View style={styles.rowRight}>
              <Text style={[styles.when, { color: colors.mutedForeground }]}>
                {new Date(item.callAt).toLocaleString(undefined, {
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </Text>
            </View>
            <Ionicons
              name="chevron-forward"
              size={14}
              color={colors.mutedForeground}
              style={{ marginLeft: 6 }}
            />
          </TouchableOpacity>
        )}
        ListEmptyComponent={
          isLoading ? (
            <View style={styles.empty}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : (
            <View style={styles.empty}>
              <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
                No calls in this window.
              </Text>
            </View>
          )
        }
        contentContainerStyle={[
          styles.list,
          { paddingBottom: (Platform.OS === "web" ? 34 : insets.bottom) + 90 },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: 16, gap: 8 },
  header: { gap: 6, marginBottom: 8 },
  headline: { fontSize: 18, fontFamily: "Inter_700Bold" },
  subtitle: { fontSize: 12, fontFamily: "Inter_400Regular" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderWidth: 1,
    gap: 8,
    marginBottom: 8,
  },
  rowLeft: { flex: 1, gap: 2, minWidth: 0 },
  rowRight: { alignItems: "flex-end", gap: 2 },
  name: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  meta: { fontSize: 11, fontFamily: "Inter_400Regular" },
  when: { fontSize: 11, fontFamily: "Inter_400Regular" },
  empty: { padding: 32, alignItems: "center" },
  emptyText: { fontSize: 13, fontFamily: "Inter_400Regular" },
});
