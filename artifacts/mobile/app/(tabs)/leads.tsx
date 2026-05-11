import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { authHeaders } from "@/lib/authToken";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LeadCard } from "@/components/LeadCard";
import { useLeads } from "@/context/LeadsContext";
import { useColors } from "@/hooks/useColors";
import {
  LeadStage,
  STAGE_COLORS,
  STAGE_LABELS,
  STAGE_ORDER,
} from "@/constants/types";

function getApiBase(): string {
  const domain = process.env.EXPO_PUBLIC_DOMAIN;
  return domain ? `https://${domain}` : "";
}

export default function PipelineScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { leads, settings, updateLead } = useLeads();
  const [selectedStage, setSelectedStage] = useState<LeadStage | "all">("all");
  const [search, setSearch] = useState("");
  const [bulkSending, setBulkSending] = useState(false);

  const topPad = Platform.OS === "web" ? 67 : insets.top;

  const filtered = useMemo(() => {
    let list = leads;
    if (selectedStage !== "all") list = list.filter((l) => l.stage === selectedStage);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (l) =>
          l.name.toLowerCase().includes(q) ||
          l.phone.includes(q) ||
          l.address.toLowerCase().includes(q) ||
          l.mortgageCompany.toLowerCase().includes(q)
      );
    }
    return list;
  }, [leads, selectedStage, search]);

  const stageCounts = useMemo(() => {
    const counts: Record<string, number> = { all: leads.length };
    for (const s of STAGE_ORDER) counts[s] = leads.filter((l) => l.stage === s).length;
    return counts;
  }, [leads]);

  const newLeads = useMemo(() => leads.filter((l) => l.stage === "new" && l.phone), [leads]);

  const handleBulkSms = () => {
    if (newLeads.length === 0) return;
    Alert.alert(
      "Bulk SMS",
      `Send your intro message to ${newLeads.length} New Lead${newLeads.length > 1 ? "s" : ""}?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: `Send to ${newLeads.length}`,
          onPress: async () => {
            setBulkSending(true);
            const base = getApiBase();
            // Use the server-side bulk-sms endpoint (single request, avoids per-lead rate limits)
            const templateMsg = settings.messageTemplate;
            try {
              const resp = await fetch(`${base}/api/leads/bulk-sms`, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  ...authHeaders(),
                },
                body: JSON.stringify({
                  leadIds: newLeads.map((l) => l.id),
                  message: templateMsg,
                }),
              });
              const result = await resp.json() as { sent: number; failed: number; sentLeadIds?: string[]; error?: string };
              if (resp.ok) {
                // Only mark leads that the server confirmed as successfully sent
                const successSet = new Set(result.sentLeadIds ?? []);
                for (const lead of newLeads) {
                  if (successSet.has(lead.id)) {
                    updateLead(lead.id, { smsSent: true, stage: "contacted" });
                  }
                }
                if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                Alert.alert(
                  "Bulk SMS Complete",
                  result.sent > 0
                    ? `Sent to ${result.sent} lead${result.sent > 1 ? "s" : ""}${result.failed > 0 ? `, ${result.failed} failed` : ""}.`
                    : `Failed to send. ${result.error ?? "Check your Twilio settings."}`
                );
              } else {
                Alert.alert("Bulk SMS Failed", result.error ?? "Check your Twilio settings.");
              }
            } catch {
              Alert.alert("Bulk SMS Failed", "Network error. Please try again.");
            }
            setBulkSending(false);
          },
        },
      ]
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: topPad + 12, backgroundColor: colors.background }]}>
        <View style={styles.headerTop}>
          <View>
            <Text style={[styles.title, { color: colors.foreground }]}>Pipeline</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
              {leads.length} total leads
            </Text>
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity
              onPress={() => router.push("/search" as never)}
              style={[
                styles.iconBtn,
                { backgroundColor: colors.secondary, borderRadius: colors.radius },
              ]}
              testID="header-search"
              accessibilityLabel="Search leads"
            >
              <Ionicons name="search" size={18} color={colors.foreground} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => router.push("/notifications" as never)}
              style={[
                styles.iconBtn,
                { backgroundColor: colors.secondary, borderRadius: colors.radius },
              ]}
              testID="header-bell"
              accessibilityLabel="Notifications"
            >
              <Ionicons name="notifications-outline" size={18} color={colors.foreground} />
            </TouchableOpacity>
            {/* Bulk SMS button — always visible when New leads exist */}
            {newLeads.length > 0 && (
              <TouchableOpacity
                onPress={handleBulkSms}
                disabled={bulkSending}
                style={[
                  styles.bulkBtn,
                  { backgroundColor: colors.accent + "18", borderRadius: colors.radius },
                ]}
                testID="bulk-sms-btn"
              >
                {bulkSending ? (
                  <ActivityIndicator size="small" color={colors.accent} />
                ) : (
                  <Ionicons name="chatbubble-ellipses-outline" size={16} color={colors.accent} />
                )}
                <Text style={[styles.bulkBtnText, { color: colors.accent }]}>
                  {bulkSending ? "Sending…" : `SMS ${newLeads.length} New`}
                </Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={() => router.push("/upload")}
              style={[styles.importBtn, { backgroundColor: colors.primary + "18", borderRadius: colors.radius }]}
              testID="go-to-upload"
            >
              <Ionicons name="cloud-upload-outline" size={18} color={colors.primary} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Search */}
        <View
          style={[
            styles.searchBar,
            { backgroundColor: colors.secondary, borderRadius: colors.radius },
          ]}
        >
          <Ionicons name="search-outline" size={16} color={colors.mutedForeground} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search leads..."
            placeholderTextColor={colors.mutedForeground}
            style={[styles.searchInput, { color: colors.foreground }]}
            testID="lead-search"
          />
          {search.length > 0 && (
            <TouchableOpacity onPress={() => setSearch("")}>
              <Ionicons name="close-circle" size={16} color={colors.mutedForeground} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Stage filter pills */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={[styles.filterScroll, { borderBottomColor: colors.border }]}
        contentContainerStyle={styles.filterContent}
      >
        <TouchableOpacity
          onPress={() => setSelectedStage("all")}
          style={[
            styles.stagePill,
            {
              backgroundColor: selectedStage === "all" ? colors.primary : colors.secondary,
              borderRadius: 20,
            },
          ]}
          testID="filter-all"
        >
          <Text
            style={[
              styles.stagePillText,
              { color: selectedStage === "all" ? colors.primaryForeground : colors.foreground },
            ]}
          >
            All {stageCounts.all}
          </Text>
        </TouchableOpacity>
        {STAGE_ORDER.map((s) => (
          <TouchableOpacity
            key={s}
            onPress={() => {
              if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              setSelectedStage(s);
            }}
            style={[
              styles.stagePill,
              {
                backgroundColor:
                  selectedStage === s ? STAGE_COLORS[s] : colors.secondary,
                borderRadius: 20,
              },
            ]}
            testID={`filter-${s}`}
          >
            <Text
              style={[
                styles.stagePillText,
                { color: selectedStage === s ? "#fff" : colors.foreground },
              ]}
            >
              {STAGE_LABELS[s]} {stageCounts[s] > 0 ? stageCounts[s] : ""}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Leads list */}
      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <LeadCard lead={item} />}
        contentContainerStyle={[
          styles.list,
          {
            paddingBottom: (Platform.OS === "web" ? 34 : insets.bottom) + 90,
            paddingTop: 8,
          },
        ]}
        showsVerticalScrollIndicator={false}
        scrollEnabled={filtered.length > 0}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="people-outline" size={52} color={colors.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              {search ? "No leads found" : "No leads yet"}
            </Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              {search
                ? "Try a different search term"
                : "Import an Excel spreadsheet to get started"}
            </Text>
            {!search && (
              <TouchableOpacity
                onPress={() => router.push("/upload")}
                style={[
                  styles.emptyBtn,
                  { backgroundColor: colors.primary, borderRadius: colors.radius },
                ]}
                testID="empty-import"
              >
                <Ionicons name="cloud-upload-outline" size={16} color="#fff" />
                <Text style={[styles.emptyBtnText]}>Import Leads</Text>
              </TouchableOpacity>
            )}
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 12,
    gap: 12,
  },
  headerTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  iconBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: 26, fontFamily: "Inter_700Bold" },
  subtitle: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 2 },
  bulkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  bulkBtnText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  importBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    padding: 0,
  },
  filterScroll: {
    borderBottomWidth: 1,
    flexGrow: 0,
  },
  filterContent: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
  },
  stagePill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    marginRight: 4,
  },
  stagePillText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  list: {},
  empty: {
    alignItems: "center",
    paddingTop: 80,
    paddingHorizontal: 40,
    gap: 12,
  },
  emptyTitle: { fontSize: 18, fontFamily: "Inter_600SemiBold" },
  emptyText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 20,
  },
  emptyBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 20,
    gap: 8,
    marginTop: 4,
  },
  emptyBtnText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
});
