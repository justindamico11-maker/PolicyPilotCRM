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

  const { data: entries = [] } = useQuery<TimeEntry[]>({
    queryKey: ["time/entries"],
    queryFn: () => customFetch<TimeEntry[]>("/api/time/entries?limit=50"),
  });

  const invalidate = useCallback(() => {
    qc.invalidateQueries({ queryKey: ["time/current"] });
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

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Time Clock</h1>
        <p className="text-sm text-muted-foreground">Clock in and out — each session is logged below with date and time.</p>
      </div>

      {/* Clock in/out card — neon digital style */}
      <div
        className="rounded-2xl overflow-hidden border border-[#00ff41]/30 shadow-lg"
        style={{ background: "#0a0a0a", boxShadow: "0 0 32px 4px #00ff4120, 0 2px 8px #000a" }}
      >
        <div className="px-6 py-8 flex flex-col items-center text-center gap-5">
          {currentLoading ? (
            <div
              className="text-lg tracking-widest"
              style={{ fontFamily: "'VT323', monospace", color: "#00ff41", textShadow: "0 0 8px #00ff41" }}
            >
              LOADING…
            </div>
          ) : isClockedIn ? (
            <>
              <div
                className="flex items-center gap-2 text-sm tracking-widest uppercase"
                style={{ fontFamily: "'VT323', monospace", color: "#00ff41", textShadow: "0 0 6px #00ff41" }}
              >
                <span className="w-2 h-2 rounded-full bg-[#00ff41] animate-pulse" />
                CLOCKED IN SINCE {formatTime(current!.clockedIn)}
              </div>
              <div
                className="tabular-nums leading-none select-none"
                style={{
                  fontFamily: "'VT323', monospace",
                  fontSize: "clamp(4rem, 14vw, 7rem)",
                  color: "#00ff41",
                  textShadow: "0 0 10px #00ff41, 0 0 30px #00ff4199, 0 0 60px #00ff4144",
                  letterSpacing: "0.05em",
                }}
              >
                {formatHms(elapsedSeconds)}
              </div>
              <Button
                size="lg"
                className="gap-2 px-8 border border-[#00ff41]/40 text-[#00ff41] hover:bg-[#00ff41]/10 hover:border-[#00ff41]"
                style={{ background: "transparent", fontFamily: "'VT323', monospace", fontSize: "1.1rem", letterSpacing: "0.1em" }}
                onClick={() => clockOutMut.mutate()}
                disabled={clockOutMut.isPending}
              >
                <LogOut className="w-4 h-4" />
                {clockOutMut.isPending ? "CLOCKING OUT…" : "CLOCK OUT"}
              </Button>
            </>
          ) : (
            <>
              <div
                className="flex items-center gap-2 text-sm tracking-widest uppercase"
                style={{ fontFamily: "'VT323', monospace", color: "#00ff4166", textShadow: "0 0 4px #00ff4133" }}
              >
                <Clock className="w-4 h-4" />
                NOT CLOCKED IN
              </div>
              <div
                className="tabular-nums leading-none select-none"
                style={{
                  fontFamily: "'VT323', monospace",
                  fontSize: "clamp(4rem, 14vw, 7rem)",
                  color: "#00ff4144",
                  textShadow: "0 0 8px #00ff4122",
                  letterSpacing: "0.05em",
                }}
              >
                {now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}
              </div>
              <Button
                size="lg"
                className="gap-2 px-8 border border-[#00ff41]/40 text-[#00ff41] hover:bg-[#00ff41]/10 hover:border-[#00ff41]"
                style={{ background: "transparent", fontFamily: "'VT323', monospace", fontSize: "1.1rem", letterSpacing: "0.1em" }}
                onClick={() => clockInMut.mutate()}
                disabled={clockInMut.isPending}
              >
                <LogIn className="w-4 h-4" />
                {clockInMut.isPending ? "CLOCKING IN…" : "CLOCK IN"}
              </Button>
            </>
          )}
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
