import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarPlus,
  BellRing,
  CalendarClock,
  ChevronLeft,
  Phone,
  MessageSquare,
  Mail,
  Calendar as CalendarIcon,
  X,
} from "lucide-react";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { TimePicker } from "@/components/DatePicker";
import { Dialog, DialogTrigger } from "@/components/ui/dialog";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { createLeadTask, type LeadTaskKind } from "@/lib/api-lead-tasks";
import { searchUsers, type UserProfile } from "@/lib/api-users";

const NOTIFY_OPTIONS = [
  { value: "0", label: "At due time" },
  { value: "5", label: "5 min before" },
  { value: "15", label: "15 min before" },
  { value: "30", label: "30 min before" },
  { value: "60", label: "1 hour before" },
  { value: "240", label: "4 hours before" },
  { value: "1440", label: "1 day before" },
];

const KIND_OPTIONS: Array<{
  value: LeadTaskKind;
  label: string;
  Icon: typeof Phone;
}> = [
  { value: "call", label: "Call", Icon: Phone },
  { value: "text", label: "Text", Icon: MessageSquare },
  { value: "email", label: "Email", Icon: Mail },
  { value: "appointment", label: "Appt", Icon: CalendarIcon },
];

// Time intentionally starts blank so the agent has to deliberately pick
// one before Next unlocks — otherwise it's too easy to accidentally
// accept "right now" as the reminder time on a far-off day.

type Step = "menu" | "calendar" | "details";

/**
 * Calendar button next to the note composer. Opens a stepped popover:
 *   Step 1 ("calendar"): pick a day, then a time.
 *   Step 2 ("details"):  choose what kind of activity (Call / Text / Email
 *                        / Appointment), set a title, pick when you want
 *                        the reminder ping, and optionally tag teammates
 *                        who should also be notified.
 *
 * The "Schedule appointment" shortcut from the original menu is preserved
 * — it just bypasses the reminder flow and opens the standalone Schedule
 * Appointment dialog the parent owns (so Google Calendar push, agent
 * phone, meeting link, etc. all keep working).
 */
