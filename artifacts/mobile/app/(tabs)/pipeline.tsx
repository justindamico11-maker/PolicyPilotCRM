// Pipeline screen — full feature parity with the web's /pipeline page:
//   • Stage tab strip (counts per stage) + search
//   • State filter + sort (Name / Premium / App Date / Created)
//   • Multi-select mode → bulk Delete and bulk SMS (template chooser)
// Mirrors artifacts/web/src/pages/Pipeline.tsx so any agent who uses
// both surfaces sees the same data and the same affordances.

import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppHeader } from "@/components/AppHeader";
import { LeadCard } from "@/components/LeadCard";
import { useLeads } from "@/context/LeadsContext";
import { useColors } from "@/hooks/useColors";
import {
  Lead,
  LeadStage,
  STAGE_COLORS,
  STAGE_LABELS,
  STAGE_ORDER,
} from "@/constants/types";
import { extractState, parseAppDate, US_STATES } from "@/lib/state";
import { bulkSms } from "@/lib/api-extras";

type SortKey = "name" | "created" | "premium" | "appdate";

const SORT_LABELS: Record<SortKey, string> = {
  name: "Name (A→Z)",
  created: "Newest first",
  premium: "Premium (high→low)",
  appdate: "App date (newest)",
};

// Read-only access to the extra fields the API may have synced down
// onto a Lead (annualPremiumCents, applicationDate, freshness). The
// mobile context types don't track them yet, so we soft-cast at the
// read site — keeps this PR scoped without rewriting the offline layer.
type LeadExtras = {
  annualPremiumCents?: number | null;
  applicationDate?: string | null;
  freshness?: "fresh" | "aged" | null;
  email?: string | null;
};

