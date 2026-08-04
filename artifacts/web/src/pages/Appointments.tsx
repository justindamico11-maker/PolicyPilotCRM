import { useEffect, useMemo, useState } from "react";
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
  Pencil,
  Video,
  ExternalLink,
  Check,
  Plus,
} from "lucide-react";
import {
  addDays,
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
  useCreateAppointment,
  useListLeads,
  useDeleteAppointment,
  useUpdateAppointment,
  type AppointmentReminder,
} from "@workspace/api-client-react";
import { GoogleCalendarBanner } from "@/components/GoogleCalendarBanner";
import CopyButton from "@/components/CopyButton";
import { DatePicker, TimePicker } from "@/components/DatePicker";
import { cn } from "@/lib/utils";
import { useSelectedDay, setSelectedDay as setSelectedDayShared } from "@/lib/calendar-shared";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type Appt = AppointmentReminder;

export default function AppointmentsPage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: appts = [], isLoading } = useListAppointments({
    query: {
      queryKey: getListAppointmentsQueryKey(),
      // Re-fetch every 30 s so events synced from Google Calendar appear
      // automatically without a manual page reload.
      refetchInterval: 30_000,
      refetchOnWindowFocus: true,
    },
  });
  const deleteMut = useDeleteAppointment();
  const updateMut = useUpdateAppointment();
  const createMut = useCreateAppointment();
  // Lightweight lead list for the "+ New" picker. Already cached if
  // the user has visited the Pipeline page recently.
  const { data: leads = [] } = useListLeads();

  // ─── Create dialog (tasks + lead-linked appointments) ─────────
  // `createKind` decides which fields render. "appointment" requires
  // a lead; "task" is a free-form calendar event (huddles, breaks,
  // training blocks, etc.) and just needs a title.
  const [createOpen, setCreateOpen] = useState(false);
  const [createKind, setCreateKind] = useState<"appointment" | "task">("appointment");
  const [createTitle, setCreateTitle] = useState("");
  const [createLeadId, setCreateLeadId] = useState("");
  const [createDate, setCreateDate] = useState("");
  const [createTime, setCreateTime] = useState("");
  const [createAddress, setCreateAddress] = useState("");
  const [createNotes, setCreateNotes] = useState("");
  const [createMeetingLink, setCreateMeetingLink] = useState("");
  const [createAgentPhone, setCreateAgentPhone] = useState("");
  const openCreate = (kind: "appointment" | "task" = "appointment", day?: Date) => {
    setCreateKind(kind);
    setCreateTitle("");
    setCreateLeadId("");
    setCreateAddress("");
    setCreateNotes("");
    setCreateMeetingLink("");
    setCreateAgentPhone("");
    const d = day ?? selectedDay ?? new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    setCreateDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
    setCreateTime("09:00");
    setCreateOpen(true);
  };
  const submitCreate = () => {
    if (!createDate || !createTime) {
      toast({ title: "Pick a date and time", variant: "destructive" });
      return;
    }
    let leadId = "";
    let leadName = createTitle.trim();
    let phone = "";
    let address = createAddress.trim();
    if (createKind === "appointment") {
      if (!createLeadId) {
        toast({ title: "Pick a lead for this appointment", variant: "destructive" });
        return;
      }
      const lead = leads.find((l) => l.id === createLeadId);
      if (lead) {
        leadId = lead.id;
        leadName = lead.name;
        phone = lead.phone ?? "";
        if (!address) address = lead.address ?? "";
      }
    }
    if (!leadName) {
      toast({ title: "Add a title for this task", variant: "destructive" });
      return;
    }
    const isoDate = new Date(`${createDate}T${createTime}`).toISOString();
    createMut.mutate(
      {
        data: {
          id: crypto.randomUUID(),
          leadId,
          leadName,
          phone,
          address,
          date: isoDate,
          notes: createNotes,
          meetingLink: createMeetingLink,
          // agentPhone is required by the API for SMS reminders. For
          // tasks the user can leave it blank — fall back to a single
          // space so backend validation passes without sending real
          // reminders to anyone.
          agentPhone: createAgentPhone.trim() || " ",
        },
      } as any,
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getListAppointmentsQueryKey() });
          toast({ title: createKind === "task" ? "Task added" : "Appointment scheduled" });
          setCreateOpen(false);
        },
        onError: () =>
          toast({ title: "Couldn't add to calendar", variant: "destructive" }),
      },
    );
  };

  // Tasks vs client appointments: anything pulled in from Google
  // Calendar that isn't tied to a CRM lead (huddles, dialing blocks,
  // breaks, etc.) lands with an empty `leadId`. Treat those as
  // "tasks" so we can color them differently and hide lead-only
  // affordances (phone editor, "Open lead", "Text in CRM").
  const isTask = (a: Pick<Appt, "leadId">) => !a.leadId;

  // Color-code appointments by category, mirroring the user's
  // Google-Calendar color scheme. We detect the category from the
  // event title (case-insensitive keyword match). Order matters —
  // "unsold follow up" must win over plain "unsold". Falls back to
  // "client" for lead-linked appts, "task" for everything else.
  type CategoryKey =
    | "no_show"        // grape / purple
    | "unsold_followup" // flamingo / pink
    | "sold"           // yellow / banana
    | "not_interested" // orange / tangerine
    | "unsold"         // tomato / red
    | "business"       // blue / blueberry
    | "personal"       // granite / gray
    | "client"         // default for lead appts
    | "task";          // default for non-lead events
  type CategoryStyle = {
    label: string;
    chip: string;     // calendar-grid pill bg + text + border
    badge: string;    // small pill badge (list row + dialog)
    swatch: string;   // legend dot bg color
  };
  const CATEGORY_STYLES: Record<CategoryKey, CategoryStyle> = {
    no_show:         { label: "No show",         chip: "bg-purple-200 text-purple-900 border-purple-500 dark:bg-purple-950/60 dark:text-purple-200",        badge: "bg-purple-100 text-purple-800 dark:bg-purple-950/40 dark:text-purple-300",        swatch: "bg-purple-500" },
    unsold_followup: { label: "Unsold follow-up",chip: "bg-pink-200 text-pink-900 border-pink-500 dark:bg-pink-950/60 dark:text-pink-200",                 badge: "bg-pink-100 text-pink-800 dark:bg-pink-950/40 dark:text-pink-300",                 swatch: "bg-pink-400" },
    sold:            { label: "Sold",             chip: "bg-yellow-200 text-yellow-900 border-yellow-500 dark:bg-yellow-950/60 dark:text-yellow-200",       badge: "bg-yellow-100 text-yellow-800 dark:bg-yellow-950/40 dark:text-yellow-300",         swatch: "bg-yellow-400" },
    not_interested:  { label: "Not interested",  chip: "bg-orange-200 text-orange-900 border-orange-500 dark:bg-orange-950/60 dark:text-orange-200",       badge: "bg-orange-100 text-orange-800 dark:bg-orange-950/40 dark:text-orange-300",         swatch: "bg-orange-500" },
    unsold:          { label: "Unsold",           chip: "bg-red-200 text-red-900 border-red-500 dark:bg-red-950/60 dark:text-red-200",                     badge: "bg-red-100 text-red-800 dark:bg-red-950/40 dark:text-red-300",                     swatch: "bg-red-500" },
    business:        { label: "Business meeting",chip: "bg-blue-200 text-blue-900 border-blue-500 dark:bg-blue-950/60 dark:text-blue-200",                 badge: "bg-blue-100 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300",                 swatch: "bg-blue-500" },
    personal:        { label: "Personal time",   chip: "bg-slate-300 text-slate-900 border-slate-500 dark:bg-slate-800 dark:text-slate-200",               badge: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-300",                swatch: "bg-slate-500" },
    client:          { label: "Client",           chip: "bg-primary text-primary-foreground border-primary",                                                 badge: "bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300",                     swatch: "bg-primary" },
    task:            { label: "Task",             chip: "bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200 border-amber-500",            badge: "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",             swatch: "bg-amber-400" },
  };
  const categorize = (a: Pick<Appt, "leadId" | "leadName" | "notes">): CategoryKey => {
    const hay = `${a.leadName ?? ""} ${a.notes ?? ""}`.toLowerCase();
    if (/\bno[\s-]?show\b/.test(hay)) return "no_show";
    if (/\bunsold\b.*\b(follow[\s-]?up|f\/u|fu)\b/.test(hay)) return "unsold_followup";
    if (/\bnot[\s-]?interested\b/.test(hay)) return "not_interested";
    if (/\bsold\b/.test(hay)) return "sold";
    if (/\bunsold\b/.test(hay)) return "unsold";
    if (/\bpersonal\b|\bbreak\b|\blunch\b|\bpto\b|\boff\b/.test(hay)) return "personal";
    if (/\bmeeting\b|\bhuddle\b|\btraining\b|\bbusiness\b|\bteam\b|\bdial(ing)?\b/.test(hay)) return "business";
    return isTask(a) ? "task" : "client";
  };

  // Detail dialog: clicking an appointment (in either the calendar
  // grid or the side list) opens a read-only summary with quick
  // actions (call / text / open lead / edit / mark done / cancel).
  const [viewing, setViewing] = useState<Appt | null>(null);
  // Inline phone editor inside the detail dialog. We keep a draft
  // buffer so the user can tweak the number and either commit (blur or
  // Save) or revert (Cancel) without going through the full Edit dialog.
  const [phoneDraft, setPhoneDraft] = useState("");
  // Reset the draft whenever the dialog opens (or switches appts) so
  // it always reflects the persisted value, never a stale buffer.
  useEffect(() => {
    setPhoneDraft(viewing?.phone ?? "");
  }, [viewing?.id, viewing?.phone]);
  const phoneDirty = !!viewing && phoneDraft.trim() !== (viewing.phone ?? "").trim();
  const savePhone = () => {
    if (!viewing || !phoneDirty) return;
    const next = phoneDraft.trim();
    updateMut.mutate(
      { id: viewing.id, data: { phone: next } },
      {
        onSuccess: (updated) => {
          // Mirror the saved value back into both the dialog state
          // and the cached list so reopening shows the latest number.
          setViewing(updated as Appt);
          qc.invalidateQueries({ queryKey: getListAppointmentsQueryKey() });
          toast({ title: "Phone updated" });
        },
        onError: () => toast({ title: "Failed to update phone", variant: "destructive" }),
      },
    );
  };

  // Edit dialog state. `editing` doubles as the open flag; while it
  // is non-null we render the controlled form bound to these fields.
  const [editing, setEditing] = useState<Appt | null>(null);
  const [editDateOnly, setEditDateOnly] = useState("");
  const [editTimeOnly, setEditTimeOnly] = useState("");
  const editDate = editDateOnly && editTimeOnly ? `${editDateOnly}T${editTimeOnly}` : "";
  const [editAddress, setEditAddress] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editMeetingLink, setEditMeetingLink] = useState("");
  const [editAgentPhone, setEditAgentPhone] = useState("");

  const openEdit = (a: Appt) => {
    setEditing(a);
    const d = new Date(a.date);
    const pad = (n: number) => String(n).padStart(2, "0");
    if (!isNaN(d.getTime())) {
      setEditDateOnly(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
      // Round to nearest 30-min slot for the picker
      const rawMinutes = d.getMinutes();
      const roundedMinutes = rawMinutes < 15 ? 0 : rawMinutes < 45 ? 30 : 0;
      const roundedHour = rawMinutes >= 45 ? (d.getHours() + 1) % 24 : d.getHours();
      setEditTimeOnly(`${pad(roundedHour)}:${pad(roundedMinutes)}`);
    } else {
      setEditDateOnly("");
      setEditTimeOnly("");
    }
    setEditAddress(a.address ?? "");
    setEditNotes(a.notes ?? "");
    setEditMeetingLink(a.meetingLink ?? "");
    setEditAgentPhone(a.agentPhone ?? "");
  };

  // Flip the completed state. Optimistic invalidate keeps the UI
  // responsive — the server's PATCH stamps/clears completedAt and
  // returns the canonical row.
  const toggleComplete = (a: Appt) => {
    const next = !a.completedAt;
    updateMut.mutate(
      { id: a.id, data: { completed: next } } as any,
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getListAppointmentsQueryKey() });
        },
        onError: () =>
          toast({
            title: next ? "Couldn't mark complete" : "Couldn't reopen",
            variant: "destructive",
          }),
      },
    );
  };

  const saveEdit = () => {
    if (!editing) return;
    updateMut.mutate(
      {
        id: editing.id,
        data: {
          // Convert local datetime back to ISO so the server stores
          // a timezone-anchored value.
          date: editDate ? new Date(editDate).toISOString() : editing.date,
          address: editAddress,
          notes: editNotes,
          meetingLink: editMeetingLink,
          agentPhone: editAgentPhone,
        },
      } as any,
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getListAppointmentsQueryKey() });
          toast({ title: "Appointment updated" });
          setEditing(null);
        },
        onError: () =>
          toast({ title: "Failed to update", variant: "destructive" }),
      },
    );
  };

  // Calendar view modes mirror Google Calendar's: Day (hourly grid),
  // Week (7-column overview), Month (full grid), List (grouped feed).
  const [view, setView] = useState<"day" | "week" | "month" | "list">("month");
  // "Appointments" pill in the header opens a modal listing every client
  // appointment regardless of date — handy when the agent knows who but
  // not when. Tasks are excluded from this list.
  const [allOpen, setAllOpen] = useState(false);
  const [cursor, setCursor] = useState<Date>(() => startOfMonth(new Date()));
  // Selected day is shared with the sidebar via a tiny external store
  // so the "Selected day" tile in Layout stays in sync with the
  // calendar's day cursor.
  const selectedDay = useSelectedDay();
  const setSelectedDay = (d: Date) => setSelectedDayShared(d);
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
    const done = !!a.completedAt;
    return (
      <div
        className={cn(
          "flex items-start gap-3 rounded-lg border bg-card p-3 hover:border-primary/40 transition-colors cursor-pointer",
          isPast && !done && "opacity-60",
          done && "bg-muted/30 border-emerald-200",
        )}
        onClick={() => setViewing(a)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setViewing(a);
          }
        }}
        data-testid={`appt-row-${a.id}`}
      >
        {/* Tick circle — click to mark the appointment complete /
            reopen it. Sits before the time column so it reads like a
            todo-list checkbox. */}
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); toggleComplete(a); }}
          disabled={updateMut.isPending}
          aria-pressed={done}
          aria-label={done ? "Mark as not done" : "Mark as complete"}
          title={done ? "Mark as not done" : "Mark as complete"}
          className={cn(
            "mt-0.5 flex-shrink-0 w-5 h-5 rounded-full border flex items-center justify-center transition-colors",
            done
              ? "bg-emerald-500 border-emerald-500 text-white hover:bg-emerald-600"
              : "border-muted-foreground/40 text-transparent hover:border-emerald-500 hover:text-emerald-500",
          )}
          data-testid={`appt-toggle-${a.id}`}
        >
          <Check className="w-3 h-3" strokeWidth={3} />
        </button>
        {/* Time column on the left so the schedule reads top-to-bottom by time. */}
        <div className="flex-shrink-0 w-16 text-right">
          <div
            className={cn(
              "text-sm font-bold tabular-nums leading-tight",
              done ? "text-muted-foreground line-through" : "text-foreground",
            )}
          >
            {format(d, "h:mm")}
          </div>
          <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
            {format(d, "a")}
          </div>
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p
              className={cn(
                "font-semibold truncate",
                done ? "text-muted-foreground line-through" : "text-foreground",
              )}
            >
              {a.leadName || "Unnamed lead"}
            </p>
            {(() => {
              const cat = categorize(a);
              const s = CATEGORY_STYLES[cat];
              return (
                <span
                  className={cn("text-[10px] px-1.5 py-0.5 rounded", s.badge)}
                  title={isTask(a) ? "Calendar task" : "Client appointment"}
                >
                  {s.label}
                </span>
              );
            })()}
            {done && (
              <span className="text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded">
                Done
              </span>
            )}
            {!done && (a.reminderSent24h || a.reminderSent1h) && (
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
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-0.5 min-w-0">
              <MapPin className="w-3 h-3 shrink-0" />
              <span className="truncate min-w-0 flex-1">{a.address}</span>
            </div>
          )}
          {a.meetingLink && (
            <a
              href={a.meetingLink}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline mt-0.5 max-w-full"
              title={a.meetingLink}
            >
              <Video className="w-3 h-3 flex-shrink-0" />
              <span className="truncate">Join meeting</span>
              <ExternalLink className="w-3 h-3 flex-shrink-0 opacity-60" />
            </a>
          )}
          {a.notes && (
            <p className="text-xs text-muted-foreground mt-1 italic line-clamp-2">
              {a.notes}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
          {!isTask(a) && (
            <Link href={`/leads/${a.leadId}`}>
              <a
                className="p-1.5 text-muted-foreground hover:text-foreground transition-colors"
                title="Open lead"
              >
                <LinkIcon className="w-4 h-4" />
              </a>
            </Link>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:text-foreground"
            onClick={() => openEdit(a)}
            title="Edit appointment"
            data-testid={`appt-edit-${a.id}`}
          >
            <Pencil className="w-4 h-4" />
          </Button>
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
    <div className="w-full px-4 sm:px-6 lg:px-8 py-6">
      <div className="mb-4 flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <div>
            <h1 className="text-xl font-bold text-foreground">Google Calendar</h1>
            <p className="text-sm text-muted-foreground">
              {upcoming.length} upcoming
              {past.length > 0 && ` · ${past.length} past`}
            </p>
          </div>
          {/* Tiny "signed in to Google Calendar" chip — null when not
              connected; the full Connect banner renders below instead. */}
          <GoogleCalendarBanner variant="chip" />
        </div>
        <div className="flex items-center gap-2 flex-wrap">
        {/* Add to calendar — opens a single dialog that toggles between
            "Appointment" (lead-linked) and "Task" (free-form event). */}
        <Button
          size="sm"
          onClick={() => openCreate("appointment")}
          data-testid="btn-add-calendar"
        >
          <Plus className="w-4 h-4 mr-1" /> Add to calendar
        </Button>
        {/* "Appointments" — yellow sibling of "Add to calendar". Opens a
            modal with every client appointment so the agent can find one
            no matter which date it sits on. */}
        <Button
          size="sm"
          onClick={() => setAllOpen(true)}
          className="bg-yellow-400 text-yellow-950 hover:bg-yellow-300 focus-visible:ring-yellow-500"
          data-testid="btn-all-appointments"
        >
          <CalendarIcon className="w-4 h-4 mr-1" /> Appointments
        </Button>
        {/* View toggle — Day / Week / Month / List, like Google Calendar. */}
        <div className="inline-flex rounded-lg border bg-card p-0.5">
          {(["day","week","month","list"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors capitalize",
                view === v
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
              data-testid={`view-${v}`}
            >
              {v}
            </button>
          ))}
        </div>
        </div>
      </div>

      <GoogleCalendarBanner variant="banner" />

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
      ) : view === "day" ? (
        // ─── Day view — hourly time-grid for one day, like GCal ─────
        (() => {
          const HOUR_START = 6;   // first row label (6 AM)
          const HOUR_END = 22;    // last row label (10 PM)
          const ROW_PX = 56;      // pixels per hour
          const dayKey = format(selectedDay, "yyyy-MM-dd");
          const dayAppts = byDay.get(dayKey) ?? [];
          const hours = Array.from({ length: HOUR_END - HOUR_START + 1 }, (_, i) => HOUR_START + i);
          return (
            <div className="flex-1 overflow-x-auto pb-4">
          <div className="min-w-[600px] bg-card border rounded-xl">
              <div className="flex items-center justify-between p-3 border-b">
                <h2 className="text-lg sm:text-xl font-normal">
                  {format(selectedDay, "EEEE, MMMM d, yyyy")}
                </h2>
                <div className="flex items-center gap-1">
                  <Button variant="outline" size="sm" className="h-8 px-3 rounded-full text-xs"
                    onClick={() => { const t = startOfDay(new Date()); setSelectedDay(t); setCursor(startOfMonth(t)); }}
                    data-testid="cal-today"
                  >Today</Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full"
                    onClick={() => { const d = addDays(selectedDay, -1); setSelectedDay(d); setCursor(startOfMonth(d)); }}
                    data-testid="cal-prev" aria-label="Previous day"
                  ><ChevronLeft className="w-4 h-4" /></Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full"
                    onClick={() => { const d = addDays(selectedDay, 1); setSelectedDay(d); setCursor(startOfMonth(d)); }}
                    data-testid="cal-next" aria-label="Next day"
                  ><ChevronRight className="w-4 h-4" /></Button>
                </div>
              </div>
              <div className="relative" style={{ height: `${(HOUR_END - HOUR_START + 1) * ROW_PX}px` }}>
                {/* Hour gridlines + time labels in the gutter. */}
                {hours.map((h, i) => (
                  <div key={h} className="absolute left-0 right-0 flex items-start"
                    style={{ top: `${i * ROW_PX}px`, height: `${ROW_PX}px` }}
                  >
                    <div className="w-16 shrink-0 -translate-y-2 px-2 text-[11px] text-muted-foreground tabular-nums">
                      {format(new Date(2024, 0, 1, h, 0), "h a")}
                    </div>
                    <div className="flex-1 border-t border-border/60 h-full" />
                  </div>
                ))}
                {/* Now-line if viewing today. */}
                {isToday(selectedDay) && (() => {
                  const mins = (now.getHours() - HOUR_START) * 60 + now.getMinutes();
                  if (mins < 0 || mins > (HOUR_END - HOUR_START + 1) * 60) return null;
                  return (
                    <div className="absolute left-16 right-2 z-10 pointer-events-none"
                      style={{ top: `${(mins / 60) * ROW_PX}px` }}
                    >
                      <div className="h-px bg-red-500" />
                      <div className="absolute -left-1 -top-1 w-2 h-2 rounded-full bg-red-500" />
                    </div>
                  );
                })()}
                {/* Event blocks — positioned by start minute, default 30 min height. */}
                <div className="absolute left-16 right-2 top-0 bottom-0">
                  {dayAppts.map((a) => {
                    const ad = new Date(a.date);
                    const mins = (ad.getHours() - HOUR_START) * 60 + ad.getMinutes();
                    if (mins < 0 || mins > (HOUR_END - HOUR_START + 1) * 60) return null;
                    const top = (mins / 60) * ROW_PX;
                    const height = Math.max(28, (30 / 60) * ROW_PX);
                    const cat = categorize(a);
                    const done = !!a.completedAt;
                    return (
                      <button
                        type="button"
                        key={a.id}
                        onClick={() => setViewing(a)}
                        className={cn(
                          "absolute left-0 right-0 rounded-md px-2 py-1 text-left text-[11px] leading-tight border-l-2 hover:ring-1 hover:ring-emerald-400/60 transition-shadow",
                          done
                            ? "bg-emerald-100 text-emerald-700 line-through border-emerald-400"
                            : CATEGORY_STYLES[cat].chip,
                        )}
                        style={{ top: `${top}px`, height: `${height}px` }}
                        data-testid={`day-appt-${a.id}`}
                      >
                        <div className="font-semibold tabular-nums">{format(ad, "h:mma").replace(":00", "").toLowerCase()}</div>
                        <div className="truncate">{a.leadName || "Lead"}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
              {dayAppts.length === 0 && (
                <div className="text-center py-6 text-xs text-muted-foreground border-t">
                  Nothing scheduled
                </div>
              )}
            </div>
            </div>
          );
        })()
      ) : view === "week" ? (
        (() => {
          const weekStart = startOfWeek(selectedDay, { weekStartsOn: 0 });
          const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
          return (
            <div className="flex-1 overflow-x-auto pb-4">
              <div className="min-w-[600px] bg-card border rounded-xl">
                  <div className="flex items-center justify-between p-3 border-b">
                    <h2 className="text-lg sm:text-xl font-normal">
                      {format(weekStart, "MMM d")} – {format(addDays(weekStart, 6), "MMM d, yyyy")}
                    </h2>
                <div className="flex items-center gap-1">
                  <Button variant="outline" size="sm" className="h-8 px-3 rounded-full text-xs"
                    onClick={() => { const t = startOfDay(new Date()); setSelectedDay(t); setCursor(startOfMonth(t)); }}
                    data-testid="cal-today"
                  >Today</Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full"
                    onClick={() => { const d = addDays(selectedDay, -7); setSelectedDay(d); setCursor(startOfMonth(d)); }}
                    data-testid="cal-prev" aria-label="Previous week"
                  ><ChevronLeft className="w-4 h-4" /></Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full"
                    onClick={() => { const d = addDays(selectedDay, 7); setSelectedDay(d); setCursor(startOfMonth(d)); }}
                    data-testid="cal-next" aria-label="Next week"
                  ><ChevronRight className="w-4 h-4" /></Button>
                </div>
              </div>
              <div className="grid grid-cols-7 border-b">
                {weekDays.map((d) => {
                  const isTod = isToday(d);
                  return (
                    <button
                      key={d.toISOString()}
                      type="button"
                      onClick={() => { setSelectedDay(d); setView("day"); }}
                      className="px-2 py-2 text-center hover:bg-accent/50 transition-colors"
                    >
                      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                        {format(d, "EEE")}
                      </div>
                      <div className={cn(
                        "mt-1 inline-flex items-center justify-center w-7 h-7 rounded-full text-sm tabular-nums",
                        isTod && "bg-primary text-primary-foreground font-semibold",
                      )}>
                        {format(d, "d")}
                      </div>
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-7 border-l">
                {weekDays.map((d) => {
                  const dayAppts = byDay.get(format(d, "yyyy-MM-dd")) ?? [];
                  return (
                    <div key={d.toISOString()} className="border-r border-b min-h-[180px] p-1.5 space-y-1">
                      {dayAppts.length === 0 ? (
                        <div className="text-[10px] text-muted-foreground/60 text-center pt-4">—</div>
                      ) : dayAppts.map((a) => {
                        const cat = categorize(a);
                        const done = !!a.completedAt;
                        return (
                          <button
                            type="button"
                            key={a.id}
                            onClick={() => setViewing(a)}
                            className={cn(
                              "w-full text-[10px] leading-tight rounded-sm px-1.5 py-1 truncate text-left border-l-2",
                              done
                                ? "bg-emerald-100 text-emerald-700 line-through border-emerald-400"
                                : CATEGORY_STYLES[cat].chip,
                            )}
                            data-testid={`week-appt-${a.id}`}
                          >
                            <div className="font-semibold tabular-nums">{format(new Date(a.date), "h:mma").replace(":00", "").toLowerCase()}</div>
                            <div className="truncate">{a.leadName || "Lead"}</div>
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
            </div>
          );
        })()
      ) : view === "month" ? (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-4">
          {/* Month grid — styled to feel like Google Calendar:
              minimal chrome, thin shared gridlines, day number in the
              top-left, today as a filled circle, and events rendered
              as compact colored bars. */}
          <div className="bg-card">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xl sm:text-2xl font-normal text-foreground">
                {format(cursor, "MMMM yyyy")}
              </h2>
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 px-3 rounded-full text-xs font-medium"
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
                  className="h-8 w-8 rounded-full"
                  onClick={() => setCursor((c) => addMonths(c, -1))}
                  data-testid="cal-prev"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 rounded-full"
                  onClick={() => setCursor((c) => addMonths(c, 1))}
                  data-testid="cal-next"
                  aria-label="Next month"
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
            {/* Color legend — categories are detected from the event
                title (e.g. "SOLD", "NO SHOW", "Unsold Follow Up") so
                the user can simply name their Google Calendar events
                and pick up the right swatch automatically. */}
            <div className="px-3 pb-2 flex items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground flex-wrap">
              {(["sold","unsold","unsold_followup","not_interested","no_show","business","personal"] as CategoryKey[]).map((k) => (
                <span key={k} className="inline-flex items-center gap-1.5">
                  <span className={cn("inline-block w-2.5 h-2.5 rounded-sm", CATEGORY_STYLES[k].swatch)} />
                  {CATEGORY_STYLES[k].label}
                </span>
              ))}
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-2.5 h-2.5 rounded-sm bg-emerald-300" />
                Done
              </span>
            </div>
            <div className="overflow-x-auto pb-4">
              <div className="min-w-[600px]">
                {/* Weekday header — small, uppercase, no fill, just a thin
                    bottom rule like Google Calendar. */}
                <div className="grid grid-cols-7 border-b">
                  {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                    <div
                      key={d}
                      className="px-2 py-2 text-[11px] font-medium text-muted-foreground text-center uppercase tracking-wider"
                    >
                      {d}
                    </div>
                  ))}
                </div>
                {/* Day cells — shared gridlines via a single outer border
                    plus right/bottom on each cell; we use -mt-px / -ml-px
                    tricks via border-t on the wrapper to avoid doubles. */}
                <div className="grid grid-cols-7 border-l border-t">
                  {gridDays.map((day) => {
                const key = format(day, "yyyy-MM-dd");
                const dayAppts = byDay.get(key) ?? [];
                const inMonth = isSameMonth(day, cursor);
                const isSel = isSameDay(day, selectedDay);
                const isTod = isToday(day);
                return (
                  // Use a div + role=button (not <button>) so we can
                  // nest the per-event toggle buttons inside without
                  // producing nested-interactive HTML.
                  <div
                    role="button"
                    tabIndex={0}
                    key={key}
                    onClick={() => {
                      // Single-click selects; click an already-selected
                      // day again to open the full Day view (matches
                      // GCal's "click again to drill in" behavior).
                      const sd = startOfDay(day);
                      if (isSameDay(sd, selectedDay)) {
                        setView("day");
                      } else {
                        setSelectedDay(sd);
                      }
                    }}
                    onDoubleClick={() => { setSelectedDay(startOfDay(day)); setView("day"); }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        const sd = startOfDay(day);
                        if (isSameDay(sd, selectedDay)) {
                          setView("day");
                        } else {
                          setSelectedDay(sd);
                        }
                      }
                    }}
                    className={cn(
                      "min-h-[110px] sm:min-h-[128px] border-b border-r p-1.5 text-left flex flex-col gap-1 transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40 focus:relative cursor-pointer",
                      !inMonth && "bg-muted/20",
                      isSel ? "bg-primary/5" : "hover:bg-muted/40",
                    )}
                    data-testid={`cal-day-${key}`}
                  >
                    {/* Day number sits in the top-center like GCal,
                        with today rendered as a filled circle. */}
                    <div className="flex justify-center">
                      <span
                        className={cn(
                          "text-xs font-medium tabular-nums w-6 h-6 flex items-center justify-center rounded-full",
                          isTod && "bg-primary text-primary-foreground",
                          !isTod && !inMonth && "text-muted-foreground/50",
                          !isTod && inMonth && "text-foreground",
                        )}
                      >
                        {format(day, "d")}
                      </span>
                    </div>
                    {/* Event bars — colored pills with time prefix.
                        Past events render in muted gray to mirror GCal. */}
                    <div className="flex-1 flex flex-col gap-[2px] overflow-hidden">
                      {dayAppts.slice(0, 3).map((a) => {
                        const past = new Date(a.date) < now;
                        const done = !!a.completedAt;
                        const cat = categorize(a);
                        const catChip = CATEGORY_STYLES[cat].chip;
                        return (
                          <button
                            type="button"
                            key={a.id}
                            onClick={(e) => {
                              // Don't let the click bubble up to the
                              // day cell — clicking the chip should
                              // toggle the appointment, not change
                              // the selected day.
                              e.stopPropagation();
                              setViewing(a);
                            }}
                            title={`${format(new Date(a.date), "h:mm a")} ${a.leadName || "Lead"} · ${CATEGORY_STYLES[cat].label} — click to view`}
                            className={cn(
                              "text-[10px] leading-tight rounded-sm px-1.5 py-[2px] truncate flex items-center gap-1 text-left hover:ring-1 hover:ring-emerald-400/60 transition-shadow border-l-2",
                              done
                                ? "bg-emerald-100 text-emerald-700 line-through border-emerald-400"
                                : past
                                  ? cn(catChip, "opacity-60")
                                  : catChip,
                            )}
                            data-testid={`cal-appt-${a.id}`}
                          >
                            {done && (
                              <Check
                                className="w-2.5 h-2.5 shrink-0"
                                strokeWidth={3}
                              />
                            )}
                            <span className="font-semibold tabular-nums shrink-0">
                              {format(new Date(a.date), "h:mma")
                                .replace(":00", "")
                                .toLowerCase()}
                            </span>
                            <span className="truncate">
                              {a.leadName || "Lead"}
                            </span>
                          </button>
                        );
                      })}
                      {dayAppts.length > 3 && (
                        <div className="text-[10px] font-medium text-muted-foreground px-1.5">
                          {dayAppts.length - 3} more
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            </div>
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

          {/* ─── Client appointments ────────────────────────────────
              A focused section, below the main list, that filters out
              free-form tasks (huddles, breaks, etc.) and shows only
              lead-linked client appointments. Hidden when there are
              none so the list view doesn't grow an empty footer. */}
          {(() => {
            const clientAppts = appts.filter((a) => !!a.leadId);
            if (clientAppts.length === 0) return null;
            const sorted = [...clientAppts].sort(
              (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
            );
            const upcomingClients = sorted.filter((a) => new Date(a.date) >= now);
            const pastClients = sorted
              .filter((a) => new Date(a.date) < now)
              .reverse();
            return (
              <div className="pt-2 border-t" data-testid="section-client-appts">
                <div className="flex items-baseline justify-between mb-3 mt-4">
                  <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                    Client appointments
                  </h2>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {clientAppts.length}{" "}
                    {clientAppts.length === 1 ? "appt" : "appts"}
                  </span>
                </div>
                <div className="space-y-2">
                  {upcomingClients.map((a) => (
                    <ApptRow key={a.id} a={a} />
                  ))}
                  {pastClients.map((a) => (
                    <ApptRow key={a.id} a={a} isPast />
                  ))}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* All-appointments dialog — opened by the yellow "Appointments"
          button in the header. Two grouped sections (Upcoming / Past)
          reuse ApptRow so every row keeps its existing affordances. */}
      <Dialog open={allOpen} onOpenChange={setAllOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>All appointments</DialogTitle>
          </DialogHeader>
          {(() => {
            const apptsOnly = appts.filter((a) => !isTask(a));
            const upcomingAll = apptsOnly
              .filter((a) => new Date(a.date) >= now)
              .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
            const pastAll = apptsOnly
              .filter((a) => new Date(a.date) < now)
              .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
            if (apptsOnly.length === 0) {
              return (
                <div className="text-center py-10 text-sm text-muted-foreground" data-testid="all-empty">
                  No appointments scheduled yet.
                </div>
              );
            }
            return (
              <div className="max-h-[70vh] overflow-y-auto pr-1 space-y-6" data-testid="all-appointments-list">
                {upcomingAll.length > 0 && (
                  <section>
                    <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                      Upcoming · {upcomingAll.length}
                    </h2>
                    <div className="space-y-2">
                      {upcomingAll.map((a) => (
                        <ApptRow key={a.id} a={a} />
                      ))}
                    </div>
                  </section>
                )}
                {pastAll.length > 0 && (
                  <section>
                    <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                      Past · {pastAll.length}
                    </h2>
                    <div className="space-y-2">
                      {pastAll.map((a) => (
                        <ApptRow key={a.id} a={a} isPast />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Create dialog — single entry point for both lead-linked
          appointments and standalone tasks. Toggle at the top swaps
          which fields render. */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add to calendar</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {/* Type toggle: client appointment vs free-form task. */}
            <div className="inline-flex rounded-lg border bg-card p-0.5 w-full">
              <button
                type="button"
                onClick={() => setCreateKind("appointment")}
                className={cn(
                  "flex-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors",
                  createKind === "appointment"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
                data-testid="create-kind-appt"
              >
                Client appointment
              </button>
              <button
                type="button"
                onClick={() => setCreateKind("task")}
                className={cn(
                  "flex-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors",
                  createKind === "task"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
                data-testid="create-kind-task"
              >
                Task
              </button>
            </div>

            {createKind === "appointment" ? (
              <div>
                <Label className="text-xs">Lead</Label>
                <Select value={createLeadId} onValueChange={setCreateLeadId}>
                  <SelectTrigger data-testid="select-lead">
                    <SelectValue placeholder="Pick a lead…" />
                  </SelectTrigger>
                  <SelectContent>
                    {leads.length === 0 ? (
                      <div className="px-2 py-1.5 text-xs text-muted-foreground">
                        No leads yet
                      </div>
                    ) : (
                      leads.map((l) => (
                        <SelectItem key={l.id} value={l.id}>
                          {l.name} {l.phone ? `· ${l.phone}` : ""}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div>
                <Label className="text-xs">Title</Label>
                <Input
                  placeholder="e.g. Team huddle, Lunch, Training"
                  value={createTitle}
                  onChange={(e) => setCreateTitle(e.target.value)}
                  data-testid="input-task-title"
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Tip: include keywords like "Sold", "No show", "Personal" to color-code automatically.
                </p>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs">Date</Label>
                <DatePicker
                  value={createDate}
                  onChange={setCreateDate}
                  placeholder="Pick a date"
                  data-testid="input-create-date"
                />
              </div>
              <div>
                <Label className="text-xs">Time</Label>
                <TimePicker
                  value={createTime}
                  onChange={setCreateTime}
                  data-testid="input-create-time"
                />
              </div>
            </div>

            <div>
              <Label className="text-xs">Address (optional)</Label>
              <Input
                placeholder="123 Main St, Springfield"
                value={createAddress}
                onChange={(e) => setCreateAddress(e.target.value)}
              />
            </div>

            <div>
              <Label className="text-xs">Meeting link (optional)</Label>
              <Input
                placeholder="https://meet.google.com/…"
                value={createMeetingLink}
                onChange={(e) => setCreateMeetingLink(e.target.value)}
              />
            </div>

            <div>
              <Label className="text-xs">Notes (optional)</Label>
              <Textarea
                rows={3}
                value={createNotes}
                onChange={(e) => setCreateNotes(e.target.value)}
              />
            </div>

            {createKind === "appointment" && (
              <div>
                <Label className="text-xs">Your phone (for SMS reminders)</Label>
                <Input
                  type="tel"
                  placeholder="+1 555 000 0000"
                  value={createAgentPhone}
                  onChange={(e) => setCreateAgentPhone(e.target.value)}
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={submitCreate}
              disabled={createMut.isPending}
              data-testid="btn-submit-create"
            >
              {createMut.isPending ? "Saving…" : "Add to calendar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Detail dialog — read-only summary + quick actions. Opened by
          clicking a row in the side list or a chip in the calendar grid. */}
      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Appointment details</DialogTitle>
          </DialogHeader>
          {viewing && (() => {
            const v = viewing;
            const d = new Date(v.date);
            const done = !!v.completedAt;
            const past = d < now;
            const phoneDigits = (v.phone ?? "").replace(/[^\d+]/g, "");
            const hasPhone = phoneDigits.length >= 7;
            const task = isTask(v);
            return (
              <div className="space-y-4">
                <div>
                  <p className="text-lg font-semibold text-foreground">
                    {v.leadName || "Unnamed lead"}
                  </p>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {format(d, "EEEE, MMM d · h:mm a")}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(() => {
                      const cat = categorize(v);
                      return (
                        <span className={cn("text-[11px] px-2 py-0.5 rounded-full", CATEGORY_STYLES[cat].badge)}>
                          {CATEGORY_STYLES[cat].label}
                        </span>
                      );
                    })()}
                    {done && (
                      <span className="text-[11px] bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 px-2 py-0.5 rounded-full">
                        Completed
                      </span>
                    )}
                    {!done && past && (
                      <span className="text-[11px] bg-muted text-muted-foreground px-2 py-0.5 rounded-full">
                        Past
                      </span>
                    )}
                    {!done && (v.reminderSent24h || v.reminderSent1h) && (
                      <span className="text-[11px] bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 px-2 py-0.5 rounded-full">
                        Reminded
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-2 text-sm">
                  {!task && (
                  <div>
                    <Label className="text-xs text-muted-foreground mb-1 flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5" /> Phone
                    </Label>
                    <div className="flex items-center gap-2">
                      <Input
                        type="tel"
                        value={phoneDraft}
                        onChange={(e) => setPhoneDraft(e.target.value)}
                        onBlur={savePhone}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            (e.target as HTMLInputElement).blur();
                          } else if (e.key === "Escape") {
                            setPhoneDraft(v.phone ?? "");
                          }
                        }}
                        placeholder="No phone"
                        className="flex-1"
                        data-testid="input-appt-phone"
                      />
                      {hasPhone && (
                        <CopyButton value={v.phone} label="Phone" testId="copy-appt-phone" />
                      )}
                      {hasPhone && (
                        <Button
                          asChild
                          variant="outline"
                          size="icon"
                          className="h-9 w-9 shrink-0"
                          title="Call"
                        >
                          <a
                            href={`tel:${phoneDigits}`}
                            data-testid="appt-detail-call-link"
                          >
                            <Phone className="w-4 h-4" />
                          </a>
                        </Button>
                      )}
                    </div>
                    {phoneDirty && (
                      <div className="mt-1.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                        <span>Unsaved change</span>
                        <button
                          type="button"
                          onClick={savePhone}
                          disabled={updateMut.isPending}
                          className="text-primary font-medium hover:underline disabled:opacity-60"
                          data-testid="save-appt-phone"
                        >
                          {updateMut.isPending ? "Saving…" : "Save"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPhoneDraft(v.phone ?? "")}
                          className="text-muted-foreground hover:text-foreground"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                  )}
                  {v.address && (
                    <div className="flex items-start gap-2 min-w-0">
                      <MapPin className="w-4 h-4 mt-0.5 text-muted-foreground shrink-0" />
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.address)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary hover:underline min-w-0 flex-1 [overflow-wrap:anywhere]"
                      >
                        {v.address}
                      </a>
                    </div>
                  )}
                  {v.meetingLink && (
                    <div className="flex items-start gap-2 min-w-0">
                      <Video className="w-4 h-4 mt-0.5 text-muted-foreground shrink-0" />
                      <a
                        href={v.meetingLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary hover:underline min-w-0 flex-1 [overflow-wrap:anywhere] inline-flex items-baseline gap-1"
                      >
                        <span className="min-w-0 [overflow-wrap:anywhere]">Join meeting</span>
                        <ExternalLink className="w-3 h-3 opacity-60 shrink-0" />
                      </a>
                    </div>
                  )}
                  {v.notes && (
                    <div className="flex items-start gap-2 min-w-0">
                      <Pencil className="w-4 h-4 mt-0.5 text-muted-foreground shrink-0" />
                      <p className="text-foreground whitespace-pre-wrap min-w-0 flex-1 [overflow-wrap:anywhere]">
                        {v.notes}
                      </p>
                    </div>
                  )}
                </div>

                {/* Quick actions: call from device, text/open in CRM,
                    edit, mark complete, cancel. */}
                <div className="grid grid-cols-2 gap-2 pt-2 border-t">
                  {!task && (hasPhone ? (
                    <Button asChild variant="outline" data-testid="appt-detail-call">
                      <a href={`tel:${phoneDigits}`}>
                        <Phone className="w-4 h-4 mr-1.5" /> Call
                      </a>
                    </Button>
                  ) : (
                    <Button variant="outline" disabled>
                      <Phone className="w-4 h-4 mr-1.5" /> Call
                    </Button>
                  ))}
                  {!task && (
                    <Button asChild variant="outline" data-testid="appt-detail-text">
                      <Link href={`/leads/${v.leadId}`}>
                        <a>
                          <LinkIcon className="w-4 h-4 mr-1.5" /> Text in CRM
                        </a>
                      </Link>
                    </Button>
                  )}
                  {!task && (
                    <Button asChild variant="outline" className="col-span-2">
                      <Link href={`/leads/${v.leadId}`}>
                        <a>Open lead profile</a>
                      </Link>
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    onClick={() => { setViewing(null); openEdit(v); }}
                  >
                    <Pencil className="w-4 h-4 mr-1.5" /> Edit
                  </Button>
                  <Button
                    variant={done ? "outline" : "default"}
                    onClick={() => { toggleComplete(v); setViewing(null); }}
                    disabled={updateMut.isPending}
                  >
                    <Check className="w-4 h-4 mr-1.5" />
                    {done ? "Mark not done" : "Mark complete"}
                  </Button>
                  {!past && (
                    <Button
                      variant="ghost"
                      className="col-span-2 text-destructive hover:text-destructive hover:bg-destructive/10"
                      onClick={() => { cancel(v.id); setViewing(null); }}
                      disabled={deleteMut.isPending}
                    >
                      <Trash2 className="w-4 h-4 mr-1.5" /> Cancel appointment
                    </Button>
                  )}
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Edit appointment dialog — controlled by `editing`. */}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit appointment</DialogTitle>
          </DialogHeader>
          {editing && (
            <div className="space-y-3">
              <div className="text-sm text-muted-foreground">
                {editing.leadName || "Unnamed lead"}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-xs text-muted-foreground mb-1 block">Date</Label>
                  <DatePicker
                    value={editDateOnly}
                    onChange={setEditDateOnly}
                    placeholder="Pick a date"
                    data-testid="edit-appt-date"
                  />
                </div>
                <div>
                  <Label className="text-xs text-muted-foreground mb-1 block">Time</Label>
                  <TimePicker
                    value={editTimeOnly}
                    onChange={setEditTimeOnly}
                    data-testid="edit-appt-time"
                  />
                </div>
              </div>
              <div>
                <Label className="text-xs text-muted-foreground mb-1 block">
                  Meeting link
                </Label>
                <Input
                  type="url"
                  placeholder="https://zoom.us/j/... or https://meet.google.com/..."
                  value={editMeetingLink}
                  onChange={(e) => setEditMeetingLink(e.target.value)}
                  data-testid="edit-appt-link"
                />
              </div>
              <div>
                <Label className="text-xs text-muted-foreground mb-1 block">
                  Address
                </Label>
                <Input
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                  placeholder="Optional"
                />
              </div>
              <div>
                <Label className="text-xs text-muted-foreground mb-1 block">
                  Your phone (for reminders)
                </Label>
                <Input
                  value={editAgentPhone}
                  onChange={(e) => setEditAgentPhone(e.target.value)}
                  placeholder="+1 555 000 0000"
                />
              </div>
              <div>
                <Label className="text-xs text-muted-foreground mb-1 block">
                  Notes
                </Label>
                <Textarea
                  rows={3}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Meeting notes..."
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button
              onClick={saveEdit}
              disabled={updateMut.isPending}
              data-testid="edit-appt-save"
            >
              {updateMut.isPending ? "Saving..." : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
