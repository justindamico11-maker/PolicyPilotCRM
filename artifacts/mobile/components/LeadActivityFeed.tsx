import React, { useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "@workspace/api-client-react";
import { useColors } from "@/hooks/useColors";
import {
  createLeadNote,
  deleteLeadNote,
  listLeadNotes,
  searchUsers,
  type LeadNote,
  type UserMatch,
} from "@/lib/api-extras";

type ActivityRow = {
  id: number;
  type:
    | "call_out"
    | "call_in"
    | "sms_out"
    | "sms_in"
    | "status_change"
    | "stage_change"
    | "policy_status_change"
    | "appointment_set"
    | "mention";
  content: string | null;
  fromPhone: string | null;
  success: boolean;
  outcome?: string | null;
  userName?: string;
  createdAt: string;
};

type FeedItem =
  | { kind: "note"; ts: number; note: LeadNote }
  | { kind: "activity"; ts: number; row: ActivityRow };

type DayBucket = { day: string; items: FeedItem[] };

function dayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const today = new Date();
  const yest = new Date();
  yest.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" });
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

const STATUS_LABEL: Record<string, string> = {
  sold: "Delivered",
  in_progress: "In Progress",
  dead: "Dead",
  cancelled: "Cancelled",
  issued_paid: "Issued / Paid",
  approved: "Approved",
  underwriting: "Underwriting",
  denied: "Denied",
};

function statusLabel(raw: string | null): string {
  if (!raw) return "cleared";
  return STATUS_LABEL[raw] ?? raw;
}

export default function LeadActivityFeed({ leadId }: { leadId: string }) {
  const colors = useColors();
  const qc = useQueryClient();

  const notesQk = ["lead-notes", leadId];
  const actQk = ["lead-activity", leadId];

  const { data: notes = [], isLoading: notesLoading } = useQuery<LeadNote[]>({
    queryKey: notesQk,
    queryFn: () => listLeadNotes(leadId),
  });

  const { data: activity = [], isLoading: actLoading } = useQuery<ActivityRow[]>({
    queryKey: actQk,
    queryFn: () => customFetch(`/api/leads/${leadId}/activity`),
    refetchInterval: 30_000,
  });

  // Composer state
  const [draft, setDraft] = useState("");
  const [pendingMentionIds, setPendingMentionIds] = useState<string[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const inputRef = useRef<TextInput>(null);
  const lastTokenStartRef = useRef<number>(-1);

  const { data: matches = [] } = useQuery<UserMatch[]>({
    queryKey: ["user-search", mentionQuery],
    queryFn: () => searchUsers(mentionQuery ?? ""),
    enabled: mentionQuery !== null,
    staleTime: 10_000,
  });

  const addMut = useMutation({
    mutationFn: (data: { content: string; mentionedUserIds: string[] }) =>
      createLeadNote(leadId, data),
    onSuccess: () => {
      setDraft("");
      setPendingMentionIds([]);
      setMentionQuery(null);
      qc.invalidateQueries({ queryKey: notesQk });
    },
  });

  const delNoteMut = useMutation({
    mutationFn: (noteId: number) => deleteLeadNote(leadId, noteId),
    onSuccess: () => qc.invalidateQueries({ queryKey: notesQk }),
  });

  const handleChange = (next: string) => {
    setDraft(next);
    const m = next.match(/(?:^|\s)@(\S*)$/);
    if (m) {
      lastTokenStartRef.current = next.length - m[1].length - 1;
      setMentionQuery(m[1]);
    } else {
      lastTokenStartRef.current = -1;
      setMentionQuery(null);
    }
  };

  const insertMention = (u: UserMatch) => {
    const start = lastTokenStartRef.current;
    if (start < 0) return;
    const display = u.displayName || `${u.firstName} ${u.lastName}`.trim() || u.email;
    setDraft(draft.slice(0, start) + `@${display} `);
    setPendingMentionIds((cur) => Array.from(new Set([...cur, u.id])));
    setMentionQuery(null);
    lastTokenStartRef.current = -1;
    inputRef.current?.focus();
  };

  const submit = () => {
    const content = draft.trim();
    if (!content) return;
    const hasAtToken = /(^|\s)@\S/.test(draft);
    addMut.mutate({
      content,
      mentionedUserIds: hasAtToken ? pendingMentionIds : [],
    });
  };

  // Merge notes + activity into one feed, group by day, sort newest first.
  const buckets: DayBucket[] = useMemo(() => {
    const items: FeedItem[] = [];
    for (const n of notes) {
      items.push({ kind: "note", ts: Date.parse(n.createdAt) || 0, note: n });
    }
    for (const r of activity) {
      items.push({ kind: "activity", ts: Date.parse(r.createdAt) || 0, row: r });
    }
    items.sort((a, b) => b.ts - a.ts);
    const groups = new Map<string, FeedItem[]>();
    for (const it of items) {
      const iso = it.kind === "note" ? it.note.createdAt : it.row.createdAt;
      const key = dayKey(iso);
      const arr = groups.get(key) ?? [];
      arr.push(it);
      groups.set(key, arr);
    }
    return Array.from(groups.entries()).map(([day, items]) => ({ day, items }));
  }, [notes, activity]);

  const showSuggestions = mentionQuery !== null && matches.length > 0;
  const loading = notesLoading || actLoading;

  const renderNoteBody = (n: LeadNote) => {
    const mentionNames = new Set(n.mentions.map((m) => m.displayName));
    if (mentionNames.size === 0) {
      return <Text style={[styles.noteBody, { color: colors.foreground }]}>{n.content}</Text>;
    }
    const escaped = [...mentionNames]
      .sort((a, b) => b.length - a.length)
      .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const re = new RegExp(`@(${escaped.join("|")})`, "g");
    const parts: { text: string; mention: boolean }[] = [];
    let last = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(n.content)) !== null) {
      if (match.index > last) parts.push({ text: n.content.slice(last, match.index), mention: false });
      parts.push({ text: match[0], mention: true });
      last = match.index + match[0].length;
    }
    if (last < n.content.length) parts.push({ text: n.content.slice(last), mention: false });
    return (
      <Text style={[styles.noteBody, { color: colors.foreground }]}>
        {parts.map((p, i) =>
          p.mention ? (
            <Text key={i} style={[styles.mentionToken, { color: colors.primary }]}>
              {p.text}
            </Text>
          ) : (
            <Text key={i}>{p.text}</Text>
          ),
        )}
      </Text>
    );
  };

  const renderActivity = (row: ActivityRow) => {
    const time = fmtTime(row.createdAt);
    const who = row.userName ? row.userName : "";

    if (row.type === "sms_out" || row.type === "sms_in") {
      const isOut = row.type === "sms_out";
      return (
        <View style={[styles.bubbleRow, { alignItems: isOut ? "flex-end" : "flex-start" }]}>
          <View
            style={[
              styles.bubble,
              isOut
                ? { backgroundColor: "#007AFF", borderBottomRightRadius: 6 }
                : { backgroundColor: "#E9E9EB", borderBottomLeftRadius: 6 },
            ]}
          >
            <Text style={[styles.bubbleText, { color: isOut ? "#FFFFFF" : "#000000" }]}>
              {row.content ?? ""}
            </Text>
          </View>
          <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
            {isOut ? "Sent" : "Received"} · {time}
            {!row.success ? <Text style={{ color: colors.destructive }}> (failed)</Text> : null}
          </Text>
        </View>
      );
    }

    let icon: React.ComponentProps<typeof Ionicons>["name"] = "ellipse-outline";
    let iconColor = colors.mutedForeground;
    let title: string = row.type;
    let subtitle: string | null = null;

    switch (row.type) {
      case "call_out":
        icon = "call-outline";
        iconColor = colors.primary;
        title = "Call placed";
        subtitle = row.outcome ?? null;
        break;
      case "call_in":
        icon = "call-outline";
        iconColor = "#10B981";
        title = "Call received";
        break;
      case "status_change":
        icon = "flag-outline";
        iconColor = "#F59E0B";
        title = `Status set to ${statusLabel(row.content)}`;
        break;
      case "stage_change":
        icon = "git-branch-outline";
        iconColor = "#8B5CF6";
        title = `Stage moved to ${row.content ?? "unset"}`;
        break;
      case "policy_status_change":
        icon = "shield-checkmark-outline";
        iconColor = "#06B6D4";
        title = `Policy status: ${statusLabel(row.content)}`;
        break;
      case "appointment_set":
        icon = "calendar-outline";
        iconColor = "#8B5CF6";
        title = "Appointment scheduled";
        subtitle = row.content;
        break;
      case "mention":
        icon = "at-outline";
        iconColor = colors.primary;
        title = "You were mentioned in a note";
        subtitle = row.content;
        break;
    }

    return (
      <View
        style={[
          styles.eventRow,
          { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
        ]}
      >
        <View style={[styles.eventIcon, { backgroundColor: iconColor + "22" }]}>
          <Ionicons name={icon} size={14} color={iconColor} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.eventTitle, { color: colors.foreground }]} numberOfLines={2}>
            {title}
            {!row.success ? <Text style={{ color: colors.destructive }}> (failed)</Text> : null}
          </Text>
          {!!subtitle && (
            <Text style={[styles.eventSub, { color: colors.mutedForeground }]} numberOfLines={2}>
              {subtitle}
            </Text>
          )}
          <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
            {time}
            {who ? ` · ${who}` : ""}
          </Text>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.wrap}>
      <Text style={[styles.heading, { color: colors.mutedForeground }]}>ACTIVITY</Text>

      {/* Note composer */}
      <View
        style={[
          styles.composer,
          { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
        ]}
      >
        <TextInput
          ref={inputRef}
          value={draft}
          onChangeText={handleChange}
          placeholder="Add a note. Type @ to mention a teammate."
          placeholderTextColor={colors.mutedForeground}
          multiline
          style={[styles.composerInput, { color: colors.foreground }]}
          testID="note-composer"
        />
        {showSuggestions && (
          <View
            style={[
              styles.suggestions,
              { backgroundColor: colors.background, borderColor: colors.border, borderRadius: colors.radius },
            ]}
          >
            <FlatList
              data={matches.slice(0, 6)}
              keyExtractor={(u) => u.id}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <TouchableOpacity
                  onPress={() => insertMention(item)}
                  style={[styles.suggestion, { borderBottomColor: colors.border }]}
                  testID={`mention-${item.id}`}
                >
                  <View style={[styles.avatar, { backgroundColor: colors.primary + "22" }]}>
                    <Text style={[styles.avatarText, { color: colors.primary }]}>
                      {(item.firstName?.[0] ?? item.email[0] ?? "?").toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.suggestionName, { color: colors.foreground }]} numberOfLines={1}>
                      {item.displayName || `${item.firstName} ${item.lastName}`.trim() || item.email}
                    </Text>
                    <Text style={[styles.suggestionEmail, { color: colors.mutedForeground }]} numberOfLines={1}>
                      {item.email}
                    </Text>
                  </View>
                </TouchableOpacity>
              )}
            />
          </View>
        )}
        <View style={styles.composerActions}>
          <Text style={[styles.composerHint, { color: colors.mutedForeground }]}>
            {pendingMentionIds.length > 0
              ? `${pendingMentionIds.length} teammate${pendingMentionIds.length > 1 ? "s" : ""} will be notified`
              : "Type @ to notify a teammate"}
          </Text>
          <TouchableOpacity
            onPress={submit}
            disabled={addMut.isPending || !draft.trim()}
            style={[
              styles.sendBtn,
              {
                backgroundColor: !draft.trim() ? colors.secondary : colors.primary,
                borderRadius: colors.radius,
              },
            ]}
            testID="note-send"
          >
            {addMut.isPending ? (
              <ActivityIndicator size="small" color={colors.primaryForeground} />
            ) : (
              <>
                <Ionicons
                  name="send"
                  size={13}
                  color={!draft.trim() ? colors.mutedForeground : colors.primaryForeground}
                />
                <Text
                  style={[
                    styles.sendBtnText,
                    { color: !draft.trim() ? colors.mutedForeground : colors.primaryForeground },
                  ]}
                >
                  Add Note
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* Unified feed: notes + activity merged, grouped by day */}
      {loading ? (
        <ActivityIndicator size="small" color={colors.mutedForeground} style={{ paddingVertical: 16 }} />
      ) : buckets.length === 0 ? (
        <Text style={[styles.empty, { color: colors.mutedForeground }]}>
          No activity on this lead yet.
        </Text>
      ) : (
        buckets.map((b) => (
          <View key={b.day} style={styles.bucket}>
            <Text style={[styles.dayLabel, { color: colors.mutedForeground }]}>{b.day}</Text>
            {b.items.map((it) =>
              it.kind === "note" ? (
                <View
                  key={`n-${it.note.id}`}
                  style={[
                    styles.note,
                    { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
                  ]}
                >
                  <View style={styles.noteHeader}>
                    <View style={[styles.noteIcon, { backgroundColor: colors.primary + "22" }]}>
                      <Ionicons name="document-text-outline" size={12} color={colors.primary} />
                    </View>
                    <Text style={[styles.noteAuthor, { color: colors.foreground }]} numberOfLines={1}>
                      {it.note.authorName}
                    </Text>
                    <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
                      {fmtTime(it.note.createdAt)}
                    </Text>
                    <TouchableOpacity
                      onPress={() => delNoteMut.mutate(it.note.id)}
                      style={styles.noteDel}
                      testID={`note-delete-${it.note.id}`}
                    >
                      <Ionicons name="close" size={14} color={colors.mutedForeground} />
                    </TouchableOpacity>
                  </View>
                  {renderNoteBody(it.note)}
                </View>
              ) : (
                <View key={`a-${it.row.id}`}>{renderActivity(it.row)}</View>
              ),
            )}
          </View>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  heading: { fontSize: 11, fontFamily: "Inter_600SemiBold", letterSpacing: 0.8 },
  composer: { borderWidth: 1, padding: 10, gap: 8 },
  composerInput: {
    minHeight: 60,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    lineHeight: 20,
    textAlignVertical: "top",
  },
  composerActions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  composerHint: { fontSize: 11, fontFamily: "Inter_400Regular", flex: 1 },
  sendBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  sendBtnText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  suggestions: { borderWidth: 1, maxHeight: 220, overflow: "hidden" },
  suggestion: { flexDirection: "row", alignItems: "center", gap: 8, padding: 8, borderBottomWidth: 1 },
  avatar: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontSize: 11, fontFamily: "Inter_700Bold" },
  suggestionName: { fontSize: 13, fontFamily: "Inter_500Medium" },
  suggestionEmail: { fontSize: 11, fontFamily: "Inter_400Regular" },
  empty: { fontSize: 13, fontFamily: "Inter_400Regular", paddingVertical: 8 },
  bucket: { gap: 6, marginTop: 4 },
  dayLabel: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    letterSpacing: 1,
    textTransform: "uppercase",
    marginTop: 6,
  },
  note: { borderWidth: 1, padding: 10, gap: 4 },
  noteHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  noteIcon: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  noteAuthor: { fontSize: 12, fontFamily: "Inter_600SemiBold", flex: 1 },
  noteDel: { padding: 2 },
  noteBody: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 20 },
  mentionToken: { fontFamily: "Inter_600SemiBold" },
  bubbleRow: { gap: 4, marginVertical: 2 },
  bubble: {
    maxWidth: "85%",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
  },
  bubbleText: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 19 },
  eventRow: {
    flexDirection: "row",
    gap: 10,
    padding: 10,
    borderWidth: 1,
    alignItems: "flex-start",
  },
  eventIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  eventTitle: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  eventSub: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  metaText: { fontSize: 11, fontFamily: "Inter_400Regular", marginTop: 2 },
});
