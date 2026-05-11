import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppHeader } from "@/components/AppHeader";
import { useColors } from "@/hooks/useColors";
import {
  acceptInvitation,
  createTeam,
  declineInvitation,
  deleteTeam,
  fetchTeamData,
  fetchTeamPerformance,
  inviteTeamMember,
  removeTeamMember,
  updateTeam,
  type TeamData,
  type TeamPerformanceItem,
  type TeamPerformanceResponse,
} from "@/lib/api-mobile";
import {
  PERIOD_LABEL,
  useSalesDashboardParams,
  useTimePeriod,
} from "@/lib/time-period";

export default function TeamScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();

  const { data, isLoading, isRefetching, refetch, error } = useQuery<TeamData>({
    queryKey: ["teams"],
    queryFn: fetchTeamData,
  });

  // Use the shared time-period context so the Team screen stays in
  // sync with every other screen's period picker (the AppHeader chip).
  const { period: ctxPeriod, customRange } = useTimePeriod();
  const perfParams = useSalesDashboardParams();
  const perfQ = useQuery<TeamPerformanceResponse>({
    queryKey: ["dashboard", "team-performance", perfParams],
    queryFn: () => fetchTeamPerformance(perfParams),
  });
  const [drillFor, setDrillFor] = useState<string | null>(null); // sellerUserId

  const perfItems: TeamPerformanceItem[] = useMemo(
    () => perfQ.data?.items ?? [],
    [perfQ.data],
  );

  const drillEntry = useMemo(
    () => perfItems.find((t) => t.sellerUserId === drillFor) ?? null,
    [perfItems, drillFor],
  );

  const periodLabel =
    ctxPeriod === "custom" && customRange
      ? `${customRange.from} → ${customRange.to}`
      : PERIOD_LABEL[ctxPeriod];

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [inviteFor, setInviteFor] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [editFor, setEditFor] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editPercent, setEditPercent] = useState("0");

  const refresh = () => qc.invalidateQueries({ queryKey: ["teams"] });

  const createMut = useMutation({
    mutationFn: () => createTeam(newName.trim()),
    onSuccess: () => {
      setCreateOpen(false);
      setNewName("");
      refresh();
    },
    onError: (e: Error) => Alert.alert("Could not create team", e.message),
  });
  const inviteMut = useMutation({
    mutationFn: () => inviteTeamMember(inviteFor!, inviteEmail.trim()),
    onSuccess: () => {
      setInviteFor(null);
      setInviteEmail("");
      Alert.alert("Invitation sent", "They will see it next time they sign in.");
      refresh();
    },
    onError: (e: Error) => Alert.alert("Could not invite", e.message),
  });
  const acceptMut = useMutation({
    mutationFn: (id: number) => acceptInvitation(id),
    onSuccess: refresh,
    onError: (e: Error) => Alert.alert("Could not accept", e.message),
  });
  const declineMut = useMutation({
    mutationFn: (id: number) => declineInvitation(id),
    onSuccess: refresh,
    onError: (e: Error) => Alert.alert("Could not decline", e.message),
  });
  const removeMut = useMutation({
    mutationFn: (vars: { teamId: string; userId: string }) =>
      removeTeamMember(vars.teamId, vars.userId),
    onSuccess: refresh,
    onError: (e: Error) => Alert.alert("Could not remove member", e.message),
  });
  const updateMut = useMutation({
    mutationFn: () =>
      updateTeam(editFor!, {
        name: editName.trim(),
        overridePercent: Number.isFinite(parseFloat(editPercent))
          ? parseFloat(editPercent)
          : 0,
      }),
    onSuccess: () => {
      setEditFor(null);
      refresh();
    },
    onError: (e: Error) => Alert.alert("Could not save team", e.message),
  });
  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteTeam(id),
    onSuccess: refresh,
    onError: (e: Error) => Alert.alert("Could not delete team", e.message),
  });

  const teamMembers = useMemo(() => {
    const map = new Map<string, TeamData["members"]>();
    (data?.members ?? []).forEach((m) => {
      const list = map.get(m.teamId) ?? [];
      list.push(m);
      map.set(m.teamId, list);
    });
    return map;
  }, [data?.members]);

  const myEmail = (data?.myEmail ?? "").toLowerCase();
  const teams = data?.teams ?? [];
  const invitations = data?.invitations ?? [];

  const openEdit = (id: string) => {
    const t = teams.find((x) => x.id === id);
    if (!t) return;
    setEditName(t.name);
    setEditPercent(String(t.overridePercent ?? 0));
    setEditFor(id);
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader title="Team" showBack showPeriod />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: (Platform.OS === "web" ? 24 : insets.bottom) + 80 },
        ]}
        refreshControl={
          <RefreshControl refreshing={isRefetching} onRefresh={() => refetch()} />
        }
      >
        {isLoading && (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} />
          </View>
        )}
        {error && (
          <Text style={[styles.errorText, { color: "#EF4444" }]}>
            {(error as Error).message}
          </Text>
        )}

        {invitations.length > 0 && (
          <View
            style={[
              styles.card,
              { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
            ]}
          >
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
              Pending Invitations
            </Text>
            {invitations.map((inv) => (
              <View
                key={inv.id}
                style={[styles.inviteRow, { borderTopColor: colors.border }]}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.inviteName, { color: colors.foreground }]}>
                    {inv.teamName}
                  </Text>
                  <Text
                    style={[styles.inviteSub, { color: colors.mutedForeground }]}
                    numberOfLines={1}
                  >
                    Invited by {inv.invitedBy}
                  </Text>
                </View>
                <View style={styles.inviteActions}>
                  <TouchableOpacity
                    onPress={() => acceptMut.mutate(inv.id)}
                    style={[styles.smallBtn, { backgroundColor: colors.primary }]}
                  >
                    <Text style={[styles.smallBtnText, { color: colors.primaryForeground }]}>
                      Accept
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => declineMut.mutate(inv.id)}
                    style={[styles.smallBtn, { backgroundColor: colors.secondary }]}
                  >
                    <Text style={[styles.smallBtnText, { color: colors.foreground }]}>
                      Decline
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        )}

        {/* Team Performance KPIs (per agent, period-aware via shared header) */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
          ]}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
              Team Performance
            </Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 11, fontFamily: "Inter_500Medium" }}>
              {periodLabel}
            </Text>
          </View>

          {perfQ.isLoading ? (
            <View style={{ padding: 16, alignItems: "center" }}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : perfItems.length === 0 ? (
            <Text style={[styles.empty, { color: colors.mutedForeground }]}>
              No agent activity in this window yet.
            </Text>
          ) : (
            <>
              {/* Column header */}
              <View style={[styles.perfHeader, { borderBottomColor: colors.border }]}>
                <Text style={[styles.perfHeaderText, { color: colors.mutedForeground, flex: 2 }]}>
                  Agent
                </Text>
                <Text style={[styles.perfHeaderText, { color: colors.mutedForeground, flex: 1, textAlign: "right" }]}>
                  Sold
                </Text>
                <Text style={[styles.perfHeaderText, { color: colors.mutedForeground, flex: 1.4, textAlign: "right" }]}>
                  Annual Premium
                </Text>
                <Text style={[styles.perfHeaderText, { color: colors.mutedForeground, flex: 1, textAlign: "right" }]}>
                  Calls
                </Text>
                <Text style={[styles.perfHeaderText, { color: colors.mutedForeground, flex: 1, textAlign: "right" }]}>
                  Appts
                </Text>
              </View>
              {perfItems.map((t) => {
                const isMe = perfQ.data?.currentUserId === t.sellerUserId;
                return (
                  <TouchableOpacity
                    key={t.sellerUserId}
                    onPress={() => setDrillFor(t.sellerUserId)}
                    accessibilityLabel={`View details for ${t.sellerEmail || "teammate"}`}
                    style={[styles.perfRow, { borderTopColor: colors.border }]}
                  >
                    <View style={{ flex: 2, minWidth: 0 }}>
                      <Text
                        style={[styles.memberEmail, { color: colors.foreground }]}
                        numberOfLines={1}
                      >
                        {t.sellerEmail || "Teammate"}
                        {isMe ? " · You" : ""}
                      </Text>
                    </View>
                    <Text style={[styles.perfCell, { color: colors.foreground, flex: 1 }]}>
                      {t.soldCount}
                    </Text>
                    <Text style={[styles.perfCell, { color: colors.foreground, flex: 1.4 }]}>
                      {fmtMoney0(t.netPremium)}
                    </Text>
                    <Text style={[styles.perfCell, { color: colors.foreground, flex: 1 }]}>
                      {t.callsCount}
                    </Text>
                    <Text style={[styles.perfCell, { color: colors.foreground, flex: 1 }]}>
                      {t.apptsSet}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </>
          )}
        </View>

        <View style={styles.headerRow}>
          <Text style={[styles.h1, { color: colors.foreground }]}>Your Teams</Text>
          <TouchableOpacity
            onPress={() => setCreateOpen(true)}
            style={[styles.primaryBtn, { backgroundColor: colors.primary, borderRadius: colors.radius }]}
          >
            <Ionicons name="add" size={16} color={colors.primaryForeground} />
            <Text style={[styles.primaryBtnText, { color: colors.primaryForeground }]}>
              New Team
            </Text>
          </TouchableOpacity>
        </View>

        {teams.length === 0 && !isLoading && (
          <View
            style={[
              styles.card,
              { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
            ]}
          >
            <Text style={[styles.empty, { color: colors.mutedForeground }]}>
              You are not on any teams yet. Create one or accept an invitation.
            </Text>
          </View>
        )}

        {teams.map((t) => {
          const members = teamMembers.get(t.id) ?? [];
          const isOwner = members.some(
            (m) => m.role === "owner" && m.email.toLowerCase() === myEmail,
          );
          return (
            <View
              key={t.id}
              style={[
                styles.card,
                { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
              ]}
            >
              <View style={styles.teamHeader}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.teamName, { color: colors.foreground }]} numberOfLines={1}>
                    {t.name}
                  </Text>
                  <Text style={[styles.teamSub, { color: colors.mutedForeground }]}>
                    {members.length} {members.length === 1 ? "member" : "members"} · Override{" "}
                    {Number(t.overridePercent ?? 0).toFixed(2)}%
                  </Text>
                </View>
                {isOwner && (
                  <View style={styles.teamActions}>
                    <TouchableOpacity
                      onPress={() => {
                        setInviteFor(t.id);
                        setInviteEmail("");
                      }}
                      style={[styles.iconBtn, { backgroundColor: colors.secondary }]}
                    >
                      <Ionicons name="person-add-outline" size={16} color={colors.foreground} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => openEdit(t.id)}
                      style={[styles.iconBtn, { backgroundColor: colors.secondary }]}
                    >
                      <Ionicons name="create-outline" size={16} color={colors.foreground} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() =>
                        Alert.alert(
                          "Delete team?",
                          `${t.name} will be removed for everyone.`,
                          [
                            { text: "Cancel", style: "cancel" },
                            {
                              text: "Delete",
                              style: "destructive",
                              onPress: () => deleteMut.mutate(t.id),
                            },
                          ],
                        )
                      }
                      style={[styles.iconBtn, { backgroundColor: "#EF444422" }]}
                    >
                      <Ionicons name="trash-outline" size={16} color="#EF4444" />
                    </TouchableOpacity>
                  </View>
                )}
              </View>
              <View style={[styles.divider, { backgroundColor: colors.border }]} />
              {members.map((m) => (
                <View key={m.id} style={styles.memberRow}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.memberEmail, { color: colors.foreground }]} numberOfLines={1}>
                      {m.email}
                    </Text>
                    <Text style={[styles.memberRole, { color: colors.mutedForeground }]}>
                      {m.role === "owner" ? "Owner" : "Member"}
                    </Text>
                  </View>
                  {isOwner && m.role !== "owner" && (
                    <TouchableOpacity
                      onPress={() =>
                        Alert.alert(
                          "Remove member?",
                          `${m.email} will lose access to ${t.name}.`,
                          [
                            { text: "Cancel", style: "cancel" },
                            {
                              text: "Remove",
                              style: "destructive",
                              onPress: () =>
                                removeMut.mutate({ teamId: t.id, userId: m.userId }),
                            },
                          ],
                        )
                      }
                      style={[styles.iconBtn, { backgroundColor: colors.secondary }]}
                    >
                      <Ionicons name="close" size={16} color={colors.foreground} />
                    </TouchableOpacity>
                  )}
                </View>
              ))}
            </View>
          );
        })}
      </ScrollView>

      {/* Create team */}
      <Sheet
        visible={createOpen}
        title="New Team"
        onClose={() => setCreateOpen(false)}
        primary={{
          label: "Create",
          loading: createMut.isPending,
          disabled: newName.trim().length === 0,
          onPress: () => createMut.mutate(),
        }}
      >
        <FieldInput
          label="Team name"
          value={newName}
          onChangeText={setNewName}
          placeholder="Acme Mortgage Team"
        />
      </Sheet>

      {/* Invite */}
      <Sheet
        visible={inviteFor != null}
        title="Invite Member"
        onClose={() => setInviteFor(null)}
        primary={{
          label: "Send Invite",
          loading: inviteMut.isPending,
          disabled: !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(inviteEmail.trim()),
          onPress: () => inviteMut.mutate(),
        }}
      >
        <FieldInput
          label="Email address"
          value={inviteEmail}
          onChangeText={setInviteEmail}
          placeholder="agent@example.com"
          keyboardType="email-address"
          autoCapitalize="none"
        />
      </Sheet>

      {/* Edit team */}
      <Sheet
        visible={editFor != null}
        title="Edit Team"
        onClose={() => setEditFor(null)}
        primary={{
          label: "Save",
          loading: updateMut.isPending,
          disabled: editName.trim().length === 0,
          onPress: () => updateMut.mutate(),
        }}
      >
        <FieldInput label="Team name" value={editName} onChangeText={setEditName} />
        <FieldInput
          label="Override percent"
          value={editPercent}
          onChangeText={setEditPercent}
          placeholder="0"
          keyboardType="decimal-pad"
        />
      </Sheet>

      {/* Teammate drill-in */}
      {drillEntry && (
        <Pressable style={fieldStyles.backdrop} onPress={() => setDrillFor(null)}>
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[
              fieldStyles.sheet,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: colors.radius,
                maxHeight: "85%",
              },
            ]}
          >
            <Text style={[fieldStyles.title, { color: colors.foreground }]}>
              {drillEntry.sellerEmail || "Teammate"}
            </Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 12, fontFamily: "Inter_400Regular" }}>
              {periodLabel}
            </Text>
            <View style={styles.drillKpiGrid}>
              <DrillKpi label="Sold" value={String(drillEntry.soldCount)} colors={colors} />
              <DrillKpi label="Annual Premium" value={fmtMoney0(drillEntry.netPremium)} colors={colors} />
              <DrillKpi label="Calls" value={String(drillEntry.callsCount)} colors={colors} />
              <DrillKpi label="Appts Set" value={String(drillEntry.apptsSet)} colors={colors} />
            </View>
            <View style={fieldStyles.actions}>
              <TouchableOpacity
                onPress={() => setDrillFor(null)}
                style={[
                  fieldStyles.btn,
                  { backgroundColor: colors.secondary, borderRadius: colors.radius },
                ]}
              >
                <Text style={[fieldStyles.btnText, { color: colors.foreground }]}>Close</Text>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      )}
    </View>
  );
}