export default function LeadSchedulePopover({
  leadId,
  onOpenAppointment,
}: {
  leadId: string;
  onOpenAppointment: () => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("menu");

  // Day + time, picked across steps 1 and 2.
  const [day, setDay] = useState<Date | undefined>(undefined);
  const [time, setTime] = useState<string>("");
  // Ref to the time <select> so we can pull focus to it the instant a day
  // is picked — that way the agent's next click lands directly on time
  // selection without having to scroll or hunt for the dropdown.
  const timeSelectRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (day && !time && step === "calendar") {
      // Defer one frame so the calendar's own focus handler doesn't steal
      // it back after we move the cursor to the time dropdown.
      const id = requestAnimationFrame(() => {
        const sel = timeSelectRef.current?.querySelector("select");
        sel?.focus();
      });
      return () => cancelAnimationFrame(id);
    }
    return undefined;
  }, [day, time, step]);

  // Step 3 form state.
  const [kind, setKind] = useState<LeadTaskKind>("call");
  const [title, setTitle] = useState("");
  const [notifyMin, setNotifyMin] = useState("15");
  const [tagged, setTagged] = useState<UserProfile[]>([]);
  const [teamQuery, setTeamQuery] = useState("");

  // Search teammates whenever the picker is open and the query changes.
  const { data: teamSuggestions = [] } = useQuery<UserProfile[]>({
    queryKey: ["task-notify-search", teamQuery],
    queryFn: () => searchUsers(teamQuery),
    enabled: step === "details",
    staleTime: 10_000,
  });

  // Reset everything when the popover closes so the next open starts clean.
  useEffect(() => {
    if (!open) {
      setStep("menu");
      setDay(undefined);
      setTime("");
      setKind("call");
      setTitle("");
      setNotifyMin("15");
      setTagged([]);
      setTeamQuery("");
    }
  }, [open]);

  const dueAt = (() => {
    if (!day || !time) return null;
    const [hh, mm] = time.split(":").map((n) => Number(n));
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
    const d = new Date(day);
    d.setHours(hh, mm, 0, 0);
    return d;
  })();

  const createMut = useMutation({
    mutationFn: () => {
      if (!dueAt) throw new Error("Pick a date and time first");
      return createLeadTask(leadId, {
        title: title.trim(),
        dueAt: dueAt.toISOString(),
        notifyMinutesBefore: Number(notifyMin),
        kind,
        notifyUserIds: tagged.map((u) => u.id),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["lead-tasks", leadId] });
      toast({
        title: tagged.length > 0 ? `Reminder set · ${tagged.length} tagged` : "Reminder set",
      });
      setOpen(false);
    },
    onError: () => toast({ title: "Couldn't save reminder", variant: "destructive" }),
  });

  const canSave = !!dueAt && title.trim().length > 0 && !createMut.isPending;

  // Filter suggestions to those not already tagged.
  const taggedIds = new Set(tagged.map((u) => u.id));
  const filteredSuggestions = teamSuggestions.filter((u) => !taggedIds.has(u.id));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="self-end h-10 w-10 p-0 bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300 hover:bg-violet-200 dark:hover:bg-violet-900/60 border border-violet-300 dark:border-violet-700"
          aria-label="Schedule a follow-up or appointment"
          data-testid="button-schedule-popover"
        >
          <CalendarPlus className="w-5 h-5" />
        </Button>
      </DialogTrigger>
      {/* Custom content without the dark overlay so the lead profile
          underneath stays visible while the agent picks a day/time. */}
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          className={cn(
            "fixed left-[50%] top-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] sm:max-w-md translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-4 shadow-lg duration-200 sm:rounded-lg",
            "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
          )}
        >
          <DialogPrimitive.Close className="absolute right-3 top-3 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2">
            <X className="h-4 w-4" />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        {step === "menu" && (
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground px-1 pb-1">
              Schedule
            </p>
            <button
              type="button"
              onClick={() => setStep("calendar")}
              className="w-full flex items-start gap-3 rounded-md px-2 py-2 hover:bg-muted text-left"
              data-testid="button-mode-reminder"
            >
              <BellRing className="w-4 h-4 mt-0.5 text-primary flex-shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">Follow-up reminder</p>
                <p className="text-[11px] text-muted-foreground">
                  Pick a day &amp; time, then add details and tag teammates
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenAppointment();
              }}
              className="w-full flex items-start gap-3 rounded-md px-2 py-2 hover:bg-muted text-left"
              data-testid="button-mode-appointment"
            >
              <CalendarClock className="w-4 h-4 mt-0.5 text-primary flex-shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">Schedule appointment</p>
                <p className="text-[11px] text-muted-foreground">
                  Books a meeting and bumps the lead to Appt Set
                </p>
              </div>
            </button>
          </div>
        )}

        {step === "calendar" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setStep("menu")}
                className="h-7 px-2 text-xs"
              >
                <ChevronLeft className="w-3.5 h-3.5 mr-1" />
                Back
              </Button>
              <p className="text-sm font-semibold text-foreground">Pick a day &amp; time</p>
              <div className="w-12" />
            </div>
            {/* Once a day is picked but no time yet, fade and lock the
                calendar so the agent visually understands "you're on the
                time step now." Re-enable the moment a time is selected
                so they can still change their mind about the day. */}
            <div
              className={`rounded-md border border-border w-full transition-opacity [&_table]:w-full [&_.rdp]:w-full [&_.rdp-month]:w-full [&_.rdp-table]:w-full [&_.rdp-cell]:p-0 [&_.rdp-day]:w-full [&_.rdp-day]:h-9 ${
                day && !time ? "opacity-40 pointer-events-none" : ""
              }`}
              aria-disabled={day && !time ? true : undefined}
            >
              <Calendar
                mode="single"
                selected={day}
                onSelect={(d) => {
                  setDay(d ?? undefined);
                  // New day pick => clear any prior time so the agent has
                  // to deliberately re-confirm a time for the new day.
                  setTime("");
                }}
                initialFocus
                className="w-full p-2"
              />
            </div>
            <div
              ref={timeSelectRef}
              className={`flex items-center gap-2 rounded-md p-2 -mx-2 transition-colors ${
                day && !time ? "bg-primary/5 ring-1 ring-primary/40" : ""
              }`}
            >
              <Label className="text-[11px] text-muted-foreground flex-shrink-0">
                Time <span className="text-destructive">*</span>
              </Label>
              <div className="flex-1">
                <TimePicker value={time} onChange={setTime} />
              </div>
            </div>
            <div className="flex justify-between gap-2 pt-1">
              <p className="text-[11px] text-muted-foreground self-center truncate">
                {!day
                  ? "Select a day above"
                  : !time
                    ? "Now pick a time to continue"
                    : `${format(day, "EEE, MMM d")} at ${time}`}
              </p>
              <Button
                size="sm"
                disabled={!day || !time}
                onClick={() => setStep("details")}
                data-testid="button-next-details"
              >
                Next
              </Button>
            </div>
          </div>
        )}

        {step === "details" && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setStep("calendar")}
                className="h-7 px-2 text-xs"
              >
                <ChevronLeft className="w-3.5 h-3.5 mr-1" />
                {dueAt ? format(dueAt, "MMM d, p") : "Back"}
              </Button>
              <p className="text-sm font-semibold text-foreground">Details</p>
              <div className="w-12" />
            </div>

            {/* Activity kind chooser */}
            <div>
              <Label className="text-[11px] text-muted-foreground mb-1 block">Activity</Label>
              <div className="grid grid-cols-4 gap-1">
                {KIND_OPTIONS.map((opt) => {
                  const active = kind === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setKind(opt.value)}
                      data-testid={`kind-${opt.value}`}
                      className={`flex flex-col items-center justify-center gap-0.5 rounded-md border px-1 py-1.5 text-[10px] font-medium transition-colors ${
                        active
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-card text-foreground border-border hover:bg-muted"
                      }`}
                    >
                      <opt.Icon className="w-3.5 h-3.5" />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <Label className="text-[11px] text-muted-foreground mb-1 block">Title</Label>
              <Input
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Call back about quote"
                data-testid="input-followup-title"
              />
            </div>

            <div>
              <Label className="text-[11px] text-muted-foreground mb-1 block">Remind me</Label>
              <Select value={notifyMin} onValueChange={setNotifyMin}>
                <SelectTrigger data-testid="select-followup-notify">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {NOTIFY_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Optional teammate fan-out */}
            <div>
              <Label className="text-[11px] text-muted-foreground mb-1 block">
                Also notify teammates (optional)
              </Label>
              {tagged.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-1.5">
                  {tagged.map((u) => (
                    <span
                      key={u.id}
                      className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary border border-primary/30 px-2 py-0.5 text-[11px] font-medium"
                    >
                      {u.displayName ?? u.firstName ?? "Teammate"}
                      <button
                        type="button"
                        onClick={() => setTagged(tagged.filter((t) => t.id !== u.id))}
                        className="hover:text-destructive"
                        aria-label={`Remove ${u.displayName ?? "teammate"}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <Input
                value={teamQuery}
                onChange={(e) => setTeamQuery(e.target.value)}
                placeholder="Search teammates by name…"
                data-testid="input-notify-search"
              />
              {teamQuery.trim().length > 0 && filteredSuggestions.length > 0 && (
                <div className="mt-1 max-h-32 overflow-y-auto rounded-md border border-border bg-popover shadow-sm">
                  {filteredSuggestions.slice(0, 6).map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        setTagged([...tagged, u]);
                        setTeamQuery("");
                      }}
                      className="w-full text-left px-2 py-1 text-xs hover:bg-muted"
                      data-testid={`add-notify-${u.id}`}
                    >
                      {u.displayName ?? `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() ?? u.id}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-between gap-2 pt-1">
              <Button size="sm" variant="ghost" onClick={() => setStep("calendar")}>
                Back
              </Button>
              <Button
                size="sm"
                disabled={!canSave}
                onClick={() => createMut.mutate()}
                data-testid="button-save-followup"
              >
                {createMut.isPending ? "Saving…" : "Save reminder"}
              </Button>
            </div>
          </div>
        )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </Dialog>
  );
}
