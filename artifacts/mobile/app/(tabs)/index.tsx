import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useGetSalesDashboard,
  useGetActivityDashboard,
  getGetSalesDashboardQueryKey,
} from "@workspace/api-client-react";
import { AppHeader } from "@/components/AppHeader";
import { useColors } from "@/hooks/useColors";
import {
  useSalesDashboardParams,
  useActivityDashboardParams,
} from "@/lib/time-period";
import { useRecentlyViewed } from "@/lib/recently-viewed";
import { useLeads } from "@/context/LeadsContext";
import { STAGE_LABELS, STAGE_COLORS } from "@/constants/types";
import { fetchMyProfile, updateCommission } from "@/lib/api-users";

function fmtMoney(n: number): string {
  return `$${Math.round(n).toLocaleString()}`;
}

type TileKey = "sold" | "cancelled" | "net" | "yourcut";

export default function DashboardScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();

  const salesParams = useSalesDashboardParams();
  const activityParams = useActivityDashboardParams();

  const salesQuery = useGetSalesDashboard(salesParams);
  const activityQuery = useGetActivityDashboard(
    activityParams as unknown as { period: "day" | "week" | "month" },
  );
  const profileQuery = useQuery({
    queryKey: ["me"],
    queryFn: fetchMyProfile,
  });

  const recent = useRecentlyViewed();
  const { getLeadById } = useLeads();

  const sales = salesQuery.data;
  const activity = activityQuery.data;
  const profile = profileQuery.data;

  const [editingPct, setEditingPct] = useState(false);
  const [pctDraft, setPctDraft] = useState("");
  const [savingPct, setSavingPct] = useState(false);

  const beginEdit = () => {
    setPctDraft(String(profile?.commissionPercent ?? sales?.commissionPercent ?? 0));
    setEditingPct(true);
  };

  const cancelEdit = () => {
    setEditingPct(false);
    setPctDraft("");
  };

  const savePct = async () => {
    const n = Number(pctDraft);
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      Alert.alert("Invalid commission", "Enter a number between 0 and 100.");
      return;
    }
    setSavingPct(true);
    try {
      await updateCommission(n);
      await qc.invalidateQueries({ queryKey: ["me"] });
      await qc.invalidateQueries({
        queryKey: getGetSalesDashboardQueryKey(salesParams),
      });
      setEditingPct(false);
    } catch (e) {
      Alert.alert(
        "Couldn't save",
        e instanceof Error ? e.message : "Please try again.",
      );
    } finally {
      setSavingPct(false);
    }
  };

  const goTile = (k: TileKey) => router.push(`/sales/${k}` as never);

  const recentRows = useMemo(
    () =>
      recent.slice(0, 5).map((r) => {
        const lead = getLeadById(r.id);
        return { entry: r, lead };
      }),
    [recent, getLeadById],
  );

  const loading = salesQuery.isLoading || activityQuery.isLoading;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader title="Dashboard" showPeriod />
      <ScrollView
        contentContainerStyle={[
          styles.body,
          { paddingBottom: (Platform.OS === "web" ? 34 : insets.bottom) + 110 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {loading && !sales && !activity ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : null}

        {/* Sales tiles */}
        <View style={styles.tilesRow}>
          <Tile
            label="Policies Sold"
            value={String(sales?.soldCount ?? 0)}
            tone={colors.success}
            colors={colors}
            onPress={() => goTile("sold")}
            testID="tile-sold"
          />
          <Tile
            label="Cancelled"
            value={String(sales?.cancelledCount ?? 0)}
            tone={colors.destructive}
            colors={colors}
            onPress={() => goTile("cancelled")}
            testID="tile-cancelled"
          />
        </View>
        <View style={styles.tilesRow}>
          <Tile
            label="Annual Premium"
            value={fmtMoney(sales?.netPremium ?? 0)}
            tone={colors.primary}
            colors={colors}
            onPress={() => goTile("net")}
            testID="tile-net"
          />
          <Tile
            label="Your Commission"
            value={fmtMoney(sales?.yourCut ?? 0)}
            tone={colors.success}
            colors={colors}
            onPress={() => goTile("yourcut")}
            testID="tile-yourcut"
            rightSlot={
              editingPct ? (
                <View style={styles.pctEdit}>
                  <TextInput
                    value={pctDraft}
                    onChangeText={setPctDraft}
                    keyboardType="decimal-pad"
                    autoFocus
                    style={[
                      styles.pctInput,
                      {
                        color: colors.foreground,
                        backgroundColor: colors.background,
                        borderColor: colors.border,
                        borderRadius: colors.radius,
                      },
                    ]}
                    onSubmitEditing={() => void savePct()}
                    testID="commission-input"
                  />
                  <TouchableOpacity
                    onPress={() => void savePct()}
                    disabled={savingPct}
                    style={[
                      styles.pctIconBtn,
                      { backgroundColor: colors.success },
                    ]}
                    testID="commission-save"
                  >
                    <Ionicons name="checkmark" size={14} color="#fff" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={cancelEdit}
                    disabled={savingPct}
                    style={[
                      styles.pctIconBtn,
                      { backgroundColor: colors.secondary },
                    ]}
                  >
                    <Ionicons name="close" size={14} color={colors.foreground} />
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity
                  onPress={(e) => {
                    e.stopPropagation();
                    beginEdit();
                  }}
                  style={[
                    styles.pctBadge,
                    { backgroundColor: colors.success + "22" },
                  ]}
                  testID="commission-badge"
                >
                  <Text
                    style={[styles.pctBadgeText, { color: colors.success }]}
                  >
                    {profile?.commissionPercent ??
                      sales?.commissionPercent ??
                      0}
                    %
                  </Text>
                  <Ionicons name="pencil" size={11} color={colors.success} />
                </TouchableOpacity>
              )
            }
          />
        </View>

        {/* Activity progress */}
        <View style={styles.tilesRow}>
          <ActivityCard
            label="Leads Contacted"
            value={activity?.leadsContacted ?? 0}
            icon="people-outline"
            tone={colors.success}
            colors={colors}
            onPress={() => router.push("/calls/contacted" as never)}
            testID="activity-contacted"
          />
          <ActivityCard
            label="Appointments Set"
            value={activity?.calls.appointmentSet ?? 0}
            icon="calendar-outline"
            tone={colors.warning}
            colors={colors}
            onPress={() => router.push("/calls/appointment_set" as never)}
            testID="activity-appts"
          />
        </View>
        <ActivityCard
          label="Total Calls"
          value={activity?.calls.total ?? 0}
          icon="call-outline"
          tone={colors.primary}
          colors={colors}
          onPress={() => router.push("/calls" as never)}
          testID="activity-calls"
          full
          rightHint="See breakdown"
        />

        {/* Recently viewed */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: colors.radius,
            },
          ]}
        >
          <View style={styles.cardHead}>
            <View style={styles.cardHeadLeft}>
              <View
                style={[
                  styles.cardIcon,
                  { backgroundColor: colors.primary + "20" },
                ]}
              >
                <Ionicons name="eye-outline" size={16} color={colors.primary} />
              </View>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>
                Recently Viewed
              </Text>
            </View>
            <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
              {recent.length}
            </Text>
          </View>

          {recentRows.length === 0 ? (
            <Text
              style={[styles.empty, { color: colors.mutedForeground }]}
            >
              Open a lead to see it here.
            </Text>
          ) : (
            recentRows.map(({ entry, lead }) => {
              const stage = lead?.stage;
              const stageLabel = stage ? STAGE_LABELS[stage] : null;
              const stageColor = stage ? STAGE_COLORS[stage] : colors.mutedForeground;
              const premiumStr = (() => {
                const raw = (lead as { premiumAmount?: string } | undefined)
                  ?.premiumAmount;
                if (raw && raw.trim()) return raw.trim();
                const cents = (lead as { annualPremiumCents?: number | null } | undefined)
                  ?.annualPremiumCents;
                if (cents && cents > 0) return fmtMoney(cents / 100);
                return null;
              })();
              return (
                <TouchableOpacity
                  key={entry.id}
                  onPress={() => router.push(`/lead/${entry.id}` as never)}
                  style={[styles.recentRow, { borderColor: colors.border }]}
                  testID={`recent-${entry.id}`}
                >
                  <View style={styles.recentLeft}>
                    <Text
                      style={[styles.recentName, { color: colors.foreground }]}
                      numberOfLines={1}
                    >
                      {lead?.name ?? entry.name}
                    </Text>
                    <View style={styles.recentMeta}>
                      {stageLabel ? (
                        <View
                          style={[
                            styles.stagePill,
                            { backgroundColor: stageColor + "22" },
                          ]}
                        >
                          <Text
                            style={[styles.stagePillText, { color: stageColor }]}
                          >
                            {stageLabel}
                          </Text>
                        </View>
                      ) : null}
                      {premiumStr ? (
                        <Text
                          style={[
                            styles.recentPremium,
                            { color: colors.foreground },
                          ]}
                        >
                          {premiumStr}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={14}
                    color={colors.mutedForeground}
                  />
                </TouchableOpacity>
              );
            })
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function Tile({
  label,
  value,
  tone,
  colors,
  onPress,
  rightSlot,
  testID,
}: {
  label: string;
  value: string;
  tone: string;
  colors: ReturnType<typeof useColors>;
  onPress: () => void;
  rightSlot?: React.ReactNode;
  testID?: string;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      style={[
        styles.tile,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          borderRadius: colors.radius,
        },
      ]}
      testID={testID}
    >
      <View style={styles.tileTopRow}>
        <Text style={[styles.tileLabel, { color: colors.mutedForeground }]}>
          {label}
        </Text>
        {rightSlot}
      </View>
      <Text style={[styles.tileValue, { color: tone }]} numberOfLines={1}>
        {value}
      </Text>
    </TouchableOpacity>
  );
}

function ActivityCard({
  label,
  value,
  icon,
  tone,
  colors,
  onPress,
  testID,
  full,
  rightHint,
}: {
  label: string;
  value: number;
  icon: keyof typeof import("@expo/vector-icons/build/Ionicons").default.glyphMap;
  tone: string;
  colors: ReturnType<typeof useColors>;
  onPress: () => void;
  testID?: string;
  full?: boolean;
  rightHint?: string;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      style={[
        styles.activityCard,
        full ? styles.activityCardFull : styles.activityCardHalf,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          borderRadius: colors.radius,
        },
      ]}
      testID={testID}
    >
      <View style={[styles.activityIcon, { backgroundColor: tone + "22" }]}>
        <Ionicons name={icon} size={18} color={tone} />
      </View>
      <View style={styles.activityText}>
        <Text style={[styles.activityLabel, { color: colors.mutedForeground }]}>
          {label}
        </Text>
        <Text style={[styles.activityValue, { color: tone }]}>{value}</Text>
      </View>
      {rightHint ? (
        <View style={styles.activityHint}>
          <Text style={[styles.activityHintText, { color: colors.mutedForeground }]}>
            {rightHint}
          </Text>
          <Ionicons name="chevron-forward" size={14} color={colors.mutedForeground} />
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  body: { padding: 16, gap: 12 },
  loading: { padding: 24, alignItems: "center" },
  tilesRow: { flexDirection: "row", gap: 12 },
  tile: {
    flex: 1,
    borderWidth: 1,
    padding: 14,
    gap: 8,
    minHeight: 86,
  },
  tileTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  tileLabel: { fontSize: 12, fontFamily: "Inter_500Medium", flex: 1 },
  tileValue: { fontSize: 22, fontFamily: "Inter_700Bold" },
  pctBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  pctBadgeText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  pctEdit: { flexDirection: "row", alignItems: "center", gap: 4 },
  pctInput: {
    width: 56,
    paddingHorizontal: 6,
    paddingVertical: 4,
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    borderWidth: 1,
  },
  pctIconBtn: {
    width: 22,
    height: 22,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  activityCard: {
    borderWidth: 1,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  activityCardHalf: { flex: 1 },
  activityCardFull: { width: "100%" },
  activityIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  activityText: { flex: 1, gap: 2, minWidth: 0 },
  activityLabel: { fontSize: 12, fontFamily: "Inter_500Medium" },
  activityValue: { fontSize: 22, fontFamily: "Inter_700Bold" },
  activityHint: { flexDirection: "row", alignItems: "center", gap: 4 },
  activityHintText: { fontSize: 11, fontFamily: "Inter_500Medium" },
  card: {
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  cardHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  cardHeadLeft: { flexDirection: "row", alignItems: "center", gap: 8 },
  cardIcon: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  cardTitle: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  cardSub: { fontSize: 12, fontFamily: "Inter_500Medium" },
  recentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderTopWidth: 1,
    gap: 8,
  },
  recentLeft: { flex: 1, minWidth: 0, gap: 4 },
  recentName: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  recentMeta: { flexDirection: "row", alignItems: "center", gap: 8 },
  stagePill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 },
  stagePillText: { fontSize: 10, fontFamily: "Inter_600SemiBold" },
  recentPremium: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  empty: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    paddingVertical: 8,
  },
});
