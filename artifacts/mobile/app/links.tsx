import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import * as Linking from "expo-linking";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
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
  createLink,
  deleteLink,
  faviconUrl,
  fetchLinks,
  hostnameOf,
  normalizeUrl,
  updateLink,
  type LinkCategory,
  type SavedLink,
} from "@/lib/api-mobile";

const CATEGORIES: { key: LinkCategory; label: string }[] = [
  { key: "general", label: "General" },
  { key: "carrier", label: "Carriers" },
];

export default function LinksScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();

  const { data, isLoading, isRefetching, refetch } = useQuery<SavedLink[]>({
    queryKey: ["links"],
    queryFn: fetchLinks,
  });

  const [tab, setTab] = useState<LinkCategory>("general");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<SavedLink | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({
    title: "",
    url: "",
    description: "",
    category: "general" as LinkCategory,
  });

  const list = useMemo(() => {
    const all = data ?? [];
    const q = search.trim().toLowerCase();
    return all
      .filter((l) => l.category === tab)
      .filter((l) => {
        if (!q) return true;
        return (
          l.title.toLowerCase().includes(q) ||
          l.url.toLowerCase().includes(q) ||
          l.description.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  }, [data, tab, search]);

  const openAdd = () => {
    setForm({ title: "", url: "", description: "", category: tab });
    setEditing(null);
    setAdding(true);
  };
  const openEdit = (l: SavedLink) => {
    setForm({ title: l.title, url: l.url, description: l.description, category: l.category });
    setEditing(l);
    setAdding(true);
  };

  const saveMut = useMutation({
    mutationFn: () => {
      const url = normalizeUrl(form.url);
      if (!form.title.trim()) throw new Error("Title is required");
      if (!url) throw new Error("URL is required");
      const payload = {
        title: form.title.trim(),
        url,
        description: form.description.trim(),
        category: form.category,
      };
      return editing ? updateLink(editing.id, payload) : createLink(payload);
    },
    onSuccess: () => {
      setAdding(false);
      setEditing(null);
      qc.invalidateQueries({ queryKey: ["links"] });
    },
    onError: (e: Error) => Alert.alert("Could not save", e.message),
  });
  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteLink(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["links"] }),
    onError: (e: Error) => Alert.alert("Could not delete", e.message),
  });

  const open = async (url: string) => {
    try {
      if (Platform.OS === "web") {
        await Linking.openURL(url);
      } else {
        await WebBrowser.openBrowserAsync(url);
      }
    } catch (e) {
      Alert.alert("Could not open link", (e as Error).message);
    }
  };

  const copy = async (l: SavedLink) => {
    try {
      if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(l.url);
        Alert.alert("Copied", `${l.title} URL copied to your clipboard.`);
        return;
      }
      // Native: open the share sheet with the URL so the user can pick "Copy".
      await Share.share({ message: l.url, title: l.title });
    } catch (e) {
      Alert.alert("Could not copy", (e as Error).message);
    }
  };

  const share = async (l: SavedLink) => {
    try {
      if (Platform.OS === "web" && typeof navigator !== "undefined" && "share" in navigator) {
        await (navigator as Navigator & {
          share: (data: { title?: string; url?: string; text?: string }) => Promise<void>;
        }).share({ title: l.title, url: l.url, text: l.description || l.title });
        return;
      }
      await Share.share({
        title: l.title,
        message: l.description ? `${l.title}\n${l.url}\n${l.description}` : `${l.title}\n${l.url}`,
        url: l.url,
      });
    } catch (e) {
      // User-cancelled share throws on some platforms — swallow silently.
      if ((e as Error).message?.toLowerCase().includes("cancel")) return;
      Alert.alert("Could not share", (e as Error).message);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader title="Links" showBack />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: (Platform.OS === "web" ? 24 : insets.bottom) + 80 },
        ]}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => refetch()} />}
      >
        {/* Tabs */}
        <View
          style={[
            styles.tabs,
            { backgroundColor: colors.secondary, borderRadius: colors.radius },
          ]}
        >
          {CATEGORIES.map((c) => {
            const active = tab === c.key;
            return (
              <TouchableOpacity
                key={c.key}
                onPress={() => setTab(c.key)}
                style={[
                  styles.tabBtn,
                  active && { backgroundColor: colors.background, borderRadius: colors.radius - 2 },
                ]}
              >
                <Text
                  style={[
                    styles.tabText,
                    {
                      color: active ? colors.foreground : colors.mutedForeground,
                      fontFamily: active ? "Inter_700Bold" : "Inter_500Medium",
                    },
                  ]}
                >
                  {c.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Search + Add */}
        <View style={styles.searchRow}>
          <View
            style={[
              styles.searchWrap,
              { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
            ]}
          >
            <Ionicons name="search" size={14} color={colors.mutedForeground} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search links"
              placeholderTextColor={colors.mutedForeground}
              style={[styles.searchInput, { color: colors.foreground }]}
              autoCapitalize="none"
            />
          </View>
          <TouchableOpacity
            onPress={openAdd}
            style={[styles.addBtn, { backgroundColor: colors.primary, borderRadius: colors.radius }]}
          >
            <Ionicons name="add" size={18} color={colors.primaryForeground} />
          </TouchableOpacity>
        </View>

        {isLoading && (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} />
          </View>
        )}

        {list.length === 0 && !isLoading && (
          <View
            style={[
              styles.emptyCard,
              { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
            ]}
          >
            <Text style={[styles.empty, { color: colors.mutedForeground }]}>
              No {tab === "carrier" ? "carrier" : "general"} links yet. Tap + to add one.
            </Text>
          </View>
        )}

        {list.map((l) => (
          <View
            key={l.id}
            style={[
              styles.linkCard,
              { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
            ]}
          >
            <TouchableOpacity onPress={() => open(l.url)} style={styles.linkBody}>
              <Image
                source={{ uri: faviconUrl(l.url) }}
                style={[styles.favicon, { backgroundColor: colors.secondary }]}
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.linkTitle, { color: colors.foreground }]} numberOfLines={1}>
                  {l.title}
                </Text>
                <Text style={[styles.linkHost, { color: colors.mutedForeground }]} numberOfLines={1}>
                  {hostnameOf(l.url)}
                </Text>
                {!!l.description && (
                  <Text
                    style={[styles.linkDesc, { color: colors.mutedForeground }]}
                    numberOfLines={2}
                  >
                    {l.description}
                  </Text>
                )}
              </View>
            </TouchableOpacity>
            <View style={styles.linkActions}>
              <TouchableOpacity
                onPress={() => copy(l)}
                style={[styles.iconBtn, { backgroundColor: colors.secondary }]}
                accessibilityLabel="Copy link"
              >
                <Ionicons name="copy-outline" size={14} color={colors.foreground} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => share(l)}
                style={[styles.iconBtn, { backgroundColor: colors.secondary }]}
                accessibilityLabel="Share link"
              >
                <Ionicons name="share-outline" size={14} color={colors.foreground} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => openEdit(l)}
                style={[styles.iconBtn, { backgroundColor: colors.secondary }]}
                accessibilityLabel="Edit link"
              >
                <Ionicons name="create-outline" size={14} color={colors.foreground} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() =>
                  Alert.alert("Delete link?", l.title, [
                    { text: "Cancel", style: "cancel" },
                    {
                      text: "Delete",
                      style: "destructive",
                      onPress: () => deleteMut.mutate(l.id),
                    },
                  ])
                }
                style={[styles.iconBtn, { backgroundColor: "#EF444422" }]}
                accessibilityLabel="Delete link"
              >
                <Ionicons name="trash-outline" size={14} color="#EF4444" />
              </TouchableOpacity>
            </View>
          </View>
        ))}
      </ScrollView>

      {/* Add/Edit sheet */}
      {adding && (
        <Pressable style={sheet.backdrop} onPress={() => setAdding(false)}>
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[
              sheet.card,
              { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
            ]}
          >
            <Text style={[sheet.title, { color: colors.foreground }]}>
              {editing ? "Edit Link" : "New Link"}
            </Text>

            <View style={{ gap: 6 }}>
              <Text style={[sheet.label, { color: colors.mutedForeground }]}>Title</Text>
              <TextInput
                value={form.title}
                onChangeText={(t) => setForm({ ...form, title: t })}
                placeholder="Carrier portal"
                placeholderTextColor={colors.mutedForeground}
                style={[
                  sheet.input,
                  { color: colors.foreground, backgroundColor: colors.secondary, borderRadius: colors.radius },
                ]}
              />
            </View>
            <View style={{ gap: 6 }}>
              <Text style={[sheet.label, { color: colors.mutedForeground }]}>URL</Text>
              <TextInput
                value={form.url}
                onChangeText={(t) => setForm({ ...form, url: t })}
                placeholder="example.com"
                placeholderTextColor={colors.mutedForeground}
                autoCapitalize="none"
                keyboardType="url"
                style={[
                  sheet.input,
                  { color: colors.foreground, backgroundColor: colors.secondary, borderRadius: colors.radius },
                ]}
              />
            </View>
            <View style={{ gap: 6 }}>
              <Text style={[sheet.label, { color: colors.mutedForeground }]}>Description</Text>
              <TextInput
                value={form.description}
                onChangeText={(t) => setForm({ ...form, description: t })}
                placeholder="Optional notes"
                placeholderTextColor={colors.mutedForeground}
                multiline
                style={[
                  sheet.input,
                  {
                    color: colors.foreground,
                    backgroundColor: colors.secondary,
                    borderRadius: colors.radius,
                    minHeight: 60,
                    textAlignVertical: "top",
                  },
                ]}
              />
            </View>
            <View style={{ gap: 6 }}>
              <Text style={[sheet.label, { color: colors.mutedForeground }]}>Category</Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {CATEGORIES.map((c) => {
                  const active = form.category === c.key;
                  return (
                    <TouchableOpacity
                      key={c.key}
                      onPress={() => setForm({ ...form, category: c.key })}
                      style={[
                        sheet.chip,
                        {
                          backgroundColor: active ? colors.primary : colors.secondary,
                          borderRadius: colors.radius,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: active ? colors.primaryForeground : colors.foreground,
                          fontSize: 13,
                          fontFamily: "Inter_600SemiBold",
                        }}
                      >
                        {c.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
            <View style={sheet.actions}>
              <TouchableOpacity
                onPress={() => setAdding(false)}
                style={[sheet.btn, { backgroundColor: colors.secondary, borderRadius: colors.radius }]}
              >
                <Text style={[sheet.btnText, { color: colors.foreground }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={saveMut.isPending}
                onPress={() => saveMut.mutate()}
                style={[
                  sheet.btn,
                  { backgroundColor: colors.primary, borderRadius: colors.radius, opacity: saveMut.isPending ? 0.6 : 1 },
                ]}
              >
                {saveMut.isPending ? (
                  <ActivityIndicator color={colors.primaryForeground} />
                ) : (
                  <Text style={[sheet.btnText, { color: colors.primaryForeground }]}>
                    {editing ? "Save" : "Add"}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flex: 1 },
  content: { padding: 16, gap: 12 },
  tabs: { flexDirection: "row", padding: 3 },
  tabBtn: { flex: 1, paddingVertical: 8, alignItems: "center" },
  tabText: { fontSize: 13 },
  searchRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  searchWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    height: 38,
    borderWidth: 1,
  },
  searchInput: { flex: 1, fontSize: 13, fontFamily: "Inter_400Regular" },
  addBtn: { width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  loading: { padding: 24, alignItems: "center" },
  emptyCard: { padding: 18, borderWidth: 1, alignItems: "center" },
  empty: { fontSize: 13, fontFamily: "Inter_400Regular" },
  linkCard: { flexDirection: "row", padding: 12, borderWidth: 1, gap: 10 },
  linkBody: { flex: 1, flexDirection: "row", gap: 10, minWidth: 0 },
  favicon: { width: 32, height: 32, borderRadius: 6 },
  linkTitle: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  linkHost: { fontSize: 11, fontFamily: "Inter_400Regular", marginTop: 1 },
  linkDesc: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 4 },
  linkActions: { flexDirection: "column", gap: 6, alignItems: "center", justifyContent: "center" },
  iconBtn: {
    width: 30,
    height: 30,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
});

const sheet = StyleSheet.create({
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
  card: { width: "100%", maxWidth: 380, padding: 18, gap: 12, borderWidth: 1 },
  title: { fontSize: 16, fontFamily: "Inter_700Bold" },
  label: { fontSize: 12, fontFamily: "Inter_500Medium" },
  input: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 4 },
  btn: { paddingHorizontal: 14, paddingVertical: 10 },
  btnText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  chip: { paddingHorizontal: 14, paddingVertical: 8 },
});
