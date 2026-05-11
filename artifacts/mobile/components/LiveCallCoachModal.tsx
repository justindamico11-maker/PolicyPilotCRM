import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { useColors } from "@/hooks/useColors";
import { openSse } from "@/lib/sse";
import { endCallSession } from "@/lib/api-extras";
import { listScripts, type CallScript } from "@/lib/api-scripts";
import { fetchMyProfile, type UserProfile } from "@/lib/api-users";
import { applyScriptMerge, buildScriptMergeMap } from "@/lib/script-merge";
import { getGetLeadQueryKey, useGetLead } from "@workspace/api-client-react";

type TranscriptLine = { speaker: "agent" | "lead"; text: string; at: number };
type Suggestion = { text: string; at: number };

type StreamMsg =
  | { type: "snapshot"; transcript: TranscriptLine[]; suggestions: Suggestion[]; ended?: boolean }
  | { type: "transcript"; line: TranscriptLine }
  | { type: "suggestion"; suggestion: Suggestion }
  | { type: "info"; message: string }
  | { type: "ended" };

export default function LiveCallCoachModal({
  visible,
  sessionId,
  leadId,
  leadName,
  onClose,
  onEnded,
}: {
  visible: boolean;
  sessionId: string | null;
  /** Optional — when provided, the in-call Scripts button is enabled
   *  and merge tags in scripts are filled with the lead's actual data. */
  leadId?: string | null;
  leadName: string;
  onClose: () => void;
  /** Fired exactly once when the call transitions to "ended". Mirrors
   *  the web behavior so the parent can pop a wrap-up prompt. */
  onEnded?: () => void;
}) {
  const colors = useColors();
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [status, setStatus] = useState<"connecting" | "live" | "ended">("connecting");
  const [info, setInfo] = useState("");
  const [ending, setEnding] = useState(false);

  const transcriptRef = useRef<ScrollView>(null);
  const suggestionsRef = useRef<ScrollView>(null);
  const endedFiredRef = useRef<string | null>(null);

  // In-call script overlay state
  const [scriptsOpen, setScriptsOpen] = useState(false);
  const [activeScriptId, setActiveScriptId] = useState<string | null>(null);

  const { data: scripts } = useQuery<CallScript[]>({
    queryKey: ["scripts"],
    queryFn: listScripts,
    enabled: visible,
    staleTime: 30_000,
  });
  const { data: profile } = useQuery<UserProfile>({
    queryKey: ["me"],
    queryFn: fetchMyProfile,
    enabled: visible,
    staleTime: 60_000,
  });
  const leadQ = useGetLead(leadId ?? "", {
    query: {
      queryKey: getGetLeadQueryKey(leadId ?? ""),
      enabled: visible && !!leadId,
      staleTime: 60_000,
    },
  });

  const activeScript = useMemo(
    () => scripts?.find((s) => s.id === activeScriptId) ?? null,
    [scripts, activeScriptId],
  );
  const mergedScript = useMemo(() => {
    if (!activeScript) return "";
    const map = buildScriptMergeMap(
      (leadQ.data ?? {}) as Record<string, string>,
      profile ?? null,
    );
    return applyScriptMerge(activeScript.content, map).merged;
  }, [activeScript, leadQ.data, profile]);

  const scriptsByCategory = useMemo(() => {
    const out = new Map<string, CallScript[]>();
    for (const s of scripts ?? []) {
      const arr = out.get(s.category) ?? [];
      arr.push(s);
      out.set(s.category, arr);
    }
    return out;
  }, [scripts]);

  // Reset everything when the modal closes or the session changes so
  // a second call doesn't show stale lines from the first one.
  useEffect(() => {
    if (!visible) {
      setTranscript([]);
      setSuggestions([]);
      setStatus("connecting");
      setInfo("");
      endedFiredRef.current = null;
    }
  }, [visible, sessionId]);

  useEffect(() => {
    if (!visible || !sessionId) return;
    const handle = openSse(`/api/calls/${sessionId}/stream`, {
      onOpen: () => setStatus("live"),
      onError: () => setInfo("Reconnecting…"),
      onMessage: (raw) => {
        let msg: StreamMsg;
        try {
          msg = JSON.parse(raw) as StreamMsg;
        } catch {
          return;
        }
        if (msg.type === "snapshot") {
          setTranscript(msg.transcript ?? []);
          setSuggestions(msg.suggestions ?? []);
          if (msg.ended) setStatus("ended");
        } else if (msg.type === "transcript") {
          setTranscript((cur) => [...cur, msg.line]);
        } else if (msg.type === "suggestion") {
          setSuggestions((cur) => [...cur, msg.suggestion]);
        } else if (msg.type === "info") {
          setInfo(msg.message);
        } else if (msg.type === "ended") {
          setStatus("ended");
        }
      },
    });
    return () => handle.close();
  }, [visible, sessionId]);

  // Fire onEnded exactly once when the status flips, regardless of
  // whether the agent tapped End or the server closed the stream.
  useEffect(() => {
    if (status === "ended" && sessionId && endedFiredRef.current !== sessionId) {
      endedFiredRef.current = sessionId;
      onEnded?.();
    }
  }, [status, sessionId, onEnded]);

  // Auto-scroll both panes as new messages arrive.
  useEffect(() => {
    transcriptRef.current?.scrollToEnd({ animated: true });
  }, [transcript]);
  useEffect(() => {
    suggestionsRef.current?.scrollToEnd({ animated: true });
  }, [suggestions]);

  const handleEnd = async () => {
    if (!sessionId || ending) return;
    setEnding(true);
    try {
      await endCallSession(sessionId);
      setStatus("ended");
    } catch {
      // Stream's own "ended" event will catch up; nothing more to do.
    } finally {
      setEnding(false);
    }
  };

  const statusColor =
    status === "live" ? "#10B981" : status === "ended" ? colors.mutedForeground : "#F59E0B";
  const statusLabel =
    status === "live" ? "Live" : status === "ended" ? "Ended" : "Connecting";

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={[styles.overlay, { backgroundColor: "rgba(0,0,0,0.55)" }]}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.card,
              borderTopLeftRadius: colors.radius * 2,
              borderTopRightRadius: colors.radius * 2,
            },
          ]}
        >
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <View style={styles.headerLeft}>
              <View style={[styles.iconBubble, { backgroundColor: colors.primary + "1A" }]}>
                <Ionicons name="call" size={16} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={1}>
                  Live Call Coach
                </Text>
                <Text style={[styles.subtitle, { color: colors.mutedForeground }]} numberOfLines={1}>
                  {leadName}
                </Text>
              </View>
            </View>
            <View style={styles.headerRight}>
              <View style={[styles.statusPill, { backgroundColor: statusColor + "1A" }]}>
                <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
                <Text style={[styles.statusText, { color: statusColor }]}>{statusLabel}</Text>
              </View>
              {leadId && (
                <TouchableOpacity
                  onPress={() => setScriptsOpen(true)}
                  style={[styles.scriptBtn, { backgroundColor: colors.secondary }]}
                  testID="open-scripts"
                >
                  <Ionicons name="document-text-outline" size={14} color={colors.foreground} />
                  <Text style={[styles.scriptBtnText, { color: colors.foreground }]}>Scripts</Text>
                </TouchableOpacity>
              )}
              {status !== "ended" && (
                <TouchableOpacity
                  onPress={handleEnd}
                  disabled={ending}
                  style={[styles.endBtn, { backgroundColor: colors.destructive }]}
                  testID="end-call-btn"
                >
                  {ending ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <>
                      <Ionicons name="call" size={14} color="#fff" />
                      <Text style={styles.endBtnText}>End</Text>
                    </>
                  )}
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={onClose} style={styles.closeBtn} testID="close-coach">
                <Ionicons name="close" size={22} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
          </View>

          {info && status === "connecting" && (
            <View style={[styles.infoBar, { backgroundColor: colors.secondary }]}>
              <Text style={[styles.infoText, { color: colors.mutedForeground }]}>{info}</Text>
            </View>
          )}

          <View style={styles.body}>
            {/* Transcript */}
            <View style={[styles.pane, { borderBottomColor: colors.border }]}>
              <View style={[styles.paneHeader, { backgroundColor: colors.secondary }]}>
                <Ionicons name="chatbubbles-outline" size={12} color={colors.mutedForeground} />
                <Text style={[styles.paneLabel, { color: colors.mutedForeground }]}>
                  Live Transcript
                </Text>
              </View>
              <ScrollView
                ref={transcriptRef}
                style={styles.paneScroll}
                contentContainerStyle={styles.paneContent}
              >
                {transcript.length === 0 ? (
                  <Text style={[styles.placeholder, { color: colors.mutedForeground }]}>
                    {status === "live"
                      ? "Listening… transcript will appear here as the call progresses."
                      : status === "ended"
                        ? "No transcript available."
                        : "Waiting for the call to connect…"}
                  </Text>
                ) : (
                  transcript.map((l, i) => (
                    <View
                      key={i}
                      style={[
                        styles.line,
                        l.speaker === "agent" ? styles.lineAgent : styles.lineLead,
                      ]}
                    >
                      <View
                        style={[
                          styles.lineBubble,
                          {
                            backgroundColor:
                              l.speaker === "agent" ? colors.primary + "1A" : colors.secondary,
                          },
                        ]}
                      >
                        <Text style={[styles.lineSpeaker, { color: colors.mutedForeground }]}>
                          {l.speaker === "agent" ? "You" : "Lead"}
                        </Text>
                        <Text style={[styles.lineText, { color: colors.foreground }]}>
                          {l.text}
                        </Text>
                      </View>
                    </View>
                  ))
                )}
              </ScrollView>
            </View>

            {/* AI Suggestions */}
            <View style={styles.pane}>
              <View
                style={[
                  styles.paneHeader,
                  { backgroundColor: "#F59E0B14" },
                ]}
              >
                <Ionicons name="sparkles-outline" size={12} color="#F59E0B" />
                <Text style={[styles.paneLabel, { color: "#F59E0B" }]}>
                  AI Coach Suggestions
                </Text>
              </View>
              <ScrollView
                ref={suggestionsRef}
                style={styles.paneScroll}
                contentContainerStyle={styles.paneContent}
              >
                {suggestions.length === 0 ? (
                  <Text style={[styles.placeholder, { color: colors.mutedForeground }]}>
                    Suggestions will appear here every few seconds based on what's said.
                  </Text>
                ) : (
                  suggestions.map((s, i) => (
                    <View
                      key={i}
                      style={[
                        styles.suggestion,
                        {
                          backgroundColor: colors.background,
                          borderLeftColor: "#F59E0B",
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <Text style={[styles.suggestionTime, { color: "#B45309" }]}>
                        {new Date(s.at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </Text>
                      <Text style={[styles.suggestionText, { color: colors.foreground }]}>
                        {s.text}
                      </Text>
                    </View>
                  ))
                )}
              </ScrollView>
            </View>
          </View>

          {/* Persistent in-call script overlay — sits above the AI
              suggestions while the agent is reading from a script so
              they never have to leave the coach. Tap × to dismiss. */}
          {activeScript && (
            <View
              style={[
                styles.scriptOverlay,
                { backgroundColor: colors.card, borderTopColor: colors.border },
              ]}
            >
              <View style={styles.scriptOverlayHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.scriptOverlayLabel, { color: "#A855F7" }]}>
                    SCRIPT
                  </Text>
                  <Text
                    style={[styles.scriptOverlayName, { color: colors.foreground }]}
                    numberOfLines={1}
                  >
                    {activeScript.name}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setScriptsOpen(true)}
                  style={[styles.scriptSwap, { borderColor: colors.border }]}
                  testID="swap-script"
                >
                  <Ionicons name="swap-horizontal" size={14} color={colors.foreground} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setActiveScriptId(null)}
                  style={styles.scriptClose}
                  testID="close-script-overlay"
                >
                  <Ionicons name="close" size={18} color={colors.mutedForeground} />
                </TouchableOpacity>
              </View>
              <ScrollView
                style={styles.scriptOverlayScroll}
                contentContainerStyle={{ padding: 12 }}
              >
                <Text
                  style={[styles.scriptOverlayText, { color: colors.foreground }]}
                  selectable
                >
                  {mergedScript || activeScript.content}
                </Text>
              </ScrollView>
            </View>
          )}
        </View>
      </View>

      {/* Script picker modal */}
      <Modal visible={scriptsOpen} transparent animationType="slide">
        <Pressable style={styles.pickerOverlay} onPress={() => setScriptsOpen(false)}>
          <Pressable
            style={[
              styles.pickerSheet,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View style={[styles.pickerHandle, { backgroundColor: colors.border }]} />
            <Text style={[styles.pickerTitle, { color: colors.foreground }]}>
              Pick a script
            </Text>
            <ScrollView style={{ maxHeight: 420 }}>
              {!scripts || scripts.length === 0 ? (
                <Text
                  style={[styles.pickerEmpty, { color: colors.mutedForeground }]}
                >
                  No scripts yet. Add some from the Scripts library.
                </Text>
              ) : (
                Array.from(scriptsByCategory.entries()).map(([cat, list]) => (
                  <View key={cat} style={{ marginBottom: 14 }}>
                    <Text
                      style={[styles.pickerCat, { color: colors.mutedForeground }]}
                    >
                      {cat.toUpperCase()}
                    </Text>
                    {list.map((s) => (
                      <TouchableOpacity
                        key={s.id}
                        onPress={() => {
                          setActiveScriptId(s.id);
                          setScriptsOpen(false);
                        }}
                        style={[
                          styles.pickerRow,
                          { borderColor: colors.border },
                          s.id === activeScriptId && {
                            backgroundColor: colors.primary + "10",
                            borderColor: colors.primary,
                          },
                        ]}
                      >
                        <Text
                          style={[styles.pickerName, { color: colors.foreground }]}
                          numberOfLines={1}
                        >
                          {s.name}
                          {s.isPrimary ? "  ★" : ""}
                        </Text>
                        <Text
                          style={[styles.pickerPreview, { color: colors.mutedForeground }]}
                          numberOfLines={2}
                        >
                          {s.content}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                ))
              )}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    height: Platform.OS === "web" ? "85%" : "92%",
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    gap: 10,
  },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  iconBubble: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: 15, fontFamily: "Inter_700Bold" },
  subtitle: { fontSize: 12, fontFamily: "Inter_400Regular" },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 20,
  },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  endBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  endBtnText: { color: "#fff", fontSize: 12, fontFamily: "Inter_600SemiBold" },
  closeBtn: { padding: 4 },
  infoBar: { paddingHorizontal: 16, paddingVertical: 6 },
  infoText: { fontSize: 11, fontFamily: "Inter_400Regular" },
  body: { flex: 1, flexDirection: "column" },
  pane: { flex: 1, borderBottomWidth: 1 },
  paneHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  paneLabel: { fontSize: 11, fontFamily: "Inter_600SemiBold", letterSpacing: 0.6 },
  paneScroll: { flex: 1 },
  paneContent: { paddingHorizontal: 14, paddingVertical: 10, gap: 8 },
  placeholder: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    fontStyle: "italic",
    textAlign: "center",
    paddingVertical: 32,
  },
  line: { flexDirection: "row", marginVertical: 2 },
  lineAgent: { justifyContent: "flex-end" },
  lineLead: { justifyContent: "flex-start" },
  lineBubble: { maxWidth: "85%", borderRadius: 12, paddingHorizontal: 10, paddingVertical: 7 },
  lineSpeaker: {
    fontSize: 10,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.5,
    textTransform: "uppercase",
    marginBottom: 2,
  },
  lineText: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 18 },
  suggestion: {
    borderLeftWidth: 3,
    borderWidth: 1,
    borderRadius: 6,
    padding: 10,
    gap: 4,
  },
  suggestionTime: {
    fontSize: 10,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  suggestionText: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 18 },
  scriptBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 6,
  },
  scriptBtnText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  scriptOverlay: {
    maxHeight: "45%",
    borderTopWidth: 2,
  },
  scriptOverlayHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 6,
  },
  scriptOverlayLabel: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.8,
  },
  scriptOverlayName: { fontSize: 14, fontFamily: "Inter_700Bold", marginTop: 1 },
  scriptSwap: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
  },
  scriptClose: { padding: 4 },
  scriptOverlayScroll: { flex: 1 },
  scriptOverlayText: { fontSize: 15, fontFamily: "Inter_400Regular", lineHeight: 22 },
  pickerOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "flex-end",
  },
  pickerSheet: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 24,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: 1,
    gap: 8,
  },
  pickerHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 8,
  },
  pickerTitle: { fontSize: 16, fontFamily: "Inter_700Bold", marginBottom: 6 },
  pickerEmpty: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    paddingVertical: 24,
  },
  pickerCat: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.8,
    marginBottom: 6,
  },
  pickerRow: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 6,
    gap: 3,
  },
  pickerName: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  pickerPreview: { fontSize: 12, fontFamily: "Inter_400Regular" },
});