function fmtMoney0(n: number): string {
  return n.toLocaleString(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
}

function DrillKpi({
  label,
  value,
  colors,
}: {
  label: string;
  value: string;
  colors: ReturnType<typeof useColors>;
}) {
  return (
    <View
      style={[
        styles.drillKpiCell,
        { backgroundColor: colors.secondary, borderRadius: colors.radius },
      ]}
    >
      <Text
        style={{
          color: colors.mutedForeground,
          fontSize: 10,
          fontFamily: "Inter_500Medium",
          textTransform: "uppercase",
          letterSpacing: 0.5,
        }}
      >
        {label}
      </Text>
      <Text
        style={{
          color: colors.foreground,
          fontSize: 18,
          fontFamily: "Inter_700Bold",
          marginTop: 4,
        }}
      >
        {value}
      </Text>
    </View>
  );
}

// ─── Helpers ─────────────────────────────────────────────────────────────

function FieldInput({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  autoCapitalize,
}: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  placeholder?: string;
  keyboardType?: "default" | "email-address" | "decimal-pad";
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
}) {
  const colors = useColors();
  return (
    <View style={{ gap: 6 }}>
      <Text style={[fieldStyles.label, { color: colors.mutedForeground }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.mutedForeground}
        keyboardType={keyboardType ?? "default"}
        autoCapitalize={autoCapitalize ?? "sentences"}
        style={[
          fieldStyles.input,
          {
            color: colors.foreground,
            backgroundColor: colors.secondary,
            borderRadius: colors.radius,
          },
        ]}
      />
    </View>
  );
}

function Sheet({
  visible,
  title,
  onClose,
  primary,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  primary: { label: string; onPress: () => void; loading?: boolean; disabled?: boolean };
  children: React.ReactNode;
}) {
  const colors = useColors();
  if (!visible) return null;
  return (
    <Pressable style={fieldStyles.backdrop} onPress={onClose}>
      <Pressable
        onPress={(e) => e.stopPropagation()}
        style={[
          fieldStyles.sheet,
          {
            backgroundColor: colors.card,
            borderColor: colors.border,
            borderRadius: colors.radius,
          },
        ]}
      >
        <Text style={[fieldStyles.title, { color: colors.foreground }]}>{title}</Text>
        <View style={{ gap: 10 }}>{children}</View>
        <View style={fieldStyles.actions}>
          <TouchableOpacity
            onPress={onClose}
            style={[
              fieldStyles.btn,
              { backgroundColor: colors.secondary, borderRadius: colors.radius },
            ]}
          >
            <Text style={[fieldStyles.btnText, { color: colors.foreground }]}>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={primary.onPress}
            disabled={primary.disabled || primary.loading}
            style={[
              fieldStyles.btn,
              {
                backgroundColor: colors.primary,
                opacity: primary.disabled || primary.loading ? 0.6 : 1,
                borderRadius: colors.radius,
              },
            ]}
          >
            {primary.loading ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <Text style={[fieldStyles.btnText, { color: colors.primaryForeground }]}>
                {primary.label}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 16, gap: 14 },
  loading: { padding: 24, alignItems: "center" },
  errorText: { fontSize: 13, fontFamily: "Inter_500Medium", paddingHorizontal: 4 },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
  },
  h1: { fontSize: 16, fontFamily: "Inter_700Bold" },
  primaryBtn: {
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  primaryBtnText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  card: { borderWidth: 1, padding: 14, gap: 10 },
  sectionTitle: { fontSize: 14, fontFamily: "Inter_700Bold" },
  inviteRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  inviteName: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  inviteSub: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  inviteActions: { flexDirection: "row", gap: 6 },
  smallBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6 },
  smallBtnText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  empty: { fontSize: 13, fontFamily: "Inter_400Regular", padding: 8, textAlign: "center" },
  teamHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  teamName: { fontSize: 16, fontFamily: "Inter_700Bold" },
  teamSub: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  teamActions: { flexDirection: "row", gap: 6 },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 4 },
  memberRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 6,
  },
  memberEmail: { fontSize: 13, fontFamily: "Inter_500Medium" },
  memberRole: { fontSize: 11, fontFamily: "Inter_400Regular", marginTop: 1 },
  perfHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 6,
    marginTop: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  perfHeaderText: {
    fontSize: 10,
    fontFamily: "Inter_600SemiBold",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  perfRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  perfCell: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    textAlign: "right",
  },
  drillKpiGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 4,
  },
  drillKpiCell: {
    flexBasis: "47%",
    flexGrow: 1,
    padding: 12,
  },
});

const fieldStyles = StyleSheet.create({
  label: { fontSize: 12, fontFamily: "Inter_500Medium" },
  input: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  backdrop: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  sheet: { width: "100%", maxWidth: 380, padding: 18, gap: 14, borderWidth: 1 },
  title: { fontSize: 16, fontFamily: "Inter_700Bold" },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  btn: { paddingHorizontal: 14, paddingVertical: 10 },
  btnText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
});
