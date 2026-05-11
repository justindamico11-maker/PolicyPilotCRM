import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import React, { useMemo } from "react";
import {
  FlatList,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppointmentCard } from "@/components/AppointmentCard";
import { useLeads } from "@/context/LeadsContext";
import { useColors } from "@/hooks/useColors";
import { Appointment } from "@/constants/types";
import { useDeleteAppointment } from "@workspace/api-client-react";

// Discriminated union so the FlatList can render section headers without any casts
type PastHeaderItem = { readonly sectionType: "past-header" };
type ListItem = Appointment | PastHeaderItem;

const PAST_HEADER: PastHeaderItem = { sectionType: "past-header" };

function isPastHeader(item: ListItem): item is PastHeaderItem {
  return "sectionType" in item && item.sectionType === "past-header";
}

export default function AppointmentsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { appointments, deleteAppointment } = useLeads();

  const deleteApptMutation = useDeleteAppointment();

  const sorted = useMemo(() => {
    return [...appointments].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );
  }, [appointments]);

  const upcoming = useMemo(
    () => sorted.filter((a) => new Date(a.date) >= new Date()),
    [sorted]
  );
  const past = useMemo(
    () => sorted.filter((a) => new Date(a.date) < new Date()),
    [sorted]
  );

  const listData: ListItem[] = useMemo(
    () => [
      ...upcoming,
      ...(past.length > 0 ? [PAST_HEADER] : []),
      ...past,
    ],
    [upcoming, past]
  );

  const handleDelete = (id: string) => {
    deleteAppointment(id);
    deleteApptMutation.mutate({ id });
  };

  const topPad = Platform.OS === "web" ? 67 : insets.top;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View
        style={[
          styles.header,
          { paddingTop: topPad + 12, backgroundColor: colors.background, borderBottomColor: colors.border },
        ]}
      >
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: colors.foreground }]}>Calendar</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
              {upcoming.length} upcoming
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
          </View>
        </View>
      </View>

      <FlatList<ListItem>
        data={listData}
        keyExtractor={(item, idx) =>
          isPastHeader(item) ? "past-header" : (item.id ?? String(idx))
        }
        contentContainerStyle={[
          styles.list,
          { paddingBottom: (Platform.OS === "web" ? 34 : insets.bottom) + 90 },
        ]}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="calendar-outline" size={52} color={colors.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              No appointments yet
            </Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              Schedule appointments from a lead's detail screen
            </Text>
          </View>
        }
        renderItem={({ item, index }) => {
          if (isPastHeader(item)) {
            return (
              <Text style={[styles.sectionHeader, { color: colors.mutedForeground }]}>
                PAST
              </Text>
            );
          }
          const isFirstUpcoming = index === 0 && upcoming.length > 0;
          return (
            <>
              {isFirstUpcoming && (
                <Text style={[styles.sectionHeader, { color: colors.mutedForeground }]}>
                  UPCOMING
                </Text>
              )}
              <AppointmentCard appointment={item} onDelete={handleDelete} />
            </>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  iconBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: 26,
    fontFamily: "Inter_700Bold",
  },
  subtitle: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  list: {
    paddingTop: 12,
  },
  sectionHeader: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 1,
    paddingHorizontal: 20,
    paddingVertical: 8,
    marginTop: 4,
  },
  empty: {
    flex: 1,
    alignItems: "center",
    paddingTop: 100,
    paddingHorizontal: 40,
    gap: 12,
  },
  emptyTitle: {
    fontSize: 18,
    fontFamily: "Inter_600SemiBold",
  },
  emptyText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 20,
  },
});
