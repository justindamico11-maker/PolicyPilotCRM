import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppHeader } from "@/components/AppHeader";
import { useColors } from "@/hooks/useColors";
import {
  getListMessageThreadsQueryKey,
  useListMessageThreads,
  type MessageThread,
} from "@workspace/api-client-react";

function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

export default function MessagesScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [scope, setScope] = useState<"mine" | "team">("team");
  const [search, setSearch] = useState("");

  const { data: threads = [], isLoading, refetch, isRefetching } = useListMessageThreads(
    { scope },
    {
      query: {
        queryKey: getListMessageThreadsQueryKey({ scope }),
        refetchInterval: 30_000,
      },
    },
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.leadName.toLowerCase().includes(q) ||
        t.leadPhone.toLowerCase().includes(q) ||
        t.lastMessage.toLowerCase().includes(q),
    );
  }, [threads, search]);

  const renderItem = ({ item }: { item: MessageThread }) => {
    const isInbound = item.lastDirection === "sms_in";
    // We don't have a true per-user "read" flag, so we treat threads whose
    // most recent message is inbound as "needs reply" and surface the
    // inbound count as the unread badge — same signal web uses.
    const unread = isInbound ? Math.max(1, item.inboundCount ?? 1) : 0;
    return (
      <TouchableOpacity
        onPress={() => router.push(`/messages/${item.leadId}` as never)}
        activeOpacity={0.6}
        style={[
          styles.row,
          { backgroundColor: colors.card, borderBottomColor: colors.border },
        ]}
        testID={`thread-${item.leadId}`}
      >
        <View style={[styles.avatar, { backgroundColor: colors.primary + "1A" }]}>
          <Text style={[styles.avatarText, { color: colors.primary }]}>
            {(item.leadName?.[0] ?? "?").toUpperCase()}
          </Text>
        </View>
        <View style={styles.rowBody}>
          <View style={styles.rowTop}>
            <Text
              style={[
                styles.rowName,
                { color: colors.foreground },
                unread > 0 && { fontFamily: "Inter_700Bold" },
              ]}
              numberOfLines={1}
            >
              {item.leadName}
            </Text>
            {unread > 0 ? (
              <View
                style={[styles.unreadBadge, { backgroundColor: colors.primary }]}
                testID={`unread-${item.leadId}`}
              >
                <Text style={styles.unreadBadgeText}>
                  {unread > 99 ? "99+" : unread}
                </Text>
              </View>
            ) : null}
            <Text style={[styles.rowTime, { color: colors.mutedForeground }]}>
              {formatTimeShort(item.lastAt)}
            </Text>
          </View>
          <Text
            style={[
              styles.rowMsg,
              { color: unread > 0 ? colors.foreground : colors.mutedForeground },
            ]}
            numberOfLines={1}
          >
            <Text style={{ color: colors.mutedForeground }}>
              {isInbound ? "← " : "→ "}
            </Text>
            {item.lastMessage || "(no content)"}
          </Text>
          <View style={styles.rowMeta}>
            <View style={[styles.tag, { backgroundColor: colors.secondary }]}>
              <Text style={[styles.tagText, { color: colors.mutedForeground }]}>
                {item.leadStage}
              </Text>
            </View>
            {scope === "team" && !item.isMine && (
              <View style={[styles.tag, { backgroundColor: "#06B6D414" }]}>
                <Ionicons name="people-outline" size={10} color="#06B6D4" />
                <Text style={[styles.tagText, { color: "#06B6D4" }]}>Teammate</Text>
              </View>
            )}
            <Text style={[styles.tagText, { color: colors.mutedForeground }]}>
              {item.messageCount} msg{item.messageCount === 1 ? "" : "s"}
            </Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader title="Messages" />

      <View style={[styles.toolbar, { borderBottomColor: colors.border }]}>
        {/* Scope toggle */}
        <View style={[styles.scopeRow, { backgroundColor: colors.secondary }]}>
          {(["mine", "team"] as const).map((s) => {
            const active = s === scope;
            return (
              <TouchableOpacity
                key={s}
                onPress={() => setScope(s)}
                style={[
                  styles.scopeBtn,
                  active && {
                    backgroundColor: colors.background,
                    shadowColor: "#000",
                    shadowOpacity: 0.06,
                    shadowRadius: 4,
                    shadowOffset: { width: 0, height: 1 },
                  },
                ]}
                testID={`scope-${s}`}
              >
                <Ionicons
                  name={s === "mine" ? "person-outline" : "people-outline"}
                  size={13}
                  color={active ? colors.foreground : colors.mutedForeground}
                />
                <Text
                  style={{
                    color: active ? colors.foreground : colors.mutedForeground,
                    fontFamily: "Inter_600SemiBold",
                    fontSize: 12,
                  }}
                >
                  {s === "mine" ? "Mine" : "Team"}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Search */}
        <View style={[styles.searchBox, { backgroundColor: colors.secondary }]}>
          <Ionicons name="search" size={14} color={colors.mutedForeground} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search name, phone, message…"
            placeholderTextColor={colors.mutedForeground}
            style={[styles.searchInput, { color: colors.foreground }]}
          />
        </View>
      </View>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(t) => t.leadId}
          renderItem={renderItem}
          contentContainerStyle={{
            paddingBottom: (Platform.OS === "web" ? 34 : insets.bottom) + 100,
          }}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={() => refetch()}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons
                name="chatbubbles-outline"
                size={42}
                color={colors.mutedForeground}
              />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                {search ? "No matching conversations" : "No conversations yet"}
              </Text>
              <Text style={[styles.emptyDesc, { color: colors.mutedForeground }]}>
                Texts you send or receive will show up here.
              </Text>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  toolbar: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  scopeRow: {
    flexDirection: "row",
    padding: 3,
    borderRadius: 10,
    gap: 3,
  },
  scopeBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 7,
    borderRadius: 8,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    height: 36,
    borderRadius: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    paddingVertical: 0,
  },
  row: {
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontSize: 16, fontFamily: "Inter_700Bold" },
  rowBody: { flex: 1, minWidth: 0, gap: 3 },
  rowTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  unreadBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadBadgeText: {
    color: "#fff",
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
  rowName: { flex: 1, fontSize: 14, fontFamily: "Inter_600SemiBold" },
  rowTime: { fontSize: 11, fontFamily: "Inter_400Regular" },
  rowMsg: { fontSize: 13, fontFamily: "Inter_400Regular" },
  rowMeta: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 2 },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  tagText: { fontSize: 10, fontFamily: "Inter_500Medium" },
  empty: { alignItems: "center", padding: 48, gap: 8 },
  emptyTitle: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  emptyDesc: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
});
