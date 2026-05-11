import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import { useUser, useClerk } from "@clerk/expo";
import React from "react";
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppHeader } from "@/components/AppHeader";
import { useColors } from "@/hooks/useColors";

type Route = `/${string}`;

interface MoreItem {
  href: Route;
  label: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
  tint: string;
}

/**
 * "More" tab — the secondary navigation hub. Surfaces every web CRM
 * destination that doesn't earn a primary tab slot, so agents can
 * still reach Email, Scripts, Team, Time Clock, Links, History,
 * Export, Import, and Settings in two taps. Order roughly matches the
 * web sidebar.
 */
const ITEMS: ReadonlyArray<{ section: string; items: MoreItem[] }> = [
  {
    section: "Productivity",
    items: [
      { href: "/time-clock", label: "Time Clock", description: "Clock in, clock out, weekly hours", icon: "time-outline", tint: "#F59E0B" },
      { href: "/scripts", label: "Call Scripts", description: "Searchable script library with merge tags", icon: "document-text-outline", tint: "#8B5CF6" },
      { href: "/email", label: "Gmail", description: "Email threads connected to your leads", icon: "mail-outline", tint: "#EF4444" },
    ],
  },
  {
    section: "Team & Activity",
    items: [
      { href: "/team", label: "Team", description: "Agents and performance", icon: "people-circle-outline", tint: "#06B6D4" },
      { href: "/history", label: "History", description: "Global activity feed", icon: "time-outline", tint: "#94A3B8" },
      { href: "/links", label: "Links", description: "Shareable resources", icon: "bookmark-outline", tint: "#EAB308" },
    ],
  },
  {
    section: "Data",
    items: [
      { href: "/upload", label: "Import Leads", description: "Upload an Excel spreadsheet", icon: "cloud-upload-outline", tint: "#10B981" },
      { href: "/export", label: "Export Data", description: "Download leads, calls, messages", icon: "download-outline", tint: "#14B8A6" },
    ],
  },
  {
    section: "Account",
    items: [
      { href: "/settings", label: "Settings", description: "Templates, Twilio, AI toggles", icon: "settings-outline", tint: "#F97316" },
    ],
  },
];

export default function MoreScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user } = useUser();
  const { signOut } = useClerk();

  const go = (href: Route) => {
    if (Platform.OS !== "web") Haptics.selectionAsync();
    router.push(href as never);
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader title="More" />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: (Platform.OS === "web" ? 34 : insets.bottom) + 100 },
        ]}
      >
        {user && (
          <View
            style={[
              styles.userCard,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: colors.radius,
              },
            ]}
          >
            <View
              style={[styles.userAvatar, { backgroundColor: colors.primary + "20" }]}
            >
              <Text style={[styles.userAvatarText, { color: colors.primary }]}>
                {(user.primaryEmailAddress?.emailAddress?.[0] ?? "A").toUpperCase()}
              </Text>
            </View>
            <View style={styles.userText}>
              <Text style={[styles.userName, { color: colors.foreground }]} numberOfLines={1}>
                {user.fullName || user.firstName || "Agent"}
              </Text>
              <Text
                style={[styles.userEmail, { color: colors.mutedForeground }]}
                numberOfLines={1}
              >
                {user.primaryEmailAddress?.emailAddress ?? ""}
              </Text>
            </View>
          </View>
        )}

        {ITEMS.map((group) => (
          <View key={group.section} style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>
              {group.section.toUpperCase()}
            </Text>
            <View
              style={[
                styles.group,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  borderRadius: colors.radius,
                },
              ]}
            >
              {group.items.map((item, idx) => (
                <TouchableOpacity
                  key={item.href}
                  onPress={() => go(item.href)}
                  style={[
                    styles.row,
                    idx > 0 && {
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: colors.border,
                    },
                  ]}
                  testID={`more-${item.href.replace(/\//g, "")}`}
                >
                  <View
                    style={[styles.rowIcon, { backgroundColor: item.tint + "1A" }]}
                  >
                    <Ionicons name={item.icon} size={18} color={item.tint} />
                  </View>
                  <View style={styles.rowText}>
                    <Text style={[styles.rowLabel, { color: colors.foreground }]}>
                      {item.label}
                    </Text>
                    <Text
                      style={[styles.rowDesc, { color: colors.mutedForeground }]}
                      numberOfLines={1}
                    >
                      {item.description}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ))}

        <TouchableOpacity
          onPress={() => signOut()}
          style={[
            styles.signOutBtn,
            { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
          ]}
          testID="more-sign-out"
        >
          <Ionicons name="log-out-outline" size={18} color="#EF4444" />
          <Text style={[styles.signOutText, { color: "#EF4444" }]}>Sign out</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 14 },
  userCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderWidth: 1,
  },
  userAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  userAvatarText: { fontSize: 16, fontFamily: "Inter_700Bold" },
  userText: { flex: 1, minWidth: 0 },
  userName: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  userEmail: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 1 },
  section: { gap: 8 },
  sectionTitle: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 1,
    paddingLeft: 4,
  },
  group: {
    borderWidth: 1,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  rowText: { flex: 1, minWidth: 0 },
  rowLabel: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  rowDesc: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 1 },
  signOutBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderWidth: 1,
    marginTop: 6,
  },
  signOutText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
});
