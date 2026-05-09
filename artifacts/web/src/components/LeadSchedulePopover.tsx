import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, BellRing, CalendarClock } from "lucide-react";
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
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import { createLeadTask } from "@/lib/api-lead-tasks";

const NOTIFY_OPTIONS = [
  { value: "0", label: "At due time" },
  { value: "5", label: "5 min before" },
  { value: "15", label: "15 min before" },
  { value: "30", label: "30 min before" },
  { value: "60", label: "1 hour before" },
  { value: "240", label: "4 hours before" },
  { value: "1440", label: "1 day before" },
];

function defaultDueLocal(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() + 60 - (d.getMinutes() % 30));
  d.setSeconds(0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type Mode = "menu" | "reminder";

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
  const [mode, setMode] = useState<Mode>("menu");
  const [title, setTitle] = useState("");
  const [dueLocal, setDueLocal] = useState(defaultDueLocal);
  const [notifyMin, setNotifyMin] = useState("15");

  const createMut = useMutation({
    mutationFn: () =>
      createLeadTask(leadId, {
        title: title.trim(),
        dueAt: new Date(dueLocal).toISOString(),
        notifyMinutesBefore: Number(notifyMin),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["lead-tasks", leadId] });
      setTitle("");
      setDueLocal(defaultDueLocal());
      setNotifyMin("15");
      setMode("menu");
      setOpen(false);
      toast({ title: "Reminder set" });
    },
    onError: () => toast({ title: "Failed to create reminder", variant: "destructive" }),
  });

  const canSubmit = title.trim().length > 0 && dueLocal && !createMut.isPending;

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setMode("menu");
      }}
    >
      <PopoverTrigger asChild>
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
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-3">
        {mode === "menu" && (
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground px-1 pb-1">
              Schedule
            </p>
            <button
              type="button"
              onClick={() => setMode("reminder")}
              className="w-full flex items-start gap-3 rounded-md px-2 py-2 hover:bg-muted text-left"
              data-testid="button-mode-reminder"
            >
              <BellRing className="w-4 h-4 mt-0.5 text-primary flex-shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">Follow-up reminder</p>
                <p className="text-[11px] text-muted-foreground">
                  Get pinged in-app at the time you choose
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

        {mode === "reminder" && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-primary" />
              <p className="text-sm font-semibold text-foreground">New reminder</p>
            </div>
            <div>
              <Label className="text-[11px] text-muted-foreground mb-1 block">
                What's the follow-up?
              </Label>
              <Input
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Call back about quote"
                data-testid="input-followup-title"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-[11px] text-muted-foreground mb-1 block">When</Label>
                <Input
                  type="datetime-local"
                  value={dueLocal}
                  onChange={(e) => setDueLocal(e.target.value)}
                  data-testid="input-followup-due"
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
            </div>
            <div className="flex justify-between gap-2 pt-1">
              <Button size="sm" variant="ghost" onClick={() => setMode("menu")}>
                Back
              </Button>
              <Button
                size="sm"
                disabled={!canSubmit}
                onClick={() => createMut.mutate()}
                data-testid="button-save-followup"
              >
                {createMut.isPending ? "Saving…" : "Save reminder"}
              </Button>
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
