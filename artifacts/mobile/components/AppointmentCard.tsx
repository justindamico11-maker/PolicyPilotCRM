import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Appointment } from "@/constants/types";
import { useColors } from "@/hooks/useColors";
import { useInitiateCall } from "@workspace/api-client-react";

interface AppointmentCardProps {
  appointment: Appointment;
  onDelete?: (id: string) => void;
}

function formatDateTime(dateStr: string): { date: string; time: string; isToday: boolean; isPast: boolean } {
  const d = new Date(dateStr);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const apptDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const isToday = apptDay.getTime() === today.getTime();
  const isPast = d < now;

  const date = isToday
    ? "Today"
    : d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

  const time = d.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

  return { date, time, isToday, isPast };
}

export function AppointmentCard({ appointment, onDelete }: AppointmentCardProps) {
  const colors = useColors();
  const { date, time, isToday, isPast } = formatDateTime(appointment.date);
  const [calling, setCalling] = useState(false);

  const accentColor = isPast ? colors.mutedForeground : isToday ? "#F59E0B" : colors.primary;

  const callMutation = useInitiateCall();

  const handleCallPress = async () => {
    if (!appointment.phone) {
      // No phone on appointment — fall back to lead detail screen
      if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      router.push(`/lead/${appointment.leadId}`);
      return;
    }

    if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setCalling(true);
    try {
      await callMutation.mutateAsync({ data: { to: appointment.phone, leadId: appointment.leadId } });
      if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to initiate call.";
      Alert.alert(
        "Call Failed",
        `${msg}\n\nOpen lead detail to try again?`,
        [
          { text: "Dismiss", style: "cancel" },
          { text: "Open Lead", onPress: () => router.push(`/lead/${appointment.leadId}`) },
        ]
      );
    } finally {
      setCalling(false);
    }
  };

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.card,
          borderRadius: colors.radius,
          borderColor: colors.border,
          opacity: isPast ? 0.65 : 1,
        },
      ]}
    >
      <View style={[styles.accent, { backgroundColor: accentColor }]} />
      <View style={styles.content}>
        <View style={styles.top}>
          <View style={styles.dateBlock}>
            <Text style={[styles.dateText, { color: accentColor }]}>{date}</Text>
            <Text style={[styles.timeText, { color: colors.foreground }]}>{time}</Text>
          </View>
          <View style={styles.actions}>
            <TouchableOpacity
              onPress={handleCallPress}
              disabled={calling}
              style={[styles.callBtn, { backgroundColor: colors.primary + "18" }]}
              testID={`appt-call-${appointment.id}`}
            >
              {calling ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Ionicons name="call" size={16} color={colors.primary} />
              )}
            </TouchableOpacity>
            {onDelete && (
              <TouchableOpacity
                onPress={() => {
                  if (Platform.OS !== "web")
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
                  onDelete(appointment.id);
                }}
                style={[styles.callBtn, { backgroundColor: colors.destructive + "18" }]}
                testID={`appt-delete-${appointment.id}`}
              >
                <Ionicons name="trash-outline" size={16} color={colors.destructive} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        <Text style={[styles.name, { color: colors.foreground }]}>
          {appointment.leadName}
        </Text>

        {appointment.address ? (
          <View style={styles.row}>
            <Ionicons name="location-outline" size={12} color={colors.mutedForeground} />
            <Text style={[styles.detail, { color: colors.mutedForeground }]} numberOfLines={1}>
              {appointment.address}
            </Text>
          </View>
        ) : null}

        {appointment.notes ? (
          <View style={styles.row}>
            <Ionicons name="document-text-outline" size={12} color={colors.mutedForeground} />
            <Text style={[styles.detail, { color: colors.mutedForeground }]} numberOfLines={2}>
              {appointment.notes}
            </Text>
          </View>
        ) : null}

        {isToday && !isPast && (
          <View style={[styles.reminderBadge, { backgroundColor: "#F59E0B18" }]}>
            <Ionicons name="notifications" size={11} color="#F59E0B" />
            <Text style={[styles.reminderText, { color: "#F59E0B" }]}>
              Reminder SMS will be sent
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginVertical: 5,
    borderWidth: 1,
    flexDirection: "row",
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
  },
  accent: {
    width: 4,
  },
  content: {
    flex: 1,
    padding: 14,
    gap: 5,
  },
  top: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 2,
  },
  dateBlock: {
    gap: 1,
  },
  dateText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  timeText: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
  },
  actions: {
    flexDirection: "row",
    gap: 8,
  },
  callBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  name: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
  },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 5,
  },
  detail: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    flex: 1,
  },
  reminderBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    alignSelf: "flex-start",
    marginTop: 2,
  },
  reminderText: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
});
