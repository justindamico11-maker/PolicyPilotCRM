// Mobile mirror of the web's LiveCallCoach modal: subscribes to the
// /api/calls/:id/stream SSE feed and renders the running transcript +
// AI suggestions side-by-side. Works on Expo Web (native EventSource)
// and React Native (fetch streaming via lib/sse.ts).

import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { openSse } from "@/lib/sse";
import { endCallSession } from "@/lib/api-extras";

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
  leadName,
  onClose,
  onEnded,
}: {
  visible: boolean;
  sessionId: string | null;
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
        </View>
      </View>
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
});
