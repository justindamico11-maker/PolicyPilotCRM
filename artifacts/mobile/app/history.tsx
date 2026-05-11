import { Ionicons } from "@expo/vector-icons";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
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
import {
  fetchHistory,
  fetchRecentActivity,
  type HistoryRow,
  type RecentActivityItem,
} from "@/lib/api-mobile";

type TopTab = "activity" | "weeks" | "months";

const ACTIVITY_TYPES = [
  { key: "all", label: "All" },
  { key: "call", label: "Calls" },
  { key: "sms", label: "Texts" },
  { key: "email", label: "Email" },
  { key: "note", label: "Notes" },
  { key: "appointment", label: "Appts" },
  { key: "stage_change", label: "Stage" },
] as const;

type ActivityTypeFilter = (typeof ACTIVITY_TYPES)[number]["key"];

const ICON_FOR_TYPE: Record<string, keyof typeof Ionicons.glyphMap> = {
  call: "call-outline",
  sms: "chatbubble-outline",
  email: "mail-outline",
  note: "document-text-outline",
  appointment: "calendar-outline",
  stage_change: "swap-horizontal-outline",
};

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
function fmtWhen(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMin = Math.round(diffMs / 60000);
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

const PAGE_SIZE = 50;

export default function HistoryScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<TopTab>("activity");
  const [typeFilter, setTypeFilter] = useState<ActivityTypeFilter>("all");
  const [leadFilter, setLeadFilter] = useState<string>("all"); // leadId or "all"

  // Summary data (weeks/months tabs)
  const summaryQ = useQuery({
    queryKey: ["dashboard", "history"],
    queryFn: fetchHistory,
    enabled: tab !== "activity",
  });

  // Activity feed via "infinite" pagination — server endpoint accepts `limit`,
  // so each page just bumps the limit. We rely on the items array growing
  // monotonically (newest-first) and only keep the latest page in cache.
  const activityQ = useInfiniteQuery({
    queryKey: ["dashboard", "recent-activity-feed"],
    initialPageParam: PAGE_SIZE,
    queryFn: async ({ pageParam }) => {
      const limit = pageParam as number;
      const res = await fetchRecentActivity(limit);
      return { items: res.items, requested: limit };
    },
    getNextPageParam: (last) => {
      // If the server returned fewer rows than we asked for, we've reached
      // the end. Otherwise ask for one more page worth next time.
      if (last.items.length < last.requested) return undefined;
      return last.requested + PAGE_SIZE;
    },
    enabled: tab === "activity",
  });

  const allItems: RecentActivityItem[] = useMemo(() => {
    if (!activityQ.data) return [];
    // Each page is a superset of the previous one, so just take the last page.
    return activityQ.data.pages[activityQ.data.pages.length - 1]?.items ?? [];
  }, [activityQ.data]);

  const leadOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const it of allItems) {
      if (!seen.has(it.leadId)) seen.set(it.leadId, it.leadName);
    }
    return Array.from(seen.entries()).map(([id, name]) => ({ id, name }));
  }, [allItems]);

  const filteredItems = useMemo(() => {
    return allItems.filter((it) => {
      if (typeFilter !== "all" && it.type !== typeFilter) return false;
      if (leadFilter !== "all" && it.leadId !== leadFilter) return false;
      return true;
    });
  }, [allItems, typeFilter, leadFilter]);

  const renderSummaryRow = (r: HistoryRow) => (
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
        <Stat label="Annual Premium" value={fmtMoney(r.netPremium)} sub="" colors={colors} />
      </View>
    </View>
  );

  const renderActivityItem = ({ item }: { item: RecentActivityItem }) => {
    const icon = ICON_FOR_TYPE[item.type] ?? "ellipse-outline";
    return (
      <TouchableOpacity
        onPress={() => router.push(`/lead/${item.leadId}`)}
        style={[
          styles.activityRow,
          { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
        ]}
      >
        <View style={[styles.activityIcon, { backgroundColor: colors.secondary }]}>
          <Ionicons name={icon} size={16} color={colors.foreground} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.activityHead}>
            <Text style={[styles.activityLead, { color: colors.foreground }]} numberOfLines={1}>
              {item.leadName}
            </Text>
            <Text style={[styles.activityWhen, { color: colors.mutedForeground }]}>
              {fmtWhen(item.createdAt)}
            </Text>
          </View>
          <Text style={[styles.activityMeta, { color: colors.mutedForeground }]}>
            {labelForType(item.type)}
            {item.outcome ? ` · ${item.outcome}` : ""}
            {item.isMine ? "" : " · teammate"}
          </Text>
          {!!item.content && (
            <Text style={[styles.activityContent, { color: colors.foreground }]} numberOfLines={2}>
              {item.content}
            </Text>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  const summaryRows: HistoryRow[] =
    tab === "weeks"
      ? (summaryQ.data?.weeks ?? [])
      : tab === "months"
        ? (summaryQ.data?.months ?? [])
        : [];
  const commission = summaryQ.data?.commissionPercent ?? 0;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader title="History" showBack />

      {/* Top tabs */}
      <View style={styles.headerWrap}>
        <View
          style={[
            styles.tabs,
            { backgroundColor: colors.secondary, borderRadius: colors.radius },
          ]}
        >
          {(["activity", "weeks", "months"] as const).map((k) => {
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
                  {k === "activity" ? "Activity" : k === "weeks" ? "By Week" : "By Month"}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {tab === "activity" ? (
        <View style={{ flex: 1 }}>
          {/* Filters */}
          <View style={styles.filterWrap}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 16, gap: 6 }}
            >
              {ACTIVITY_TYPES.map((t) => {
                const active = typeFilter === t.key;
                return (
                  <TouchableOpacity
                    key={t.key}
                    onPress={() => setTypeFilter(t.key)}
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
                      {t.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
          {leadOptions.length > 0 && (
            <View style={styles.filterWrap}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ paddingHorizontal: 16, gap: 6 }}
              >
                <TouchableOpacity
                  onPress={() => setLeadFilter("all")}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: leadFilter === "all" ? colors.primary : colors.secondary,
                      borderRadius: colors.radius,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color:
                        leadFilter === "all" ? colors.primaryForeground : colors.foreground,
                      fontSize: 12,
                      fontFamily: leadFilter === "all" ? "Inter_700Bold" : "Inter_500Medium",
                    }}
                  >
                    All leads
                  </Text>
                </TouchableOpacity>
                {leadOptions.map((l) => {
                  const active = leadFilter === l.id;
                  return (
                    <TouchableOpacity
                      key={l.id}
                      onPress={() => setLeadFilter(l.id)}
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
                        numberOfLines={1}
                      >
                        {l.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          )}

          {activityQ.isLoading ? (
            <View style={styles.loading}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : (
            <FlatList
              data={filteredItems}
              keyExtractor={(it) => it.activityId}
              renderItem={renderActivityItem}
              contentContainerStyle={{
                padding: 16,
                gap: 8,
                paddingBottom: (Platform.OS === "web" ? 24 : insets.bottom) + 80,
              }}
              refreshControl={
                <RefreshControl
                  refreshing={activityQ.isRefetching}
                  onRefresh={() => activityQ.refetch()}
                />
              }
              onEndReachedThreshold={0.4}
              onEndReached={() => {
                if (activityQ.hasNextPage && !activityQ.isFetchingNextPage) {
                  activityQ.fetchNextPage();
                }
              }}
              ListEmptyComponent={
                <View
                  style={[
                    styles.empty,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                      borderRadius: colors.radius,
                    },
                  ]}
                >
                  <Text
                    style={{ color: colors.mutedForeground, fontFamily: "Inter_400Regular" }}
                  >
                    No activity matches these filters yet.
                  </Text>
                </View>
              }
              ListFooterComponent={
                activityQ.isFetchingNextPage ? (
                  <View style={{ paddingVertical: 16 }}>
                    <ActivityIndicator color={colors.primary} />
                  </View>
                ) : !activityQ.hasNextPage && filteredItems.length > 0 ? (
                  <Text
                    style={{
                      color: colors.mutedForeground,
                      fontFamily: "Inter_400Regular",
                      fontSize: 12,
                      textAlign: "center",
                      paddingVertical: 14,
                    }}
                  >
                    End of activity feed.
                  </Text>
                ) : null
              }
            />
          )}
        </View>
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[
            styles.content,
            { paddingBottom: (Platform.OS === "web" ? 24 : insets.bottom) + 80 },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={summaryQ.isRefetching}
              onRefresh={() => summaryQ.refetch()}
            />
          }
        >
          <View
            style={[
              styles.headerCard,
              { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
            ]}
          >
            <Text style={[styles.intro, { color: colors.mutedForeground }]}>
              "Your Cut" is calculated from annual premium at your commission rate.
            </Text>
            <Text style={[styles.commission, { color: colors.foreground }]}>
              {commission.toFixed(2)}% commission
            </Text>
          </View>

          {summaryQ.isLoading && (
            <View style={styles.loading}>
              <ActivityIndicator color={colors.primary} />
            </View>
          )}
          {summaryQ.error && (
            <Text style={{ color: "#EF4444", padding: 8 }}>
              {(summaryQ.error as Error).message}
            </Text>
          )}
          {!summaryQ.isLoading && summaryRows.length === 0 && (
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
          {summaryRows.map(renderSummaryRow)}
        </ScrollView>
      )}
    </View>
  );
}

function labelForType(t: string): string {
  switch (t) {
    case "call":
      return "Call";
    case "sms":
      return "Text";
    case "email":
      return "Email";
    case "note":
      return "Note";
    case "appointment":
      return "Appointment";
    case "stage_change":
      return "Stage change";
    default:
      return t;
  }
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
  headerWrap: { paddingHorizontal: 16, paddingTop: 12 },
  filterWrap: { paddingTop: 8 },
  headerCard: { padding: 14, borderWidth: 1, gap: 6 },
  intro: { fontSize: 12, fontFamily: "Inter_400Regular" },
  commission: { fontSize: 18, fontFamily: "Inter_700Bold" },
  tabs: { flexDirection: "row", padding: 3 },
  tabBtn: { flex: 1, paddingVertical: 8, alignItems: "center" },
  loading: { padding: 24, alignItems: "center" },
  empty: { padding: 18, borderWidth: 1, alignItems: "center", margin: 16 },
  row: { padding: 14, borderWidth: 1, gap: 10 },
  rowHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  rowDate: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  rowCut: { fontSize: 16, fontFamily: "Inter_700Bold" },
  rowGrid: { flexDirection: "row", gap: 10 },
  stat: { flex: 1, gap: 2 },
  statLabel: { fontSize: 10, fontFamily: "Inter_500Medium", textTransform: "uppercase", letterSpacing: 0.5 },
  statValue: { fontSize: 14, fontFamily: "Inter_700Bold" },
  statSub: { fontSize: 11, fontFamily: "Inter_400Regular" },
  chip: { paddingHorizontal: 10, paddingVertical: 6, maxWidth: 180 },
  activityRow: { flexDirection: "row", padding: 12, borderWidth: 1, gap: 10 },
  activityIcon: {
    width: 32,
    height: 32,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  activityHead: { flexDirection: "row", justifyContent: "space-between", gap: 8, alignItems: "center" },
  activityLead: { fontSize: 14, fontFamily: "Inter_600SemiBold", flex: 1, minWidth: 0 },
  activityWhen: { fontSize: 11, fontFamily: "Inter_400Regular" },
  activityMeta: { fontSize: 11, fontFamily: "Inter_500Medium", marginTop: 2 },
  activityContent: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 4 },
});
