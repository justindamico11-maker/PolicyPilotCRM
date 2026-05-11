import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import * as Linking from "expo-linking";
import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import {
  customFetch,
  getGetLeadQueryKey,
  useGetLead,
} from "@workspace/api-client-react";

type GmailStatus = { configured: boolean; connected: boolean; email: string | null };
type GmailMessage = {
  id: string;
  threadId?: string | null;
  subject: string;
  from: string;
  date: string;
  snippet: string;
  unread: boolean;
};
type GmailMessageDetail = {
  id: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  body: string;
};

function fromName(raw: string): string {
  if (!raw) return "Unknown sender";
  const m = raw.match(/^(.*)<.*>$/);
  return (m ? m[1]! : raw).replace(/^"|"$/g, "").trim() || raw;
}

function formatDate(raw: string): string {
  if (!raw) return "";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  return sameDay
    ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString([], { month: "short", day: "numeric" });
}

export default function EmailScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [composeOpen, setComposeOpen] = useState(false);
  const [draft, setDraft] = useState({ to: "", subject: "", body: "" });
  const [sending, setSending] = useState(false);
  const [connecting, setConnecting] = useState(false);

  // Lead-scoped mode: when opened from a lead profile (router.push with
  // ?leadId=… or also ?to=…&subject=…), we filter the inbox to threads
  // involving that lead and pre-fill the compose dialog so the agent
  // stays in context.
  const params = useLocalSearchParams<{
    leadId?: string;
    to?: string;
    subject?: string;
  }>();
  const leadIdStr = typeof params.leadId === "string" ? params.leadId : "";
  const { data: lead } = useGetLead(leadIdStr, {
    query: {
      queryKey: getGetLeadQueryKey(leadIdStr),
      enabled: !!leadIdStr,
      staleTime: 60_000,
    },
  });
  const composeTo = typeof params.to === "string" ? params.to : "";
  const composeSubject = typeof params.subject === "string" ? params.subject : "";
  const [scoped, setScoped] = useState(true);
  // The Lead schema has no email column today, so lead-scoping uses the
  // explicit `?to=` deep-link query param the lead profile passes (same
  // contract as web). When that's present we filter the inbox to threads
  // involving that address and pre-fill the compose dialog.
  const leadEmailFilter = composeTo.trim().toLowerCase();

  // Open the compose dialog automatically when the URL carries to/subject,
  // matching the web Email page's deep-link contract.
  useEffect(() => {
    if (composeTo || composeSubject) {
      setDraft((d) => ({
        to: composeTo || d.to,
        subject: composeSubject || d.subject,
        body: d.body,
      }));
      setComposeOpen(true);
    }
  }, [composeTo, composeSubject]);

  const status = useQuery<GmailStatus>({
    queryKey: ["gmail", "status"],
    queryFn: () => customFetch<GmailStatus>("/api/gmail/status"),
    staleTime: 30_000,
  });

  const list = useInfiniteQuery<
    { messages: GmailMessage[]; nextPageToken: string | null },
    Error
  >({
    queryKey: ["gmail", "messages"],
    initialPageParam: "",
    queryFn: ({ pageParam }) => {
      const qs = pageParam ? `?pageToken=${encodeURIComponent(String(pageParam))}` : "";
      return customFetch<{ messages: GmailMessage[]; nextPageToken: string | null }>(
        `/api/gmail/messages${qs}`,
      );
    },
    getNextPageParam: (last) => last.nextPageToken ?? undefined,
    enabled: status.data?.connected === true,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });

  const detail = useQuery<GmailMessageDetail>({
    queryKey: ["gmail", "messages", openId],
    queryFn: () => customFetch<GmailMessageDetail>(`/api/gmail/messages/${openId}`),
    enabled: !!openId,
    staleTime: 5 * 60_000,
  });

  const allMessages = useMemo(
    () => (list.data?.pages ?? []).flatMap((p) => p.messages),
    [list.data?.pages],
  );
  const q = search.trim().toLowerCase();
  const leadFiltered = useMemo(() => {
    if (!leadIdStr || !scoped || !leadEmailFilter) return allMessages;
    return allMessages.filter((m) =>
      m.from.toLowerCase().includes(leadEmailFilter),
    );
  }, [allMessages, leadIdStr, scoped, leadEmailFilter]);
  const messages = q
    ? leadFiltered.filter(
        (m) =>
          m.subject.toLowerCase().includes(q) ||
          m.from.toLowerCase().includes(q) ||
          m.snippet.toLowerCase().includes(q),
      )
    : leadFiltered;

  async function startConnect() {
    setConnecting(true);
    try {
      const { url } = await customFetch<{ url: string }>("/api/gmail/oauth/url", {
        method: "POST",
      });
      // Open OAuth in the system browser. After Google bounces back to
      // the API server's /api/gmail/oauth/callback, the user can return
      // to the app and we'll see status.connected = true on next poll.
      if (Platform.OS === "web") {
        window.location.href = url;
      } else {
        await WebBrowser.openBrowserAsync(url);
        qc.invalidateQueries({ queryKey: ["gmail"] });
      }
    } catch (e) {
      Alert.alert(
        "Couldn't start sign-in",
        e instanceof Error ? e.message : "Try again.",
      );
    } finally {
      setConnecting(false);
    }
  }

  async function disconnect() {
    try {
      await customFetch("/api/gmail/disconnect", { method: "POST" });
      qc.invalidateQueries({ queryKey: ["gmail"] });
      setOpenId(null);
    } catch (e) {
      Alert.alert("Couldn't disconnect", e instanceof Error ? e.message : "Try again.");
    }
  }

  async function sendDraft() {
    if (!draft.to.trim()) {
      Alert.alert("Add a recipient");
      return;
    }
    setSending(true);
    try {
      await customFetch("/api/gmail/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      setComposeOpen(false);
      setDraft({ to: "", subject: "", body: "" });
      qc.invalidateQueries({ queryKey: ["gmail", "messages"] });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Try again";
      const needsReauth = msg.includes("send_scope_missing") || msg.includes("403");
      Alert.alert(
        needsReauth ? "Reconnect Gmail to send" : "Couldn't send",
        needsReauth
          ? "Disconnect and sign in again to grant send permission."
          : msg,
      );
    } finally {
      setSending(false);
    }
  }

  const topPad = Platform.OS === "web" ? 67 : insets.top;

  // Header (always shown)
  const Header = (
    <View
      style={[
        styles.header,
        {
          paddingTop: topPad + 4,
          backgroundColor: colors.background,
          borderBottomColor: colors.border,
        },
      ]}
    >
      <TouchableOpacity
        onPress={() => (openId ? setOpenId(null) : router.back())}
        style={styles.iconBtn}
      >
        <Ionicons name="arrow-back" size={22} color={colors.foreground} />
      </TouchableOpacity>
      <View style={styles.headerCenter}>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>
          {leadIdStr && lead ? `Email · ${lead.name}` : "Gmail"}
        </Text>
        {status.data?.email ? (
          <Text style={[styles.headerSub, { color: colors.mutedForeground }]} numberOfLines={1}>
            {status.data.email}
          </Text>
        ) : null}
      </View>
      {status.data?.connected ? (
        <>
          <TouchableOpacity
            onPress={() => list.refetch()}
            style={styles.iconBtn}
            disabled={list.isFetching}
            testID="gmail-refresh"
          >
            <Ionicons
              name="refresh"
              size={20}
              color={list.isFetching ? colors.mutedForeground : colors.foreground}
            />
          </TouchableOpacity>
          <TouchableOpacity onPress={disconnect} style={styles.iconBtn} testID="gmail-disconnect">
            <Ionicons name="log-out-outline" size={20} color="#EF4444" />
          </TouchableOpacity>
        </>
      ) : null}
    </View>
  );

  if (status.isLoading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        {Header}
        <View style={styles.centerPad}>
          <ActivityIndicator color={colors.primary} />
          <Text style={{ color: colors.mutedForeground, marginTop: 12 }}>
            Checking Gmail connection…
          </Text>
        </View>
      </View>
    );
  }

  if (status.data && !status.data.configured) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        {Header}
        <View style={styles.centerPad}>
          <Ionicons name="alert-circle-outline" size={42} color="#F59E0B" />
          <Text style={[styles.bigTitle, { color: colors.foreground, marginTop: 12 }]}>
            Gmail sign-in isn't configured
          </Text>
          <Text style={{ color: colors.mutedForeground, textAlign: "center", marginTop: 8 }}>
            Ask the admin to set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server.
          </Text>
        </View>
      </View>
    );
  }

  if (!status.data?.connected) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        {Header}
        <View style={styles.centerPad}>
          <View
            style={[
              styles.bigIcon,
              { backgroundColor: "#FEE2E2", borderRadius: 32 },
            ]}
          >
            <Ionicons name="mail" size={28} color="#EF4444" />
          </View>
          <Text style={[styles.bigTitle, { color: colors.foreground, marginTop: 16 }]}>
            Connect your Gmail
          </Text>
          <Text style={{ color: colors.mutedForeground, textAlign: "center", marginTop: 8, maxWidth: 320 }}>
            Sign in with Google so PolicyPilot can show your inbox right here.
          </Text>
          <TouchableOpacity
            onPress={startConnect}
            disabled={connecting}
            style={[
              styles.connectBtn,
              { backgroundColor: colors.primary, opacity: connecting ? 0.5 : 1 },
            ]}
            testID="gmail-connect"
          >
            {connecting ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Ionicons name="logo-google" size={16} color="#fff" />
            )}
            <Text style={styles.connectBtnText}>
              {connecting ? "Redirecting…" : "Sign in with Google"}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // Reading a message
  if (openId) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        {Header}
        {detail.isLoading ? (
          <View style={styles.centerPad}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : detail.error || !detail.data ? (
          <View style={styles.centerPad}>
            <Text style={{ color: "#EF4444" }}>Failed to load message.</Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.detailWrap}>
            <Text style={[styles.subject, { color: colors.foreground }]}>
              {detail.data.subject || "(no subject)"}
            </Text>
            <Text style={[styles.from, { color: colors.foreground }]}>
              {fromName(detail.data.from)}
            </Text>
            <Text style={[styles.fromAddr, { color: colors.mutedForeground }]}>
              {detail.data.from.match(/<(.*)>/)?.[1] ?? detail.data.from}
            </Text>
            <Text style={[styles.fromAddr, { color: colors.mutedForeground }]}>
              To: {detail.data.to}
            </Text>
            <Text style={[styles.fromAddr, { color: colors.mutedForeground, marginBottom: 14 }]}>
              {new Date(detail.data.date).toLocaleString()}
            </Text>
            <View style={[styles.detailDivider, { backgroundColor: colors.border }]} />
            <Text style={[styles.body, { color: colors.foreground }]}>
              {detail.data.body || "(no message body)"}
            </Text>
            <TouchableOpacity
              onPress={() =>
                Linking.openURL(`https://mail.google.com/mail/u/0/#inbox/${detail.data!.id}`)
              }
              style={styles.openExternal}
            >
              <Text style={[styles.openExternalText, { color: colors.primary }]}>
                Open in Gmail
              </Text>
              <Ionicons name="open-outline" size={14} color={colors.primary} />
            </TouchableOpacity>
          </ScrollView>
        )}
      </View>
    );
  }

  // Inbox list
  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {Header}

      {leadIdStr && lead ? (
        <View
          style={[
            styles.leadBanner,
            { backgroundColor: colors.primary + "14", borderBottomColor: colors.border },
          ]}
        >
          <Ionicons name="person-circle-outline" size={16} color={colors.primary} />
          <Text style={[styles.leadBannerText, { color: colors.foreground }]} numberOfLines={1}>
            {scoped && leadEmailFilter
              ? `Showing emails with ${lead.name}`
              : leadEmailFilter
                ? `Showing all emails`
                : `Email context: ${lead.name}`}
          </Text>
          {leadEmailFilter ? (
            <TouchableOpacity
              onPress={() => setScoped((v) => !v)}
              style={styles.leadBannerBtn}
              testID="lead-scope-toggle"
            >
              <Text style={[styles.leadBannerBtnText, { color: colors.primary }]}>
                {scoped ? "Show all" : "Filter to lead"}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      <View style={[styles.toolbar, { borderBottomColor: colors.border }]}>
        <View style={[styles.searchBox, { backgroundColor: colors.secondary }]}>
          <Ionicons name="search" size={14} color={colors.mutedForeground} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search mail"
            placeholderTextColor={colors.mutedForeground}
            style={[styles.searchInput, { color: colors.foreground }]}
          />
          {search ? (
            <TouchableOpacity onPress={() => setSearch("")}>
              <Ionicons name="close-circle" size={16} color={colors.mutedForeground} />
            </TouchableOpacity>
          ) : null}
        </View>
        <TouchableOpacity
          onPress={() => setComposeOpen(true)}
          style={[styles.composeBtn, { backgroundColor: "#C2E7FF" }]}
          testID="gmail-compose"
        >
          <Ionicons name="pencil" size={14} color="#001D35" />
          <Text style={styles.composeBtnText}>Compose</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={messages}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{
          paddingBottom: (Platform.OS === "web" ? 34 : insets.bottom) + 60,
        }}
        refreshControl={
          <RefreshControl
            refreshing={list.isFetching && !list.isFetchingNextPage}
            onRefresh={() => list.refetch()}
            tintColor={colors.primary}
          />
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            onPress={() => setOpenId(item.id)}
            style={[
              styles.msgRow,
              {
                backgroundColor: item.unread ? colors.primary + "0A" : colors.background,
                borderBottomColor: colors.border,
              },
            ]}
            testID={`gmail-msg-${item.id}`}
          >
            <View style={styles.msgBody}>
              <View style={styles.msgTop}>
                <Text
                  style={[
                    styles.msgFrom,
                    {
                      color: colors.foreground,
                      fontFamily: item.unread ? "Inter_700Bold" : "Inter_500Medium",
                    },
                  ]}
                  numberOfLines={1}
                >
                  {fromName(item.from)}
                </Text>
                {item.unread && <View style={styles.unreadDot} />}
                <Text style={[styles.msgDate, { color: colors.mutedForeground }]}>
                  {formatDate(item.date)}
                </Text>
              </View>
              <Text
                style={[
                  styles.msgSubject,
                  {
                    color: colors.foreground,
                    fontFamily: item.unread ? "Inter_600SemiBold" : "Inter_400Regular",
                  },
                ]}
                numberOfLines={1}
              >
                {item.subject}
              </Text>
              <Text style={[styles.msgSnippet, { color: colors.mutedForeground }]} numberOfLines={1}>
                {item.snippet}
              </Text>
            </View>
          </TouchableOpacity>
        )}
        ListEmptyComponent={
          <View style={styles.centerPad}>
            {list.isLoading ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <>
                <Ionicons name="mail-open-outline" size={36} color={colors.mutedForeground} />
                <Text style={{ color: colors.mutedForeground, marginTop: 8 }}>
                  {q ? `No messages match "${search}".` : "Your inbox is empty."}
                </Text>
              </>
            )}
          </View>
        }
        ListFooterComponent={
          !q && list.hasNextPage ? (
            <TouchableOpacity
              onPress={() => list.fetchNextPage()}
              disabled={list.isFetchingNextPage}
              style={[styles.loadMore, { borderColor: colors.border }]}
              testID="gmail-load-more"
            >
              <Text style={{ color: colors.primary, fontFamily: "Inter_600SemiBold" }}>
                {list.isFetchingNextPage ? "Loading…" : "Load more"}
              </Text>
            </TouchableOpacity>
          ) : null
        }
      />

      {/* Compose modal */}
      <Modal visible={composeOpen} transparent animationType="slide">
        <Pressable style={styles.modalOverlay} onPress={() => setComposeOpen(false)}>
          <Pressable
            style={[
              styles.composeSheet,
              { backgroundColor: colors.card, paddingBottom: insets.bottom + 12 },
            ]}
          >
            <View style={[styles.composeHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.composeTitle, { color: colors.foreground }]}>
                New message
              </Text>
              <TouchableOpacity onPress={() => setComposeOpen(false)}>
                <Ionicons name="close" size={22} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
            <KeyboardAwareScrollView
              contentContainerStyle={{ padding: 14, gap: 10 }}
              keyboardShouldPersistTaps="handled"
              bottomOffset={20}
            >
              <View style={styles.composeField}>
                <Text style={[styles.composeLabel, { color: colors.mutedForeground }]}>From</Text>
                <Text style={{ color: colors.foreground, fontSize: 14 }}>
                  {status.data.email ?? "(connected account)"}
                </Text>
              </View>
              <View style={styles.composeField}>
                <Text style={[styles.composeLabel, { color: colors.mutedForeground }]}>To</Text>
                <TextInput
                  value={draft.to}
                  onChangeText={(v) => setDraft((d) => ({ ...d, to: v }))}
                  placeholder="recipient@example.com"
                  placeholderTextColor={colors.mutedForeground}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  style={[styles.composeInput, { color: colors.foreground, borderColor: colors.border }]}
                  testID="compose-to"
                />
              </View>
              <View style={styles.composeField}>
                <Text style={[styles.composeLabel, { color: colors.mutedForeground }]}>Subject</Text>
                <TextInput
                  value={draft.subject}
                  onChangeText={(v) => setDraft((d) => ({ ...d, subject: v }))}
                  placeholder="Subject"
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.composeInput, { color: colors.foreground, borderColor: colors.border }]}
                  testID="compose-subject"
                />
              </View>
              <TextInput
                value={draft.body}
                onChangeText={(v) => setDraft((d) => ({ ...d, body: v }))}
                placeholder="Write your message…"
                placeholderTextColor={colors.mutedForeground}
                multiline
                style={[
                  styles.composeBody,
                  { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.background },
                ]}
                testID="compose-body"
              />
              <TouchableOpacity
                onPress={sendDraft}
                disabled={sending}
                style={[styles.sendBtnFull, { backgroundColor: colors.primary, opacity: sending ? 0.5 : 1 }]}
                testID="compose-send"
              >
                {sending ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Ionicons name="send" size={16} color="#fff" />
                )}
                <Text style={styles.sendBtnText}>{sending ? "Sending…" : "Send"}</Text>
              </TouchableOpacity>
            </KeyboardAwareScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centerPad: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  iconBtn: { padding: 6 },
  headerCenter: { flex: 1, minWidth: 0 },
  headerTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  headerSub: { fontSize: 11, fontFamily: "Inter_400Regular" },
  leadBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  leadBannerText: { flex: 1, fontSize: 12, fontFamily: "Inter_500Medium" },
  leadBannerBtn: { paddingHorizontal: 8, paddingVertical: 4 },
  leadBannerBtnText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  bigIcon: {
    width: 64,
    height: 64,
    alignItems: "center",
    justifyContent: "center",
  },
  bigTitle: { fontSize: 20, fontFamily: "Inter_700Bold", textAlign: "center" },
  connectBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 10,
    marginTop: 18,
  },
  connectBtnText: { color: "#fff", fontSize: 14, fontFamily: "Inter_600SemiBold" },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    height: 36,
    borderRadius: 18,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    paddingVertical: 0,
  },
  composeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 18,
  },
  composeBtnText: { color: "#001D35", fontSize: 13, fontFamily: "Inter_600SemiBold" },
  msgRow: {
    flexDirection: "row",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  msgBody: { flex: 1, gap: 2 },
  msgTop: { flexDirection: "row", alignItems: "center", gap: 6 },
  msgFrom: { flex: 1, fontSize: 14 },
  msgDate: { fontSize: 11, fontFamily: "Inter_400Regular" },
  unreadDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: "#3B82F6",
  },
  msgSubject: { fontSize: 13 },
  msgSnippet: { fontSize: 12, fontFamily: "Inter_400Regular" },
  loadMore: {
    margin: 14,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
  },
  detailWrap: { padding: 18, gap: 4 },
  subject: { fontSize: 18, fontFamily: "Inter_700Bold", marginBottom: 8 },
  from: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  fromAddr: { fontSize: 12, fontFamily: "Inter_400Regular" },
  detailDivider: { height: 1, marginVertical: 12 },
  body: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 22 },
  openExternal: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 22,
    alignSelf: "flex-start",
  },
  openExternalText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "flex-end",
  },
  composeSheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: "90%",
  },
  composeHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  composeTitle: { fontSize: 16, fontFamily: "Inter_700Bold" },
  composeField: { gap: 4 },
  composeLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  composeInput: {
    height: 38,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  composeBody: {
    minHeight: 180,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlignVertical: "top",
  },
  sendBtnFull: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: 8,
    marginTop: 6,
  },
  sendBtnText: { color: "#fff", fontSize: 14, fontFamily: "Inter_600SemiBold" },
});
