import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import React, { useMemo } from "react";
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
  useGetSalesDashboard,
  type SalesDashboardEntry,
} from "@workspace/api-client-react";
import { AppHeader } from "@/components/AppHeader";
import { useColors } from "@/hooks/useColors";
import { useSalesDashboardParams } from "@/lib/time-period";

type TileKey = "sold" | "cancelled" | "net" | "yourcut";

const TILE_META: Record<
  TileKey,
  { title: string; description: string; statusFilter: "sold" | "cancelled" | "all" }
> = {
  sold: {
    title: "Policies Sold",
    description: "Leads marked sold inside this window.",
    statusFilter: "sold",
  },
  cancelled: {
    title: "Cancelled",
    description: "Sold policies later cancelled inside this window.",
    statusFilter: "cancelled",
  },
  net: {
    title: "Annual Premium",
    description: "Sold premium minus cancellations.",
    statusFilter: "all",
  },
  yourcut: {
    title: "Your Commission",
    description: "Net premium times your commission share.",
    statusFilter: "all",
  },
};

function fmtMoney(n: number): string {
  return `$${Math.round(n).toLocaleString()}`;
}

export default function SalesBreakdown() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { tile } = useLocalSearchParams<{ tile: string }>();
  const key = (tile as TileKey) ?? "sold";
  const meta = TILE_META[key] ?? TILE_META.sold;

  const params = useSalesDashboardParams();
  const { data, isLoading } = useGetSalesDashboard(params);

  const entries = useMemo<SalesDashboardEntry[]>(() => {
    if (!data) return [];
    if (meta.statusFilter === "all") return data.recentSold;
    return data.recentSold.filter((e) => e.status === meta.statusFilter);
  }, [data, meta.statusFilter]);

  const headline =
    key === "sold"
      ? `${data?.soldCount ?? 0} sold · ${fmtMoney(data?.soldPremium ?? 0)}`
      : key === "cancelled"
      ? `${data?.cancelledCount ?? 0} cancelled · ${fmtMoney(data?.cancelledPremium ?? 0)}`
      : key === "net"
      ? `${fmtMoney(data?.netPremium ?? 0)} annual premium`
      : `${fmtMoney(data?.yourCut ?? 0)} at ${data?.commissionPercent ?? 0}%`;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader title={meta.title} showBack showPeriod hideDefaultActions />
      <FlatList
        data={entries}
        keyExtractor={(e) => `${e.leadId}-${e.soldAt}`}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={[styles.headline, { color: colors.foreground }]}>
              {headline}
            </Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
              {meta.description}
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
            testID={`sale-${item.leadId}`}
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
              <Text
                style={[
                  styles.premium,
                  {
                    color:
                      item.status === "cancelled"
                        ? colors.destructive
                        : colors.foreground,
                  },
                ]}
              >
                {fmtMoney(item.annualPremium)}
              </Text>
              <Text style={[styles.when, { color: colors.mutedForeground }]}>
                {new Date(item.soldAt).toLocaleDateString()}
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
                No leads to show in this window.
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
  premium: { fontSize: 14, fontFamily: "Inter_700Bold" },
  when: { fontSize: 11, fontFamily: "Inter_400Regular" },
  empty: { padding: 32, alignItems: "center" },
  emptyText: { fontSize: 13, fontFamily: "Inter_400Regular" },
});
