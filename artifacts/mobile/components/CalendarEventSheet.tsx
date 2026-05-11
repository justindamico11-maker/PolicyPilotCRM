import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import {
  AppointmentReminder,
  getListAppointmentsQueryKey,
  useDeleteAppointment,
  useInitiateCall,
  useUpdateAppointment,
} from "@workspace/api-client-react";
import {
  CATEGORY_STYLES,
  categorize,
  formatDayLong,
  formatTime,
  isTask,
} from "@/lib/calendar-shared";

type Props = {
  appointment: AppointmentReminder | null;
  onClose: () => void;
  onEdit: (a: AppointmentReminder) => void;
  onReschedule: (a: AppointmentReminder) => void;
};

/**
 * Bottom-sheet detail for a calendar event with quick actions: call
 * lead, open lead, edit, reschedule (opens edit), mark complete,
 * delete. Mirrors the web Appointments dialog actions.
 */
export function CalendarEventSheet({
  appointment,
  onClose,
  onEdit,
  onReschedule,
}: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const callMut = useInitiateCall();
  const updateMut = useUpdateAppointment();
  const deleteMut = useDeleteAppointment();
  const [calling, setCalling] = useState(false);
  const [toggling, setToggling] = useState(false);

  if (!appointment) return null;
  const a = appointment;
  const cat = categorize(a);
  const style = CATEGORY_STYLES[cat];
  const date = new Date(a.date);
  const done = !!a.completedAt;
  const task = isTask(a);

  const close = () => onClose();

  const callLead = async () => {
    if (!a.phone) {
      Alert.alert("No phone number", "This event has no phone on file.");
      return;
    }
    setCalling(true);
    try {
      await callMut.mutateAsync({ data: { to: a.phone, leadId: a.leadId } });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Couldn't start call.";
      Alert.alert("Call failed", msg);
    } finally {
      setCalling(false);
    }
  };

  const openLead = () => {
    if (!a.leadId) return;
    close();
    router.push(`/lead/${a.leadId}` as never);
  };

  const toggleDone = async () => {
    setToggling(true);
    try {
      await updateMut.mutateAsync({ id: a.id, data: { completed: !done } });
      qc.invalidateQueries({ queryKey: getListAppointmentsQueryKey() });
      close();
    } catch {
      Alert.alert("Couldn't update", done ? "Reopen failed." : "Mark complete failed.");
    } finally {
      setToggling(false);
    }
  };

  const remove = () => {
    Alert.alert("Cancel this event?", "This deletes the appointment for everyone.", [
      { text: "Keep", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await deleteMut.mutateAsync({ id: a.id });
            qc.invalidateQueries({ queryKey: getListAppointmentsQueryKey() });
            close();
          } catch {
            Alert.alert("Couldn't delete", "Please try again.");
          }
        },
      },
    ]);
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close}>
        <Pressable
          style={[
            styles.sheet,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              paddingBottom: insets.bottom + 16,
            },
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={styles.handle} />

          {/* Category swatch + title */}
          <View style={styles.header}>
            <View style={[styles.swatch, { backgroundColor: style.bar }]} />
            <View style={styles.headerBody}>
              <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={2}>
                {a.leadName || "Untitled event"}
              </Text>
              <View style={styles.metaRow}>
                <View style={[styles.tag, { backgroundColor: style.bg }]}>
                  <Text style={[styles.tagText, { color: style.fg }]}>{style.label}</Text>
                </View>
                {done ? (
                  <View style={[styles.tag, { backgroundColor: "#10B98114" }]}>
                    <Text style={[styles.tagText, { color: "#10B981" }]}>Done</Text>
                  </View>
                ) : null}
              </View>
            </View>
            <TouchableOpacity onPress={close} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>

          {/* When */}
          <View style={styles.row}>
            <Ionicons name="time-outline" size={16} color={colors.mutedForeground} />
            <View style={styles.rowText}>
              <Text style={[styles.rowLabel, { color: colors.foreground }]}>
                {formatDayLong(date)}
              </Text>
              <Text style={[styles.rowSub, { color: colors.mutedForeground }]}>
                {formatTime(date)}
              </Text>
            </View>
          </View>

          {/* Phone */}
          {!task && a.phone ? (
            <View style={styles.row}>
              <Ionicons name="call-outline" size={16} color={colors.mutedForeground} />
              <Text style={[styles.rowLabel, { color: colors.foreground, flex: 1 }]}>
                {a.phone}
              </Text>
            </View>
          ) : null}

          {/* Address */}
          {a.address ? (
            <TouchableOpacity
              style={styles.row}
              onPress={() =>
                Linking.openURL(
                  `https://maps.${Platform.OS === "ios" ? "apple" : "google"}.com/?q=${encodeURIComponent(a.address!)}`,
                )
              }
            >
              <Ionicons name="location-outline" size={16} color={colors.mutedForeground} />
              <Text
                style={[styles.rowLabel, { color: colors.primary, flex: 1 }]}
                numberOfLines={2}
              >
                {a.address}
              </Text>
            </TouchableOpacity>
          ) : null}

          {/* Meeting link */}
          {a.meetingLink ? (
            <TouchableOpacity style={styles.row} onPress={() => Linking.openURL(a.meetingLink!)}>
              <Ionicons name="videocam-outline" size={16} color={colors.mutedForeground} />
              <Text
                style={[styles.rowLabel, { color: colors.primary, flex: 1 }]}
                numberOfLines={1}
              >
                Join meeting
              </Text>
            </TouchableOpacity>
          ) : null}

          {/* Notes */}
          {a.notes ? (
            <View style={[styles.row, { alignItems: "flex-start" }]}>
              <Ionicons name="document-text-outline" size={16} color={colors.mutedForeground} />
              <Text style={[styles.rowSub, { color: colors.mutedForeground, flex: 1 }]}>
                {a.notes}
              </Text>
            </View>
          ) : null}

          {/* Actions */}
          <View style={styles.actions}>
            {!task ? (
              <ActionBtn
                icon="call"
                label="Call lead"
                color="#10B981"
                onPress={callLead}
                loading={calling}
              />
            ) : null}
            {!task ? (
              <ActionBtn
                icon="person"
                label="Open lead"
                color={colors.primary}
                onPress={openLead}
              />
            ) : null}
            <ActionBtn
              icon="create-outline"
              label="Edit"
              color="#8B5CF6"
              onPress={() => {
                close();
                onEdit(a);
              }}
            />
            <ActionBtn
              icon="time-outline"
              label="Reschedule"
              color="#0EA5E9"
              onPress={() => {
                close();
                onReschedule(a);
              }}
            />
            <ActionBtn
              icon={done ? "refresh" : "checkmark-circle"}
              label={done ? "Reopen" : "Mark done"}
              color={done ? "#F59E0B" : "#10B981"}
              onPress={toggleDone}
              loading={toggling}
            />
            <ActionBtn
              icon="trash-outline"
              label="Delete"
              color={colors.destructive}
              onPress={remove}
            />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function ActionBtn({
  icon,
  label,
  color,
  onPress,
  loading,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  color: string;
  onPress: () => void;
  loading?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[styles.actionBtn, { backgroundColor: color + "1A" }]}
      onPress={onPress}
      disabled={loading}
      testID={`event-action-${label.toLowerCase().replace(/\s+/g, "-")}`}
    >
      {loading ? (
        <ActivityIndicator size="small" color={color} />
      ) : (
        <Ionicons name={icon} size={16} color={color} />
      )}
      <Text style={[styles.actionLabel, { color }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "flex-end",
  },
  sheet: {
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: 1,
    padding: 16,
    gap: 12,
    maxHeight: "85%",
  },
  handle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(127,127,127,0.4)",
    marginBottom: 8,
  },
  header: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  swatch: { width: 4, height: 36, borderRadius: 2, marginTop: 4 },
  headerBody: { flex: 1, gap: 6 },
  title: { fontFamily: "Inter_700Bold", fontSize: 18 },
  metaRow: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  tag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  tagText: { fontFamily: "Inter_600SemiBold", fontSize: 10 },
  closeBtn: { padding: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { fontFamily: "Inter_500Medium", fontSize: 13 },
  rowSub: { fontFamily: "Inter_400Regular", fontSize: 12 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  actionLabel: { fontFamily: "Inter_600SemiBold", fontSize: 12 },
});
