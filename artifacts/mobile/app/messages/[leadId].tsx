import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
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
  getGetMessageThreadQueryKey,
  getGetTemplatesQueryKey,
  useGetLead,
  useGetMessageThread,
  useGetTemplates,
  useSendSms,
  type Templates,
} from "@workspace/api-client-react";
import { fetchMyProfile, type UserProfile } from "@/lib/api-users";
import { applyScriptMerge, buildScriptMergeMap } from "@/lib/script-merge";

type Channel = "twilio" | "sendblue";

const TEMPLATE_LABEL: Record<keyof Templates, string> = {
  initialOutreach: "Initial Outreach",
  followUp: "Follow Up",
  appointmentReminder: "Appt Reminder",
  appointmentConfirmation: "Appt Confirmation",
};

export default function MessageThreadScreen() {
  const { leadId } = useLocalSearchParams<{ leadId: string }>();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();

  const [draft, setDraft] = useState("");
  const [channel, setChannel] = useState<Channel>("twilio");
  const [templateOpen, setTemplateOpen] = useState(false);
  const [aiPending, setAiPending] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const scrollRef = useRef<ScrollView>(null);

  const { data: profile } = useQuery<UserProfile>({
    queryKey: ["me"],
    queryFn: fetchMyProfile,
    staleTime: 60_000,
  });

  const { data: templates } = useGetTemplates({
    query: { queryKey: getGetTemplatesQueryKey(), staleTime: 60_000 },
  });

  const { data: thread, isLoading, refetch } = useGetMessageThread(leadId, {
    query: {
      queryKey: getGetMessageThreadQueryKey(leadId),
      refetchInterval: 15_000,
    },
  });

  // Fetch the full lead so merge tags like {{address}}, {{mortgageCompany}},
  // {{loanAmount}} etc. resolve — the thread payload only carries id/name/
  // phone/stage. Mirrors web Messages.tsx parity.
  const { data: fullLead } = useGetLead(leadId, {
    query: {
      queryKey: getGetLeadQueryKey(leadId),
      enabled: !!leadId,
      staleTime: 60_000,
    },
  });

  const sendMut = useSendSms();

  // Default channel from profile preference (twilio = green SMS,
  // sendblue = blue iMessage). Keep in sync if it loads after mount.
  useEffect(() => {
    if (profile?.defaultMessageChannel) setChannel(profile.defaultMessageChannel);
  }, [profile?.defaultMessageChannel]);

  // Auto-scroll to bottom whenever the message list grows.
  useEffect(() => {
    const id = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    return () => clearTimeout(id);
  }, [thread?.messages.length]);

  const onSend = () => {
    const raw = draft.trim();
    if (!raw || !thread) return;
    const map = buildScriptMergeMap(fullLead ?? thread.lead, profile ?? null);
    const body = applyScriptMerge(raw, map).merged;
    sendMut.mutate(
      { data: { to: thread.lead.phone, message: body, leadId, channel } },
      {
        onSuccess: () => {
          setDraft("");
          refetch();
          qc.invalidateQueries({ queryKey: ["lead-activity", leadId] });
        },
        onError: (e: unknown) => {
          Alert.alert(
            "Failed to send",
            e instanceof Error ? e.message : "Try again in a moment.",
          );
        },
      },
    );
  };

  const applyTemplate = (key: keyof Templates) => {
    if (!templates || !thread) return;
    const text = templates[key];
    const map = buildScriptMergeMap(fullLead ?? thread.lead, profile ?? null);
    const { merged } = applyScriptMerge(text, map);
    setDraft(merged);
    setTemplateOpen(false);
  };

  const draftWithAi = async () => {
    if (!thread) return;
    setAiPending(true);
    try {
      const r = await customFetch<{
        message: string;
        mode: "reply" | "first_touch";
      }>(`/api/ai/drafts/suggest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leadId }),
      });
      setDraft(r.message);
    } catch (e) {
      Alert.alert(
        "AI draft failed",
        e instanceof Error ? e.message : "Try again in a moment.",
      );
    } finally {
      setAiPending(false);
    }
  };

  const sendAttachment = async (mediaPath: string, label: string) => {
    if (!thread?.lead.phone) return;
    setAttachOpen(false);
    try {
      // The /api/storage/* path is served by the API origin. customFetch
      // resolves a relative path against EXPO_PUBLIC_DOMAIN, so we build
      // a fully-qualified mediaUrl Twilio's MMS endpoint can fetch.
      const base = process.env.EXPO_PUBLIC_DOMAIN
        ? `https://${process.env.EXPO_PUBLIC_DOMAIN}`
        : "";
      const mediaUrl = `${base}/api/storage${mediaPath}`;
      await customFetch(`/api/sms/mms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: thread.lead.phone, body: label, mediaUrl, leadId }),
      });
      refetch();
    } catch (e) {
      Alert.alert(
        "Couldn't send attachment",
        e instanceof Error ? e.message : "Try again.",
      );
    }
  };

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const hasBusinessCard = Boolean(profile?.businessCardUrl);
  const hasLicense = Boolean(profile?.insuranceLicenseUrl);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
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
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.foreground} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={[styles.headerName, { color: colors.foreground }]} numberOfLines={1}>
            {thread?.lead.name ?? "…"}
          </Text>
          <Text style={[styles.headerSub, { color: colors.mutedForeground }]} numberOfLines={1}>
            {thread?.lead.phone ?? ""}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => router.push(`/lead/${leadId}` as never)}
          style={styles.iconBtn}
          testID="open-lead-from-thread"
        >
          <Ionicons name="person-outline" size={20} color={colors.foreground} />
        </TouchableOpacity>
      </View>

      {/* Messages */}
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {isLoading ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : !thread || thread.messages.length === 0 ? (
          <View style={styles.center}>
            <Text style={{ color: colors.mutedForeground, textAlign: "center" }}>
              No messages yet. Send the first one below — or tap "Draft with AI".
            </Text>
          </View>
        ) : (
          thread.messages.map((m) => {
            const isOut = m.direction === "sms_out";
            return (
              <View
                key={m.id}
                style={[
                  styles.bubbleRow,
                  isOut ? styles.bubbleRight : styles.bubbleLeft,
                ]}
              >
                <View
                  style={[
                    styles.bubble,
                    isOut
                      ? {
                          // The thread payload doesn't carry a per-message
                          // channel today, so historical outbound bubbles use
                          // a neutral primary color (matches web). The
                          // composer's channel toggle below previews the
                          // color of the *next* message you'll send.
                          backgroundColor: colors.primary,
                          opacity: m.success ? 1 : 0.6,
                        }
                      : { backgroundColor: colors.secondary },
                  ]}
                >
                  <Text
                    style={[
                      styles.bubbleText,
                      { color: isOut ? "#fff" : colors.foreground },
                    ]}
                  >
                    {m.content || "(empty)"}
                  </Text>
                  <Text
                    style={[
                      styles.bubbleTime,
                      { color: isOut ? "rgba(255,255,255,0.75)" : colors.mutedForeground },
                    ]}
                  >
                    {new Date(m.createdAt).toLocaleString([], {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                    {!m.success && isOut ? " · failed" : ""}
                  </Text>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Composer */}
      <KeyboardAwareScrollView
        style={[styles.composerWrap, { borderTopColor: colors.border, backgroundColor: colors.card }]}
        contentContainerStyle={[styles.composer, { paddingBottom: insets.bottom + 8 }]}
        keyboardShouldPersistTaps="handled"
        bottomOffset={20}
        scrollEnabled={false}
      >
        {/* Toolbar */}
        <View style={styles.toolRow}>
          {/* Channel toggle */}
          <View style={[styles.channelRow, { backgroundColor: colors.secondary }]}>
            <TouchableOpacity
              onPress={() => setChannel("sendblue")}
              style={[
                styles.channelBtn,
                channel === "sendblue" && { backgroundColor: "#007AFF" },
              ]}
              testID="channel-sendblue"
            >
              <Text
                style={{
                  fontFamily: "Inter_600SemiBold",
                  fontSize: 11,
                  color: channel === "sendblue" ? "#fff" : colors.mutedForeground,
                }}
              >
                iMessage
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setChannel("twilio")}
              style={[
                styles.channelBtn,
                channel === "twilio" && { backgroundColor: "#65C466" },
              ]}
              testID="channel-twilio"
            >
              <Text
                style={{
                  fontFamily: "Inter_600SemiBold",
                  fontSize: 11,
                  color: channel === "twilio" ? "#fff" : colors.mutedForeground,
                }}
              >
                SMS
              </Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            onPress={() => setTemplateOpen(true)}
            style={[styles.toolBtn, { borderColor: colors.border }]}
            testID="open-templates"
          >
            <Ionicons name="document-text-outline" size={14} color={colors.foreground} />
            <Text style={[styles.toolBtnText, { color: colors.foreground }]}>Templates</Text>
          </TouchableOpacity>

          {(hasBusinessCard || hasLicense) && (
            <TouchableOpacity
              onPress={() => setAttachOpen(true)}
              style={[styles.toolBtn, { borderColor: colors.border }]}
              testID="open-attachments"
            >
              <Ionicons name="attach-outline" size={14} color={colors.foreground} />
              <Text style={[styles.toolBtnText, { color: colors.foreground }]}>Attach</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            onPress={draftWithAi}
            disabled={aiPending}
            style={[styles.toolBtn, { borderColor: "#A855F7", backgroundColor: "#A855F71A" }]}
            testID="draft-with-ai"
          >
            {aiPending ? (
              <ActivityIndicator size="small" color="#A855F7" />
            ) : (
              <Ionicons name="sparkles-outline" size={14} color="#A855F7" />
            )}
            <Text style={[styles.toolBtnText, { color: "#A855F7" }]}>
              {aiPending ? "Drafting…" : "AI"}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Input + Send */}
        <View style={styles.inputRow}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            multiline
            placeholder={channel === "sendblue" ? "iMessage" : "Text Message"}
            placeholderTextColor={colors.mutedForeground}
            style={[
              styles.input,
              {
                color: colors.foreground,
                backgroundColor: colors.secondary,
                borderColor: colors.border,
              },
            ]}
            testID="msg-input"
          />
          <TouchableOpacity
            onPress={onSend}
            disabled={sendMut.isPending || !draft.trim()}
            style={[
              styles.sendBtn,
              {
                backgroundColor:
                  channel === "sendblue" ? "#007AFF" : "#65C466",
                opacity: sendMut.isPending || !draft.trim() ? 0.5 : 1,
              },
            ]}
            testID="send-msg"
          >
            {sendMut.isPending ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Ionicons name="arrow-up" size={20} color="#fff" />
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAwareScrollView>

      {/* Template picker modal */}
      <Modal visible={templateOpen} transparent animationType="slide">
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setTemplateOpen(false)}
        >
          <Pressable
            style={[
              styles.modalSheet,
              { backgroundColor: colors.card, paddingBottom: insets.bottom + 12 },
            ]}
          >
            <View style={[styles.modalHandle, { backgroundColor: colors.border }]} />
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>
              Choose template
            </Text>
            {templates ? (
              (Object.keys(TEMPLATE_LABEL) as Array<keyof Templates>).map((key) => {
                const text = templates[key];
                const previewMap = thread
                  ? buildScriptMergeMap(thread.lead, profile ?? null)
                  : {};
                const preview = text ? applyScriptMerge(text, previewMap).merged : "";
                return (
                  <TouchableOpacity
                    key={key}
                    onPress={() => text && applyTemplate(key)}
                    disabled={!text}
                    style={[
                      styles.templateRow,
                      { borderColor: colors.border, opacity: text ? 1 : 0.4 },
                    ]}
                  >
                    <Text style={[styles.templateLabel, { color: colors.foreground }]}>
                      {TEMPLATE_LABEL[key]}
                    </Text>
                    <Text
                      style={[styles.templatePreview, { color: colors.mutedForeground }]}
                      numberOfLines={3}
                    >
                      {preview || "Not set — edit in Settings"}
                    </Text>
                  </TouchableOpacity>
                );
              })
            ) : (
              <ActivityIndicator color={colors.primary} />
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Attachment picker modal */}
      <Modal visible={attachOpen} transparent animationType="slide">
        <Pressable style={styles.modalOverlay} onPress={() => setAttachOpen(false)}>
          <Pressable
            style={[
              styles.modalSheet,
              { backgroundColor: colors.card, paddingBottom: insets.bottom + 12 },
            ]}
          >
            <View style={[styles.modalHandle, { backgroundColor: colors.border }]} />
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>
              Send as MMS
            </Text>
            {hasBusinessCard && (
              <TouchableOpacity
                onPress={() =>
                  sendAttachment(profile!.businessCardUrl, "Here's my business card")
                }
                style={[styles.templateRow, { borderColor: colors.border }]}
              >
                <View style={styles.attachInner}>
                  <Ionicons name="card-outline" size={20} color={colors.primary} />
                  <Text style={[styles.templateLabel, { color: colors.foreground }]}>
                    Business Card
                  </Text>
                </View>
              </TouchableOpacity>
            )}
            {hasLicense && (
              <TouchableOpacity
                onPress={() =>
                  sendAttachment(profile!.insuranceLicenseUrl, "Here's my insurance license")
                }
                style={[styles.templateRow, { borderColor: colors.border }]}
              >
                <View style={styles.attachInner}>
                  <Ionicons name="document-outline" size={20} color={colors.primary} />
                  <Text style={[styles.templateLabel, { color: colors.foreground }]}>
                    Insurance License
                  </Text>
                </View>
              </TouchableOpacity>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  iconBtn: { padding: 6 },
  headerCenter: { flex: 1, minWidth: 0 },
  headerName: { fontSize: 15, fontFamily: "Inter_700Bold" },
  headerSub: { fontSize: 11, fontFamily: "Inter_400Regular", marginTop: 1 },
  scroll: { flex: 1 },
  scrollContent: { padding: 12, gap: 6 },
  bubbleRow: { flexDirection: "row" },
  bubbleLeft: { justifyContent: "flex-start" },
  bubbleRight: { justifyContent: "flex-end" },
  bubble: {
    maxWidth: "82%",
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  bubbleText: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 18 },
  bubbleTime: {
    fontSize: 9,
    fontFamily: "Inter_400Regular",
    marginTop: 3,
    textAlign: "right",
  },
  composerWrap: { borderTopWidth: StyleSheet.hairlineWidth },
  composer: { paddingHorizontal: 10, paddingTop: 8, gap: 8 },
  toolRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  channelRow: {
    flexDirection: "row",
    padding: 2,
    borderRadius: 8,
    gap: 2,
  },
  channelBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
  },
  toolBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  toolBtnText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  input: {
    flex: 1,
    minHeight: 38,
    maxHeight: 120,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    paddingHorizontal: 16,
    paddingTop: 8,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    gap: 8,
  },
  modalHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 6,
  },
  modalTitle: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    marginBottom: 6,
  },
  templateRow: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    gap: 4,
  },
  templateLabel: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  templatePreview: { fontSize: 12, fontFamily: "Inter_400Regular" },
  attachInner: { flexDirection: "row", alignItems: "center", gap: 10 },
});
