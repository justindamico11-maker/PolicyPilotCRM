import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import {
  getGetTemplatesQueryKey,
  useGetTemplates,
  useUpdateTemplates,
} from "@workspace/api-client-react";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppHeader } from "@/components/AppHeader";
import { useColors } from "@/hooks/useColors";
import {
  fetchMyProfile,
  updateAiSettings,
  updateMediaUrls,
  type UserProfile,
} from "@/lib/api-users";
import { requestUploadUrl } from "@/lib/api-mobile";

const TEMPLATE_KEYS = [
  {
    key: "initialOutreach",
    label: "Initial Outreach",
    description: "First contact message to a new lead",
  },
  {
    key: "followUp",
    label: "Follow Up",
    description: "Second touch when there's no response",
  },
  {
    key: "appointmentReminder",
    label: "Appointment Reminder",
    description: "Sent 24h before the appointment",
  },
  {
    key: "appointmentConfirmation",
    label: "Appointment Confirmation",
    description: "Sent when an appointment is scheduled",
  },
] as const;

type TemplateKey = (typeof TEMPLATE_KEYS)[number]["key"];

export default function SettingsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();

  const { data: saved, isLoading } = useGetTemplates({
    query: { queryKey: getGetTemplatesQueryKey() },
  });
  const updateMut = useUpdateTemplates();
  const { data: profile } = useQuery<UserProfile>({
    queryKey: ["me"],
    queryFn: fetchMyProfile,
    staleTime: 30_000,
  });
  const aiMut = useMutation({
    mutationFn: updateAiSettings,
    onSuccess: (next) => qc.setQueryData(["me"], next),
    onError: (e: Error) => Alert.alert("Could not save AI settings", e.message),
  });
  const mediaMut = useMutation({
    mutationFn: updateMediaUrls,
    onSuccess: (next) => qc.setQueryData(["me"], next),
    onError: (e: Error) => Alert.alert("Could not save attachment", e.message),
  });

  const [agentPhone, setAgentPhone] = useState("");
  const [templates, setTemplates] = useState<Record<TemplateKey, string>>({
    initialOutreach: "",
    followUp: "",
    appointmentReminder: "",
    appointmentConfirmation: "",
  });
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!saved) return;
    setAgentPhone(((saved as unknown as Record<string, unknown>).agentPhone as string) ?? "");
    setTemplates({
      initialOutreach: saved.initialOutreach,
      followUp: saved.followUp,
      appointmentReminder: saved.appointmentReminder,
      appointmentConfirmation: saved.appointmentConfirmation,
    });
    setDirty(false);
  }, [saved]);

  const setT = (k: TemplateKey, v: string) => {
    setTemplates((p) => ({ ...p, [k]: v }));
    setDirty(true);
  };

  const save = () => {
    updateMut.mutate(
      {
        data: {
          agentPhone,
          ...templates,
        } as never,
      },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getGetTemplatesQueryKey() });
          setDirty(false);
          Alert.alert("Saved", "Your settings have been updated.");
        },
        onError: (e) =>
          Alert.alert("Could not save", (e as Error).message),
      },
    );
  };

  const reset = () => {
    if (!saved) return;
    setAgentPhone(((saved as unknown as Record<string, unknown>).agentPhone as string) ?? "");
    setTemplates({
      initialOutreach: saved.initialOutreach,
      followUp: saved.followUp,
      appointmentReminder: saved.appointmentReminder,
      appointmentConfirmation: saved.appointmentConfirmation,
    });
    setDirty(false);
  };

  const pickAndUpload = async (field: "businessCardUrl" | "insuranceLicenseUrl") => {
    try {
      if (Platform.OS !== "web") {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          Alert.alert(
            "Photos permission needed",
            "Allow photo library access to upload attachments.",
          );
          return;
        }
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.85,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      const uri = asset.uri;

      const blob =
        Platform.OS === "web"
          ? await (await fetch(uri)).blob()
          : await (await fetch(uri)).blob();
      const contentType = (asset.mimeType as string) || blob.type || "image/jpeg";
      const filename =
        asset.fileName ||
        `attachment-${Date.now()}.${contentType.split("/")[1] || "jpg"}`;
      const size = (blob as Blob).size ?? 0;

      const { uploadURL, objectPath } = await requestUploadUrl({
        name: filename,
        size,
        contentType,
      });
      const put = await fetch(uploadURL, {
        method: "PUT",
        headers: { "Content-Type": contentType },
        body: blob,
      });
      if (!put.ok) throw new Error(`Upload failed (${put.status})`);
      mediaMut.mutate({ [field]: objectPath } as never);
    } catch (e) {
      Alert.alert("Upload failed", (e as Error).message);
    }
  };

  const clearMedia = (field: "businessCardUrl" | "insuranceLicenseUrl") =>
    mediaMut.mutate({ [field]: "" } as never);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader
        title="Settings"
        showBack
        rightActions={
          <View style={{ flexDirection: "row", gap: 6 }}>
            {dirty && (
              <TouchableOpacity
                onPress={reset}
                style={[
                  styles.headerBtn,
                  { backgroundColor: colors.secondary, borderRadius: colors.radius },
                ]}
              >
                <Ionicons name="refresh" size={14} color={colors.foreground} />
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={save}
              disabled={!dirty || updateMut.isPending}
              style={[
                styles.headerBtn,
                {
                  backgroundColor: colors.primary,
                  borderRadius: colors.radius,
                  opacity: !dirty || updateMut.isPending ? 0.5 : 1,
                  paddingHorizontal: 12,
                },
              ]}
            >
              {updateMut.isPending ? (
                <ActivityIndicator size="small" color={colors.primaryForeground} />
              ) : (
                <Text
                  style={{
                    color: colors.primaryForeground,
                    fontFamily: "Inter_700Bold",
                    fontSize: 12,
                  }}
                >
                  Save
                </Text>
              )}
            </TouchableOpacity>
          </View>
        }
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: (Platform.OS === "web" ? 24 : insets.bottom) + 80 },
        ]}
      >
        {isLoading && (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} />
          </View>
        )}

        {/* Quick-Send Attachments */}
        <Section
          title="Quick-Send Attachments"
          icon="cloud-upload-outline"
          subtitle="Upload your business card and insurance license once. Send them as MMS to any lead from the Messages tab."
        >
          <AttachmentRow
            label="Business Card"
            uploaded={!!profile?.businessCardUrl}
            onPick={() => pickAndUpload("businessCardUrl")}
            onClear={() => clearMedia("businessCardUrl")}
            busy={mediaMut.isPending}
          />
          <AttachmentRow
            label="Insurance License"
            uploaded={!!profile?.insuranceLicenseUrl}
            onPick={() => pickAndUpload("insuranceLicenseUrl")}
            onClear={() => clearMedia("insuranceLicenseUrl")}
            busy={mediaMut.isPending}
          />
        </Section>

        {/* Phone */}
        <Section
          title="Your Phone Number"
          icon="call-outline"
          subtitle="Twilio rings this number first then bridges you to the lead. Also used for appointment reminders."
        >
          <TextInput
            value={agentPhone}
            onChangeText={(t) => {
              setAgentPhone(t);
              setDirty(true);
            }}
            placeholder="+1 555 000 0000"
            placeholderTextColor={colors.mutedForeground}
            keyboardType="phone-pad"
            style={[
              styles.input,
              {
                color: colors.foreground,
                backgroundColor: colors.secondary,
                borderRadius: colors.radius,
              },
            ]}
          />
        </Section>

        {/* Default channel */}
        <Section
          title="Default messaging channel"
          icon="chatbubbles-outline"
          subtitle="Pick which service to use for outbound texts by default. SendBlue auto-falls back to Twilio if the recipient isn't on iMessage."
        >
          <View
            style={[
              styles.toggleGroup,
              { backgroundColor: colors.secondary, borderRadius: colors.radius },
            ]}
          >
            {(
              [
                { key: "sendblue", label: "iMessage (SendBlue)", color: "#007AFF" },
                { key: "twilio", label: "SMS (Twilio)", color: "#65C466" },
              ] as const
            ).map((opt) => {
              const active = profile?.defaultMessageChannel === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  disabled={!profile || aiMut.isPending}
                  onPress={() =>
                    aiMut.mutate({ defaultMessageChannel: opt.key })
                  }
                  style={[
                    styles.toggleBtn,
                    active && {
                      backgroundColor: opt.color,
                      borderRadius: colors.radius - 2,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? "#fff" : colors.mutedForeground,
                      fontSize: 12,
                      fontFamily: active ? "Inter_700Bold" : "Inter_500Medium",
                    }}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </Section>

        {/* AI inbound assistant */}
        <Section
          title="AI inbound assistant"
          icon="sparkles-outline"
          subtitle="When a lead replies to one of your texts, the AI drafts a response based on intent. Pending drafts always show in your Drafts inbox."
        >
          <SwitchRow
            label="AI auto-reply"
            description={`Auto-send the AI's drafted response to inbound texts. "Stop" replies are always honored. Free-form questions still queue for your review.`}
            value={profile?.aiAutoReplyEnabled ?? false}
            disabled={!profile || aiMut.isPending}
            onChange={(v) => aiMut.mutate({ aiAutoReplyEnabled: v })}
          />
          <SwitchRow
            label="AI auto-book appointments"
            description="When a lead names a specific time, the AI inserts the appointment, moves them to Appt Set, and sends a confirmation SMS. Requires your phone number above."
            value={profile?.aiAutoBookEnabled ?? false}
            disabled={!profile || aiMut.isPending}
            onChange={(v) => aiMut.mutate({ aiAutoBookEnabled: v })}
          />
        </Section>

        {/* Coached calls */}
        <Section
          title="Coached calls"
          icon="mic-outline"
          subtitle="By default, coached calls open with a spoken 'this call may be recorded' notice."
        >
          <SwitchRow
            label="Skip recording disclosure"
            description="Turn this on to suppress the notice — only do this if you've already obtained consent another way. CA, FL, IL, MD, MA, MT, NV, NH, PA, and WA are two-party-consent states; skipping is at your own risk."
            value={profile?.skipRecordingDisclosure ?? false}
            disabled={!profile || aiMut.isPending}
            onChange={(v) => aiMut.mutate({ skipRecordingDisclosure: v })}
          />
        </Section>

        {/* Templates */}
        <View
          style={[
            styles.bannerCard,
            {
              backgroundColor: colors.primary + "12",
              borderColor: colors.primary + "33",
              borderRadius: colors.radius,
            },
          ]}
        >
          <Text style={[styles.bannerText, { color: colors.foreground }]}>
            Use placeholders like {"{{name}}"}, {"{{company}}"}, {"{{time}}"},{" "}
            {"{{address}}"} in your messages.
          </Text>
        </View>

        {TEMPLATE_KEYS.map(({ key, label, description }) => (
          <Section key={key} title={label} icon="document-text-outline" subtitle={description}>
            <TextInput
              multiline
              value={templates[key]}
              onChangeText={(t) => setT(key, t)}
              placeholder={`${label} message...`}
              placeholderTextColor={colors.mutedForeground}
              style={[
                styles.input,
                {
                  color: colors.foreground,
                  backgroundColor: colors.secondary,
                  borderRadius: colors.radius,
                  minHeight: 100,
                  textAlignVertical: "top",
                },
              ]}
            />
            <Text
              style={{
                color: colors.mutedForeground,
                fontSize: 11,
                fontFamily: "Inter_400Regular",
                textAlign: "right",
                marginTop: 4,
              }}
            >
              {templates[key].length} chars
            </Text>
          </Section>
        ))}
      </ScrollView>
    </View>
  );
}

function Section({
  title,
  icon,
  subtitle,
  children,
}: {
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const colors = useColors();
  return (
    <View
      style={[
        styles.section,
        { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
      ]}
    >
      <View style={styles.sectionHead}>
        <Ionicons name={icon} size={16} color={colors.primary} />
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{title}</Text>
      </View>
      {subtitle && (
        <Text style={[styles.sectionSub, { color: colors.mutedForeground }]}>
          {subtitle}
        </Text>
      )}
      <View style={{ gap: 10 }}>{children}</View>
    </View>
  );
}

function AttachmentRow({
  label,
  uploaded,
  onPick,
  onClear,
  busy,
}: {
  label: string;
  uploaded: boolean;
  onPick: () => void;
  onClear: () => void;
  busy: boolean;
}) {
  const colors = useColors();
  return (
    <View
      style={[
        styles.attachRow,
        { borderColor: colors.border, borderRadius: colors.radius },
      ]}
    >
      <Text style={[styles.attachLabel, { color: colors.foreground }]}>{label}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        {uploaded && (
          <>
            <Text style={{ color: "#10B981", fontSize: 12, fontFamily: "Inter_600SemiBold" }}>
              Uploaded
            </Text>
            <TouchableOpacity
              disabled={busy}
              onPress={onClear}
              style={[styles.smallBtn, { backgroundColor: "#EF444422" }]}
            >
              <Ionicons name="close" size={14} color="#EF4444" />
            </TouchableOpacity>
          </>
        )}
        <TouchableOpacity
          disabled={busy}
          onPress={onPick}
          style={[
            styles.smallBtn,
            { backgroundColor: colors.primary, paddingHorizontal: 10 },
          ]}
        >
          {busy ? (
            <ActivityIndicator size="small" color={colors.primaryForeground} />
          ) : (
            <Text
              style={{
                color: colors.primaryForeground,
                fontSize: 12,
                fontFamily: "Inter_600SemiBold",
              }}
            >
              {uploaded ? "Replace" : "Upload"}
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

function SwitchRow({
  label,
  description,
  value,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  value: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  const colors = useColors();
  return (
    <View style={styles.switchRow}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.switchLabel, { color: colors.foreground }]}>{label}</Text>
        <Text style={[styles.switchDesc, { color: colors.mutedForeground }]}>
          {description}
        </Text>
      </View>
      <Switch
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        trackColor={{ false: colors.secondary, true: colors.primary }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 16, gap: 12 },
  loading: { padding: 24, alignItems: "center" },
  headerBtn: {
    height: 32,
    minWidth: 32,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
  },
  section: { borderWidth: 1, padding: 14, gap: 10 },
  sectionHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  sectionTitle: { fontSize: 14, fontFamily: "Inter_700Bold" },
  sectionSub: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: -2 },
  input: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  toggleGroup: { flexDirection: "row", padding: 3 },
  toggleBtn: {
    flex: 1,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  bannerCard: { borderWidth: 1, padding: 12 },
  bannerText: { fontSize: 12, fontFamily: "Inter_400Regular" },
  attachRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 10,
    borderWidth: 1,
  },
  attachLabel: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  smallBtn: {
    height: 28,
    minWidth: 28,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingTop: 8,
  },
  switchLabel: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  switchDesc: { fontSize: 11, fontFamily: "Inter_400Regular", marginTop: 2 },
});