export default function PipelineScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { leads, settings, updateLead, deleteLead } = useLeads();

  const [selectedStage, setSelectedStage] = useState<LeadStage | "all">("all");
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState<string>(""); // "" = all states
  const [sortKey, setSortKey] = useState<SortKey>("created");
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Multi-select
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const toggleSelect = (id: string) =>
    setSelectedIds((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const exitSelect = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  // Bulk action state
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkSmsOpen, setBulkSmsOpen] = useState(false);

  // Available state options come from the leads themselves so we never
  // show an empty/irrelevant state pill.
  const availableStates = useMemo(() => {
    const set = new Set<string>();
    for (const l of leads) {
      const abbr = extractState(l.address);
      if (abbr) set.add(abbr);
    }
    return Array.from(set).sort();
  }, [leads]);

  const filtered = useMemo(() => {
    let list: Lead[] = leads;
    if (selectedStage !== "all") list = list.filter((l) => l.stage === selectedStage);
    if (stateFilter) list = list.filter((l) => extractState(l.address) === stateFilter);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (l) =>
          l.name.toLowerCase().includes(q) ||
          l.phone.includes(q) ||
          l.address.toLowerCase().includes(q) ||
          l.mortgageCompany.toLowerCase().includes(q),
      );
    }
    const sorted = [...list];
    sorted.sort((a, b) => {
      switch (sortKey) {
        case "name":
          return a.name.localeCompare(b.name);
        case "premium": {
          const ax = (a as Lead & LeadExtras).annualPremiumCents ?? 0;
          const bx = (b as Lead & LeadExtras).annualPremiumCents ?? 0;
          return bx - ax;
        }
        case "appdate": {
          const ax = parseAppDate((a as Lead & LeadExtras).applicationDate ?? "") ?? 0;
          const bx = parseAppDate((b as Lead & LeadExtras).applicationDate ?? "") ?? 0;
          return bx - ax;
        }
        case "created":
        default: {
          const at = Date.parse(a.createdAt) || 0;
          const bt = Date.parse(b.createdAt) || 0;
          return bt - at;
        }
      }
    });
    return sorted;
  }, [leads, selectedStage, stateFilter, search, sortKey]);

  const stageCounts = useMemo(() => {
    const counts: Record<string, number> = { all: leads.length };
    for (const s of STAGE_ORDER) counts[s] = leads.filter((l) => l.stage === s).length;
    return counts;
  }, [leads]);

  // ── Bulk delete ──────────────────────────────────────────────────────
  const handleBulkDelete = () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    Alert.alert(
      "Delete leads",
      `Permanently delete ${ids.length} lead${ids.length > 1 ? "s" : ""}?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setBulkBusy(true);
            try {
              // Use the per-lead deleteLead from context (which already
              // syncs to the API and updates local state). This avoids
              // double-deleting via a separate /bulk endpoint.
              for (const id of ids) deleteLead(id);
              if (Platform.OS !== "web") {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              }
              exitSelect();
            } catch (e) {
              const msg = e instanceof Error ? e.message : "Failed to delete leads.";
              Alert.alert("Delete failed", msg);
            } finally {
              setBulkBusy(false);
            }
          },
        },
      ],
    );
  };

  // ── Bulk SMS ─────────────────────────────────────────────────────────
  const handleSendBulkSms = async (templateBody: string, label: string) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkBusy(true);
    setBulkSmsOpen(false);
    try {
      const result = await bulkSms({ leadIds: ids, message: templateBody });
      const succ = new Set(result.sentLeadIds ?? []);
      for (const id of ids) {
        if (succ.has(id)) {
          const l = leads.find((x) => x.id === id);
          if (l) {
            updateLead(id, {
              smsSent: true,
              stage: l.stage === "new" ? "contacted" : l.stage,
            });
          }
        }
      }
      if (Platform.OS !== "web") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
      Alert.alert(
        "Bulk SMS sent",
        result.sent > 0
          ? `Sent "${label}" to ${result.sent} lead${result.sent > 1 ? "s" : ""}${
              result.failed > 0 ? `, ${result.failed} failed` : ""
            }.`
          : `Failed to send. ${result.error ?? "Check your Twilio settings."}`,
      );
      exitSelect();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Network error. Please try again.";
      Alert.alert("Bulk SMS failed", msg);
    } finally {
      setBulkBusy(false);
    }
  };

  // ── Header right-side actions ─────────────────────────────────────────
  const headerExtras = selectMode ? (
    <TouchableOpacity
      onPress={exitSelect}
      style={[styles.bulkBtn, { backgroundColor: colors.secondary, borderRadius: colors.radius }]}
      testID="exit-select"
    >
      <Text style={[styles.bulkBtnText, { color: colors.foreground }]}>Cancel</Text>
    </TouchableOpacity>
  ) : (
    <>
      <TouchableOpacity
        onPress={() => setSelectMode(true)}
        style={[styles.bulkBtn, { backgroundColor: colors.accent + "18", borderRadius: colors.radius }]}
        testID="enter-select"
      >
        <Ionicons name="checkmark-circle-outline" size={16} color={colors.accent} />
        <Text style={[styles.bulkBtnText, { color: colors.accent }]}>Select</Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() => router.push("/upload")}
        style={[styles.importBtn, { backgroundColor: colors.primary + "18", borderRadius: colors.radius }]}
        testID="go-to-upload"
      >
        <Ionicons name="cloud-upload-outline" size={18} color={colors.primary} />
      </TouchableOpacity>
    </>
  );

  // ── Render ────────────────────────────────────────────────────────────
  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader
        title="Pipeline"
        subtitle={
          selectMode
            ? `${selectedIds.size} selected`
            : `${leads.length} total leads`
        }
        showPeriod={!selectMode}
        rightActions={headerExtras}
      />

      {/* Search + filter toggle */}
      <View style={[styles.subBar, { backgroundColor: colors.background }]}>
        <View
          style={[
            styles.searchBar,
            { backgroundColor: colors.secondary, borderRadius: colors.radius, flex: 1 },
          ]}
        >
          <Ionicons name="search-outline" size={16} color={colors.mutedForeground} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search by name, phone, address…"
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
        <TouchableOpacity
          onPress={() => setFiltersOpen((o) => !o)}
          style={[
            styles.filtersBtn,
            {
              backgroundColor:
                filtersOpen || stateFilter || sortKey !== "created"
                  ? colors.primary + "1A"
                  : colors.secondary,
              borderRadius: colors.radius,
            },
          ]}
          testID="toggle-filters"
        >
          <Ionicons
            name="options-outline"
            size={18}
            color={
              filtersOpen || stateFilter || sortKey !== "created"
                ? colors.primary
                : colors.foreground
            }
          />
        </TouchableOpacity>
      </View>

      {filtersOpen && (
        <View style={[styles.filtersPanel, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>SORT BY</Text>
          <View style={styles.filterRow}>
            {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
              <TouchableOpacity
                key={k}
                onPress={() => setSortKey(k)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: sortKey === k ? colors.primary : colors.secondary,
                    borderRadius: 20,
                  },
                ]}
                testID={`sort-${k}`}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: sortKey === k ? colors.primaryForeground : colors.foreground },
                  ]}
                >
                  {SORT_LABELS[k]}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>STATE</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
            <TouchableOpacity
              onPress={() => setStateFilter("")}
              style={[
                styles.chip,
                {
                  backgroundColor: stateFilter === "" ? colors.primary : colors.secondary,
                  borderRadius: 20,
                },
              ]}
              testID="state-all"
            >
              <Text
                style={[
                  styles.chipText,
                  { color: stateFilter === "" ? colors.primaryForeground : colors.foreground },
                ]}
              >
                All states
              </Text>
            </TouchableOpacity>
            {availableStates.map((abbr) => (
              <TouchableOpacity
                key={abbr}
                onPress={() => setStateFilter(abbr)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: stateFilter === abbr ? colors.primary : colors.secondary,
                    borderRadius: 20,
                  },
                ]}
                testID={`state-${abbr}`}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: stateFilter === abbr ? colors.primaryForeground : colors.foreground },
                  ]}
                >
                  {abbr} · {US_STATES[abbr] ?? ""}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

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
                backgroundColor: selectedStage === s ? STAGE_COLORS[s] : colors.secondary,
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

      {/* Leads list — wraps each card with a checkbox in selectMode */}
      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => {
          const checked = selectedIds.has(item.id);
          return (
            <View style={styles.row}>
              {selectMode && (
                <TouchableOpacity
                  onPress={() => toggleSelect(item.id)}
                  style={[
                    styles.check,
                    {
                      borderColor: checked ? colors.primary : colors.border,
                      backgroundColor: checked ? colors.primary : "transparent",
                    },
                  ]}
                  testID={`select-${item.id}`}
                >
                  {checked && <Ionicons name="checkmark" size={14} color={colors.primaryForeground} />}
                </TouchableOpacity>
              )}
              <View style={{ flex: 1 }}>
                {selectMode ? (
                  <TouchableOpacity activeOpacity={0.85} onPress={() => toggleSelect(item.id)}>
                    <View pointerEvents="none">
                      <LeadCard lead={item} />
                    </View>
                  </TouchableOpacity>
                ) : (
                  <LeadCard lead={item} />
                )}
              </View>
            </View>
          );
        }}
        contentContainerStyle={[
          styles.list,
          {
            paddingBottom: (Platform.OS === "web" ? 34 : insets.bottom) + (selectMode ? 130 : 90),
            paddingTop: 8,
          },
        ]}
        showsVerticalScrollIndicator={false}
        scrollEnabled={filtered.length > 0}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="people-outline" size={52} color={colors.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              {search || stateFilter ? "No leads match these filters" : "No leads yet"}
            </Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              {search || stateFilter
                ? "Try clearing a filter or widening your search."
                : "Import an Excel spreadsheet to get started"}
            </Text>
            {!search && !stateFilter && (
              <TouchableOpacity
                onPress={() => router.push("/upload")}
                style={[styles.emptyBtn, { backgroundColor: colors.primary, borderRadius: colors.radius }]}
                testID="empty-import"
              >
                <Ionicons name="cloud-upload-outline" size={16} color="#fff" />
                <Text style={styles.emptyBtnText}>Import Leads</Text>
              </TouchableOpacity>
            )}
          </View>
        }
      />

      {/* Bulk action bar — fixed bottom while in select mode */}
      {selectMode && (
        <View
          style={[
            styles.bulkBar,
            {
              backgroundColor: colors.card,
              borderTopColor: colors.border,
              paddingBottom: (Platform.OS === "web" ? 12 : insets.bottom + 8),
            },
          ]}
        >
          <Text style={[styles.bulkCount, { color: colors.foreground }]}>
            {selectedIds.size} selected
          </Text>
          <View style={styles.bulkActions}>
            <TouchableOpacity
              onPress={handleBulkDelete}
              disabled={bulkBusy || selectedIds.size === 0}
              style={[
                styles.bulkAction,
                {
                  backgroundColor:
                    selectedIds.size === 0 ? colors.secondary : colors.destructive + "1A",
                  borderRadius: colors.radius,
                  opacity: bulkBusy ? 0.6 : 1,
                },
              ]}
              testID="bulk-delete"
            >
              <Ionicons
                name="trash-outline"
                size={16}
                color={selectedIds.size === 0 ? colors.mutedForeground : colors.destructive}
              />
              <Text
                style={[
                  styles.bulkActionText,
                  { color: selectedIds.size === 0 ? colors.mutedForeground : colors.destructive },
                ]}
              >
                Delete
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setBulkSmsOpen(true)}
              disabled={bulkBusy || selectedIds.size === 0}
              style={[
                styles.bulkAction,
                {
                  backgroundColor:
                    selectedIds.size === 0 ? colors.secondary : colors.primary,
                  borderRadius: colors.radius,
                  opacity: bulkBusy ? 0.6 : 1,
                  flex: 1,
                },
              ]}
              testID="bulk-sms"
            >
              {bulkBusy ? (
                <ActivityIndicator size="small" color={colors.primaryForeground} />
              ) : (
                <>
                  <Ionicons
                    name="chatbubbles-outline"
                    size={16}
                    color={selectedIds.size === 0 ? colors.mutedForeground : colors.primaryForeground}
                  />
                  <Text
                    style={[
                      styles.bulkActionText,
                      {
                        color:
                          selectedIds.size === 0 ? colors.mutedForeground : colors.primaryForeground,
                      },
                    ]}
                  >
                    Send Bulk SMS
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Bulk SMS template picker */}
      <Modal visible={bulkSmsOpen} animationType="slide" transparent>
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setBulkSmsOpen(false)}
        >
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: colors.card, borderRadius: colors.radius * 2 },
            ]}
          >
            <View style={[styles.modalHandle, { backgroundColor: colors.border }]} />
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>Send Bulk SMS</Text>
            <Text style={[styles.modalSubtitle, { color: colors.mutedForeground }]}>
              {selectedIds.size} recipient{selectedIds.size === 1 ? "" : "s"} · pick a template
            </Text>

            {/* Personalization preview using the first selected lead */}
            {(() => {
              const firstId = Array.from(selectedIds)[0];
              const sample = leads.find((l) => l.id === firstId);
              if (!sample) return null;
              return (
                <View
                  style={[
                    styles.previewBox,
                    { backgroundColor: colors.secondary, borderRadius: colors.radius / 2 },
                  ]}
                >
                  <Text style={[styles.previewLabel, { color: colors.mutedForeground }]}>
                    Preview for {sample.name}
                  </Text>
                  <Text style={[styles.previewText, { color: colors.foreground }]} numberOfLines={4}>
                    {settings.messageTemplate
                      .replace("{name}", sample.name || "lead")
                      .replace("{address}", sample.address || "their address")
                      .replace("{mortgage_company}", sample.mortgageCompany || "their lender")}
                  </Text>
                  <Text style={[styles.previewNote, { color: colors.mutedForeground }]}>
                    Each recipient gets a personalized version of the chosen template.
                  </Text>
                </View>
              );
            })()}

            {[
              { label: "Initial Outreach", body: settings.messageTemplate, badgeColor: "#3B82F6" },
              { label: "Follow-Up", body: settings.followUpTemplate, badgeColor: "#F59E0B" },
              {
                label: "Appointment Reminder",
                body: settings.appointmentReminderTemplate,
                badgeColor: "#8B5CF6",
              },
            ].map((t) => (
              <TouchableOpacity
                key={t.label}
                onPress={() => handleSendBulkSms(t.body, t.label)}
                style={[
                  styles.templateBtn,
                  { backgroundColor: colors.secondary, borderRadius: colors.radius },
                ]}
                testID={`bulk-template-${t.label.toLowerCase().replace(/\s+/g, "-")}`}
              >
                <View style={[styles.templateBadge, { backgroundColor: t.badgeColor + "22" }]}>
                  <Text style={[styles.templateBadgeText, { color: t.badgeColor }]}>
                    {t.label}
                  </Text>
                </View>
                <Text
                  style={[styles.templatePreview, { color: colors.mutedForeground }]}
                  numberOfLines={2}
                >
                  {t.body}
                </Text>
              </TouchableOpacity>
            ))}

            <TouchableOpacity
              onPress={() => setBulkSmsOpen(false)}
              style={[styles.cancelBtn, { borderColor: colors.border, borderRadius: colors.radius }]}
            >
              <Text style={[styles.cancelBtnText, { color: colors.mutedForeground }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  subBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 6,
  },
  bulkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  bulkBtnText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  importBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, fontFamily: "Inter_400Regular", padding: 0 },
  filtersBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  filtersPanel: {
    marginHorizontal: 20,
    marginBottom: 8,
    padding: 12,
    borderWidth: 1,
    borderRadius: 10,
    gap: 8,
  },
  filterLabel: {
    fontSize: 10,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.8,
    marginTop: 4,
  },
  filterRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, marginRight: 4 },
  chipText: { fontSize: 12, fontFamily: "Inter_500Medium" },
  filterScroll: { borderBottomWidth: 1, flexGrow: 0 },
  filterContent: { paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  stagePill: { paddingHorizontal: 14, paddingVertical: 6, marginRight: 4 },
  stagePillText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  list: {},
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 16,
  },
  check: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  empty: { alignItems: "center", paddingTop: 80, paddingHorizontal: 40, gap: 12 },
  emptyTitle: { fontSize: 18, fontFamily: "Inter_600SemiBold" },
  emptyText: { fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 20 },
  emptyBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 20,
    gap: 8,
    marginTop: 4,
  },
  emptyBtnText: { fontSize: 14, fontFamily: "Inter_600SemiBold", color: "#fff" },
  bulkBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: 1,
    gap: 8,
  },
  bulkCount: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  bulkActions: { flexDirection: "row", gap: 8 },
  bulkAction: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  bulkActionText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" },
  modalSheet: {
    padding: 20,
    paddingBottom: Platform.OS === "ios" ? 36 : 20,
    gap: 10,
  },
  modalHandle: { width: 40, height: 4, borderRadius: 2, alignSelf: "center", marginBottom: 4 },
  modalTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  modalSubtitle: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: -4 },
  previewBox: { padding: 10, gap: 4 },
  previewLabel: { fontSize: 10, fontFamily: "Inter_600SemiBold", letterSpacing: 0.6 },
  previewText: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 18 },
  previewNote: { fontSize: 10, fontFamily: "Inter_400Regular", fontStyle: "italic", marginTop: 4 },
  templateBtn: { padding: 12, gap: 6 },
  templateBadge: { alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 20 },
  templateBadgeText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  templatePreview: { fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 17 },
  cancelBtn: { borderWidth: 1, paddingVertical: 12, alignItems: "center", marginTop: 4 },
  cancelBtnText: { fontSize: 14, fontFamily: "Inter_500Medium" },
});
