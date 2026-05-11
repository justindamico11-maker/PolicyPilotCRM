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
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import {
  PERIOD_LABEL,
  setActivityPeriod,
  useActivityPeriod,
  type ActivityPeriod,
} from "@/lib/calendar-shared";
import { fetchUnreadCount } from "@/lib/api-notifications";

const POLL_MS = 30_000;
const PERIODS: ActivityPeriod[] = ["day", "week", "month"];

interface AppHeaderProps {
  /** Page title shown on the left. */
  title: string;
  /** Optional subtitle line. */
  subtitle?: string;
  /** Show the time-period picker (Day/Week/Month). Default: false. */
  showPeriod?: boolean;
  /** Override the right-side actions. Default: search + bell. */
  rightActions?: React.ReactNode;
  /** Hide the default search + bell action cluster. */
  hideDefaultActions?: boolean;
}

/**
 * Shared header used across every screen in the mobile CRM. Provides:
 *  - Title + optional subtitle
 *  - Optional Day/Week/Month period selector backed by the shared
 *    activity-period store (matches the web dashboard).
 *  - Global lead search trigger (opens /search modal)
 *  - Notification bell with live unread badge
 *
 * Stays accessible on Expo Web (canvas preview) where there is no
 * safe-area inset by accounting for `Platform.OS === "web"` padding.
 */
export function AppHeader({
  title,
  subtitle,
  showPeriod = false,
  rightActions,
  hideDefaultActions = false,
}: AppHeaderProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const period = useActivityPeriod();
  const [periodOpen, setPeriodOpen] = useState(false);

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
                {PERIOD_LABEL[period]}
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
                  setActivityPeriod(p);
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
});
