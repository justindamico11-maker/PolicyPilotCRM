import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import React from "react";
import {
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Lead, STAGE_COLORS, STAGE_LABELS } from "@/constants/types";
import { useColors } from "@/hooks/useColors";

interface LeadCardProps {
  lead: Lead;
}

export function LeadCard({ lead }: LeadCardProps) {
  const colors = useColors();
  const stageColor = STAGE_COLORS[lead.stage];

  const handlePress = () => {
    if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push(`/lead/${lead.id}`);
  };

  return (
    <TouchableOpacity
      testID={`lead-card-${lead.id}`}
      onPress={handlePress}
      activeOpacity={0.75}
      style={[
        styles.card,
        {
          backgroundColor: colors.card,
          borderRadius: colors.radius,
          borderColor: colors.border,
        },
      ]}
    >
      <View style={styles.header}>
        <View style={styles.nameRow}>
          <View
            style={[
              styles.avatar,
              { backgroundColor: stageColor + "22" },
            ]}
          >
            <Text style={[styles.avatarText, { color: stageColor }]}>
              {lead.name.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase()}
            </Text>
          </View>
          <View style={styles.nameBlock}>
            <Text
              style={[styles.name, { color: colors.foreground }]}
              numberOfLines={1}
            >
              {lead.name}
            </Text>
            <Text
              style={[styles.company, { color: colors.mutedForeground }]}
              numberOfLines={1}
            >
              {lead.mortgageCompany || "Unknown Lender"}
            </Text>
          </View>
        </View>
        <View style={[styles.stageBadge, { backgroundColor: stageColor + "1A" }]}>
          <Text style={[styles.stageText, { color: stageColor }]}>
            {STAGE_LABELS[lead.stage]}
          </Text>
        </View>
      </View>

      <View style={[styles.divider, { backgroundColor: colors.border }]} />

      <View style={styles.footer}>
        <View style={styles.footerItem}>
          <Ionicons name="call-outline" size={13} color={colors.mutedForeground} />
          <Text style={[styles.footerText, { color: colors.mutedForeground }]}>
            {lead.phone || "—"}
          </Text>
        </View>
        <View style={styles.footerItem}>
          <Ionicons name="location-outline" size={13} color={colors.mutedForeground} />
          <Text
            style={[styles.footerText, { color: colors.mutedForeground }]}
            numberOfLines={1}
          >
            {lead.address || "—"}
          </Text>
        </View>
        <View style={styles.indicators}>
          {lead.smsSent && (
            <Ionicons name="chatbubble" size={14} color={colors.accent} />
          )}
          {lead.called && (
            <Ionicons name="call" size={14} color={colors.primary} />
          )}
          {lead.savedToContacts && (
            <Ionicons name="person-add" size={14} color="#10B981" />
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginVertical: 5,
    borderWidth: 1,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 14,
    paddingBottom: 10,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  avatarText: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  nameBlock: {
    flex: 1,
  },
  name: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  company: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  stageBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 20,
    marginLeft: 8,
  },
  stageText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  divider: {
    height: 1,
    marginHorizontal: 14,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 9,
    gap: 10,
  },
  footerItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flex: 1,
  },
  footerText: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    flex: 1,
  },
  indicators: {
    flexDirection: "row",
    gap: 6,
  },
});
