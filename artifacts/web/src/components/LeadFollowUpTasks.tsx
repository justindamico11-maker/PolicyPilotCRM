import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { BellRing, Plus, Check, Trash2, Clock } from "lucide-react";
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
import { useToast } from "@/hooks/use-toast";
import {
  listLeadTasks,
  createLeadTask,
  updateLeadTask,
  deleteLeadTask,
  type LeadTask,
} from "@/lib/api-lead-tasks";

const NOTIFY_OPTIONS = [
  { value: "0", label: "At due time" },
  { value: "5", label: "5 min before" },
  { value: "15", label: "15 min before" },
  { value: "30", label: "30 min before" },
  { value: "60", label: "1 hour before" },
  { value: "240", label: "4 hours before" },
  { value: "1440", label: "1 day before" },
];

function formatDue(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function relativeFromNow(iso: string): { label: string; tone: "future" | "soon" | "past" } {
  const diff = new Date(iso).getTime() - Date.now();
  const min = Math.round(diff / 60_000);
  if (min < -1) {
    const past = Math.abs(min);
    if (past < 60) return { label: `${past} min overdue`, tone: "past" };
    if (past < 1440) return { label: `${Math.round(past / 60)}h overdue`, tone: "past" };
    return { label: `${Math.round(past / 1440)}d overdue`, tone: "past" };
  }
  if (min <= 60) return { label: min <= 0 ? "due now" : `in ${min} min`, tone: "soon" };
  if (min < 1440) return { label: `in ${Math.round(min / 60)}h`, tone: "future" };
  return { label: `in ${Math.round(min / 1440)}d`, tone: "future" };
}

/** Build a YYYY-MM-DDTHH:MM string for the next round half-hour, in the
 *  user's local zone. Used as the default value for the datetime-local
 *  input so the picker doesn't open at 1969 / midnight. */
function defaultDueLocal(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() + 60 - (d.getMinutes() % 30));
  d.setSeconds(0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function LeadFollowUpTasks({ leadId }: { leadId: string }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [composerOpen, setComposerOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [dueLocal, setDueLocal] = useState(defaultDueLocal);
  const [notifyMin, setNotifyMin] = useState("15");

  const { data: tasks = [] } = useQuery({
    queryKey: ["lead-tasks", leadId],
    queryFn: () => listLeadTasks(leadId),
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["lead-tasks", leadId] });
  };

  const createMut = useMutation({
    mutationFn: () =>
      createLeadTask(leadId, {
        title: title.trim(),
        dueAt: new Date(dueLocal).toISOString(),
        notifyMinutesBefore: Number(notifyMin),
      }),
    onSuccess: () => {
      invalidate();
      setTitle("");
      setDueLocal(defaultDueLocal());
      setNotifyMin("15");
      setComposerOpen(false);
      toast({ title: "Reminder set" });
    },
    onError: () => toast({ title: "Failed to create reminder", variant: "destructive" }),
  });

  const toggleMut = useMutation({
    mutationFn: (t: LeadTask) =>
      updateLeadTask(leadId, t.id, { completed: !t.completedAt }),
    onSuccess: invalidate,
  });

  const deleteMut = useMutation({
    mutationFn: (t: LeadTask) => deleteLeadTask(leadId, t.id),
    onSuccess: invalidate,
  });

  const { upcoming, completed } = useMemo(() => {
    const u: LeadTask[] = [];
    const c: LeadTask[] = [];
    for (const t of tasks) (t.completedAt ? c : u).push(t);
    return { upcoming: u, completed: c };
  }, [tasks]);

  const canSubmit = title.trim().length > 0 && dueLocal && !createMut.isPending;

  return (
    <div className="px-5 py-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h3 className="text-sm font-bold uppercase tracking-wide text-foreground flex items-center gap-2">
          <BellRing className="w-4 h-4 text-primary" />
          Follow-Up Reminders
          {upcoming.length > 0 && (
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full border border-border text-muted-foreground normal-case">
              {upcoming.length} upcoming
            </span>
          )}
        </h3>
        {!composerOpen && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => setComposerOpen(true)}
            data-testid="button-add-followup"
          >
            <Plus className="w-3.5 h-3.5 mr-1" />
            Add
          </Button>
        )}
      </div>

      {composerOpen && (
        <div className="rounded-lg border border-border bg-muted/30 p-3 mb-3 space-y-2.5">
          <div>
            <Label className="text-[11px] text-muted-foreground mb-1 block">What's the follow-up?</Label>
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
                    <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setComposerOpen(false);
                setTitle("");
              }}
            >
              Cancel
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

      {tasks.length === 0 && !composerOpen ? (
        <p className="text-xs text-muted-foreground italic">
          No follow-ups yet. Add one to get a notification when it's time.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {upcoming.map((t) => {
            const rel = relativeFromNow(t.dueAt);
            const toneClass =
              rel.tone === "past"
                ? "text-rose-600 dark:text-rose-400"
                : rel.tone === "soon"
                  ? "text-amber-600 dark:text-amber-400"
                  : "text-muted-foreground";
            return (
              <li
                key={t.id}
                className="flex items-start gap-2 rounded-lg border border-border bg-card px-3 py-2"
                data-testid={`followup-${t.id}`}
              >
                <button
                  type="button"
                  onClick={() => toggleMut.mutate(t)}
                  className="mt-0.5 w-4 h-4 rounded border border-border flex items-center justify-center hover:bg-muted flex-shrink-0"
                  aria-label="Mark complete"
                  data-testid={`followup-complete-${t.id}`}
                />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">{t.title}</p>
                  <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 mt-0.5">
                    <Clock className="w-3 h-3" />
                    {formatDue(t.dueAt)}
                    <span className={toneClass}>· {rel.label}</span>
                    {t.notifyMinutesBefore > 0 && (
                      <span className="text-muted-foreground/70">
                        · ping {t.notifyMinutesBefore < 60
                          ? `${t.notifyMinutesBefore}m`
                          : `${Math.round(t.notifyMinutesBefore / 60)}h`}{" "}
                        before
                      </span>
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (confirm("Delete this reminder?")) deleteMut.mutate(t);
                  }}
                  className="text-muted-foreground hover:text-destructive p-1 rounded transition-colors flex-shrink-0"
                  aria-label="Delete reminder"
                  data-testid={`followup-delete-${t.id}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </li>
            );
          })}
          {completed.length > 0 && (
            <li>
              <details className="group mt-2">
                <summary className="cursor-pointer list-none text-[11px] font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
                  Show completed ({completed.length})
                </summary>
                <ul className="mt-1.5 space-y-1.5">
                  {completed.map((t) => (
                    <li
                      key={t.id}
                      className="flex items-start gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2"
                    >
                      <button
                        type="button"
                        onClick={() => toggleMut.mutate(t)}
                        className="mt-0.5 w-4 h-4 rounded border border-emerald-500 bg-emerald-500 flex items-center justify-center text-white flex-shrink-0"
                        aria-label="Mark not complete"
                      >
                        <Check className="w-3 h-3" />
                      </button>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-muted-foreground line-through truncate">{t.title}</p>
                        <p className="text-[11px] text-muted-foreground/70 mt-0.5">
                          {formatDue(t.dueAt)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteMut.mutate(t)}
                        className="text-muted-foreground hover:text-destructive p-1 rounded transition-colors flex-shrink-0"
                        aria-label="Delete reminder"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
