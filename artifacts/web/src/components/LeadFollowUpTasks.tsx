import { useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { BellRing, Check, Trash2, Clock, Phone, MessageSquare, Mail, Calendar as CalendarIcon, Users } from "lucide-react";
import {
  listLeadTasks,
  updateLeadTask,
  deleteLeadTask,
  type LeadTask,
} from "@/lib/api-lead-tasks";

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

/** Compact list of upcoming follow-up reminders. The composer that used
 *  to live alongside this list now lives in the note composer's calendar
 *  popover (see LeadSchedulePopover), so this component is read/manage
 *  only — empty state stays silent so it doesn't take up space. */
export default function LeadFollowUpTasks({ leadId }: { leadId: string }) {
  const qc = useQueryClient();

  const { data: tasks = [] } = useQuery({
    queryKey: ["lead-tasks", leadId],
    queryFn: () => listLeadTasks(leadId),
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["lead-tasks", leadId] });
  };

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

  if (upcoming.length === 0 && completed.length === 0) return null;

  return (
    <div className="rounded-lg border border-border bg-muted/20 p-2.5 mb-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5 flex items-center gap-1.5">
        <BellRing className="w-3 h-3 text-primary" />
        Follow-ups
        {upcoming.length > 0 && (
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-background border border-border text-muted-foreground normal-case">
            {upcoming.length}
          </span>
        )}
      </p>
      <ul className="space-y-1">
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
              className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-background/60"
              data-testid={`followup-${t.id}`}
            >
              <button
                type="button"
                onClick={() => toggleMut.mutate(t)}
                className="w-3.5 h-3.5 rounded border border-border flex items-center justify-center hover:bg-muted flex-shrink-0"
                aria-label="Mark complete"
                data-testid={`followup-complete-${t.id}`}
              />
              <div className="flex-1 min-w-0 flex items-center gap-2">
                {(() => {
                  const KindIcon =
                    t.kind === "text" ? MessageSquare :
                    t.kind === "email" ? Mail :
                    t.kind === "appointment" ? CalendarIcon : Phone;
                  return <KindIcon className="w-3 h-3 text-muted-foreground flex-shrink-0" />;
                })()}
                <span className="text-xs font-medium text-foreground truncate">{t.title}</span>
                <span className="text-[11px] text-muted-foreground flex items-center gap-1 flex-shrink-0">
                  <Clock className="w-2.5 h-2.5" />
                  {formatDue(t.dueAt)}
                </span>
                <span className={`text-[11px] flex-shrink-0 ${toneClass}`}>· {rel.label}</span>
                {t.notifyUserIds && t.notifyUserIds.length > 0 && (
                  <span className="text-[10px] text-muted-foreground flex items-center gap-0.5 flex-shrink-0" title={`Also notifies ${t.notifyUserIds.length} teammate${t.notifyUserIds.length === 1 ? "" : "s"}`}>
                    <Users className="w-2.5 h-2.5" />
                    {t.notifyUserIds.length}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  if (confirm("Delete this reminder?")) deleteMut.mutate(t);
                }}
                className="text-muted-foreground hover:text-destructive p-0.5 rounded transition-colors flex-shrink-0"
                aria-label="Delete reminder"
                data-testid={`followup-delete-${t.id}`}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </li>
          );
        })}
        {completed.length > 0 && (
          <li>
            <details className="group mt-1">
              <summary className="cursor-pointer list-none text-[10px] font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-1 px-1.5">
                Show completed ({completed.length})
              </summary>
              <ul className="mt-1 space-y-1">
                {completed.map((t) => (
                  <li
                    key={t.id}
                    className="flex items-center gap-2 rounded px-1.5 py-1"
                  >
                    <button
                      type="button"
                      onClick={() => toggleMut.mutate(t)}
                      className="w-3.5 h-3.5 rounded border border-emerald-500 bg-emerald-500 flex items-center justify-center text-white flex-shrink-0"
                      aria-label="Mark not complete"
                    >
                      <Check className="w-2.5 h-2.5" />
                    </button>
                    <span className="text-xs text-muted-foreground line-through truncate flex-1">
                      {t.title}
                    </span>
                    <span className="text-[11px] text-muted-foreground/70 flex-shrink-0">
                      {formatDue(t.dueAt)}
                    </span>
                    <button
                      type="button"
                      onClick={() => deleteMut.mutate(t)}
                      className="text-muted-foreground hover:text-destructive p-0.5 rounded transition-colors flex-shrink-0"
                      aria-label="Delete reminder"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          </li>
        )}
      </ul>
    </div>
  );
}
