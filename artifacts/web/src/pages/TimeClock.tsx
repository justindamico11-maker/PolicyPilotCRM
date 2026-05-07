import { useState, useEffect, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Clock, LogIn, LogOut, Trash2, CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { customFetch } from "@workspace/api-client-react";

type TimeEntry = {
  id: string;
  clockedIn: string;
  clockedOut: string | null;
  note: string | null;
};

type Summary = {
  todaySeconds: number;
  weekSeconds: number;
  monthSeconds: number;
  yearSeconds: number;
};

function formatHms(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m ${String(sec).padStart(2, "0")}s`;
  if (m > 0) return `${m}m ${String(sec).padStart(2, "0")}s`;
  return `${sec}s`;
}

function formatHm(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h === 0 && m === 0) return "0 min";
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} hr`;
  return `${h} hr ${m} min`;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}

function entryDuration(entry: TimeEntry, now: Date): number {
  const end = entry.clockedOut ? new Date(entry.clockedOut) : now;
  return Math.max(0, (end.getTime() - new Date(entry.clockedIn).getTime()) / 1000);
}

export default function TimeClockPage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const { data: current, isLoading: currentLoading } = useQuery<TimeEntry | null>({
    queryKey: ["time/current"],
    queryFn: () => customFetch<TimeEntry | null>("/api/time/current"),
    refetchInterval: 30_000,
  });

  const { data: summary } = useQuery<Summary>({
    queryKey: ["time/summary"],
    queryFn: () => customFetch<Summary>("/api/time/summary"),
    refetchInterval: current ? 60_000 : false,
  });

  const { data: entries = [] } = useQuery<TimeEntry[]>({
    queryKey: ["time/entries"],
    queryFn: () => customFetch<TimeEntry[]>("/api/time/entries?limit=50"),
  });

  const invalidate = useCallback(() => {
    qc.invalidateQueries({ queryKey: ["time/current"] });
    qc.invalidateQueries({ queryKey: ["time/summary"] });
    qc.invalidateQueries({ queryKey: ["time/entries"] });
  }, [qc]);

  const clockInMut = useMutation({
    mutationFn: () => customFetch<TimeEntry>("/api/time/clock-in", { method: "POST" }),
    onSuccess: () => { toast({ title: "Clocked in" }); invalidate(); },
    onError: () => toast({ title: "Failed to clock in", variant: "destructive" }),
  });

  const clockOutMut = useMutation({
    mutationFn: () => customFetch<TimeEntry>("/api/time/clock-out", { method: "POST" }),
    onSuccess: () => { toast({ title: "Clocked out" }); invalidate(); },
    onError: () => toast({ title: "Failed to clock out", variant: "destructive" }),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) =>
      customFetch(`/api/time/entries/${id}`, { method: "DELETE" }),
    onSuccess: () => { toast({ title: "Entry deleted" }); invalidate(); },
    onError: () => toast({ title: "Failed to delete entry", variant: "destructive" }),
  });

  const isClockedIn = !!current;
  const elapsedSeconds = current ? entryDuration(current, now) : 0;

  const todaySec = (summary?.todaySeconds ?? 0) + (isClockedIn ? elapsedSeconds - entryDuration(current!, now) : 0);

  const statTiles = [
    { label: "Today", seconds: summary?.todaySeconds ?? 0, accent: "emerald" },
    { label: "This Week", seconds: summary?.weekSeconds ?? 0, accent: "violet" },
    { label: "This Month", seconds: summary?.monthSeconds ?? 0, accent: "sky" },
    { label: "This Year", seconds: summary?.yearSeconds ?? 0, accent: "amber" },
  ] as const;

  void todaySec;

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Time Clock</h1>
        <p className="text-sm text-muted-foreground">Track your working hours by day, week, month, and year.</p>
      </div>

      {/* Clock in/out card */}
      <div className="bg-card border rounded-2xl shadow-sm overflow-hidden">
        <div
          className={`px-6 py-5 flex flex-col items-center text-center gap-4 transition-colors ${
            isClockedIn
              ? "bg-emerald-50 dark:bg-emerald-950/30 border-b border-emerald-100 dark:border-emerald-800/40"
              : "bg-muted/30 border-b border-border"
          }`}
        >
          {currentLoading ? (
            <div className="text-sm text-muted-foreground">Checking status…</div>
          ) : isClockedIn ? (
            <>
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-medium text-sm">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                Clocked in since {formatTime(current!.clockedIn)}
              </div>
              <div className="font-mono text-5xl font-bold text-foreground tabular-nums tracking-tight">
                {formatHms(elapsedSeconds)}
              </div>
              <Button
                size="lg"
                variant="destructive"
                className="gap-2 px-8"
                onClick={() => clockOutMut.mutate()}
                disabled={clockOutMut.isPending}
              >
                <LogOut className="w-4 h-4" />
                {clockOutMut.isPending ? "Clocking out…" : "Clock Out"}
              </Button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 text-muted-foreground text-sm">
                <Clock className="w-4 h-4" />
                Not clocked in
              </div>
              <div className="font-mono text-5xl font-bold text-muted-foreground/30 tabular-nums">
                {now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}
              </div>
              <Button
                size="lg"
                className="gap-2 px-8"
                onClick={() => clockInMut.mutate()}
                disabled={clockInMut.isPending}
              >
                <LogIn className="w-4 h-4" />
                {clockInMut.isPending ? "Clocking in…" : "Clock In"}
              </Button>
            </>
          )}
        </div>

        {/* Summary tiles */}
        <div className="grid grid-cols-2 md:grid-cols-4 divide-x divide-y md:divide-y-0 divide-border">
          {statTiles.map(({ label, seconds, accent }) => {
            const accentClass = {
              emerald: "text-emerald-700 dark:text-emerald-300",
              violet: "text-violet-700 dark:text-violet-300",
              sky: "text-sky-700 dark:text-sky-300",
              amber: "text-amber-700 dark:text-amber-300",
            }[accent];
            return (
              <div key={label} className="px-4 py-4 flex flex-col gap-1">
                <div className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">
                  {label}
                </div>
                <div className={`text-xl font-bold tabular-nums ${accentClass}`}>
                  {formatHm(seconds)}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Recent entries */}
      <div className="bg-card border rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b flex items-center gap-2">
          <CalendarDays className="w-4 h-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold text-foreground">Recent Sessions</h2>
          <span className="text-xs text-muted-foreground ml-1">
            {entries.length === 0 ? "No sessions yet" : `${entries.length} sessions`}
          </span>
        </div>

        {entries.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-muted-foreground">
            Clock in to start tracking your hours.
          </div>
        ) : (
          <div className="divide-y divide-border">
            {entries.map((entry) => {
              const dur = entryDuration(entry, now);
              const isOpen = !entry.clockedOut;
              return (
                <div key={entry.id} className="flex items-center gap-4 px-5 py-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-foreground">
                        {formatDate(entry.clockedIn)}
                      </span>
                      {isOpen && (
                        <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {formatTime(entry.clockedIn)}
                      {" — "}
                      {entry.clockedOut ? formatTime(entry.clockedOut) : "now"}
                    </div>
                  </div>
                  <div className="text-sm font-semibold tabular-nums text-foreground min-w-[5rem] text-right">
                    {formatHm(dur)}
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    onClick={() => deleteMut.mutate(entry.id)}
                    disabled={deleteMut.isPending}
                    title="Delete session"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
