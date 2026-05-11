import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import React, { useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import {
  PERIOD_LABEL,
  formatCustomRange,
  useTimePeriod,
  type ActivityPeriod,
  type CustomRange,
} from "@/lib/time-period";
import { fetchUnreadCount } from "@/lib/api-notifications";

const POLL_MS = 30_000;
const PERIODS: ActivityPeriod[] = ["day", "week", "month", "custom"];

interface AppHeaderProps {
  /** Page title shown on the left. */
  title: string;
  /** Optional subtitle line. */
  subtitle?: string;
  /** Show the time-period picker (Day/Week/Month/Custom). Default: false. */
  showPeriod?: boolean;
  /** Render a back chevron before the title. Default: false. */
  showBack?: boolean;
  /** Custom back handler. Defaults to router.back(). */
  onBack?: () => void;
  /** Override the right-side actions. Default: search + bell. */
  rightActions?: React.ReactNode;
  /** Hide the default search + bell action cluster. */
  hideDefaultActions?: boolean;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Shared header used across every screen in the mobile CRM. Provides:
 *  - Title + optional subtitle
 *  - Optional Day/Week/Month/Custom period selector backed by the
 *    shared TimePeriodProvider (matches the web dashboard).
 *  - Global lead search trigger (opens /search modal)
 *  - Notification bell with live unread badge
 */
export function AppHeader({
  title,
  subtitle,
  showPeriod = false,
  showBack = false,
  onBack,
  rightActions,
  hideDefaultActions = false,
}: AppHeaderProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { period, customRange, setPeriod, setCustomRange } = useTimePeriod();
  const [periodOpen, setPeriodOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState<string>(customRange?.from ?? todayIso());
  const [draftTo, setDraftTo] = useState<string>(customRange?.to ?? todayIso());

  const { data: unreadData } = useQuery({
    queryKey: ["notifications", "unread-count"],
    queryFn: fetchUnreadCount,
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: false,
    retry: false,
    // Avoid noisy 401 retries before the user finishes signing in.
    staleTime: 10_000,
  });
  const unread = unreadData?.count ?? 0;

  const topPad = Platform.OS === "web" ? 18 : insets.top;

  const periodLabel =
    period === "custom" && customRange
      ? formatCustomRange(customRange)
      : PERIOD_LABEL[period];

  const openCustom = () => {
    setDraftFrom(customRange?.from ?? todayIso());
    setDraftTo(customRange?.to ?? todayIso());
    setPeriodOpen(false);
    setCustomOpen(true);
  };

  const applyCustom = () => {
    const range: CustomRange =
      draftFrom <= draftTo
        ? { from: draftFrom, to: draftTo }
        : { from: draftTo, to: draftFrom };
    setCustomRange(range);
    setCustomOpen(false);
  };

  return (
    <View
      style={[
        styles.wrap,
        {
          paddingTop: topPad + 12,
          backgroundColor: colors.background,
          borderBottomColor: colors.border,
        },
      ]}
    >
      <View style={styles.row}>
        {showBack && (
          <TouchableOpacity
            onPress={() => (onBack ? onBack() : router.back())}
            style={[
              styles.backBtn,
              { backgroundColor: colors.secondary, borderRadius: colors.radius },
            ]}
            testID="header-back"
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={18} color={colors.foreground} />
          </TouchableOpacity>
        )}
        <View style={styles.left}>
          <Text
            style={[styles.title, { color: colors.foreground }]}
            numberOfLines={1}
          >
            {title}
          </Text>
          {subtitle && (
            <Text
              style={[styles.subtitle, { color: colors.mutedForeground }]}
              numberOfLines={1}
            >
              {subtitle}
            </Text>
          )}
        </View>

        <View style={styles.right}>
          {showPeriod && (
            <TouchableOpacity
              onPress={() => setPeriodOpen(true)}
              style={[
                styles.periodPill,
                { backgroundColor: colors.secondary, borderRadius: 20 },
              ]}
              testID="period-picker"
            >
              <Ionicons name="calendar-outline" size={13} color={colors.foreground} />
              <Text style={[styles.periodText, { color: colors.foreground }]}>
                {periodLabel}
              </Text>
              <Ionicons name="chevron-down" size={12} color={colors.mutedForeground} />
            </TouchableOpacity>
          )}

          {rightActions}

          {!hideDefaultActions && (
            <>
              <TouchableOpacity
                onPress={() => router.push("/search" as never)}
                style={[
                  styles.iconBtn,
                  { backgroundColor: colors.secondary, borderRadius: colors.radius },
                ]}
                testID="header-search"
                accessibilityLabel="Search leads"
              >
                <Ionicons name="search" size={18} color={colors.foreground} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => router.push("/notifications" as never)}
                style={[
                  styles.iconBtn,
                  { backgroundColor: colors.secondary, borderRadius: colors.radius },
                ]}
                testID="header-bell"
                accessibilityLabel={
                  unread > 0 ? `${unread} unread notifications` : "Notifications"
                }
              >
                <Ionicons name="notifications-outline" size={18} color={colors.foreground} />
                {unread > 0 && (
                  <View
                    style={[
                      styles.badge,
                      { backgroundColor: "#EF4444" },
                    ]}
                  >
                    <Text style={styles.badgeText}>
                      {unread > 9 ? "9+" : String(unread)}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>

      {/* Period menu (Day / Week / Month / Custom) */}
      <Modal
        visible={periodOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPeriodOpen(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setPeriodOpen(false)}>
          <View
            style={[
              styles.menu,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: colors.radius,
              },
            ]}
          >
            {PERIODS.map((p) => (
              <TouchableOpacity
                key={p}
                onPress={() => {
                  if (p === "custom") {
                    openCustom();
                    return;
                  }
                  setPeriod(p);
                  setPeriodOpen(false);
                }}
                style={[
                  styles.menuItem,
                  period === p && { backgroundColor: colors.primary + "18" },
                ]}
                testID={`period-${p}`}
              >
                <Text
                  style={[
                    styles.menuItemText,
                    {
                      color: period === p ? colors.primary : colors.foreground,
                      fontFamily:
                        period === p ? "Inter_600SemiBold" : "Inter_400Regular",
                    },
                  ]}
                >
                  {PERIOD_LABEL[p]}
                </Text>
                {period === p && (
                  <Ionicons name="checkmark" size={16} color={colors.primary} />
                )}
              </TouchableOpacity>
            ))}
          </View>
        </Pressable>
      </Modal>

      {/* Custom range picker */}
      <Modal
        visible={customOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCustomOpen(false)}
      >
        <Pressable
          style={styles.centerBackdrop}
          onPress={() => setCustomOpen(false)}
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[
              styles.customCard,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: colors.radius,
              },
            ]}
          >
            <Text style={[styles.customTitle, { color: colors.foreground }]}>
              Custom Range
            </Text>
            <Text style={[styles.customHint, { color: colors.mutedForeground }]}>
              Use YYYY-MM-DD format.
            </Text>
            <View style={styles.customField}>
              <Text style={[styles.customLabel, { color: colors.mutedForeground }]}>
                From
              </Text>
              <TextInput
                value={draftFrom}
                onChangeText={setDraftFrom}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.mutedForeground}
                style={[
                  styles.customInput,
                  {
                    color: colors.foreground,
                    backgroundColor: colors.secondary,
                    borderRadius: colors.radius,
                  },
                ]}
                testID="custom-from"
                {...(Platform.OS === "web"
                  ? ({ type: "date" } as Record<string, unknown>)
                  : {})}
              />
            </View>
            <View style={styles.customField}>
              <Text style={[styles.customLabel, { color: colors.mutedForeground }]}>
                To
              </Text>
              <TextInput
                value={draftTo}
                onChangeText={setDraftTo}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.mutedForeground}
                style={[
                  styles.customInput,
                  {
                    color: colors.foreground,
                    backgroundColor: colors.secondary,
                    borderRadius: colors.radius,
                  },
                ]}
                testID="custom-to"
                {...(Platform.OS === "web"
                  ? ({ type: "date" } as Record<string, unknown>)
                  : {})}
              />
            </View>
            <View style={styles.customActions}>
              <TouchableOpacity
                onPress={() => setCustomOpen(false)}
                style={[
                  styles.customBtn,
                  { backgroundColor: colors.secondary, borderRadius: colors.radius },
                ]}
              >
                <Text style={[styles.customBtnText, { color: colors.foreground }]}>
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={applyCustom}
                style={[
                  styles.customBtn,
                  { backgroundColor: colors.primary, borderRadius: colors.radius },
                ]}
                testID="custom-apply"
              >
                <Text
                  style={[
                    styles.customBtnText,
                    { color: colors.primaryForeground },
                  ]}
                >
                  Apply
                </Text>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: 20,
    paddingBottom: 12,
    gap: 12,
    borderBottomWidth: 1,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  left: { flex: 1, minWidth: 0 },
  backBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: 24, fontFamily: "Inter_700Bold" },
  subtitle: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  right: { flexDirection: "row", alignItems: "center", gap: 6 },
  periodPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginRight: 2,
  },
  periodText: { fontSize: 12, fontFamily: "Inter_500Medium" },
  iconBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  badge: {
    position: "absolute",
    top: 4,
    right: 4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    fontSize: 9,
    fontFamily: "Inter_700Bold",
    color: "#fff",
    lineHeight: 11,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.25)",
    justifyContent: "flex-start",
    alignItems: "flex-end",
    paddingTop: Platform.OS === "web" ? 70 : 110,
    paddingRight: 20,
  },
  menu: {
    minWidth: 180,
    borderWidth: 1,
    paddingVertical: 4,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 6,
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  menuItemText: { fontSize: 14 },
  centerBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  customCard: {
    width: "100%",
    maxWidth: 360,
    borderWidth: 1,
    padding: 18,
    gap: 10,
  },
  customTitle: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  customHint: { fontSize: 12, fontFamily: "Inter_400Regular" },
  customField: { gap: 6 },
  customLabel: { fontSize: 12, fontFamily: "Inter_500Medium" },
  customInput: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  customActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
    marginTop: 6,
  },
  customBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  customBtnText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
});
