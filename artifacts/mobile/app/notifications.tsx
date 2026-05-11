import { Ionicons } from "@expo/vector-icons";
import { Stack, router } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import React from "react";
import {
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import {
  fetchNotifications,
  markAllRead,
  markRead,
  type Notification,
} from "@/lib/api-notifications";

function formatRelative(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

const TYPE_ICON: Record<Notification["type"], keyof typeof Ionicons.glyphMap> = {
  mention: "at-circle-outline",
  sms_in: "chatbubble-ellipses-outline",
  task_due: "alarm-outline",
};

const TYPE_TINT: Record<Notification["type"], string> = {
  mention: "#8B5CF6",
  sms_in: "#3B82F6",
  task_due: "#F59E0B",
};

/**
 * In-app notifications screen. Lists mentions, inbound SMS, and due
 * tasks from the existing /api/notifications endpoints. Tapping a row
 * marks it read and (when applicable) opens the source lead.
 */
export default function NotificationsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();

  const {
    data: notifications = [],
    isFetching,
    refetch,
  } = useQuery<Notification[]>({
    queryKey: ["notifications", "list"],
    queryFn: fetchNotifications,
    refetchInterval: 30_000,
    retry: false,
  });

  const markOne = useMutation({
    mutationFn: (id: number) => markRead(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });

  const markAll = useMutation({
    mutationFn: markAllRead,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });

  const unreadCount = notifications.filter((n) => !n.readAt).length;

  const onRowPress = (n: Notification) => {
    if (!n.readAt) markOne.mutate(n.id);
    if (n.leadId) router.push(`/lead/${n.leadId}` as never);
  };

  const topPad = (Platform.OS === "web" ? 12 : insets.top) + 12;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen
        options={{
          title: "Notifications",
          headerShown: true,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.foreground,
          headerTitleStyle: { fontFamily: "Inter_600SemiBold" },
          headerRight: () =>
            unreadCount > 0 ? (
              <TouchableOpacity
                onPress={() => markAll.mutate()}
                style={{ paddingHorizontal: 12, paddingVertical: 6 }}
                testID="mark-all-read"
              >
                <Text
                  style={{
                    color: colors.primary,
                    fontFamily: "Inter_500Medium",
                    fontSize: 14,
                  }}
                >
                  Mark all read
                </Text>
              </TouchableOpacity>
            ) : null,
        }}
      />

      <FlatList<Notification>
        data={notifications}
        keyExtractor={(n) => String(n.id)}
        refreshControl={
          <RefreshControl
            refreshing={isFetching}
            onRefresh={refetch}
            tintColor={colors.primary}
          />
        }
        contentContainerStyle={[
          styles.list,
          { paddingTop: Platform.OS === "web" ? topPad : 12, paddingBottom: insets.bottom + 24 },
        ]}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons
              name="notifications-off-outline"
              size={48}
              color={colors.mutedForeground}
            />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              You're all caught up
            </Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              Mentions, inbound texts, and task reminders will show up here.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const tint = TYPE_TINT[item.type];
          return (
            <TouchableOpacity
              onPress={() => onRowPress(item)}
              style={[
                styles.row,
                {
                  backgroundColor: item.readAt ? colors.card : colors.primary + "0D",
                  borderColor: colors.border,
                  borderRadius: colors.radius,
                },
              ]}
              testID={`notif-${item.id}`}
            >
              <View
                style={[
                  styles.iconWrap,
                  { backgroundColor: tint + "20" },
                ]}
              >
                <Ionicons name={TYPE_ICON[item.type]} size={18} color={tint} />
              </View>
              <View style={styles.rowText}>
                <View style={styles.rowTopLine}>
                  <Text
                    style={[
                      styles.title,
                      {
                        color: colors.foreground,
                        fontFamily: item.readAt ? "Inter_500Medium" : "Inter_600SemiBold",
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {item.title}
                  </Text>
                  {!item.readAt && <View style={[styles.dot, { backgroundColor: tint }]} />}
                </View>
                <Text
                  style={[styles.body, { color: colors.mutedForeground }]}
                  numberOfLines={2}
                >
                  {item.body}
                </Text>
                <Text style={[styles.time, { color: colors.mutedForeground }]}>
                  {formatRelative(item.createdAt)}
                </Text>
              </View>
            </TouchableOpacity>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { paddingHorizontal: 12, gap: 6 },
  row: {
    flexDirection: "row",
    gap: 12,
    padding: 12,
    borderWidth: 1,
    marginVertical: 3,
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  rowTopLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  title: { fontSize: 14, flexShrink: 1 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  body: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 18 },
  time: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    marginTop: 4,
  },
  empty: {
    alignItems: "center",
    paddingTop: 80,
    paddingHorizontal: 40,
    gap: 10,
  },
  emptyTitle: { fontSize: 17, fontFamily: "Inter_600SemiBold" },
  emptyText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 18,
  },
});
