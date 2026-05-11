import { Ionicons } from "@expo/vector-icons";
import { Stack, router } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useLeads } from "@/context/LeadsContext";
import { useRecentlyViewed } from "@/lib/recently-viewed";
import type { Lead } from "@/constants/types";

/**
 * Full-screen lead search. Triggered from the global header on every
 * tab. Searches by name, phone, address, and mortgage company against
 * the leads currently in the offline-first LeadsContext (which mirrors
 * the server). Shows recently-viewed leads when the query is empty so
 * the agent can re-open the last few profiles in one tap.
 */
export default function SearchScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { leads, getLeadById } = useLeads();
  const recent = useRecentlyViewed();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const inputRef = useRef<TextInput>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim().toLowerCase()), 200);
    return () => clearTimeout(t);
  }, [query]);

  // Autofocus the input on mount so the agent can start typing
  // immediately after tapping the search icon.
  useEffect(() => {
    const t = setTimeout(() => inputRef.current?.focus(), 80);
    return () => clearTimeout(t);
  }, []);

  const results = useMemo(() => {
    if (debounced.length < 2) return [];
    return leads
      .filter((l) => {
        return (
          l.name.toLowerCase().includes(debounced) ||
          l.phone.replace(/\D/g, "").includes(debounced.replace(/\D/g, "")) ||
          l.address.toLowerCase().includes(debounced) ||
          l.mortgageCompany.toLowerCase().includes(debounced)
        );
      })
      .slice(0, 25);
  }, [leads, debounced]);

  const recentLeads = useMemo(() => {
    return recent
      .map((r) => getLeadById(r.id))
      .filter((l): l is Lead => !!l)
      .slice(0, 8);
  }, [recent, getLeadById]);

  const goToLead = (id: string) => {
    router.replace(`/lead/${id}` as never);
  };

  const showResults = debounced.length >= 2;
  const showRecent = !showResults && recentLeads.length > 0;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false, presentation: "modal" }} />

      <View
        style={[
          styles.header,
          { paddingTop: (Platform.OS === "web" ? 12 : insets.top) + 12 },
        ]}
      >
        <View
          style={[
            styles.searchBar,
            { backgroundColor: colors.secondary, borderRadius: colors.radius },
          ]}
        >
          <Ionicons name="search" size={18} color={colors.mutedForeground} />
          <TextInput
            ref={inputRef}
            value={query}
            onChangeText={setQuery}
            placeholder="Search by name, phone, address…"
            placeholderTextColor={colors.mutedForeground}
            style={[styles.input, { color: colors.foreground }]}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            onSubmitEditing={() => {
              if (results[0]) goToLead(results[0].id);
            }}
            testID="search-input"
          />
          {query.length > 0 && (
            <TouchableOpacity
              onPress={() => setQuery("")}
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={18} color={colors.mutedForeground} />
            </TouchableOpacity>
          )}
        </View>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.cancelBtn}
          testID="search-cancel"
        >
          <Text style={[styles.cancelText, { color: colors.primary }]}>Cancel</Text>
        </TouchableOpacity>
      </View>

      {showRecent && (
        <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
          RECENTLY VIEWED
        </Text>
      )}
      {showResults && (
        <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
          {results.length} RESULT{results.length === 1 ? "" : "S"}
        </Text>
      )}

      <FlatList<Lead>
        data={showResults ? results : showRecent ? recentLeads : []}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <TouchableOpacity
            onPress={() => goToLead(item.id)}
            style={[
              styles.row,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
            testID={`search-result-${item.id}`}
          >
            <View
              style={[
                styles.avatar,
                { backgroundColor: colors.primary + "18" },
              ]}
            >
              <Text style={[styles.avatarText, { color: colors.primary }]}>
                {item.name
                  .split(" ")
                  .map((w) => w[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase()}
              </Text>
            </View>
            <View style={styles.rowText}>
              <Text style={[styles.rowName, { color: colors.foreground }]} numberOfLines={1}>
                {item.name}
              </Text>
              <Text
                style={[styles.rowSub, { color: colors.mutedForeground }]}
                numberOfLines={1}
              >
                {[item.phone, item.address].filter(Boolean).join(" · ") || "No contact info"}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
          </TouchableOpacity>
        )}
        ListEmptyComponent={
          <View style={styles.empty}>
            {debounced.length === 0 && recentLeads.length === 0 ? (
              <>
                <Ionicons name="search-outline" size={40} color={colors.mutedForeground} />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  Search your leads
                </Text>
                <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
                  Type a name, phone number, or address.
                </Text>
              </>
            ) : debounced.length > 0 && debounced.length < 2 ? (
              <ActivityIndicator color={colors.mutedForeground} />
            ) : showResults ? (
              <>
                <Ionicons name="alert-circle-outline" size={40} color={colors.mutedForeground} />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  No leads match
                </Text>
                <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
                  Try a different name, phone number, or address.
                </Text>
              </>
            ) : null}
          </View>
        }
        contentContainerStyle={[
          styles.list,
          { paddingBottom: insets.bottom + 24 },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 8,
  },
  searchBar: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  input: {
    flex: 1,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    padding: 0,
  },
  cancelBtn: { paddingHorizontal: 4, paddingVertical: 8 },
  cancelText: { fontSize: 15, fontFamily: "Inter_500Medium" },
  sectionLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 1,
    paddingHorizontal: 20,
    paddingTop: 4,
    paddingBottom: 8,
  },
  list: { paddingHorizontal: 12, paddingTop: 4, gap: 6 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginVertical: 3,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontSize: 12, fontFamily: "Inter_700Bold" },
  rowText: { flex: 1, minWidth: 0 },
  rowName: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  rowSub: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 1 },
  empty: {
    alignItems: "center",
    paddingTop: 80,
    paddingHorizontal: 40,
    gap: 10,
  },
  emptyTitle: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  emptyText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 18,
  },
});
