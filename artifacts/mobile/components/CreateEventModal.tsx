import { Ionicons } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useLeads } from "@/context/LeadsContext";
import {
  AppointmentReminder,
  getListAppointmentsQueryKey,
  useCreateAppointment,
  useListLeads,
  useUpdateAppointment,
} from "@workspace/api-client-react";

type Mode = "create" | "edit" | "reschedule";

type Props = {
  open: boolean;
  mode: Mode;
  initialDay?: Date | null;
  initialLeadId?: string | null;
  editing?: AppointmentReminder | null;
  onClose: () => void;
};

/**
 * Create / edit dialog for both lead-linked appointments and
 * standalone calendar tasks (training, lunch, personal time).
 *
 * The shape mirrors the web dialog so the backend contract stays
 * unchanged: tasks send a leadId of "" and a synthetic agentPhone
 * of " " to satisfy server-side validation without sending real
 * SMS reminders to anyone.
 */
export function CreateEventModal({
  open,
  mode,
  initialDay,
  initialLeadId,
  editing,
  onClose,
}: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const { settings } = useLeads();
  const { data: leads = [] } = useListLeads();
  const createMut = useCreateAppointment();
  const updateMut = useUpdateAppointment();

  const [kind, setKind] = useState<"appointment" | "task">("appointment");
  const [title, setTitle] = useState("");
  const [leadId, setLeadId] = useState("");
  const [date, setDate] = useState<Date>(() => initialDay ?? new Date());
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [meetingLink, setMeetingLink] = useState("");
  const [smsReminder, setSmsReminder] = useState(true);
  const [dateText, setDateText] = useState("");
  const [timeText, setTimeText] = useState("");
  const [leadPickerOpen, setLeadPickerOpen] = useState(false);
  const [leadSearch, setLeadSearch] = useState("");

  // Reset form whenever the dialog re-opens or switches between
  // create / edit. Editing pre-fills from the existing appointment.
  useEffect(() => {
    if (!open) return;
    if ((mode === "edit" || mode === "reschedule") && editing) {
      setKind(editing.leadId ? "appointment" : "task");
      setTitle(editing.leadName ?? "");
      setLeadId(editing.leadId ?? "");
      setDate(new Date(editing.date));
      setAddress(editing.address ?? "");
      setNotes(editing.notes ?? "");
      setMeetingLink(editing.meetingLink ?? "");
      setSmsReminder((editing.agentPhone ?? "").trim().length > 0);
    } else {
      setKind("appointment");
      setTitle("");
      setLeadId(initialLeadId ?? "");
      const d = initialDay ?? new Date();
      // Round to next half-hour for nicer defaults.
      const rounded = new Date(d);
      rounded.setMinutes(d.getMinutes() < 30 ? 30 : 0, 0, 0);
      if (d.getMinutes() >= 30) rounded.setHours(rounded.getHours() + 1);
      setDate(rounded);
      setAddress("");
      setNotes("");
      setMeetingLink("");
      setSmsReminder(true);
    }
    setLeadSearch("");
    setLeadPickerOpen(false);
  }, [open, mode, editing, initialDay, initialLeadId]);

  // Keep the YYYY-MM-DD / HH:MM text shadow in sync with the underlying
  // Date so the user sees a sensible default and can override it.
  useEffect(() => {
    const pad = (n: number) => String(n).padStart(2, "0");
    setDateText(
      `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    );
    setTimeText(`${pad(date.getHours())}:${pad(date.getMinutes())}`);
  }, [date]);

  const filteredLeads = useMemo(() => {
    const q = leadSearch.trim().toLowerCase();
    if (!q) return leads.slice(0, 50);
    return leads
      .filter(
        (l) =>
          l.name.toLowerCase().includes(q) ||
          (l.phone ?? "").toLowerCase().includes(q),
      )
      .slice(0, 50);
  }, [leads, leadSearch]);

  const selectedLead = leads.find((l) => l.id === leadId);

  const submit = () => {
    let leadName = title.trim();
    let phone = "";
    let addr = address.trim();
    if (kind === "appointment") {
      if (!leadId) {
        Alert.alert("Pick a lead", "Pick a lead for this appointment.");
        return;
      }
      const lead = leads.find((l) => l.id === leadId);
      if (lead) {
        leadName = lead.name;
        phone = lead.phone ?? "";
        if (!addr) addr = lead.address ?? "";
      }
    }
    if (!leadName) {
      Alert.alert("Add a title", "Give this event a title.");
      return;
    }
    const parsed = new Date(`${dateText}T${timeText}`);
    if (isNaN(parsed.getTime())) {
      Alert.alert(
        "Invalid date or time",
        "Use YYYY-MM-DD and HH:MM (24h), e.g. 2026-05-12 and 14:30.",
      );
      return;
    }
    const iso = parsed.toISOString();
    // SMS reminders need a real phone; otherwise we send a single
    // space which the backend accepts but never delivers to.
    const agentPhone = smsReminder
      ? settings.agentPhone || " "
      : " ";

    if ((mode === "edit" || mode === "reschedule") && editing) {
      // Reschedule only changes the time; everything else stays as-is
      // so the user can fix a missed slot in one tap without retyping
      // address / notes / meeting link.
      const payload =
        mode === "reschedule"
          ? { date: iso }
          : {
              date: iso,
              address: addr,
              notes,
              meetingLink,
              leadName,
              phone,
              agentPhone,
            };
      updateMut.mutate(
        {
          id: editing.id,
          data: payload,
        },
        {
          onSuccess: () => {
            qc.invalidateQueries({ queryKey: getListAppointmentsQueryKey() });
            onClose();
          },
          onError: () => Alert.alert("Update failed", "Please try again."),
        },
      );
      return;
    }

    createMut.mutate(
      {
        data: {
          id:
            (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
              ?.randomUUID?.() ??
            `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          leadId: kind === "appointment" ? leadId : "",
          leadName,
          phone,
          address: addr,
          date: iso,
          notes,
          meetingLink,
          agentPhone,
        },
      },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getListAppointmentsQueryKey() });
          onClose();
        },
        onError: () => Alert.alert("Couldn't add", "Please try again."),
      },
    );
  };

  const pending = createMut.isPending || updateMut.isPending;

  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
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
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.foreground }]}>
              {mode === "edit"
                ? "Edit event"
                : mode === "reschedule"
                  ? "Reschedule event"
                  : "New event"}
            </Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>

          {/* Kind toggle (create only — editing keeps its original kind). */}
          {mode === "create" ? (
            <View style={[styles.segment, { backgroundColor: colors.secondary }]}>
              {(["appointment", "task"] as const).map((k) => (
                <TouchableOpacity
                  key={k}
                  onPress={() => setKind(k)}
                  style={[
                    styles.segmentBtn,
                    kind === k && { backgroundColor: colors.background },
                  ]}
                  testID={`kind-${k}`}
                >
                  <Text
                    style={{
                      color: kind === k ? colors.foreground : colors.mutedForeground,
                      fontFamily: "Inter_600SemiBold",
                      fontSize: 12,
                    }}
                  >
                    {k === "appointment" ? "Lead appointment" : "Task / personal"}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}

          {/* Lead picker (appointment only) or title (task) */}
          {kind === "appointment" ? (
            <TouchableOpacity
              style={[styles.input, { borderColor: colors.border }]}
              onPress={() => setLeadPickerOpen(true)}
              testID="pick-lead-btn"
            >
              <Ionicons name="person-outline" size={16} color={colors.mutedForeground} />
              <Text
                style={{
                  flex: 1,
                  color: selectedLead ? colors.foreground : colors.mutedForeground,
                  fontFamily: "Inter_500Medium",
                  fontSize: 13,
                }}
                numberOfLines={1}
              >
                {selectedLead ? selectedLead.name : "Pick a lead"}
              </Text>
              <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
            </TouchableOpacity>
          ) : (
            <View style={[styles.input, { borderColor: colors.border }]}>
              <Ionicons name="text-outline" size={16} color={colors.mutedForeground} />
              <TextInput
                style={[styles.textInput, { color: colors.foreground }]}
                placeholder="Event title (e.g. Lunch, Training)"
                placeholderTextColor={colors.mutedForeground}
                value={title}
                onChangeText={setTitle}
                testID="event-title-input"
              />
            </View>
          )}

          {/* Date + time row — plain text inputs so we don't pull in
              an extra native picker dependency. Same UX as the lead
              detail "Schedule" form. */}
          <View style={styles.dateRow}>
            <View style={[styles.input, { borderColor: colors.border, flex: 1 }]}>
              <Ionicons name="calendar-outline" size={16} color={colors.mutedForeground} />
              <TextInput
                style={[styles.textInput, { color: colors.foreground }]}
                value={dateText}
                onChangeText={setDateText}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.mutedForeground}
                autoCapitalize="none"
                testID="event-date-input"
              />
            </View>
            <View style={[styles.input, { borderColor: colors.border, flex: 1 }]}>
              <Ionicons name="time-outline" size={16} color={colors.mutedForeground} />
              <TextInput
                style={[styles.textInput, { color: colors.foreground }]}
                value={timeText}
                onChangeText={setTimeText}
                placeholder="HH:MM"
                placeholderTextColor={colors.mutedForeground}
                autoCapitalize="none"
                testID="event-time-input"
              />
            </View>
          </View>

          {/* Address (optional) */}
          <View style={[styles.input, { borderColor: colors.border }]}>
            <Ionicons name="location-outline" size={16} color={colors.mutedForeground} />
            <TextInput
              style={[styles.textInput, { color: colors.foreground }]}
              placeholder="Address (optional)"
              placeholderTextColor={colors.mutedForeground}
              value={address}
              onChangeText={setAddress}
            />
          </View>

          {/* Meeting link (optional) */}
          <View style={[styles.input, { borderColor: colors.border }]}>
            <Ionicons name="videocam-outline" size={16} color={colors.mutedForeground} />
            <TextInput
              style={[styles.textInput, { color: colors.foreground }]}
              placeholder="Meeting link (optional)"
              placeholderTextColor={colors.mutedForeground}
              value={meetingLink}
              onChangeText={setMeetingLink}
              autoCapitalize="none"
              keyboardType="url"
            />
          </View>

          {/* Notes (optional, multiline) */}
          <View style={[styles.input, { borderColor: colors.border, alignItems: "flex-start" }]}>
            <Ionicons
              name="document-text-outline"
              size={16}
              color={colors.mutedForeground}
              style={{ marginTop: 6 }}
            />
            <TextInput
              style={[styles.textInput, { color: colors.foreground, minHeight: 60 }]}
              placeholder="Notes"
              placeholderTextColor={colors.mutedForeground}
              value={notes}
              onChangeText={setNotes}
              multiline
            />
          </View>

          {/* SMS reminder toggle (only meaningful for lead appts) */}
          {kind === "appointment" ? (
            <View
              style={[
                styles.toggleRow,
                { borderColor: colors.border, borderRadius: colors.radius },
              ]}
            >
              <Ionicons name="notifications-outline" size={16} color={colors.mutedForeground} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.foreground, fontFamily: "Inter_500Medium", fontSize: 13 }}>
                  SMS reminder
                </Text>
                <Text
                  style={{
                    color: colors.mutedForeground,
                    fontFamily: "Inter_400Regular",
                    fontSize: 11,
                  }}
                >
                  {settings.agentPhone
                    ? `Sent 24h and 1h before to ${settings.agentPhone}`
                    : "Set your agent phone in Settings to receive reminders"}
                </Text>
              </View>
              <Switch value={smsReminder} onValueChange={setSmsReminder} />
            </View>
          ) : null}

          {/* Save */}
          <TouchableOpacity
            style={[styles.saveBtn, { backgroundColor: colors.primary }]}
            onPress={submit}
            disabled={pending}
            testID="save-event-btn"
          >
            {pending ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.saveBtnText}>
                {mode === "edit"
                  ? "Save changes"
                  : mode === "reschedule"
                    ? "Reschedule"
                    : "Add to calendar"}
              </Text>
            )}
          </TouchableOpacity>
        </Pressable>
      </Pressable>

      {/* Lead picker overlay */}
      <Modal
        visible={leadPickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setLeadPickerOpen(false)}
      >
        <Pressable style={styles.backdrop} onPress={() => setLeadPickerOpen(false)}>
          <Pressable
            style={[
              styles.sheet,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                paddingBottom: insets.bottom + 8,
                maxHeight: "75%",
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.handle} />
            <Text style={[styles.title, { color: colors.foreground }]}>Pick a lead</Text>
            <View style={[styles.input, { borderColor: colors.border }]}>
              <Ionicons name="search" size={16} color={colors.mutedForeground} />
              <TextInput
                style={[styles.textInput, { color: colors.foreground }]}
                placeholder="Search by name or phone"
                placeholderTextColor={colors.mutedForeground}
                value={leadSearch}
                onChangeText={setLeadSearch}
                autoFocus
              />
            </View>
            <FlatList
              data={filteredLeads}
              keyExtractor={(l) => l.id}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <TouchableOpacity
                  onPress={() => {
                    setLeadId(item.id);
                    setLeadPickerOpen(false);
                  }}
                  style={[
                    styles.leadRow,
                    { borderBottomColor: colors.border },
                  ]}
                  testID={`pick-lead-${item.id}`}
                >
                  <View>
                    <Text style={{ color: colors.foreground, fontFamily: "Inter_600SemiBold", fontSize: 13 }}>
                      {item.name}
                    </Text>
                    <Text
                      style={{
                        color: colors.mutedForeground,
                        fontFamily: "Inter_400Regular",
                        fontSize: 11,
                      }}
                    >
                      {item.phone}
                    </Text>
                  </View>
                  {item.id === leadId ? (
                    <Ionicons name="checkmark" size={18} color={colors.primary} />
                  ) : null}
                </TouchableOpacity>
              )}
              ListEmptyComponent={
                <Text
                  style={{
                    color: colors.mutedForeground,
                    fontFamily: "Inter_400Regular",
                    fontSize: 12,
                    textAlign: "center",
                    padding: 20,
                  }}
                >
                  No leads match.
                </Text>
              }
            />
          </Pressable>
        </Pressable>
      </Modal>
    </Modal>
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
    gap: 10,
    maxHeight: "92%",
  },
  handle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(127,127,127,0.4)",
    marginBottom: 4,
  },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontFamily: "Inter_700Bold", fontSize: 17 },
  closeBtn: { padding: 4 },
  segment: { flexDirection: "row", padding: 3, borderRadius: 10, gap: 3 },
  segmentBtn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    borderRadius: 8,
  },
  input: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderRadius: 10,
  },
  textInput: { flex: 1, fontSize: 13, fontFamily: "Inter_400Regular", padding: 0 },
  dateRow: { flexDirection: "row", gap: 8 },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderWidth: 1,
  },
  saveBtn: {
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: "center",
    marginTop: 6,
  },
  saveBtnText: { color: "#fff", fontFamily: "Inter_700Bold", fontSize: 14 },
  leadRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
