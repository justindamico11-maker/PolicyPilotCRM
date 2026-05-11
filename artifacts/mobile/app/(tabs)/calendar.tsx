import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppHeader } from "@/components/AppHeader";
import { CalendarEventSheet } from "@/components/CalendarEventSheet";
import { CreateEventModal } from "@/components/CreateEventModal";
import { GoogleCalendarBanner } from "@/components/GoogleCalendarBanner";
import { useColors } from "@/hooks/useColors";
import {
  CATEGORY_STYLES,
  CalendarView,
  addDays,
  addMonths,
  categorize,
  dayKey,
  formatDayLong,
  formatDayShort,
  formatMonthYear,
  formatTime,
  isSameDay,
  isSameMonth,
  isToday,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "@/lib/calendar-shared";
import {
  AppointmentReminder,
  getListAppointmentsQueryKey,
  useListAppointments,
} from "@workspace/api-client-react";

type ViewKey = CalendarView;
const VIEWS: { key: ViewKey; label: string }[] = [
  { key: "month", label: "Month" },
  { key: "week", label: "Week" },
  { key: "day", label: "Day" },
  { key: "agenda", label: "Agenda" },
];

export default function CalendarScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [view, setView] = useState<ViewKey>("month");
  const [cursor, setCursor] = useState<Date>(() => startOfMonth(new Date()));
  const [selectedDay, setSelectedDay] = useState<Date>(() => startOfDay(new Date()));
  const [viewing, setViewing] = useState<AppointmentReminder | null>(null);
  const [creatingFor, setCreatingFor] = useState<Date | null>(null);
  const [editing, setEditing] = useState<AppointmentReminder | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editMode, setEditMode] = useState<"create" | "edit" | "reschedule">("create");

  // Server is the source of truth — same 30s polling cadence as web
  // so events created in Google Calendar reappear here on their own.
  const { data: appts = [], isLoading } = useListAppointments({
    query: {
      queryKey: getListAppointmentsQueryKey(),
      refetchInterval: 30_000,
    },
  });

  const byDay = useMemo(() => {
    const m = new Map<string, AppointmentReminder[]>();
    for (const a of appts) {
      const k = dayKey(new Date(a.date));
      const list = m.get(k) ?? [];
      list.push(a);
      m.set(k, list);
    }
    for (const list of m.values()) {
      list.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    }
    return m;
  }, [appts]);

  const upcomingCount = useMemo(
    () => appts.filter((a) => new Date(a.date) >= new Date() && !a.completedAt).length,
    [appts],
  );

  const openCreate = (forDay: Date | null) => {
    setEditing(null);
    setCreatingFor(forDay);
    setEditMode("create");
    setCreateOpen(true);
  };

  const openEdit = (a: AppointmentReminder) => {
    setCreatingFor(null);
    setEditing(a);
    setEditMode("edit");
    setCreateOpen(true);
  };

  const openReschedule = (a: AppointmentReminder) => {
    setCreatingFor(null);
    setEditing(a);
    setEditMode("reschedule");
    setCreateOpen(true);
  };

  const headerRight = (
    <TouchableOpacity
      onPress={() => openCreate(selectedDay)}
      style={[styles.addBtn, { backgroundColor: colors.primary }]}
      testID="cal-add-btn"
    >
      <Ionicons name="add" size={20} color="#fff" />
    </TouchableOpacity>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader
        title="Calendar"
        subtitle={`${upcomingCount} upcoming`}
        rightActions={headerRight}
      />

      {/* View switcher */}
      <View style={[styles.tabs, { borderBottomColor: colors.border }]}>
        {VIEWS.map((v) => {
          const active = view === v.key;
          return (
            <TouchableOpacity
              key={v.key}
              onPress={() => setView(v.key)}
              style={[
                styles.tabBtn,
                active && { borderBottomColor: colors.primary, borderBottomWidth: 2 },
              ]}
              testID={`cal-view-${v.key}`}
            >
              <Text
                style={{
                  color: active ? colors.primary : colors.mutedForeground,
                  fontFamily: active ? "Inter_600SemiBold" : "Inter_500Medium",
                  fontSize: 12,
                }}
              >
                {v.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={{
          paddingBottom: (Platform.OS === "web" ? 34 : insets.bottom) + 90,
        }}
        showsVerticalScrollIndicator={false}
      >
        <View style={{ paddingTop: 8 }}>
          <GoogleCalendarBanner />
        </View>

        {isLoading ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : view === "month" ? (
          <MonthView
            cursor={cursor}
            setCursor={setCursor}
            selectedDay={selectedDay}
            setSelectedDay={setSelectedDay}
            byDay={byDay}
            onOpen={setViewing}
            onCreate={openCreate}
          />
        ) : view === "week" ? (
          <WeekView
            selectedDay={selectedDay}
            setSelectedDay={setSelectedDay}
            setView={setView}
            byDay={byDay}
            onOpen={setViewing}
            onCreate={openCreate}
          />
        ) : view === "day" ? (
          <DayView
            selectedDay={selectedDay}
            setSelectedDay={setSelectedDay}
            byDay={byDay}
            onOpen={setViewing}
            onCreate={openCreate}
          />
        ) : (
          <AgendaView appts={appts} onOpen={setViewing} />
        )}
      </ScrollView>

      <CalendarEventSheet
        appointment={viewing}
        onClose={() => setViewing(null)}
        onEdit={openEdit}
        onReschedule={openReschedule}
      />
      <CreateEventModal
        open={createOpen}
        mode={editMode}
        initialDay={creatingFor}
        editing={editing}
        onClose={() => {
          setCreateOpen(false);
          setEditing(null);
          setCreatingFor(null);
          setEditMode("create");
        }}
      />
    </View>
  );
}

// ─── Month view ──────────────────────────────────────────────────────────────

function MonthView({
  cursor,
  setCursor,
  selectedDay,
  setSelectedDay,
  byDay,
  onOpen,
  onCreate,
}: {
  cursor: Date;
  setCursor: (d: Date) => void;
  selectedDay: Date;
  setSelectedDay: (d: Date) => void;
  byDay: Map<string, AppointmentReminder[]>;
  onOpen: (a: AppointmentReminder) => void;
  onCreate: (d: Date) => void;
}) {
  const colors = useColors();
  const days = useMemo(() => {
    // 6-row grid starting on the Sunday of the week containing day 1.
    const first = startOfMonth(cursor);
    const start = startOfWeek(first);
    return Array.from({ length: 42 }, (_, i) => addDays(start, i));
  }, [cursor]);

  const selectedAppts = byDay.get(dayKey(selectedDay)) ?? [];

  return (
    <View>
      <NavRow
        title={formatMonthYear(cursor)}
        onPrev={() => setCursor(addMonths(cursor, -1))}
        onNext={() => setCursor(addMonths(cursor, 1))}
        onToday={() => {
          const t = startOfDay(new Date());
          setCursor(startOfMonth(t));
          setSelectedDay(t);
        }}
      />

      <View style={[styles.weekHeader, { borderBottomColor: colors.border }]}>
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
          <Text
            key={i}
            style={[styles.weekHeaderCell, { color: colors.mutedForeground }]}
          >
            {d}
          </Text>
        ))}
      </View>

      <View style={[styles.monthGrid, { borderColor: colors.border }]}>
        {days.map((d) => {
          const dayList = byDay.get(dayKey(d)) ?? [];
          const inMonth = isSameMonth(d, cursor);
          const isSel = isSameDay(d, selectedDay);
          const tod = isToday(d);
          // Up to 3 chips, one bar per category, then an overflow count.
          const cats = Array.from(new Set(dayList.map((a) => categorize(a)))).slice(0, 3);
          return (
            <Pressable
              key={d.toISOString()}
              style={[
                styles.monthCell,
                { borderColor: colors.border },
                isSel && { backgroundColor: colors.primary + "14" },
              ]}
              onPress={() => {
                if (isSameDay(d, selectedDay)) onCreate(d);
                else setSelectedDay(startOfDay(d));
              }}
              testID={`month-cell-${dayKey(d)}`}
            >
              <View
                style={[
                  styles.monthDayPill,
                  tod && { backgroundColor: colors.primary },
                ]}
              >
                <Text
                  style={{
                    color: tod
                      ? "#fff"
                      : inMonth
                        ? colors.foreground
                        : colors.mutedForeground,
                    fontFamily: tod ? "Inter_700Bold" : "Inter_500Medium",
                    fontSize: 11,
                  }}
                >
                  {d.getDate()}
                </Text>
              </View>
              <View style={styles.monthBars}>
                {cats.map((c) => (
                  <View
                    key={c}
                    style={[styles.monthBar, { backgroundColor: CATEGORY_STYLES[c].bar }]}
                  />
                ))}
                {dayList.length > 3 ? (
                  <Text style={[styles.monthMore, { color: colors.mutedForeground }]}>
                    +{dayList.length - 3}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>

      {/* Selected-day list under the grid */}
      <View style={styles.selectedDayWrap}>
        <View style={styles.selectedDayHeader}>
          <Text style={[styles.selectedDayTitle, { color: colors.foreground }]}>
            {formatDayLong(selectedDay)}
          </Text>
          <TouchableOpacity onPress={() => onCreate(selectedDay)}>
            <Text style={{ color: colors.primary, fontFamily: "Inter_600SemiBold", fontSize: 12 }}>
              + Add
            </Text>
          </TouchableOpacity>
        </View>
        {selectedAppts.length === 0 ? (
          <Text style={{ color: colors.mutedForeground, fontFamily: "Inter_400Regular", fontSize: 12, paddingHorizontal: 16 }}>
            Nothing scheduled.
          </Text>
        ) : (
          selectedAppts.map((a) => (
            <EventRow key={a.id} appointment={a} onPress={() => onOpen(a)} />
          ))
        )}
      </View>
    </View>
  );
}

// ─── Week view ───────────────────────────────────────────────────────────────

function WeekView({
  selectedDay,
  setSelectedDay,
  setView,
  byDay,
  onOpen,
  onCreate,
}: {
  selectedDay: Date;
  setSelectedDay: (d: Date) => void;
  setView: (v: ViewKey) => void;
  byDay: Map<string, AppointmentReminder[]>;
  onOpen: (a: AppointmentReminder) => void;
  onCreate: (d: Date) => void;
}) {
  const colors = useColors();
  const HOUR_START = 6;
  const HOUR_END = 22;
  const ROW_PX = 44;
  const GUTTER = 36;
  const start = startOfWeek(selectedDay);
  const week = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const hours = Array.from(
    { length: HOUR_END - HOUR_START + 1 },
    (_, i) => HOUR_START + i,
  );
  const screenW = Dimensions.get("window").width;
  // 7 day columns share whatever's left after the hour gutter; the
  // grid scrolls horizontally if columns get too narrow on small phones.
  const colW = Math.max(72, (screenW - 32 - GUTTER) / 7);
  const gridW = GUTTER + colW * 7;
  const gridH = (HOUR_END - HOUR_START + 1) * ROW_PX;
  const now = new Date();

  return (
    <View>
      <NavRow
        title={`${formatDayShort(start)} – ${formatDayShort(addDays(start, 6))}`}
        onPrev={() => setSelectedDay(addDays(selectedDay, -7))}
        onNext={() => setSelectedDay(addDays(selectedDay, 7))}
        onToday={() => setSelectedDay(startOfDay(new Date()))}
      />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 16 }}
      >
        <View style={{ width: gridW }}>
          {/* Day-of-week header strip */}
          <View
            style={[
              styles.weekHeaderStrip,
              { borderBottomColor: colors.border, height: 50 },
            ]}
          >
            <View style={{ width: GUTTER }} />
            {week.map((d) => {
              const isSel = isSameDay(d, selectedDay);
              const tod = isToday(d);
              return (
                <TouchableOpacity
                  key={d.toISOString()}
                  style={[
                    styles.weekHeaderCol,
                    { width: colW },
                    isSel && { backgroundColor: colors.primary + "14" },
                  ]}
                  onPress={() => {
                    setSelectedDay(startOfDay(d));
                    setView("day");
                  }}
                  testID={`week-day-${dayKey(d)}`}
                >
                  <Text style={[styles.weekHeaderLabel, { color: colors.mutedForeground }]}>
                    {d.toLocaleDateString([], { weekday: "short" }).toUpperCase()}
                  </Text>
                  <View
                    style={[
                      styles.weekHeaderPill,
                      tod && { backgroundColor: colors.primary },
                    ]}
                  >
                    <Text
                      style={{
                        color: tod ? "#fff" : colors.foreground,
                        fontFamily: tod ? "Inter_700Bold" : "Inter_500Medium",
                        fontSize: 13,
                      }}
                    >
                      {d.getDate()}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Time grid */}
          <View style={{ width: gridW, height: gridH, position: "relative" }}>
            {/* Hour rows + per-day tap targets */}
            {hours.map((h, i) => (
              <View
                key={h}
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  top: i * ROW_PX,
                  height: ROW_PX,
                  flexDirection: "row",
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: colors.border,
                }}
              >
                <Text
                  style={[
                    styles.weekGutterLabel,
                    { color: colors.mutedForeground, width: GUTTER },
                  ]}
                >
                  {new Date(2024, 0, 1, h, 0).toLocaleTimeString([], {
                    hour: "numeric",
                  })}
                </Text>
                {week.map((d) => (
                  <Pressable
                    key={d.toISOString()}
                    style={{
                      width: colW,
                      height: ROW_PX,
                      borderLeftWidth: StyleSheet.hairlineWidth,
                      borderLeftColor: colors.border,
                    }}
                    onPress={() => {
                      const tap = new Date(d);
                      tap.setHours(h, 0, 0, 0);
                      onCreate(tap);
                    }}
                    testID={`week-slot-${dayKey(d)}-${h}`}
                  />
                ))}
              </View>
            ))}

            {/* Now-line if current week contains today */}
            {week.some((d) => isToday(d)) ? (() => {
              const mins = (now.getHours() - HOUR_START) * 60 + now.getMinutes();
              if (mins < 0 || mins > (HOUR_END - HOUR_START + 1) * 60) return null;
              const todayIdx = week.findIndex((d) => isToday(d));
              return (
                <View
                  style={{
                    position: "absolute",
                    top: (mins / 60) * ROW_PX,
                    left: GUTTER + todayIdx * colW,
                    width: colW,
                    flexDirection: "row",
                    alignItems: "center",
                    zIndex: 5,
                  }}
                  pointerEvents="none"
                >
                  <View
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: 3,
                      backgroundColor: "#EF4444",
                    }}
                  />
                  <View style={{ flex: 1, height: 1, backgroundColor: "#EF4444" }} />
                </View>
              );
            })() : null}

            {/* Event blocks per day column */}
            {week.map((d, dayIdx) => {
              const list = byDay.get(dayKey(d)) ?? [];
              return list.map((a) => {
                const ad = new Date(a.date);
                const mins = (ad.getHours() - HOUR_START) * 60 + ad.getMinutes();
                if (mins < 0 || mins > (HOUR_END - HOUR_START + 1) * 60) return null;
                const top = (mins / 60) * ROW_PX;
                const height = Math.max(28, (30 / 60) * ROW_PX);
                const cat = categorize(a);
                const sty = CATEGORY_STYLES[cat];
                const done = !!a.completedAt;
                return (
                  <Pressable
                    key={a.id}
                    style={{
                      position: "absolute",
                      top,
                      left: GUTTER + dayIdx * colW + 2,
                      width: colW - 4,
                      height,
                      paddingHorizontal: 4,
                      paddingVertical: 2,
                      borderLeftWidth: 2,
                      borderLeftColor: done ? "#10B981" : sty.bar,
                      borderRadius: 4,
                      backgroundColor: done ? "#10B98114" : sty.bg,
                      overflow: "hidden",
                    }}
                    onPress={() => onOpen(a)}
                    testID={`week-event-${a.id}`}
                  >
                    <Text
                      style={{
                        color: done ? "#10B981" : sty.fg,
                        fontFamily: "Inter_700Bold",
                        fontSize: 9,
                      }}
                    >
                      {formatTime(ad)}
                    </Text>
                    <Text
                      style={{
                        color: colors.foreground,
                        fontFamily: "Inter_500Medium",
                        fontSize: 10,
                        textDecorationLine: done ? "line-through" : "none",
                      }}
                      numberOfLines={1}
                    >
                      {a.leadName || "Event"}
                    </Text>
                  </Pressable>
                );
              });
            })}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

// ─── Day view ────────────────────────────────────────────────────────────────

function DayView({
  selectedDay,
  setSelectedDay,
  byDay,
  onOpen,
  onCreate,
}: {
  selectedDay: Date;
  setSelectedDay: (d: Date) => void;
  byDay: Map<string, AppointmentReminder[]>;
  onOpen: (a: AppointmentReminder) => void;
  onCreate: (d: Date) => void;
}) {
  const colors = useColors();
  const HOUR_START = 6;
  const HOUR_END = 22;
  const ROW_PX = 56;
  const list = byDay.get(dayKey(selectedDay)) ?? [];
  const hours = Array.from(
    { length: HOUR_END - HOUR_START + 1 },
    (_, i) => HOUR_START + i,
  );
  const now = new Date();
  return (
    <View>
      <NavRow
        title={formatDayLong(selectedDay)}
        onPrev={() => setSelectedDay(addDays(selectedDay, -1))}
        onNext={() => setSelectedDay(addDays(selectedDay, 1))}
        onToday={() => setSelectedDay(startOfDay(new Date()))}
      />
      <View style={[styles.dayWrap, { borderColor: colors.border }]}>
        <View style={{ height: (HOUR_END - HOUR_START + 1) * ROW_PX, position: "relative" }}>
          {hours.map((h, i) => (
            <View
              key={h}
              style={[
                styles.dayHourRow,
                { top: i * ROW_PX, height: ROW_PX, borderTopColor: colors.border },
              ]}
            >
              <Text style={[styles.dayHourLabel, { color: colors.mutedForeground }]}>
                {new Date(2024, 0, 1, h, 0).toLocaleTimeString([], {
                  hour: "numeric",
                })}
              </Text>
              <Pressable
                style={styles.dayHourTap}
                onPress={() => {
                  const tap = new Date(selectedDay);
                  tap.setHours(h, 0, 0, 0);
                  onCreate(tap);
                }}
              />
            </View>
          ))}
          {/* Now-line on today */}
          {isToday(selectedDay) ? (() => {
            const mins = (now.getHours() - HOUR_START) * 60 + now.getMinutes();
            if (mins < 0 || mins > (HOUR_END - HOUR_START + 1) * 60) return null;
            return (
              <View style={[styles.nowLine, { top: (mins / 60) * ROW_PX }]}>
                <View style={styles.nowDot} />
                <View style={styles.nowBar} />
              </View>
            );
          })() : null}
          {/* Event blocks */}
          {list.map((a) => {
            const ad = new Date(a.date);
            const mins = (ad.getHours() - HOUR_START) * 60 + ad.getMinutes();
            if (mins < 0 || mins > (HOUR_END - HOUR_START + 1) * 60) return null;
            const top = (mins / 60) * ROW_PX;
            const height = Math.max(36, (30 / 60) * ROW_PX);
            const cat = categorize(a);
            const style = CATEGORY_STYLES[cat];
            const done = !!a.completedAt;
            return (
              <Pressable
                key={a.id}
                style={[
                  styles.dayEvent,
                  {
                    top,
                    height,
                    backgroundColor: done ? "#10B98114" : style.bg,
                    borderLeftColor: done ? "#10B981" : style.bar,
                  },
                ]}
                onPress={() => onOpen(a)}
                testID={`day-event-${a.id}`}
              >
                <Text
                  style={{
                    color: done ? "#10B981" : style.fg,
                    fontFamily: "Inter_700Bold",
                    fontSize: 11,
                  }}
                >
                  {formatTime(ad)}
                </Text>
                <Text
                  style={{
                    color: colors.foreground,
                    fontFamily: "Inter_500Medium",
                    fontSize: 12,
                    textDecorationLine: done ? "line-through" : "none",
                  }}
                  numberOfLines={1}
                >
                  {a.leadName || "Event"}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {list.length === 0 ? (
          <Text style={[styles.dayEmpty, { color: colors.mutedForeground, borderTopColor: colors.border }]}>
            Nothing scheduled. Tap an empty slot to add.
          </Text>
        ) : null}
      </View>
    </View>
  );
}

// ─── Agenda view ─────────────────────────────────────────────────────────────

function AgendaView({
  appts,
  onOpen,
}: {
  appts: AppointmentReminder[];
  onOpen: (a: AppointmentReminder) => void;
}) {
  const colors = useColors();
  const upcoming = useMemo(
    () =>
      [...appts]
        .filter((a) => new Date(a.date) >= new Date())
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()),
    [appts],
  );
  const past = useMemo(
    () =>
      [...appts]
        .filter((a) => new Date(a.date) < new Date())
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
    [appts],
  );
  if (appts.length === 0) {
    return (
      <View style={styles.emptyAgenda}>
        <Ionicons name="calendar-outline" size={48} color={colors.mutedForeground} />
        <Text style={{ color: colors.foreground, fontFamily: "Inter_600SemiBold", fontSize: 16, marginTop: 12 }}>
          No events yet
        </Text>
        <Text style={{ color: colors.mutedForeground, fontFamily: "Inter_400Regular", fontSize: 12, marginTop: 4, textAlign: "center" }}>
          Tap + to schedule an appointment or add a personal task.
        </Text>
      </View>
    );
  }
  return (
    <View>
      <SectionHeader label={`UPCOMING · ${upcoming.length}`} />
      {upcoming.map((a) => (
        <EventRow key={a.id} appointment={a} onPress={() => onOpen(a)} showDate />
      ))}
      {past.length > 0 ? (
        <>
          <SectionHeader label={`PAST · ${past.length}`} />
          {past.map((a) => (
            <EventRow key={a.id} appointment={a} onPress={() => onOpen(a)} showDate dim />
          ))}
        </>
      ) : null}
    </View>
  );
}

// ─── Shared bits ─────────────────────────────────────────────────────────────

function NavRow({
  title,
  onPrev,
  onNext,
  onToday,
}: {
  title: string;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
}) {
  const colors = useColors();
  return (
    <View style={styles.navRow}>
      <Text style={[styles.navTitle, { color: colors.foreground }]}>{title}</Text>
      <View style={styles.navBtns}>
        <TouchableOpacity
          onPress={onToday}
          style={[styles.todayBtn, { borderColor: colors.border }]}
          testID="cal-today"
        >
          <Text style={{ color: colors.foreground, fontFamily: "Inter_600SemiBold", fontSize: 11 }}>
            Today
          </Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={onPrev} style={styles.navIcon} testID="cal-prev">
          <Ionicons name="chevron-back" size={20} color={colors.foreground} />
        </TouchableOpacity>
        <TouchableOpacity onPress={onNext} style={styles.navIcon} testID="cal-next">
          <Ionicons name="chevron-forward" size={20} color={colors.foreground} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

function SectionHeader({ label }: { label: string }) {
  const colors = useColors();
  return (
    <Text
      style={{
        color: colors.mutedForeground,
        fontFamily: "Inter_600SemiBold",
        fontSize: 11,
        letterSpacing: 1,
        paddingHorizontal: 16,
        paddingTop: 16,
        paddingBottom: 8,
      }}
    >
      {label}
    </Text>
  );
}

function EventRow({
  appointment,
  onPress,
  compact,
  showDate,
  dim,
}: {
  appointment: AppointmentReminder;
  onPress: () => void;
  compact?: boolean;
  showDate?: boolean;
  dim?: boolean;
}) {
  const colors = useColors();
  const cat = categorize(appointment);
  const style = CATEGORY_STYLES[cat];
  const d = new Date(appointment.date);
  const done = !!appointment.completedAt;
  return (
    <TouchableOpacity
      style={[
        styles.eventRow,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          borderRadius: colors.radius,
          opacity: dim || done ? 0.7 : 1,
          paddingVertical: compact ? 8 : 12,
        },
      ]}
      onPress={onPress}
      testID={`event-row-${appointment.id}`}
    >
      <View style={[styles.eventBar, { backgroundColor: done ? "#10B981" : style.bar }]} />
      <View style={styles.eventBody}>
        <View style={styles.eventTopRow}>
          <Text
            style={{
              color: colors.foreground,
              fontFamily: "Inter_600SemiBold",
              fontSize: 13,
              flex: 1,
              textDecorationLine: done ? "line-through" : "none",
            }}
            numberOfLines={1}
          >
            {appointment.leadName || "Untitled"}
          </Text>
          <Text style={{ color: colors.foreground, fontFamily: "Inter_700Bold", fontSize: 12 }}>
            {formatTime(d)}
          </Text>
        </View>
        <View style={styles.eventMetaRow}>
          <View style={[styles.eventTag, { backgroundColor: style.bg }]}>
            <Text style={{ color: style.fg, fontFamily: "Inter_600SemiBold", fontSize: 10 }}>
              {style.label}
            </Text>
          </View>
          {showDate ? (
            <Text style={{ color: colors.mutedForeground, fontFamily: "Inter_400Regular", fontSize: 11 }}>
              {formatDayShort(d)}
            </Text>
          ) : null}
          {appointment.address ? (
            <Text
              style={{ color: colors.mutedForeground, fontFamily: "Inter_400Regular", fontSize: 11, flex: 1 }}
              numberOfLines={1}
            >
              · {appointment.address}
            </Text>
          ) : null}
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  addBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  tabs: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabBtn: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 11,
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  loading: { paddingVertical: 40, alignItems: "center" },
  navRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  navTitle: { fontFamily: "Inter_700Bold", fontSize: 18 },
  navBtns: { flexDirection: "row", alignItems: "center", gap: 4 },
  todayBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    marginRight: 4,
  },
  navIcon: { padding: 4 },

  // Month
  weekHeader: {
    flexDirection: "row",
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  weekHeaderCell: {
    flex: 1,
    textAlign: "center",
    fontFamily: "Inter_600SemiBold",
    fontSize: 10,
    letterSpacing: 1,
  },
  monthGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 4,
  },
  monthCell: {
    width: `${100 / 7}%`,
    aspectRatio: 0.85,
    padding: 4,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: "space-between",
  },
  monthDayPill: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  monthBars: { gap: 2, marginTop: 2 },
  monthBar: { height: 3, borderRadius: 2 },
  monthMore: { fontFamily: "Inter_500Medium", fontSize: 9, marginTop: 1 },
  selectedDayWrap: { paddingTop: 16, gap: 6 },
  selectedDayHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 6,
  },
  selectedDayTitle: { fontFamily: "Inter_600SemiBold", fontSize: 13 },

  // Week (time-grid)
  weekHeaderStrip: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  weekHeaderCol: {
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingVertical: 6,
  },
  weekHeaderLabel: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 9,
    letterSpacing: 1,
  },
  weekHeaderPill: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  weekGutterLabel: {
    paddingLeft: 4,
    paddingTop: 2,
    fontFamily: "Inter_500Medium",
    fontSize: 9,
  },

  // Day
  dayWrap: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 4 },
  dayHourRow: {
    position: "absolute",
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "flex-start",
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  dayHourLabel: {
    width: 56,
    paddingLeft: 8,
    paddingTop: 2,
    fontFamily: "Inter_500Medium",
    fontSize: 10,
  },
  dayHourTap: { flex: 1, height: "100%" },
  nowLine: {
    position: "absolute",
    left: 56,
    right: 8,
    flexDirection: "row",
    alignItems: "center",
    zIndex: 5,
  },
  nowDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#EF4444",
    marginRight: -4,
  },
  nowBar: { flex: 1, height: 1, backgroundColor: "#EF4444" },
  dayEvent: {
    position: "absolute",
    left: 60,
    right: 12,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderLeftWidth: 3,
    borderRadius: 6,
    gap: 2,
  },
  dayEmpty: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    textAlign: "center",
  },

  // Agenda
  emptyAgenda: {
    alignItems: "center",
    paddingVertical: 80,
    paddingHorizontal: 40,
  },

  // Event row
  eventRow: {
    flexDirection: "row",
    marginHorizontal: 16,
    marginVertical: 4,
    borderWidth: 1,
    overflow: "hidden",
  },
  eventBar: { width: 4 },
  eventBody: { flex: 1, paddingHorizontal: 12, paddingVertical: 4, gap: 4 },
  eventTopRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  eventMetaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  eventTag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
});
