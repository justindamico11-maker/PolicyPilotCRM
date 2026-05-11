import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useEffect, useState } from "react";
import {
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLeads } from "@/context/LeadsContext";
import { useColors } from "@/hooks/useColors";

function SettingSection({ title, children }: { title: string; children: React.ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>{title}</Text>
      {children}
    </View>
  );
}

function SettingRow({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: React.ReactNode;
}) {
  const colors = useColors();
  return (
    <View
      style={[
        styles.settingRow,
        { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
      ]}
    >
      <View style={styles.settingLabel}>
        <Text style={[styles.labelText, { color: colors.foreground }]}>{label}</Text>
        {description && (
          <Text style={[styles.descText, { color: colors.mutedForeground }]}>{description}</Text>
        )}
      </View>
      {children}
    </View>
  );
}

interface TemplateCardProps {
  label: string;
  badge: string;
  badgeColor: string;
  value: string;
  onChange: (text: string) => void;
  testID?: string;
}

function TemplateCard({ label, badge, badgeColor, value, onChange, testID }: TemplateCardProps) {
  const colors = useColors();

  const preview = value
    .replace("{name}", "John Smith")
    .replace("{address}", "123 Oak Street")
    .replace("{mortgage_company}", "Wells Fargo");

  return (
    <View
      style={[
        styles.templateCard,
        { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
      ]}
    >
      <View style={styles.templateHeader}>
        <Text style={[styles.templateCardTitle, { color: colors.foreground }]}>{label}</Text>
        <View style={[styles.badge, { backgroundColor: badgeColor + "20" }]}>
          <Text style={[styles.badgeText, { color: badgeColor }]}>{badge}</Text>
        </View>
      </View>
      <Text style={[styles.templateLabel, { color: colors.mutedForeground }]}>
        Variables: {"{name}"}, {"{address}"}, {"{mortgage_company}"}
      </Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        multiline
        numberOfLines={5}
        textAlignVertical="top"
        style={[
          styles.templateInput,
          { color: colors.foreground, backgroundColor: colors.secondary, borderRadius: colors.radius / 2 },
        ]}
        testID={testID}
      />
      <Text style={[styles.templatePreviewLabel, { color: colors.mutedForeground }]}>
        Preview:
      </Text>
      <Text
        style={[
          styles.templatePreview,
          { color: colors.foreground, backgroundColor: colors.primary + "0D", borderRadius: 8 },
        ]}
      >
        {preview}
      </Text>
    </View>
  );
}

export default function SettingsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { settings, updateSettings, leads, appointments } = useLeads();
  const [agentPhone, setAgentPhone] = useState(settings.agentPhone);
  const [twilioFromNumber, setTwilioFromNumber] = useState(settings.twilioFromNumber);
  const [messageTemplate, setMessageTemplate] = useState(settings.messageTemplate);
  const [followUpTemplate, setFollowUpTemplate] = useState(settings.followUpTemplate);
  const [appointmentReminderTemplate, setAppointmentReminderTemplate] = useState(
    settings.appointmentReminderTemplate
  );
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setAgentPhone(settings.agentPhone);
    setTwilioFromNumber(settings.twilioFromNumber);
    setMessageTemplate(settings.messageTemplate);
    setFollowUpTemplate(settings.followUpTemplate);
    setAppointmentReminderTemplate(settings.appointmentReminderTemplate);
  }, [settings]);

  const topPad = Platform.OS === "web" ? 67 : insets.top;

  const handleSave = async () => {
    if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await updateSettings({
      agentPhone,
      twilioFromNumber,
      messageTemplate,
      followUpTemplate,
      appointmentReminderTemplate,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: topPad + 12, borderBottomColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.foreground }]}>Settings</Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          {leads.length} leads · {appointments.length} appointments
        </Text>
      </View>

      <KeyboardAwareScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: (Platform.OS === "web" ? 34 : insets.bottom) + 90 },
        ]}
        keyboardShouldPersistTaps="handled"
        bottomOffset={20}
      >
        <SettingSection title="YOUR PHONE">
          <SettingRow
            label="Real Phone Number"
            description="SMS appointment reminders are sent to this number"
          >
            <TextInput
              value={agentPhone}
              onChangeText={setAgentPhone}
              placeholder="+1 (555) 000-0000"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="phone-pad"
              style={[
                styles.input,
                {
                  color: colors.foreground,
                  backgroundColor: colors.secondary,
                  borderRadius: colors.radius / 2,
                },
              ]}
              testID="agent-phone-input"
            />
          </SettingRow>
        </SettingSection>

        <SettingSection title="TWILIO VIRTUAL NUMBER">
          <SettingRow
            label="From Number"
            description="Your Twilio virtual number used for calls and texts"
          >
            <TextInput
              value={twilioFromNumber}
              onChangeText={setTwilioFromNumber}
              placeholder="+1 (555) 000-0000"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="phone-pad"
              style={[
                styles.input,
                {
                  color: colors.foreground,
                  backgroundColor: colors.secondary,
                  borderRadius: colors.radius / 2,
                },
              ]}
              testID="twilio-from-input"
            />
          </SettingRow>
          <View style={[styles.infoBox, { backgroundColor: colors.primary + "12", borderRadius: colors.radius }]}>
            <Ionicons name="information-circle-outline" size={16} color={colors.primary} />
            <Text style={[styles.infoText, { color: colors.primary }]}>
              Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER, and AGENT_PHONE_NUMBER on the server to enable SMS and calls.
            </Text>
          </View>
        </SettingSection>

        <SettingSection title="MESSAGE TEMPLATES">
          <TemplateCard
            label="Initial Outreach"
            badge="1st Contact"
            badgeColor="#3B82F6"
            value={messageTemplate}
            onChange={setMessageTemplate}
            testID="template-input"
          />
          <TemplateCard
            label="Follow-Up"
            badge="Follow-Up"
            badgeColor="#F59E0B"
            value={followUpTemplate}
            onChange={setFollowUpTemplate}
            testID="followup-template-input"
          />
          <TemplateCard
            label="Appointment Reminder"
            badge="Reminder"
            badgeColor="#8B5CF6"
            value={appointmentReminderTemplate}
            onChange={setAppointmentReminderTemplate}
            testID="reminder-template-input"
          />
        </SettingSection>
      </KeyboardAwareScrollView>

      <View
        style={[
          styles.saveBar,
          {
            borderTopColor: colors.border,
            paddingBottom: (Platform.OS === "web" ? 34 : insets.bottom) + 8,
            backgroundColor: colors.background,
          },
        ]}
      >
        <TouchableOpacity
          onPress={handleSave}
          style={[
            styles.saveBtn,
            { backgroundColor: saved ? "#10B981" : colors.primary, borderRadius: colors.radius },
          ]}
          testID="save-settings"
        >
          <Ionicons
            name={saved ? "checkmark" : "save-outline"}
            size={18}
            color="#fff"
          />
          <Text style={[styles.saveBtnText, { color: "#fff" }]}>
            {saved ? "Saved" : "Save Settings"}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
  },
  title: { fontSize: 26, fontFamily: "Inter_700Bold" },
  subtitle: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 2 },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 6 },
  section: { gap: 8, marginBottom: 10 },
  sectionTitle: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 1,
    paddingLeft: 4,
  },
  settingRow: {
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  settingLabel: { gap: 2 },
  labelText: { fontSize: 15, fontFamily: "Inter_500Medium" },
  descText: { fontSize: 12, fontFamily: "Inter_400Regular" },
  input: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 6,
  },
  infoBox: {
    flexDirection: "row",
    gap: 8,
    padding: 12,
    alignItems: "flex-start",
    marginTop: 4,
  },
  infoText: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    flex: 1,
    lineHeight: 17,
  },
  templateCard: {
    borderWidth: 1,
    padding: 14,
    gap: 10,
    marginBottom: 8,
  },
  templateHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  templateCardTitle: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 20,
  },
  badgeText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  templateLabel: { fontSize: 12, fontFamily: "Inter_400Regular" },
  templateInput: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    minHeight: 100,
    padding: 10,
    lineHeight: 20,
  },
  templatePreviewLabel: { fontSize: 11, fontFamily: "Inter_600SemiBold", letterSpacing: 0.5 },
  templatePreview: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    padding: 10,
    lineHeight: 20,
  },
  saveBar: { padding: 16, borderTopWidth: 1 },
  saveBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    gap: 8,
  },
  saveBtnText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
});
