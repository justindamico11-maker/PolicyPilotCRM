import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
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
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppHeader } from "@/components/AppHeader";
import { useColors } from "@/hooks/useColors";
import {
  clockIn,
  clockOut,
  deleteTimeEntry,
  fetchCurrentTimeEntry,
  fetchTimeEntries,
  fetchTimeSummary,
  patchTimeEntry,
  type TimeEntry,
} from "@/lib/api-mobile";

function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}h ${m.toString().padStart(2, "0")}m`;
}
function fmtClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${r
    .toString()
    .padStart(2, "0")}`;
}
function localIsoMinute(date: Date): string {
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}
function parseLocalIso(input: string): string | null {
  const m = input.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/);
  if (!m) return null;
  const d = new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
  );
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export default function TimeClockScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();

  const { data: current, refetch: refetchCurrent } = useQuery<TimeEntry | null>({
    queryKey: ["time", "current"],
    queryFn: fetchCurrentTimeEntry,
  });
  const { data: summary, refetch: refetchSummary } = useQuery({
    queryKey: ["time", "summary"],
    queryFn: fetchTimeSummary,
  });
  const {
    data: entries,
    refetch: refetchEntries,
    isRefetching,
  } = useQuery<TimeEntry[]>({
    queryKey: ["time", "entries"],
    queryFn: () => fetchTimeEntries(50),
  });

  const refresh = () => {
    refetchCurrent();
    refetchSummary();
    refetchEntries();
  };

  const inMut = useMutation({
    mutationFn: clockIn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["time"] });
    },
    onError: (e: Error) => Alert.alert("Could not clock in", e.message),
  });
  const outMut = useMutation({
    mutationFn: clockOut,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["time"] });
    },
    onError: (e: Error) => Alert.alert("Could not clock out", e.message),
  });

  const [tick, setTick] = useState(Date.now());
  useEffect(() => {
    if (!current) return;
    const id = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [current]);

  const liveSeconds = useMemo(() => {
    if (!current?.clockedIn) return 0;
    return Math.max(0, (tick - new Date(current.clockedIn).getTime()) / 1000);
  }, [current, tick]);

  const [editEntry, setEditEntry] = useState<TimeEntry | null>(null);
  const [editIn, setEditIn] = useState("");
  const [editOut, setEditOut] = useState("");

  const openEdit = (e: TimeEntry) => {
    setEditEntry(e);
    setEditIn(localIsoMinute(new Date(e.clockedIn)));
    setEditOut(e.clockedOut ? localIsoMinute(new Date(e.clockedOut)) : "");
  };

  const editMut = useMutation({
    mutationFn: () => {
      const inIso = parseLocalIso(editIn);
      if (!inIso) throw new Error("Invalid clock-in time");
      const outIso =
        editOut.trim() === "" ? null : parseLocalIso(editOut);
      if (editOut.trim() !== "" && !outIso) throw new Error("Invalid clock-out time");
      return patchTimeEntry(editEntry!.id, { clockedIn: inIso, clockedOut: outIso });
    },
    onSuccess: () => {
      setEditEntry(null);
      qc.invalidateQueries({ queryKey: ["time"] });
    },
    onError: (e: Error) => Alert.alert("Could not save", e.message),
  });
  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteTimeEntry(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["time"] }),
    onError: (e: Error) => Alert.alert("Could not delete", e.message),
  });

  const isClockedIn = !!current;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader title="Time Clock" showBack />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: (Platform.OS === "web" ? 24 : insets.bottom) + 80 },
        ]}
        refreshControl={
          <RefreshControl refreshing={isRefetching} onRefresh={refresh} />
        }
      >
        {/* Big timer card */}
        <View
          style={[
            styles.timerCard,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: colors.radius,
            },
          ]}
        >
          <Text style={[styles.timerLabel, { color: colors.mutedForeground }]}>
            {isClockedIn ? "Clocked in for" : "Currently off the clock"}
          </Text>
          <Text style={[styles.timer, { color: colors.foreground }]}>
            {isClockedIn ? fmtClock(liveSeconds) : "00:00:00"}
          </Text>
          {isClockedIn && current && (
            <Text style={[styles.timerSub, { color: colors.mutedForeground }]}>
              Since {new Date(current.clockedIn).toLocaleString()}
            </Text>
          )}
          <TouchableOpacity
            disabled={inMut.isPending || outMut.isPending}
            onPress={() => (isClockedIn ? outMut.mutate() : inMut.mutate())}
            style={[
              styles.bigBtn,
              {
                backgroundColor: isClockedIn ? "#EF4444" : colors.primary,
                borderRadius: colors.radius,
              },
            ]}
          >
            {inMut.isPending || outMut.isPending ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Ionicons
                  name={isClockedIn ? "stop-circle-outline" : "play-circle-outline"}
                  size={20}
                  color="#fff"
                />
                <Text style={styles.bigBtnText}>
                  {isClockedIn ? "Clock Out" : "Clock In"}
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {/* Summary */}
        <View style={styles.summaryRow}>
          {(["today", "week", "month", "year"] as const).map((k) => {
            const s = summary
              ? summary[`${k}Seconds` as keyof typeof summary]
              : 0;
            const label = k === "today" ? "Today" : k === "week" ? "This Week" : k === "month" ? "This Month" : "This Year";
            return (
              <View
                key={k}
                style={[
                  styles.summaryCard,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    borderRadius: colors.radius,
                  },
                ]}
              >
                <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>
                  {label}
                </Text>
                <Text style={[styles.summaryValue, { color: colors.foreground }]}>
                  {fmtDuration(Number(s ?? 0))}
                </Text>
              </View>
            );
          })}
        </View>

        {/* Entries */}
        <Text style={[styles.h1, { color: colors.foreground, marginTop: 4 }]}>
          Recent Entries
        </Text>
        {(entries ?? []).length === 0 && (
          <View
            style={[
              styles.entryCard,
              { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
            ]}
          >
            <Text style={[styles.empty, { color: colors.mutedForeground }]}>
              No time entries yet. Clock in to start tracking.
            </Text>
          </View>
        )}
        {(entries ?? []).map((e) => {
          const start = new Date(e.clockedIn);
          const end = e.clockedOut ? new Date(e.clockedOut) : null;
          const seconds = end
            ? (end.getTime() - start.getTime()) / 1000
            : (Date.now() - start.getTime()) / 1000;
          return (
            <View
              key={e.id}
              style={[
                styles.entryCard,
                { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
              ]}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.entryDate, { color: colors.foreground }]}>
                  {start.toLocaleDateString(undefined, {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                  })}
                </Text>
                <Text style={[styles.entryTime, { color: colors.mutedForeground }]}>
                  {start.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                  {" → "}
                  {end
                    ? end.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
                    : "ongoing"}
                </Text>
              </View>
              <Text style={[styles.entryDur, { color: colors.foreground }]}>
                {fmtDuration(seconds)}
              </Text>
              <TouchableOpacity
                onPress={() => openEdit(e)}
                style={[styles.entryAction, { backgroundColor: colors.secondary }]}
              >
                <Ionicons name="create-outline" size={14} color={colors.foreground} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() =>
                  Alert.alert("Delete entry?", "This time entry will be removed.", [
                    { text: "Cancel", style: "cancel" },
                    {
                      text: "Delete",
                      style: "destructive",
                      onPress: () => deleteMut.mutate(e.id),
                    },
                  ])
                }
                style={[styles.entryAction, { backgroundColor: "#EF444422" }]}
              >
                <Ionicons name="trash-outline" size={14} color="#EF4444" />
              </TouchableOpacity>
            </View>
          );
        })}
      </ScrollView>

      {/* Edit entry */}
      {editEntry && (
        <Pressable style={sheet.backdrop} onPress={() => setEditEntry(null)}>
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[
              sheet.card,
              { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
            ]}
          >
            <Text style={[sheet.title, { color: colors.foreground }]}>Edit Entry</Text>
            <Text style={[sheet.hint, { color: colors.mutedForeground }]}>
              Use YYYY-MM-DD HH:MM (24-hour, your local time).
            </Text>
            <View style={{ gap: 6 }}>
              <Text style={[sheet.label, { color: colors.mutedForeground }]}>Clock in</Text>
              <TextInput
                value={editIn}
                onChangeText={setEditIn}
                placeholderTextColor={colors.mutedForeground}
                placeholder="2026-05-11 09:30"
                autoCapitalize="none"
                style={[
                  sheet.input,
                  {
                    color: colors.foreground,
                    backgroundColor: colors.secondary,
                    borderRadius: colors.radius,
                  },
                ]}
              />
            </View>
            <View style={{ gap: 6 }}>
              <Text style={[sheet.label, { color: colors.mutedForeground }]}>
                Clock out (leave blank if still on the clock)
              </Text>
              <TextInput
                value={editOut}
                onChangeText={setEditOut}
                placeholderTextColor={colors.mutedForeground}
                placeholder="2026-05-11 17:00"
                autoCapitalize="none"
                style={[
                  sheet.input,
                  {
                    color: colors.foreground,
                    backgroundColor: colors.secondary,
                    borderRadius: colors.radius,
                  },
                ]}
              />
            </View>
            <View style={sheet.actions}>
              <TouchableOpacity
                onPress={() => setEditEntry(null)}
                style={[sheet.btn, { backgroundColor: colors.secondary, borderRadius: colors.radius }]}
              >
                <Text style={[sheet.btnText, { color: colors.foreground }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => editMut.mutate()}
                disabled={editMut.isPending}
                style={[
                  sheet.btn,
                  { backgroundColor: colors.primary, borderRadius: colors.radius, opacity: editMut.isPending ? 0.6 : 1 },
                ]}
              >
                {editMut.isPending ? (
                  <ActivityIndicator color={colors.primaryForeground} />
                ) : (
                  <Text style={[sheet.btnText, { color: colors.primaryForeground }]}>
                    Save
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 16, gap: 14 },
  timerCard: { borderWidth: 1, padding: 20, alignItems: "center", gap: 8 },
  timerLabel: { fontSize: 12, fontFamily: "Inter_500Medium" },
  timer: { fontSize: 44, fontFamily: "Inter_700Bold", letterSpacing: 1 },
  timerSub: { fontSize: 11, fontFamily: "Inter_400Regular", marginBottom: 6 },
  bigBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 24,
    paddingVertical: 14,
    minWidth: 180,
    justifyContent: "center",
  },
  bigBtnText: { color: "#fff", fontSize: 15, fontFamily: "Inter_700Bold" },
  summaryRow: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  summaryCard: { flexBasis: "47%", flexGrow: 1, padding: 14, borderWidth: 1 },
  summaryLabel: { fontSize: 11, fontFamily: "Inter_500Medium" },
  summaryValue: { fontSize: 18, fontFamily: "Inter_700Bold", marginTop: 4 },
  h1: { fontSize: 16, fontFamily: "Inter_700Bold" },
  entryCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderWidth: 1,
  },
  entryDate: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  entryTime: { fontSize: 11, fontFamily: "Inter_400Regular", marginTop: 2 },
  entryDur: { fontSize: 13, fontFamily: "Inter_700Bold" },
  entryAction: {
    width: 30,
    height: 30,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  empty: { fontSize: 13, fontFamily: "Inter_400Regular", padding: 8, textAlign: "center" },
});

const sheet = StyleSheet.create({
  backdrop: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  card: { width: "100%", maxWidth: 380, padding: 18, gap: 12, borderWidth: 1 },
  title: { fontSize: 16, fontFamily: "Inter_700Bold" },
  hint: { fontSize: 11, fontFamily: "Inter_400Regular" },
  label: { fontSize: 12, fontFamily: "Inter_500Medium" },
  input: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 4 },
  btn: { paddingHorizontal: 14, paddingVertical: 10 },
  btnText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
});
