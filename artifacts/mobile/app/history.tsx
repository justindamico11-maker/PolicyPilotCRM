import { useQuery } from "@tanstack/react-query";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppHeader } from "@/components/AppHeader";
import { useColors } from "@/hooks/useColors";
import { fetchHistory, type HistoryRow } from "@/lib/api-mobile";

function fmtMoney(n: number): string {
  return n.toLocaleString(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
}
function fmtRange(start: string, end: string): string {
  const s = new Date(start);
  const e = new Date(end);
  return `${s.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${e.toLocaleDateString(
    undefined,
    { month: "short", day: "numeric", year: "numeric" },
  )}`;
}

export default function HistoryScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<"weeks" | "months">("weeks");

  const { data, isLoading, isRefetching, refetch, error } = useQuery({
    queryKey: ["dashboard", "history"],
    queryFn: fetchHistory,
  });

  const rows: HistoryRow[] = (data?.[tab] ?? []) as HistoryRow[];
  const commission = data?.commissionPercent ?? 0;

  const renderRow = (r: HistoryRow) => (
    <View
      key={r.key}
      style={[
        styles.row,
        { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
      ]}
    >
      <View style={styles.rowHead}>
        <Text style={[styles.rowDate, { color: colors.foreground }]}>
          {fmtRange(r.start, r.end)}
        </Text>
        <Text style={[styles.rowCut, { color: colors.primary }]}>
          {fmtMoney(r.yourCut)}
        </Text>
      </View>
      <View style={styles.rowGrid}>
        <Stat label="Sold" value={String(r.soldCount)} sub={fmtMoney(r.soldPremium)} colors={colors} />
        <Stat
          label="Cancelled"
          value={String(r.cancelledCount)}
          sub={fmtMoney(r.cancelledPremium)}
          colors={colors}
        />
        <Stat label="Net Premium" value={fmtMoney(r.netPremium)} sub="" colors={colors} />
      </View>
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader title="History" showBack />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: (Platform.OS === "web" ? 24 : insets.bottom) + 80 },
        ]}
        refreshControl={
          <RefreshControl refreshing={isRefetching} onRefresh={() => refetch()} />
        }
      >
        <View
          style={[
            styles.headerCard,
            { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
          ]}
        >
          <Text style={[styles.intro, { color: colors.mutedForeground }]}>
            "Your Cut" is calculated from net premium at your commission rate.
          </Text>
          <Text style={[styles.commission, { color: colors.foreground }]}>
            {commission.toFixed(2)}% commission
          </Text>
        </View>

        <View
          style={[
            styles.tabs,
            { backgroundColor: colors.secondary, borderRadius: colors.radius },
          ]}
        >
          {(["weeks", "months"] as const).map((k) => {
            const active = tab === k;
            return (
              <TouchableOpacity
                key={k}
                onPress={() => setTab(k)}
                style={[
                  styles.tabBtn,
                  active && { backgroundColor: colors.background, borderRadius: colors.radius - 2 },
                ]}
              >
                <Text
                  style={{
                    color: active ? colors.foreground : colors.mutedForeground,
                    fontSize: 13,
                    fontFamily: active ? "Inter_700Bold" : "Inter_500Medium",
                  }}
                >
                  {k === "weeks" ? "By Week" : "By Month"}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {isLoading && (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} />
          </View>
        )}
        {error && (
          <Text style={{ color: "#EF4444", padding: 8 }}>
            {(error as Error).message}
          </Text>
        )}
        {!isLoading && rows.length === 0 && (
          <View
            style={[
              styles.empty,
              { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
            ]}
          >
            <Text style={{ color: colors.mutedForeground, fontFamily: "Inter_400Regular" }}>
              No history yet for this view.
            </Text>
          </View>
        )}
        {rows.map(renderRow)}
      </ScrollView>
    </View>
  );
}

function Stat({
  label,
  value,
  sub,
  colors,
}: {
  label: string;
  value: string;
  sub: string;
  colors: ReturnType<typeof useColors>;
}) {
  return (
    <View style={styles.stat}>
      <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <Text style={[styles.statValue, { color: colors.foreground }]}>{value}</Text>
      {sub ? (
        <Text style={[styles.statSub, { color: colors.mutedForeground }]}>{sub}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 16, gap: 12 },
  headerCard: { padding: 14, borderWidth: 1, gap: 6 },
  intro: { fontSize: 12, fontFamily: "Inter_400Regular" },
  commission: { fontSize: 18, fontFamily: "Inter_700Bold" },
  tabs: { flexDirection: "row", padding: 3 },
  tabBtn: { flex: 1, paddingVertical: 8, alignItems: "center" },
  loading: { padding: 24, alignItems: "center" },
  empty: { padding: 18, borderWidth: 1, alignItems: "center" },
  row: { padding: 14, borderWidth: 1, gap: 10 },
  rowHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  rowDate: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  rowCut: { fontSize: 16, fontFamily: "Inter_700Bold" },
  rowGrid: { flexDirection: "row", gap: 10 },
  stat: { flex: 1, gap: 2 },
  statLabel: { fontSize: 10, fontFamily: "Inter_500Medium", textTransform: "uppercase", letterSpacing: 0.5 },
  statValue: { fontSize: 14, fontFamily: "Inter_700Bold" },
  statSub: { fontSize: 11, fontFamily: "Inter_400Regular" },
});
