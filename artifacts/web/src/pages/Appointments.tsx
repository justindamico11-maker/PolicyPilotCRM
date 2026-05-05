import { useMemo, useState } from "react";
import {
  Calendar as CalendarIcon,
  Phone,
  MapPin,
  Clock,
  Trash2,
  Link as LinkIcon,
  ChevronLeft,
  ChevronRight,
  List as ListIcon,
  LayoutGrid,
} from "lucide-react";
import {
  addMonths,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  isToday,
  isTomorrow,
  isYesterday,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import {
  useListAppointments,
  getListAppointmentsQueryKey,
  useDeleteAppointment,
  type AppointmentReminder,
} from "@workspace/api-client-react";
import { GoogleCalendarBanner } from "@/components/GoogleCalendarBanner";
import { cn } from "@/lib/utils";

type Appt = AppointmentReminder;

export default function AppointmentsPage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: appts = [], isLoading } = useListAppointments({
    query: { queryKey: getListAppointmentsQueryKey() },
  });
  const deleteMut = useDeleteAppointment();

  const [view, setView] = useState<"calendar" | "list">("calendar");
  const [cursor, setCursor] = useState<Date>(() => startOfMonth(new Date()));
  const [selectedDay, setSelectedDay] = useState<Date>(() =>
    startOfDay(new Date()),
  );
  // List view day filter: "all" → grouped view, otherwise a yyyy-MM-dd
  // key picked from the day chip strip at the top.
  const [listDay, setListDay] = useState<string>("all");

  const cancel = (id: string) => {
    if (!confirm("Cancel this appointment?")) return;
    deleteMut.mutate(
      { id } as any,
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getListAppointmentsQueryKey() });
          toast({ title: "Appointment cancelled" });
        },
        onError: () =>
          toast({ title: "Failed to cancel", variant: "destructive" }),
      },
    );
  };

  // Group appointments by YYYY-MM-DD for quick lookup in the month grid.
  const byDay = useMemo(() => {
    const m = new Map<string, Appt[]>();
    for (const a of appts) {
      const key = format(new Date(a.date), "yyyy-MM-dd");
      const arr = m.get(key) ?? [];
      arr.push(a);
      m.set(key, arr);
    }
    // Sort each day's appointments by time so the chips read in order.
    for (const arr of m.values()) {
      arr.sort(
        (x, y) => new Date(x.date).getTime() - new Date(y.date).getTime(),
      );
    }
    return m;
  }, [appts]);

  // Build the 6-week month grid (always 42 cells so layout never jumps).
  const gridDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(cursor), { weekStartsOn: 0 });
    const end = endOfWeek(endOfMonth(cursor), { weekStartsOn: 0 });
    const days: Date[] = [];
    const d = new Date(start);
    while (d <= end) {
      days.push(new Date(d));
      d.setDate(d.getDate() + 1);
    }
    while (days.length < 42) {
      const last = days[days.length - 1];
      const next = new Date(last);
      next.setDate(next.getDate() + 1);
      days.push(next);
    }
    return days;
  }, [cursor]);

  const now = new Date();
  const upcoming = appts
    .filter((a) => new Date(a.date) >= now)
    .sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    );
  const past = appts
    .filter((a) => new Date(a.date) < now)
    .sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
    );

  const selectedKey = format(selectedDay, "yyyy-MM-dd");
  const selectedAppts = byDay.get(selectedKey) ?? [];

  // Group the list-view appointments by day so each day gets its own
  // labeled section. Upcoming runs forward (today → future); past runs
  // backward (most recent first) so the agent sees yesterday before
  // last week.
  function groupByDay(list: Appt[]): Array<{ key: string; label: string; date: Date; items: Appt[] }> {
    const groups = new Map<string, { date: Date; items: Appt[] }>();
    for (const a of list) {
      const d = startOfDay(new Date(a.date));
      const key = format(d, "yyyy-MM-dd");
      if (!groups.has(key)) groups.set(key, { date: d, items: [] });
      groups.get(key)!.items.push(a);
    }
    return Array.from(groups.entries()).map(([key, { date, items }]) => ({
      key,
      label: dayLabel(date),
      date,
      items,
    }));
  }
  function dayLabel(d: Date): string {
    if (isToday(d)) return `Today · ${format(d, "EEE, MMM d")}`;
    if (isTomorrow(d)) return `Tomorrow · ${format(d, "EEE, MMM d")}`;
    if (isYesterday(d)) return `Yesterday · ${format(d, "EEE, MMM d")}`;
    return format(d, "EEEE, MMM d");
  }
  const upcomingByDay = useMemo(() => groupByDay(upcoming), [upcoming]);
  const pastByDay = useMemo(() => groupByDay(past), [past]);

  // Build the day-chip strip for the List view. We always lead with
  // "All", then surface every day that actually has an appointment
  // (upcoming first, then past). That way the agent only sees days
  // that matter and can jump straight to one.
  const listDayChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; short: string; count: number; isPast: boolean }> = [];
    const seen = new Set<string>();
    const push = (g: { key: string; date: Date; items: Appt[] }, isPast: boolean) => {
      if (seen.has(g.key)) return;
      seen.add(g.key);
      const short = isToday(g.date)
        ? "Today"
        : isTomorrow(g.date)
        ? "Tomorrow"
        : isYesterday(g.date)
        ? "Yesterday"
        : format(g.date, "EEE, MMM d");
      chips.push({
        key: g.key,
        label: dayLabel(g.date),
        short,
        count: g.items.length,
        isPast,
      });
    };
    for (const g of upcomingByDay) push(g, false);
    for (const g of pastByDay) push(g, true);
    return chips;
  }, [upcomingByDay, pastByDay]);

  // When a specific day chip is active, find that day's group from
  // either upcoming or past so we can render a single focused section.
  const focusedGroup = useMemo(() => {
    if (listDay === "all") return null;
    return (
      upcomingByDay.find((g) => g.key === listDay) ??
      pastByDay.find((g) => g.key === listDay) ??
      null
    );
  }, [listDay, upcomingByDay, pastByDay]);

  // ─── Sub-components ────────────────────────────────────────────────────────

  const ApptRow = ({ a, isPast }: { a: Appt; isPast?: boolean }) => {
    const d = new Date(a.date);
    return (
      <div
        className={cn(
          "flex items-start gap-3 rounded-lg border bg-card p-3 hover:border-primary/40 transition-colors",
          isPast && "opacity-60",
        )}
      >
        {/* Time column on the left so the schedule reads top-to-bottom by time. */}
        <div className="flex-shrink-0 w-16 text-right">
          <div className="text-sm font-bold tabular-nums text-foreground leading-tight">
            {format(d, "h:mm")}
          </div>
          <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
            {format(d, "a")}
          </div>
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-semibold text-foreground truncate">
              {a.leadName || "Unnamed lead"}
            </p>
            {(a.reminderSent24h || a.reminderSent1h) && (
              <span className="text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded">
                Reminded
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-0.5">
            <Phone className="w-3 h-3" />
            <span className="truncate">{a.phone || "No phone"}</span>
          </div>
          {a.address && (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-0.5">
              <MapPin className="w-3 h-3" />
              <span className="truncate">{a.address}</span>
            </div>
          )}
          {a.notes && (
            <p className="text-xs text-muted-foreground mt-1 italic line-clamp-2">
              {a.notes}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          <Link href={`/leads/${a.leadId}`}>
            <a
              className="p-1.5 text-muted-foreground hover:text-foreground transition-colors"
              title="Open lead"
            >
              <LinkIcon className="w-4 h-4" />
            </a>
          </Link>
          {!isPast && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-destructive"
              onClick={() => cancel(a.id)}
              disabled={deleteMut.isPending}
              title="Cancel appointment"
            >
              <Trash2 className="w-4 h-4" />
            </Button>
          )}
        </div>
      </div>
    );
  };

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6">
      <div className="mb-4 flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-bold text-foreground">Appointments</h1>
          <p className="text-sm text-muted-foreground">
            {upcoming.length} upcoming
            {past.length > 0 && ` · ${past.length} past`}
          </p>
        </div>
        {/* View toggle — calendar grid vs flat list. */}
        <div className="inline-flex rounded-lg border bg-card p-0.5">
          <button
            type="button"
            onClick={() => setView("calendar")}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors",
              view === "calendar"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
            data-testid="view-calendar"
          >
            <LayoutGrid className="w-3.5 h-3.5" /> Calendar
          </button>
          <button
            type="button"
            onClick={() => setView("list")}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors",
              view === "list"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
            data-testid="view-list"
          >
            <ListIcon className="w-3.5 h-3.5" /> List
          </button>
        </div>
      </div>

      <GoogleCalendarBanner />

      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground text-sm">
          Loading...
        </div>
      ) : appts.length === 0 ? (
        <div className="text-center py-16">
          <CalendarIcon className="w-12 h-12 text-muted-foreground/30 mx-auto mb-3" />
          <p className="text-muted-foreground text-sm">No appointments yet</p>
          <p className="text-xs text-muted-foreground mt-1">
            Schedule appointments from a lead's detail page
          </p>
        </div>
      ) : view === "calendar" ? (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-4">
          {/* Month grid */}
          <div className="bg-card border rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b">
              <h2 className="text-base font-semibold text-foreground">
                {format(cursor, "MMMM yyyy")}
              </h2>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2"
                  onClick={() => {
                    const t = startOfDay(new Date());
                    setCursor(startOfMonth(t));
                    setSelectedDay(t);
                  }}
                  data-testid="cal-today"
                >
                  Today
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setCursor((c) => addMonths(c, -1))}
                  data-testid="cal-prev"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setCursor((c) => addMonths(c, 1))}
                  data-testid="cal-next"
                  aria-label="Next month"
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
            {/* Weekday header */}
            <div className="grid grid-cols-7 border-b bg-muted/30">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                <div
                  key={d}
                  className="px-2 py-1.5 text-[11px] font-semibold text-muted-foreground text-center uppercase tracking-wide"
                >
                  {d}
                </div>
              ))}
            </div>
            {/* Day cells */}
            <div className="grid grid-cols-7">
              {gridDays.map((day) => {
                const key = format(day, "yyyy-MM-dd");
                const dayAppts = byDay.get(key) ?? [];
                const inMonth = isSameMonth(day, cursor);
                const isSel = isSameDay(day, selectedDay);
                const isTod = isToday(day);
                return (
                  <button
                    type="button"
                    key={key}
                    onClick={() => setSelectedDay(startOfDay(day))}
                    className={cn(
                      "min-h-[88px] sm:min-h-[104px] border-b border-r p-1.5 text-left flex flex-col gap-1 transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40 focus:relative",
                      inMonth ? "bg-card" : "bg-muted/20",
                      isSel && "ring-2 ring-primary ring-inset relative z-10",
                      !isSel && "hover:bg-muted/40",
                    )}
                    data-testid={`cal-day-${key}`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={cn(
                          "text-xs font-semibold tabular-nums w-6 h-6 flex items-center justify-center rounded-full",
                          isTod && "bg-primary text-primary-foreground",
                          !isTod && !inMonth && "text-muted-foreground/50",
                          !isTod && inMonth && "text-foreground",
                        )}
                      >
                        {format(day, "d")}
                      </span>
                      {dayAppts.length > 0 && (
                        <span className="text-[10px] text-muted-foreground tabular-nums">
                          {dayAppts.length}
                        </span>
                      )}
                    </div>
                    <div className="flex-1 flex flex-col gap-0.5 overflow-hidden">
                      {dayAppts.slice(0, 2).map((a) => (
                        <div
                          key={a.id}
                          className="text-[10px] leading-tight rounded px-1 py-0.5 bg-primary/10 text-primary truncate"
                          title={`${format(new Date(a.date), "h:mm a")} ${a.leadName}`}
                        >
                          <span className="font-semibold tabular-nums">
                            {format(new Date(a.date), "h:mm")}
                          </span>{" "}
                          {a.leadName || "Lead"}
                        </div>
                      ))}
                      {dayAppts.length > 2 && (
                        <div className="text-[10px] text-muted-foreground px-1">
                          +{dayAppts.length - 2} more
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected-day schedule */}
          <div className="bg-card border rounded-xl p-4 lg:sticky lg:top-4 lg:self-start lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
            <div className="flex items-baseline justify-between mb-3">
              <h3 className="text-sm font-semibold text-foreground">
                {format(selectedDay, "EEEE, MMM d")}
              </h3>
              <span className="text-xs text-muted-foreground">
                {selectedAppts.length}{" "}
                {selectedAppts.length === 1 ? "appt" : "appts"}
              </span>
            </div>
            {selectedAppts.length === 0 ? (
              <div className="text-center py-8 text-xs text-muted-foreground">
                <Clock className="w-8 h-8 text-muted-foreground/30 mx-auto mb-2" />
                Nothing scheduled
              </div>
            ) : (
              <div className="space-y-2">
                {selectedAppts.map((a) => (
                  <ApptRow
                    key={a.id}
                    a={a}
                    isPast={new Date(a.date) < now}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        // List view — a horizontal strip of day chips at the top lets
        // the agent jump to a single day; "All" falls back to the
        // full grouped view (Upcoming / Past sections).
        <div className="space-y-5">
          {/* Day chip strip — horizontally scrollable on narrow screens. */}
          <div className="-mx-4 sm:mx-0 px-4 sm:px-0 overflow-x-auto">
            <div className="flex items-center gap-2 pb-1 min-w-max">
              <button
                type="button"
                onClick={() => setListDay("all")}
                className={cn(
                  "px-3 py-1.5 rounded-full text-xs font-medium border transition-colors whitespace-nowrap",
                  listDay === "all"
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-muted-foreground hover:text-foreground border-border",
                )}
                data-testid="list-day-all"
              >
                All
              </button>
              {listDayChips.map((c) => {
                const active = listDay === c.key;
                return (
                  <button
                    type="button"
                    key={c.key}
                    onClick={() => setListDay(c.key)}
                    className={cn(
                      "px-3 py-1.5 rounded-full text-xs font-medium border transition-colors whitespace-nowrap flex items-center gap-1.5",
                      active
                        ? "bg-primary text-primary-foreground border-primary"
                        : c.isPast
                        ? "bg-card text-muted-foreground/80 hover:text-foreground border-border"
                        : "bg-card text-foreground hover:border-primary/40 border-border",
                    )}
                    data-testid={`list-day-${c.key}`}
                  >
                    <span>{c.short}</span>
                    <span
                      className={cn(
                        "text-[10px] tabular-nums px-1.5 rounded-full",
                        active
                          ? "bg-primary-foreground/20 text-primary-foreground"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {c.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {focusedGroup ? (
            <div>
              <div className="flex items-baseline justify-between mb-3">
                <h2 className="text-base font-semibold text-foreground">
                  {focusedGroup.label}
                </h2>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {focusedGroup.items.length}{" "}
                  {focusedGroup.items.length === 1 ? "appt" : "appts"}
                </span>
              </div>
              <div className="space-y-2">
                {focusedGroup.items.map((a) => (
                  <ApptRow
                    key={a.id}
                    a={a}
                    isPast={new Date(a.date) < now}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-8">
              {upcomingByDay.length > 0 && (
            <div>
              <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">
                Upcoming
              </h2>
              <div className="space-y-5">
                {upcomingByDay.map((g) => (
                  <div key={g.key}>
                    <div className="flex items-baseline justify-between mb-2">
                      <h3 className="text-sm font-semibold text-foreground">
                        {g.label}
                      </h3>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {g.items.length}{" "}
                        {g.items.length === 1 ? "appt" : "appts"}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {g.items.map((a) => (
                        <ApptRow key={a.id} a={a} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {pastByDay.length > 0 && (
            <div>
              <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">
                Past
              </h2>
              <div className="space-y-5">
                {pastByDay.map((g) => (
                  <div key={g.key}>
                    <div className="flex items-baseline justify-between mb-2">
                      <h3 className="text-sm font-semibold text-foreground">
                        {g.label}
                      </h3>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {g.items.length}{" "}
                        {g.items.length === 1 ? "appt" : "appts"}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {g.items.map((a) => (
                        <ApptRow key={a.id} a={a} isPast />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
