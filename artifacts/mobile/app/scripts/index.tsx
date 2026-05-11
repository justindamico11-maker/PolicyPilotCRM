import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import {
  createScript,
  deleteScript,
  listScripts,
  setScriptPrimary,
  updateScript,
  type CallScript,
} from "@/lib/api-scripts";

type EditorState = {
  open: boolean;
  id: string | null;
  name: string;
  content: string;
  category: string;
  scope: "personal" | "team";
};

const EMPTY: EditorState = {
  open: false,
  id: null,
  name: "",
  content: "",
  category: "general",
  scope: "personal",
};

export default function ScriptsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [editor, setEditor] = useState<EditorState>(EMPTY);

  const { data: scripts = [], isLoading, refetch, isRefetching } = useQuery<
    CallScript[]
  >({
    queryKey: ["scripts"],
    queryFn: listScripts,
    staleTime: 30_000,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return scripts;
    return scripts.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.content.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q),
    );
  }, [scripts, search]);

  const grouped = useMemo(() => {
    const out = new Map<string, CallScript[]>();
    for (const s of filtered) {
      const arr = out.get(s.category) ?? [];
      arr.push(s);
      out.set(s.category, arr);
    }
    return Array.from(out.entries());
  }, [filtered]);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["scripts"] });

  const saveMut = useMutation({
    mutationFn: async (e: EditorState) => {
      if (e.id) {
        return updateScript(e.id, {
          name: e.name,
          content: e.content,
          category: e.category,
          scope: e.scope,
        });
      }
      return createScript({
        name: e.name,
        content: e.content,
        category: e.category,
        scope: e.scope,
      });
    },
    onSuccess: () => {
      setEditor(EMPTY);
      invalidate();
    },
    onError: (e: unknown) =>
      Alert.alert("Couldn't save", e instanceof Error ? e.message : "Try again."),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteScript(id),
    onSuccess: () => invalidate(),
    onError: (e: unknown) =>
      Alert.alert("Couldn't delete", e instanceof Error ? e.message : "Try again."),
  });

  const primaryMut = useMutation({
    mutationFn: ({ id, primary }: { id: string; primary: boolean }) =>
      setScriptPrimary(id, primary),
    onSuccess: () => invalidate(),
    onError: (e: unknown) =>
      Alert.alert("Couldn't update", e instanceof Error ? e.message : "Try again."),
  });

  const confirmDelete = (s: CallScript) => {
    Alert.alert("Delete script?", `"${s.name}" will be permanently removed.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => deleteMut.mutate(s.id),
      },
    ]);
  };

  const topPad = Platform.OS === "web" ? 67 : insets.top;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View
        style={[
          styles.header,
          {
            paddingTop: topPad + 4,
            backgroundColor: colors.background,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.foreground} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.foreground }]}>Scripts</Text>
          <Text style={[styles.sub, { color: colors.mutedForeground }]}>
            Reusable call scripts and openers
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => setEditor({ ...EMPTY, open: true })}
          style={[styles.addBtn, { backgroundColor: colors.primary }]}
          testID="new-script"
        >
          <Ionicons name="add" size={16} color="#fff" />
          <Text style={styles.addBtnText}>New</Text>
        </TouchableOpacity>
      </View>

      <View style={[styles.searchWrap, { borderBottomColor: colors.border }]}>
        <View style={[styles.searchBox, { backgroundColor: colors.secondary }]}>
          <Ionicons name="search" size={14} color={colors.mutedForeground} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search scripts"
            placeholderTextColor={colors.mutedForeground}
            style={[styles.searchInput, { color: colors.foreground }]}
          />
        </View>
      </View>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={grouped}
          keyExtractor={([cat]) => cat}
          contentContainerStyle={{
            padding: 14,
            paddingBottom: (Platform.OS === "web" ? 34 : insets.bottom) + 90,
            gap: 18,
          }}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={() => refetch()}
              tintColor={colors.primary}
            />
          }
          renderItem={({ item: [cat, list] }) => (
            <View style={{ gap: 8 }}>
              <Text style={[styles.catLabel, { color: colors.mutedForeground }]}>
                {cat.toUpperCase()}
              </Text>
              {list.map((s) => (
                <View
                  key={s.id}
                  style={[
                    styles.scriptCard,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <View style={styles.scriptTop}>
                    <View style={{ flex: 1 }}>
                      <View style={styles.scriptTitleRow}>
                        <Text
                          style={[styles.scriptName, { color: colors.foreground }]}
                          numberOfLines={1}
                        >
                          {s.name}
                        </Text>
                        {s.scope === "team" && (
                          <View style={[styles.tag, { backgroundColor: "#06B6D414" }]}>
                            <Ionicons name="people" size={10} color="#06B6D4" />
                            <Text style={[styles.tagText, { color: "#06B6D4" }]}>
                              Team
                            </Text>
                          </View>
                        )}
                        {s.isPrimary && (
                          <View style={[styles.tag, { backgroundColor: "#F59E0B14" }]}>
                            <Ionicons name="star" size={10} color="#F59E0B" />
                            <Text style={[styles.tagText, { color: "#F59E0B" }]}>
                              Primary
                            </Text>
                          </View>
                        )}
                      </View>
                    </View>
                  </View>
                  <Text
                    style={[styles.scriptBody, { color: colors.mutedForeground }]}
                    numberOfLines={3}
                  >
                    {s.content || "(empty)"}
                  </Text>
                  <View style={[styles.scriptActions, { borderTopColor: colors.border }]}>
                    <TouchableOpacity
                      onPress={() =>
                        primaryMut.mutate({ id: s.id, primary: !s.isPrimary })
                      }
                      style={styles.actionBtn}
                      testID={`star-${s.id}`}
                    >
                      <Ionicons
                        name={s.isPrimary ? "star" : "star-outline"}
                        size={15}
                        color={s.isPrimary ? "#F59E0B" : colors.mutedForeground}
                      />
                      <Text
                        style={[
                          styles.actionText,
                          { color: s.isPrimary ? "#F59E0B" : colors.mutedForeground },
                        ]}
                      >
                        {s.isPrimary ? "Primary" : "Set primary"}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() =>
                        setEditor({
                          open: true,
                          id: s.id,
                          name: s.name,
                          content: s.content,
                          category: s.category,
                          scope: s.scope,
                        })
                      }
                      style={styles.actionBtn}
                      testID={`edit-${s.id}`}
                    >
                      <Ionicons name="pencil" size={14} color={colors.foreground} />
                      <Text style={[styles.actionText, { color: colors.foreground }]}>
                        Edit
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => confirmDelete(s)}
                      style={styles.actionBtn}
                      testID={`del-${s.id}`}
                    >
                      <Ionicons name="trash-outline" size={14} color="#EF4444" />
                      <Text style={[styles.actionText, { color: "#EF4444" }]}>
                        Delete
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </View>
          )}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons
                name="document-text-outline"
                size={42}
                color={colors.mutedForeground}
              />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                {search ? "No matching scripts" : "No scripts yet"}
              </Text>
              <Text style={[styles.emptyDesc, { color: colors.mutedForeground }]}>
                Tap "New" to add an opener, objection-response, or pitch.
              </Text>
            </View>
          }
        />
      )}

      {/* Editor modal */}
      <Modal visible={editor.open} transparent animationType="slide">
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setEditor((e) => ({ ...e, open: false }))}
        >
          <Pressable
            style={[
              styles.editorSheet,
              { backgroundColor: colors.card, paddingBottom: insets.bottom + 12 },
            ]}
          >
            <View style={[styles.editorHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.editorTitle, { color: colors.foreground }]}>
                {editor.id ? "Edit script" : "New script"}
              </Text>
              <TouchableOpacity onPress={() => setEditor((e) => ({ ...e, open: false }))}>
                <Ionicons name="close" size={22} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
            <KeyboardAwareScrollView
              contentContainerStyle={{ padding: 14, gap: 12 }}
              keyboardShouldPersistTaps="handled"
              bottomOffset={20}
            >
              <View style={styles.field}>
                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Name</Text>
                <TextInput
                  value={editor.name}
                  onChangeText={(v) => setEditor((e) => ({ ...e, name: v }))}
                  placeholder="e.g. Fresh Call Opener"
                  placeholderTextColor={colors.mutedForeground}
                  style={[
                    styles.fieldInput,
                    { color: colors.foreground, borderColor: colors.border },
                  ]}
                  testID="script-name-input"
                />
              </View>
              <View style={styles.field}>
                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                  Category
                </Text>
                <TextInput
                  value={editor.category}
                  onChangeText={(v) => setEditor((e) => ({ ...e, category: v }))}
                  placeholder="e.g. fresh_call"
                  placeholderTextColor={colors.mutedForeground}
                  autoCapitalize="none"
                  style={[
                    styles.fieldInput,
                    { color: colors.foreground, borderColor: colors.border },
                  ]}
                />
              </View>
              <View style={styles.field}>
                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                  Visibility
                </Text>
                <View style={[styles.scopeRow, { backgroundColor: colors.secondary }]}>
                  {(["personal", "team"] as const).map((s) => {
                    const active = s === editor.scope;
                    return (
                      <TouchableOpacity
                        key={s}
                        onPress={() => setEditor((e) => ({ ...e, scope: s }))}
                        style={[
                          styles.scopeBtn,
                          active && { backgroundColor: colors.background },
                        ]}
                      >
                        <Text
                          style={{
                            fontFamily: "Inter_600SemiBold",
                            fontSize: 12,
                            color: active ? colors.foreground : colors.mutedForeground,
                          }}
                        >
                          {s === "personal" ? "Just me" : "Whole team"}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
              <View style={styles.field}>
                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                  Script
                </Text>
                <TextInput
                  value={editor.content}
                  onChangeText={(v) => setEditor((e) => ({ ...e, content: v }))}
                  placeholder="Hi {first_name}, this is {agent_name}…"
                  placeholderTextColor={colors.mutedForeground}
                  multiline
                  style={[
                    styles.fieldBody,
                    {
                      color: colors.foreground,
                      borderColor: colors.border,
                      backgroundColor: colors.background,
                    },
                  ]}
                  testID="script-content-input"
                />
                <Text style={[styles.fieldHint, { color: colors.mutedForeground }]}>
                  Use merge tags like {"{first_name}"}, {"{lender}"}, {"{loan_amount}"} —
                  they fill in automatically when you open the script during a call.
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => saveMut.mutate(editor)}
                disabled={saveMut.isPending || !editor.name.trim() || !editor.content.trim()}
                style={[
                  styles.saveBtn,
                  {
                    backgroundColor: colors.primary,
                    opacity:
                      saveMut.isPending || !editor.name.trim() || !editor.content.trim()
                        ? 0.5
                        : 1,
                  },
                ]}
                testID="save-script"
              >
                {saveMut.isPending ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Ionicons name="save-outline" size={16} color="#fff" />
                )}
                <Text style={styles.saveBtnText}>
                  {saveMut.isPending
                    ? "Saving…"
                    : editor.id
                      ? "Save changes"
                      : "Create script"}
                </Text>
              </TouchableOpacity>
            </KeyboardAwareScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  iconBtn: { padding: 6 },
  title: { fontSize: 18, fontFamily: "Inter_700Bold" },
  sub: { fontSize: 11, fontFamily: "Inter_400Regular", marginTop: 1 },
  addBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 16,
  },
  addBtnText: { color: "#fff", fontSize: 12, fontFamily: "Inter_600SemiBold" },
  searchWrap: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    height: 36,
    borderRadius: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    paddingVertical: 0,
  },
  catLabel: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.8,
    marginBottom: 2,
  },
  scriptCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  scriptTop: { flexDirection: "row" },
  scriptTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  scriptName: { fontSize: 14, fontFamily: "Inter_700Bold" },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
  },
  tagText: { fontSize: 10, fontFamily: "Inter_600SemiBold" },
  scriptBody: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 18 },
  scriptActions: {
    flexDirection: "row",
    paddingTop: 8,
    marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 14,
  },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  actionText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  empty: { alignItems: "center", padding: 48, gap: 8 },
  emptyTitle: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  emptyDesc: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  editorSheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: "92%",
  },
  editorHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  editorTitle: { fontSize: 16, fontFamily: "Inter_700Bold" },
  field: { gap: 4 },
  fieldLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  fieldInput: {
    height: 38,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  fieldBody: {
    minHeight: 180,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlignVertical: "top",
  },
  fieldHint: { fontSize: 11, fontFamily: "Inter_400Regular", lineHeight: 15 },
  scopeRow: { flexDirection: "row", padding: 3, borderRadius: 8, gap: 3 },
  scopeBtn: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 8,
    borderRadius: 6,
  },
  saveBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: 8,
    marginTop: 4,
  },
  saveBtnText: { color: "#fff", fontSize: 14, fontFamily: "Inter_600SemiBold" },
});
