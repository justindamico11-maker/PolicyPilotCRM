// Mobile follow-up tasks panel: list, check off, add manual tasks.
// Hits the same /api/leads/:id/tasks endpoints the web uses, so any
// task added here shows up on the web dashboard immediately.

import React, { useState } from "react";
import {
  ActivityIndicator,
  Modal,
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
  createLeadTask,
  deleteLeadTask,
  listLeadTasks,
  updateLeadTask,
  type LeadTask,
  type LeadTaskKind,
} from "@/lib/api-extras";

const KIND_OPTIONS: { value: LeadTaskKind; label: string; icon: "call-outline" | "chatbubble-outline" | "mail-outline" | "calendar-outline" }[] = [
  { value: "call", label: "Call", icon: "call-outline" },
  { value: "text", label: "Text", icon: "chatbubble-outline" },
  { value: "email", label: "Email", icon: "mail-outline" },
  { value: "appointment", label: "Appointment", icon: "calendar-outline" },
];

function fmtDue(dueAt: string): string {
  const d = new Date(dueAt);
  if (Number.isNaN(d.getTime())) return dueAt;
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (sameDay) return `Today ${time}`;
  return `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${time}`;
}

export default function LeadFollowUpTasks({ leadId }: { leadId: string }) {
  const colors = useColors();
  const qc = useQueryClient();
  const qk = ["lead-tasks", leadId];

  const { data: tasks = [], isLoading } = useQuery<LeadTask[]>({
    queryKey: qk,
    queryFn: () => listLeadTasks(leadId),
  });

  const [addOpen, setAddOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<LeadTaskKind>("call");
  const [dueDate, setDueDate] = useState("");
  const [dueTime, setDueTime] = useState("");

  const createMut = useMutation({
    mutationFn: (data: { title: string; dueAt: string; kind: LeadTaskKind }) =>
      createLeadTask(leadId, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk });
      setAddOpen(false);
      setTitle("");
      setDueDate("");
      setDueTime("");
      setKind("call");
    },
  });

  const toggleMut = useMutation({
    mutationFn: (t: LeadTask) =>
      updateLeadTask(leadId, t.id, { completed: !t.completedAt }),
    onMutate: async (t) => {
      // Optimistic toggle so the checkbox feels instant.
      await qc.cancelQueries({ queryKey: qk });
      const prev = qc.getQueryData<LeadTask[]>(qk);
      qc.setQueryData<LeadTask[]>(qk, (cur) =>
        (cur ?? []).map((x) =>
          x.id === t.id
            ? { ...x, completedAt: x.completedAt ? null : new Date().toISOString() }
            : x,
        ),
      );
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(qk, ctx.prev);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: qk }),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteLeadTask(leadId, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk }),
  });

  const submitNew = () => {
    const trimmed = title.trim();
    if (!trimmed || !dueDate || !dueTime) return;
    const dueAt = new Date(`${dueDate}T${dueTime}`).toISOString();
    if (Number.isNaN(new Date(dueAt).getTime())) return;
    createMut.mutate({ title: trimmed, dueAt, kind });
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Text style={[styles.heading, { color: colors.mutedForeground }]}>FOLLOW-UP TASKS</Text>
        <TouchableOpacity
          onPress={() => setAddOpen(true)}
          style={[styles.addBtn, { backgroundColor: colors.primary + "18", borderRadius: colors.radius }]}
          testID="add-task-btn"
        >
          <Ionicons name="add" size={14} color={colors.primary} />
          <Text style={[styles.addBtnText, { color: colors.primary }]}>Add</Text>
        </TouchableOpacity>
      </View>

      {isLoading ? (
        <ActivityIndicator size="small" color={colors.mutedForeground} style={{ paddingVertical: 12 }} />
      ) : tasks.length === 0 ? (
        <Text style={[styles.empty, { color: colors.mutedForeground }]}>
          No follow-up tasks yet. Add one to set a reminder.
        </Text>
      ) : (
        tasks.map((t) => {
          const done = !!t.completedAt;
          const opt = KIND_OPTIONS.find((k) => k.value === t.kind) ?? KIND_OPTIONS[0];
          return (
            <View
              key={t.id}
              style={[
                styles.row,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  borderRadius: colors.radius,
                  opacity: done ? 0.55 : 1,
                },
              ]}
            >
              <TouchableOpacity
                onPress={() => toggleMut.mutate(t)}
                style={[
                  styles.check,
                  {
                    borderColor: done ? "#10B981" : colors.border,
                    backgroundColor: done ? "#10B981" : "transparent",
                  },
                ]}
                testID={`toggle-task-${t.id}`}
              >
                {done && <Ionicons name="checkmark" size={14} color="#fff" />}
              </TouchableOpacity>
              <View style={styles.rowBody}>
                <View style={styles.rowTop}>
                  <Ionicons name={opt.icon} size={13} color={colors.mutedForeground} />
                  <Text
                    style={[
                      styles.rowTitle,
                      {
                        color: colors.foreground,
                        textDecorationLine: done ? "line-through" : "none",
                      },
                    ]}
                    numberOfLines={2}
                  >
                    {t.title}
                  </Text>
                </View>
                <Text style={[styles.rowDue, { color: colors.mutedForeground }]}>
                  {fmtDue(t.dueAt)}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => deleteMut.mutate(t.id)}
                style={styles.delBtn}
                testID={`delete-task-${t.id}`}
              >
                <Ionicons name="trash-outline" size={14} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
          );
        })
      )}

      <Modal visible={addOpen} animationType="slide" transparent>
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setAddOpen(false)}
        >
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: colors.card, borderRadius: colors.radius * 2 },
            ]}
          >
            <View style={[styles.modalHandle, { backgroundColor: colors.border }]} />
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>New Follow-Up Task</Text>

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Type</Text>
            <View style={styles.kindRow}>
              {KIND_OPTIONS.map((k) => (
                <TouchableOpacity
                  key={k.value}
                  onPress={() => setKind(k.value)}
                  style={[
                    styles.kindBtn,
                    {
                      backgroundColor: kind === k.value ? colors.primary : colors.secondary,
                      borderRadius: colors.radius,
                    },
                  ]}
                  testID={`task-kind-${k.value}`}
                >
                  <Ionicons
                    name={k.icon}
                    size={14}
                    color={kind === k.value ? colors.primaryForeground : colors.foreground}
                  />
                  <Text
                    style={[
                      styles.kindText,
                      { color: kind === k.value ? colors.primaryForeground : colors.foreground },
                    ]}
                  >
                    {k.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Title</Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. Confirm appointment"
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.input,
                { backgroundColor: colors.secondary, color: colors.foreground, borderRadius: colors.radius / 2 },
              ]}
              testID="task-title"
            />

            <View style={styles.dateRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Date</Text>
                <TextInput
                  value={dueDate}
                  onChangeText={setDueDate}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.mutedForeground}
                  style={[
                    styles.input,
                    { backgroundColor: colors.secondary, color: colors.foreground, borderRadius: colors.radius / 2 },
                  ]}
                  testID="task-date"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Time</Text>
                <TextInput
                  value={dueTime}
                  onChangeText={setDueTime}
                  placeholder="14:30"
                  placeholderTextColor={colors.mutedForeground}
                  style={[
                    styles.input,
                    { backgroundColor: colors.secondary, color: colors.foreground, borderRadius: colors.radius / 2 },
                  ]}
                  testID="task-time"
                />
              </View>
            </View>

            <TouchableOpacity
              onPress={submitNew}
              disabled={createMut.isPending || !title.trim() || !dueDate || !dueTime}
              style={[
                styles.saveBtn,
                {
                  backgroundColor:
                    createMut.isPending || !title.trim() || !dueDate || !dueTime
                      ? colors.secondary
                      : colors.primary,
                  borderRadius: colors.radius,
                },
              ]}
              testID="task-save"
            >
              {createMut.isPending ? (
                <ActivityIndicator color={colors.primaryForeground} size="small" />
              ) : (
                <Text style={[styles.saveBtnText, { color: colors.primaryForeground }]}>
                  Add Task
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  heading: { fontSize: 11, fontFamily: "Inter_600SemiBold", letterSpacing: 0.8 },
  addBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  addBtnText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  empty: { fontSize: 13, fontFamily: "Inter_400Regular", paddingVertical: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    padding: 10,
  },
  check: {
    width: 22,
    height: 22,
    borderRadius: 4,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  rowBody: { flex: 1, gap: 2 },
  rowTop: { flexDirection: "row", alignItems: "center", gap: 6 },
  rowTitle: { fontSize: 13, fontFamily: "Inter_500Medium", flex: 1 },
  rowDue: { fontSize: 11, fontFamily: "Inter_400Regular" },
  delBtn: { padding: 4 },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "flex-end",
  },
  modalSheet: { padding: 20, paddingBottom: Platform.OS === "ios" ? 36 : 20, gap: 10 },
  modalHandle: { width: 40, height: 4, borderRadius: 2, alignSelf: "center", marginBottom: 4 },
  modalTitle: { fontSize: 17, fontFamily: "Inter_700Bold", marginBottom: 6 },
  fieldLabel: { fontSize: 11, fontFamily: "Inter_500Medium" },
  input: { padding: 10, fontSize: 14, fontFamily: "Inter_400Regular" },
  kindRow: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  kindBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  kindText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  dateRow: { flexDirection: "row", gap: 10 },
  saveBtn: {
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
  },
  saveBtnText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
});
