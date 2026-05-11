import { Ionicons } from "@expo/vector-icons";
import * as Contacts from "expo-contacts";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import React, { useEffect, useState } from "react";
import { recordLeadView } from "@/lib/recently-viewed";
import type { ComponentProps } from "react";
import {
  Alert,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  ActivityIndicator,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLeads } from "@/context/LeadsContext";
import { useColors } from "@/hooks/useColors";
import {
  Appointment,
  CommEntry,
  Lead,
  LeadStage,
  STAGE_COLORS,
  STAGE_LABELS,
  STAGE_ORDER,
} from "@/constants/types";
import {
  useInitiateCall,
  useSendSms,
  useCreateAppointment,
  customFetch,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import LiveCallCoachModal from "@/components/LiveCallCoachModal";
import LeadFollowUpTasks from "@/components/LeadFollowUpTasks";
import LeadActivityFeed from "@/components/LeadActivityFeed";
import InsurancePoliciesList from "@/components/InsurancePoliciesList";
import { startCoachedCall } from "@/lib/api-extras";

type IoniconsName = ComponentProps<typeof Ionicons>["name"];

function genId() {
  return Date.now().toString() + Math.random().toString(36).substr(2, 9);
}

function ActionButton({
  icon,
  label,
  color,
  onPress,
  loading,
  done,
  testID,
}: {
  icon: IoniconsName;
  label: string;
  color: string;
  onPress: () => void;
  loading?: boolean;
  done?: boolean;
  testID?: string;
}) {
  const colors = useColors();
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={loading}
      style={[styles.actionBtn, { backgroundColor: color + "18", borderRadius: colors.radius }]}
      testID={testID}
    >
      {loading ? (
        <ActivityIndicator size="small" color={color} />
      ) : (
        <Ionicons
          name={done ? "checkmark" : icon}
          size={22}
          color={done ? "#10B981" : color}
        />
      )}
      <Text style={[styles.actionLabel, { color: done ? "#10B981" : color }]}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function LeadDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { getLeadById, updateLead, deleteLead, logComm, addAppointment, getAppointmentsForLead, settings } =
    useLeads();

  const lead = getLeadById(id);

  // Track recently-viewed leads so the global search can surface the
  // last few profiles the agent opened (mirrors web behavior).
  useEffect(() => {
    if (lead) recordLeadView(lead.id, lead.name);
  }, [lead]);
  const appointments = getAppointmentsForLead(id);

  const [notes, setNotes] = useState(lead?.notes ?? "");
  const [stageModal, setStageModal] = useState(false);
  const [apptModal, setApptModal] = useState(false);
  const [apptDate, setApptDate] = useState("");
  const [apptTime, setApptTime] = useState("");
  const [apptNotes, setApptNotes] = useState("");
  const [smsSending, setSmsSending] = useState(false);
  const [callPending, setCallPending] = useState(false);
  const [contactSaved, setContactSaved] = useState(false);
  const [templateModal, setTemplateModal] = useState(false);
  const [coachStarting, setCoachStarting] = useState(false);
  const [coachSession, setCoachSession] = useState<string | null>(null);
  const [coachOpen, setCoachOpen] = useState(false);
  const [statusPending, setStatusPending] = useState<string | null>(null);
  const [saleModal, setSaleModal] = useState<null | { status: "sold" | "cancelled" }>(null);
  const [salePremium, setSalePremium] = useState("");
  const [salePremiumType, setSalePremiumType] = useState<"monthly" | "annual">("monthly");
  const [saleSaving, setSaleSaving] = useState(false);

  const sendSmsMutation = useSendSms();
  const callMutation = useInitiateCall();
  const createApptMutation = useCreateAppointment();
  const qc = useQueryClient();

  type LeadServerExtras = {
    status?: string | null;
    annualPremiumCents?: number | null;
    policyStatus?: string | null;
  };
  const serverLead = lead as (typeof lead) & LeadServerExtras;

  const [serverStatus, setServerStatus] = useState<string | null>(
    (serverLead.status ?? null) as string | null,
  );
  useEffect(() => {
    setServerStatus((serverLead.status ?? null) as string | null);
  }, [serverLead.status]);
  const currentStatus = (serverStatus ?? "").toLowerCase();

  const startCoach = async () => {
    if (!lead || !lead.phone || coachStarting) return;
    setCoachStarting(true);
    try {
      const resp = await startCoachedCall({ to: lead.phone, leadId: lead.id });
      if (resp.sessionId) {
        setCoachSession(resp.sessionId);
        setCoachOpen(true);
        updateLead(lead.id, {
          called: true,
          stage: lead.stage === "new" ? "contacted" : lead.stage,
        });
      } else {
        Alert.alert("Coach unavailable", "The call started but no live coach session was created.");
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to start coached call.";
      Alert.alert("Coach error", msg);
    } finally {
      setCoachStarting(false);
    }
  };

  const setStatus = async (next: string | null) => {
    if (!lead) return;
    // Sold/Cancelled require an annual premium amount and use a separate
    // endpoint that stamps soldAt/cancelledAt for the dashboard.
    if (next === "sold" || next === "cancelled") {
      const cents = serverLead.annualPremiumCents ?? null;
      setSalePremiumType("monthly");
      setSalePremium(cents != null ? (cents / 100 / 12).toFixed(2) : "");
      setSaleModal({ status: next });
      return;
    }
    setStatusPending(next ?? "__clear");
    try {
      await customFetch(`/api/leads/${lead.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      setServerStatus(next);
      qc.invalidateQueries({ queryKey: ["lead-activity", lead.id] });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to update status.";
      Alert.alert("Status error", msg);
    } finally {
      setStatusPending(null);
    }
  };

  const clearSaleStatus = async () => {
    if (!lead) return;
    setStatusPending("__clear");
    try {
      await customFetch(`/api/leads/${lead.id}/sale`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: null }),
      });
      setServerStatus(null);
      qc.invalidateQueries({ queryKey: ["lead-activity", lead.id] });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to clear status.";
      Alert.alert("Status error", msg);
    } finally {
      setStatusPending(null);
    }
  };

  const confirmSale = async () => {
    if (!lead || !saleModal) return;
    const n = Number(salePremium);
    if (!Number.isFinite(n) || n < 0) {
      Alert.alert("Invalid amount", "Enter a valid premium amount.");
      return;
    }
    const annual = salePremiumType === "monthly" ? n * 12 : n;
    setSaleSaving(true);
    try {
      await customFetch(`/api/leads/${lead.id}/sale`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: saleModal.status, annualPremium: annual }),
      });
      setServerStatus(saleModal.status);
      qc.invalidateQueries({ queryKey: ["lead-activity", lead.id] });
      setSaleModal(null);
      setSalePremium("");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to update.";
      Alert.alert("Sale error", msg);
    } finally {
      setSaleSaving(false);
    }
  };

  if (!lead) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Text style={{ color: colors.mutedForeground }}>Lead not found</Text>
      </View>
    );
  }

  const stageColor = STAGE_COLORS[lead.stage];

  const doSendSms = async (templateBody: string) => {
    const msg = templateBody
      .replace("{name}", lead.name)
      .replace("{address}", lead.address)
      .replace("{mortgage_company}", lead.mortgageCompany);

    setSmsSending(true);
    const entry: CommEntry = { type: "sms", timestamp: new Date().toISOString(), success: false };
    try {
      // Channel is omitted on mobile so the API uses the agent's saved
      // default channel (Twilio for green SMS, SendBlue for blue iMessage).
      await sendSmsMutation.mutateAsync({ data: { to: lead.phone, message: msg, leadId: lead.id } });
      entry.success = true;
      updateLead(lead.id, { smsSent: true, stage: lead.stage === "new" ? "contacted" : lead.stage });
      if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e: unknown) {
      const errMsg = e instanceof Error ? e.message : "Failed to send SMS. Check your Twilio settings.";
      Alert.alert("SMS Error", errMsg);
    } finally {
      setSmsSending(false);
      logComm(lead.id, entry);
    }
  };

  const handleSendSms = () => {
    if (!lead.phone) {
      Alert.alert("No phone number", "This lead doesn't have a phone number.");
      return;
    }
    setTemplateModal(true);
  };

  const handleTemplateSelect = async (templateBody: string) => {
    setTemplateModal(false);

    if (lead.smsSent) {
      const sendAgain = await new Promise<boolean>((resolve) => {
        Alert.alert(
          "Already Messaged",
          "An SMS was already sent to this lead. Send another?",
          [
            { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
            { text: "Send Again", style: "destructive", onPress: () => resolve(true) },
          ]
        );
      });
      if (!sendAgain) return;
    }

    await doSendSms(templateBody);
  };

  const handleCall = async () => {
    if (!lead.phone) {
      Alert.alert("No phone number", "This lead doesn't have a phone number.");
      return;
    }

    if (lead.called) {
      const confirmed = await new Promise<boolean>((resolve) => {
        Alert.alert(
          "Already Called",
          "This lead has already been called. Call again?",
          [
            { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
            { text: "Call Again", style: "destructive", onPress: () => resolve(true) },
          ]
        );
      });
      if (!confirmed) return;
    }

    setCallPending(true);
    const entry: CommEntry = { type: "call", timestamp: new Date().toISOString(), success: false };
    try {
      await callMutation.mutateAsync({ data: { to: lead.phone, leadId: lead.id } });
      entry.success = true;
      updateLead(lead.id, { called: true, stage: lead.stage === "new" ? "contacted" : lead.stage });
      if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Failed to initiate call. Check your Twilio settings.";
      Alert.alert("Call Error", msg);
    } finally {
      setCallPending(false);
      logComm(lead.id, entry);
    }
  };

  const handleSaveContact = async () => {
    if (Platform.OS === "web") {
      Alert.alert("Not supported", "Saving contacts is only available on mobile.");
      return;
    }
    const { status } = await Contacts.requestPermissionsAsync();
    if (status !== "granted") {
      Alert.alert("Permission denied", "Please allow contacts access in Settings.");
      return;
    }
    const nameParts = lead.name.trim().split(/\s+/);
    const contact: Contacts.Contact = {
      contactType: Contacts.ContactTypes.Person,
      name: lead.name,
      firstName: nameParts[0] ?? lead.name,
      lastName: nameParts.slice(1).join(" "),
      phoneNumbers: lead.phone
        ? [{ id: "0", label: "mobile", number: lead.phone, isPrimary: true, digits: lead.phone.replace(/\D/g, ""), countryCode: "" }]
        : [],
      addresses: lead.address
        ? [{ id: "0", label: "home", street: lead.address }]
        : [],
      company: lead.mortgageCompany,
    };
    await Contacts.addContactAsync(contact);
    updateLead(lead.id, { savedToContacts: true });
    setContactSaved(true);
    // Platform.OS is already narrowed to non-web here (guarded above)
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const handleScheduleAppointment = async () => {
    if (!apptDate || !apptTime) {
      Alert.alert("Missing info", "Please enter a date and time.");
      return;
    }
    const parsed = new Date(`${apptDate}T${apptTime}`);
    if (isNaN(parsed.getTime())) {
      Alert.alert("Invalid date", "Use format YYYY-MM-DD and HH:MM (24h)");
      return;
    }

    const appt: Appointment = {
      id: genId(),
      leadId: lead.id,
      leadName: lead.name,
      phone: lead.phone,
      address: lead.address,
      date: parsed.toISOString(),
      notes: apptNotes,
      reminderSent24h: false,
      reminderSent1h: false,
      createdAt: new Date().toISOString(),
    };

    addAppointment(appt);
    updateLead(lead.id, { stage: "appointment_set" });

    if (settings.agentPhone) {
      try {
        await createApptMutation.mutateAsync({
          data: {
            ...appt,
            agentPhone: settings.agentPhone,
          },
        });
      } catch {
        // non-fatal — appointment saved locally
      }
    }

    setApptModal(false);
    setApptDate("");
    setApptTime("");
    setApptNotes("");
    if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert(
      "Appointment scheduled",
      `Set for ${parsed.toLocaleDateString()} at ${parsed.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
    );
  };

  const handleDelete = () => {
    Alert.alert("Delete Lead", `Are you sure you want to delete ${lead.name}?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          deleteLead(lead.id);
          router.back();
        },
      },
    ]);
  };

  const handleSaveNotes = () => {
    updateLead(lead.id, { notes });
    if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const history = [...(lead.history ?? [])].reverse();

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
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="back-btn">
          <Ionicons name="arrow-back" size={22} color={colors.foreground} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={[styles.headerName, { color: colors.foreground }]} numberOfLines={1}>
            {lead.name}
          </Text>
          <View style={[styles.stageBadge, { backgroundColor: stageColor + "1A" }]}>
            <View style={[styles.stageDot, { backgroundColor: stageColor }]} />
            <Text style={[styles.stageBadgeText, { color: stageColor }]}>
              {STAGE_LABELS[lead.stage]}
            </Text>
          </View>
        </View>
        <TouchableOpacity onPress={handleDelete} style={styles.deleteBtn} testID="delete-lead">
          <Ionicons name="trash-outline" size={20} color={colors.destructive} />
        </TouchableOpacity>
      </View>

      <KeyboardAwareScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: (Platform.OS === "web" ? 34 : insets.bottom) + 24 },
        ]}
        keyboardShouldPersistTaps="handled"
        bottomOffset={20}
      >
        {/* Lead info card */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
          {[
            { icon: "call-outline" as IoniconsName, label: "Phone", value: lead.phone },
            { icon: "location-outline" as IoniconsName, label: "Address", value: lead.address },
            { icon: "business-outline" as IoniconsName, label: "Lender", value: lead.mortgageCompany },
            { icon: "cash-outline" as IoniconsName, label: "Loan Amount", value: lead.loanAmount },
          ].map(({ icon, label, value }) =>
            value ? (
              <View key={label} style={styles.infoRow}>
                <Ionicons name={icon} size={15} color={colors.mutedForeground} />
                <View style={styles.infoBlock}>
                  <Text style={[styles.infoLabel, { color: colors.mutedForeground }]}>{label}</Text>
                  <Text style={[styles.infoValue, { color: colors.foreground }]}>{value}</Text>
                </View>
              </View>
            ) : null
          )}
        </View>

        {/* Action buttons */}
        <View style={styles.actions}>
          <ActionButton
            icon="chatbubble-outline"
            label="Send SMS"
            color={colors.accent}
            onPress={handleSendSms}
            loading={smsSending}
            done={lead.smsSent}
            testID="send-sms"
          />
          <ActionButton
            icon="call-outline"
            label="Call"
            color={colors.primary}
            onPress={handleCall}
            loading={callPending}
            done={lead.called}
            testID="call-lead"
          />
          <ActionButton
            icon="person-add-outline"
            label="Save Contact"
            color="#10B981"
            onPress={handleSaveContact}
            done={contactSaved || lead.savedToContacts}
            testID="save-contact"
          />
          <ActionButton
            icon="calendar-outline"
            label="Schedule"
            color="#8B5CF6"
            onPress={() => setApptModal(true)}
            testID="schedule-appt"
          />
          <ActionButton
            icon="sparkles-outline"
            label="Live Coach"
            color="#A855F7"
            onPress={startCoach}
            loading={coachStarting}
            testID="live-coach"
          />
          <ActionButton
            icon="mail-outline"
            label="Email"
            color="#3B82F6"
            onPress={() => router.push(`/email?leadId=${lead.id}` as never)}
            testID="open-email"
          />
          <ActionButton
            icon="document-text-outline"
            label="Scripts"
            color="#0EA5E9"
            onPress={() => router.push(`/scripts?leadId=${lead.id}` as never)}
            testID="open-scripts"
          />
        </View>

        {/* Quick status pills — mirror the web's lead status row
            (Delivered / In Progress / Dead / Cancelled). */}
        <View style={[styles.statusRow]}>
          {[
            { value: "sold", label: "Delivered", color: "#10B981" },
            { value: "in_progress", label: "In Progress", color: "#F59E0B" },
            { value: "dead", label: "Dead", color: "#EF4444" },
            { value: "cancelled", label: "Cancelled", color: "#6B7280" },
          ].map((s) => {
            const active = currentStatus === s.value;
            const pending = statusPending === s.value;
            return (
              <TouchableOpacity
                key={s.value}
                onPress={() => {
                  if (active) {
                    if (s.value === "sold" || s.value === "cancelled") clearSaleStatus();
                    else setStatus(null);
                  } else {
                    setStatus(s.value);
                  }
                }}
                disabled={!!statusPending}
                style={[
                  styles.statusPill,
                  {
                    backgroundColor: active ? s.color : s.color + "1A",
                    borderColor: s.color,
                    borderRadius: colors.radius,
                    opacity: statusPending && !pending ? 0.5 : 1,
                  },
                ]}
                testID={`status-${s.value}`}
              >
                {pending ? (
                  <ActivityIndicator size="small" color={active ? "#fff" : s.color} />
                ) : (
                  <Text
                    style={[
                      styles.statusPillText,
                      { color: active ? "#fff" : s.color },
                    ]}
                  >
                    {s.label}
                  </Text>
                )}
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Change Stage */}
        <TouchableOpacity
          onPress={() => setStageModal(true)}
          style={[styles.stageBtn, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}
          testID="change-stage"
        >
          <Text style={[styles.stageBtnLabel, { color: colors.mutedForeground }]}>Stage</Text>
          <View style={styles.stageBtnRight}>
            <View style={[styles.stageDot, { backgroundColor: stageColor }]} />
            <Text style={[styles.stageBtnValue, { color: colors.foreground }]}>
              {STAGE_LABELS[lead.stage]}
            </Text>
            <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
          </View>
        </TouchableOpacity>

        {/* Appointments */}
        {appointments.length > 0 && (
          <View style={[styles.section, { borderRadius: colors.radius }]}>
            <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>APPOINTMENTS</Text>
            {appointments.map((a) => (
              <View
                key={a.id}
                style={[styles.apptItem, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}
              >
                <Ionicons name="calendar" size={14} color="#8B5CF6" />
                <Text style={[styles.apptText, { color: colors.foreground }]}>
                  {new Date(a.date).toLocaleDateString()} at{" "}
                  {new Date(a.date).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* Local quick notes (offline-friendly single field) */}
        <View style={[styles.notesCard, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
          <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>QUICK NOTES</Text>
          <TextInput
            value={notes}
            onChangeText={setNotes}
            onBlur={handleSaveNotes}
            multiline
            placeholder="Quick notes that stay on this device..."
            placeholderTextColor={colors.mutedForeground}
            style={[styles.notesInput, { color: colors.foreground }]}
            testID="notes-input"
          />
        </View>

        {/* Unified chronological activity feed (calls, texts, status,
            stage, notes, mentions) grouped by day */}
        <LeadActivityFeed leadId={lead.id} />

        <LeadFollowUpTasks leadId={lead.id} />

        {/* Insurance policies (multi-policy editor) */}
        <InsurancePoliciesList leadId={lead.id} />
      </KeyboardAwareScrollView>

      {/* Live Call Coach overlay */}
      <LiveCallCoachModal
        visible={coachOpen}
        sessionId={coachSession}
        leadId={lead.id}
        leadName={lead.name}
        onClose={() => setCoachOpen(false)}
        onEnded={() => {
          // Stream-side end fires this. Refresh the activity feed so
          // the new call shows up immediately.
          qc.invalidateQueries({ queryKey: ["lead-activity", lead.id] });
        }}
      />

      {/* Template Picker Modal */}
      <Modal visible={templateModal} transparent animationType="slide">
        <TouchableOpacity
          style={styles.modalOverlay}
          onPress={() => setTemplateModal(false)}
          activeOpacity={1}
        >
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: colors.card, borderRadius: colors.radius * 2 },
            ]}
          >
            <View style={[styles.modalHandle, { backgroundColor: colors.border }]} />
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>Choose Template</Text>
            <Text style={[styles.modalSubtitle, { color: colors.mutedForeground }]}>
              Select an SMS template to send
            </Text>
            {[
              { label: "Initial Outreach", badge: "1st Contact", badgeColor: "#3B82F6", body: settings.messageTemplate },
              { label: "Follow-Up", badge: "Follow-Up", badgeColor: "#F59E0B", body: settings.followUpTemplate },
              { label: "Appointment Reminder", badge: "Reminder", badgeColor: "#8B5CF6", body: settings.appointmentReminderTemplate },
            ].map((t) => (
              <TouchableOpacity
                key={t.label}
                onPress={() => handleTemplateSelect(t.body)}
                style={[
                  styles.templateOption,
                  { backgroundColor: colors.secondary, borderRadius: colors.radius },
                ]}
                testID={`template-option-${t.label.toLowerCase().replace(/\s+/g, "-")}`}
              >
                <View style={styles.templateOptionHeader}>
                  <Text style={[styles.templateOptionLabel, { color: colors.foreground }]}>{t.label}</Text>
                  <View style={[styles.templateOptionBadge, { backgroundColor: t.badgeColor + "20" }]}>
                    <Text style={[styles.templateOptionBadgeText, { color: t.badgeColor }]}>{t.badge}</Text>
                  </View>
                </View>
                <Text style={[styles.templateOptionPreview, { color: colors.mutedForeground }]} numberOfLines={2}>
                  {t.body
                    .replace("{name}", lead.name || "lead")
                    .replace("{address}", lead.address || "their address")
                    .replace("{mortgage_company}", lead.mortgageCompany || "their lender")}
                </Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity
              onPress={() => setTemplateModal(false)}
              style={[styles.templateCancelBtn, { borderColor: colors.border, borderRadius: colors.radius }]}
              testID="template-cancel"
            >
              <Text style={[styles.templateCancelText, { color: colors.mutedForeground }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Stage Modal */}
      <Modal visible={stageModal} transparent animationType="slide">
        <TouchableOpacity
          style={styles.modalOverlay}
          onPress={() => setStageModal(false)}
          activeOpacity={1}
        >
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: colors.card, borderRadius: colors.radius * 2 },
            ]}
          >
            <View style={[styles.modalHandle, { backgroundColor: colors.border }]} />
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>Change Stage</Text>
            {STAGE_ORDER.map((s) => (
              <TouchableOpacity
                key={s}
                onPress={() => {
                  updateLead(lead.id, { stage: s });
                  if (Platform.OS !== "web")
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setStageModal(false);
                }}
                style={[
                  styles.stageOption,
                  {
                    backgroundColor:
                      lead.stage === s ? STAGE_COLORS[s] + "18" : "transparent",
                    borderRadius: colors.radius,
                  },
                ]}
                testID={`stage-option-${s}`}
              >
                <View style={[styles.stageDot, { backgroundColor: STAGE_COLORS[s] }]} />
                <Text
                  style={[
                    styles.stageOptionText,
                    { color: lead.stage === s ? STAGE_COLORS[s] : colors.foreground },
                  ]}
                >
                  {STAGE_LABELS[s]}
                </Text>
                {lead.stage === s && (
                  <Ionicons name="checkmark" size={16} color={STAGE_COLORS[s]} />
                )}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Appointment Modal */}
      <Modal visible={apptModal} transparent animationType="slide">
        <TouchableOpacity
          style={styles.modalOverlay}
          onPress={() => setApptModal(false)}
          activeOpacity={1}
        >
          <KeyboardAwareScrollView
            style={styles.modalScrollWrap}
            contentContainerStyle={styles.modalScrollContent}
            keyboardShouldPersistTaps="handled"
            bottomOffset={20}
          >
            <View
              style={[
                styles.modalSheet,
                { backgroundColor: colors.card, borderRadius: colors.radius * 2 },
              ]}
            >
              <View style={[styles.modalHandle, { backgroundColor: colors.border }]} />
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>
                Schedule Appointment
              </Text>
              <Text style={[styles.modalSubtitle, { color: colors.mutedForeground }]}>
                with {lead.name}
              </Text>

              <View style={styles.apptForm}>
                <View style={styles.apptRow}>
                  <View style={styles.apptField}>
                    <Text style={[styles.apptFieldLabel, { color: colors.mutedForeground }]}>Date</Text>
                    <TextInput
                      value={apptDate}
                      onChangeText={setApptDate}
                      placeholder="YYYY-MM-DD"
                      placeholderTextColor={colors.mutedForeground}
                      style={[
                        styles.apptInput,
                        { backgroundColor: colors.secondary, color: colors.foreground, borderRadius: colors.radius / 2 },
                      ]}
                      testID="appt-date"
                    />
                  </View>
                  <View style={styles.apptField}>
                    <Text style={[styles.apptFieldLabel, { color: colors.mutedForeground }]}>Time</Text>
                    <TextInput
                      value={apptTime}
                      onChangeText={setApptTime}
                      placeholder="14:30"
                      placeholderTextColor={colors.mutedForeground}
                      style={[
                        styles.apptInput,
                        { backgroundColor: colors.secondary, color: colors.foreground, borderRadius: colors.radius / 2 },
                      ]}
                      testID="appt-time"
                    />
                  </View>
                </View>
                <Text style={[styles.apptFieldLabel, { color: colors.mutedForeground }]}>Notes (optional)</Text>
                <TextInput
                  value={apptNotes}
                  onChangeText={setApptNotes}
                  multiline
                  placeholder="E.g. Zoom call, kitchen table..."
                  placeholderTextColor={colors.mutedForeground}
                  style={[
                    styles.apptNotesInput,
                    { backgroundColor: colors.secondary, color: colors.foreground, borderRadius: colors.radius / 2 },
                  ]}
                  testID="appt-notes"
                />
                {settings.agentPhone ? (
                  <View style={[styles.reminderNote, { backgroundColor: "#F59E0B12", borderRadius: 8 }]}>
                    <Ionicons name="notifications-outline" size={14} color="#F59E0B" />
                    <Text style={[styles.reminderNoteText, { color: "#F59E0B" }]}>
                      SMS reminders will be sent 24h and 1h before to {settings.agentPhone}
                    </Text>
                  </View>
                ) : (
                  <View style={[styles.reminderNote, { backgroundColor: colors.destructive + "12", borderRadius: 8 }]}>
                    <Ionicons name="warning-outline" size={14} color={colors.destructive} />
                    <Text style={[styles.reminderNoteText, { color: colors.destructive }]}>
                      Add your phone number in Settings to receive SMS reminders
                    </Text>
                  </View>
                )}
                <TouchableOpacity
                  onPress={handleScheduleAppointment}
                  disabled={createApptMutation.isPending}
                  style={[
                    styles.scheduleBtn,
                    { backgroundColor: "#8B5CF6", borderRadius: colors.radius },
                  ]}
                  testID="confirm-schedule"
                >
                  {createApptMutation.isPending ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <>
                      <Ionicons name="calendar" size={18} color="#fff" />
                      <Text style={styles.scheduleBtnText}>Confirm Appointment</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAwareScrollView>
        </TouchableOpacity>
      </Modal>

      {/* Sale outcome modal — captures the annual premium so the
          dashboard can attribute the sale (mirrors the web Sale dialog). */}
      <Modal visible={!!saleModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.saleCard, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>
              {saleModal?.status === "sold" ? "Mark as Delivered" : "Mark as Cancelled"}
            </Text>
            <Text style={[styles.modalSubtitle, { color: colors.mutedForeground }]}>
              Enter the premium amount so the dashboard can track this {saleModal?.status === "sold" ? "sale" : "cancellation"}.
            </Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {(["monthly", "annual"] as const).map((t) => {
                const on = salePremiumType === t;
                return (
                  <TouchableOpacity
                    key={t}
                    onPress={() => setSalePremiumType(t)}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderWidth: 1,
                      borderColor: on ? colors.primary : colors.border,
                      backgroundColor: on ? colors.primary + "22" : "transparent",
                      borderRadius: colors.radius / 2,
                    }}
                  >
                    <Text style={{ color: on ? colors.primary : colors.foreground, fontFamily: "Inter_600SemiBold", fontSize: 12 }}>
                      {t === "monthly" ? "Monthly $" : "Annual $"}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TextInput
              value={salePremium}
              onChangeText={setSalePremium}
              keyboardType="decimal-pad"
              placeholder="0.00"
              placeholderTextColor={colors.mutedForeground}
              style={{
                color: colors.foreground,
                backgroundColor: colors.secondary,
                borderRadius: colors.radius / 2,
                padding: 12,
                fontSize: 16,
                fontFamily: "Inter_400Regular",
              }}
              testID="sale-premium-input"
            />
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
              <TouchableOpacity
                onPress={() => setSaleModal(null)}
                disabled={saleSaving}
                style={{ paddingHorizontal: 14, paddingVertical: 10 }}
              >
                <Text style={{ color: colors.mutedForeground, fontFamily: "Inter_600SemiBold" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={confirmSale}
                disabled={saleSaving || !salePremium.trim()}
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  backgroundColor: colors.primary,
                  borderRadius: colors.radius,
                  opacity: saleSaving || !salePremium.trim() ? 0.6 : 1,
                }}
                testID="sale-confirm"
              >
                {saleSaving ? (
                  <ActivityIndicator size="small" color={colors.primaryForeground} />
                ) : (
                  <Text style={{ color: colors.primaryForeground, fontFamily: "Inter_600SemiBold" }}>
                    {saleModal?.status === "sold" ? "Mark Delivered" : "Mark Cancelled"}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    gap: 12,
  },
  backBtn: { padding: 4 },
  headerCenter: { flex: 1, gap: 4 },
  headerName: { fontSize: 18, fontFamily: "Inter_700Bold" },
  stageBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 20,
    alignSelf: "flex-start",
  },
  stageDot: { width: 7, height: 7, borderRadius: 4 },
  stageBadgeText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  deleteBtn: { padding: 4 },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 12 },
  card: {
    borderWidth: 1,
    padding: 16,
    gap: 14,
  },
  infoRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  infoBlock: { flex: 1, gap: 1 },
  infoLabel: { fontSize: 11, fontFamily: "Inter_500Medium" },
  infoValue: { fontSize: 14, fontFamily: "Inter_400Regular" },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  actionBtn: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    paddingHorizontal: 12,
    gap: 6,
    flex: 1,
    minWidth: "44%",
  },
  actionLabel: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  statusRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    minWidth: 78,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
  },
  statusPillText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  stageBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  stageBtnLabel: { fontSize: 13, fontFamily: "Inter_500Medium" },
  stageBtnRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  stageBtnValue: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  section: { gap: 8 },
  sectionLabel: { fontSize: 11, fontFamily: "Inter_600SemiBold", letterSpacing: 0.8 },
  apptItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    padding: 10,
  },
  apptText: { fontSize: 13, fontFamily: "Inter_400Regular" },
  notesCard: { borderWidth: 1, padding: 14, gap: 10 },
  notesInput: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    minHeight: 80,
    lineHeight: 22,
    textAlignVertical: "top",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "flex-end",
  },
  modalScrollWrap: { flex: 1 },
  modalScrollContent: { justifyContent: "flex-end", flexGrow: 1 },
  modalSheet: {
    padding: 20,
    paddingBottom: 36,
    gap: 12,
  },
  modalHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 4,
  },
  modalTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  modalSubtitle: { fontSize: 14, fontFamily: "Inter_400Regular", marginTop: -4 },
  saleCard: {
    width: "92%",
    maxWidth: 420,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  apptForm: { gap: 12 },
  apptRow: { flexDirection: "row", gap: 12 },
  apptField: { flex: 1, gap: 6 },
  apptFieldLabel: { fontSize: 12, fontFamily: "Inter_500Medium" },
  apptInput: {
    padding: 10,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  apptNotesInput: {
    padding: 10,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    minHeight: 60,
    textAlignVertical: "top",
  },
  reminderNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 10,
  },
  reminderNoteText: { flex: 1, fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 17 },
  scheduleBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
  },
  scheduleBtnText: {
    color: "#fff",
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  stageOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  stageOptionText: { flex: 1, fontSize: 15, fontFamily: "Inter_500Medium" },
  templateOption: {
    padding: 12,
    gap: 6,
  },
  templateOptionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  templateOptionLabel: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  templateOptionBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 20,
  },
  templateOptionBadgeText: { fontSize: 10, fontFamily: "Inter_600SemiBold" },
  templateOptionPreview: { fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 17 },
  templateCancelBtn: {
    borderWidth: 1,
    paddingVertical: 12,
    alignItems: "center",
    marginTop: 4,
  },
  templateCancelText: { fontSize: 14, fontFamily: "Inter_500Medium" },
});
