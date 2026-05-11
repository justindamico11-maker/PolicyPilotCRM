// Mobile notes feed with @mention autocomplete. Mirrors the web's
// MentionTextarea + LeadNotesList: type "@" to trigger a teammate
// search popover, pick a name to insert the @display-name token, and
// submit. Mentioned users get an in-app notification on the server.

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useColors } from "@/hooks/useColors";
import {
  createLeadNote,
  deleteLeadNote,
  listLeadNotes,
  searchUsers,
  type LeadNote,
  type UserMatch,
} from "@/lib/api-extras";

function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function LeadNotesFeed({ leadId }: { leadId: string }) {
  const colors = useColors();
  const qc = useQueryClient();
  const qk = ["lead-notes", leadId];

  const { data: notes = [], isLoading } = useQuery<LeadNote[]>({
    queryKey: qk,
    queryFn: () => listLeadNotes(leadId),
  });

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
      qc.invalidateQueries({ queryKey: qk });
    },
  });

  const deleteMut = useMutation({
    mutationFn: (noteId: number) => deleteLeadNote(leadId, noteId),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk }),
  });

  // Detect "@<word>" right before the caret. We approximate cursor
  // position with the end of the input (TextInput on RN doesn't expose
  // selection reliably across platforms), which matches the agent's
  // typical typing flow: type forward, never edit mid-string mid-mention.
  const handleChange = (next: string) => {
    setDraft(next);
    // Look at the last token after a whitespace/start.
    const m = next.match(/(?:^|\s)@(\S*)$/);
    if (m) {
      lastTokenStartRef.current = next.length - m[1].length - 1; // index of the @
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
    const next = draft.slice(0, start) + `@${display} `;
    setDraft(next);
    setPendingMentionIds((cur) => Array.from(new Set([...cur, u.id])));
    setMentionQuery(null);
    lastTokenStartRef.current = -1;
    inputRef.current?.focus();
  };

  const submit = () => {
    const content = draft.trim();
    if (!content) return;
    // If the agent wiped every "@" out of the text, drop the mention list
    // too — same guard the web composer uses.
    const hasAtToken = /(^|\s)@\S/.test(draft);
    addMut.mutate({
      content,
      mentionedUserIds: hasAtToken ? pendingMentionIds : [],
    });
  };

  // Highlight mention tokens inside the rendered note body. Match
  // "@<displayName>" greedily so multi-word names render as one chip.
  const renderNoteBody = (n: LeadNote) => {
    const mentionNames = new Set(n.mentions.map((m) => m.displayName));
    if (mentionNames.size === 0) {
      return (
        <Text style={[styles.noteBody, { color: colors.foreground }]}>{n.content}</Text>
      );
    }
    // Build an alternation regex of the known mention display names.
    // Sort longest-first so "Jane Smith" matches before "Jane".
    const escaped = [...mentionNames]
      .sort((a, b) => b.length - a.length)
      .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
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
          )
        )}
      </Text>
    );
  };

  const showSuggestions = mentionQuery !== null && matches.length > 0;

  return (
    <View style={styles.wrap}>
      <Text style={[styles.heading, { color: colors.mutedForeground }]}>NOTES</Text>

      {/* Composer */}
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
                  <View
                    style={[
                      styles.avatar,
                      { backgroundColor: colors.primary + "22" },
                    ]}
                  >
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

      {/* Existing notes */}
      {isLoading ? (
        <ActivityIndicator size="small" color={colors.mutedForeground} style={{ paddingVertical: 12 }} />
      ) : notes.length === 0 ? (
        <Text style={[styles.empty, { color: colors.mutedForeground }]}>No notes yet.</Text>
      ) : (
        notes.map((n) => (
          <View
            key={n.id}
            style={[
              styles.note,
              { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
            ]}
          >
            <View style={styles.noteHeader}>
              <Text style={[styles.noteAuthor, { color: colors.foreground }]} numberOfLines={1}>
                {n.authorName}
              </Text>
              <Text style={[styles.noteTime, { color: colors.mutedForeground }]}>
                {fmtTime(n.createdAt)}
              </Text>
              <TouchableOpacity
                onPress={() => deleteMut.mutate(n.id)}
                style={styles.noteDel}
                testID={`note-delete-${n.id}`}
              >
                <Ionicons name="close" size={14} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
            {renderNoteBody(n)}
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
  suggestions: {
    borderWidth: 1,
    maxHeight: 220,
    overflow: "hidden",
  },
  suggestion: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 8,
    borderBottomWidth: 1,
  },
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
  note: { borderWidth: 1, padding: 10, gap: 4 },
  noteHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  noteAuthor: { fontSize: 12, fontFamily: "Inter_600SemiBold", flex: 1 },
  noteTime: { fontSize: 11, fontFamily: "Inter_400Regular" },
  noteDel: { padding: 2 },
  noteBody: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 20 },
  mentionToken: { fontFamily: "Inter_600SemiBold" },
});
