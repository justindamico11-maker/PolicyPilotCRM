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

/** HH:MM:SS elapsed string for the clock face when clocked in. */
function fmtElapsed(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0)
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

/** HH:MM parts for the idle wall-clock display. */
function fmtWallParts(d: Date): { hh: string; mm: string } {
  return {
    hh: String(d.getHours()).padStart(2, "0"),
    mm: String(d.getMinutes()).padStart(2, "0"),
  };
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

      {/* Clock display — dark housing with face + status + button */}
      <div
        className="rounded-3xl flex flex-col items-center gap-6 px-6 py-8"
        style={{ background: "#0c0c0c", border: "1px solid #1c1c1c", boxShadow: "0 8px 48px #000b" }}
      >
        {/* ── Clock face: inset rounded-square display ── */}
        <div
          className="flex items-center justify-center w-full select-none"
          style={{
            maxWidth: 440,
            aspectRatio: "2 / 1",
            borderRadius: "2.5rem",
            background: "#060606",
            border: "2px solid #1a1a1a",
            boxShadow: "inset 0 0 60px #000, inset 0 0 20px #00000088, 0 0 24px #00ff4112",
          }}
        >
          {currentLoading ? (
            <span style={{ fontFamily: "'DSEG7', 'VT323', monospace", fontSize: "clamp(3rem, 12vw, 5.5rem)", color: "#00ff4130", letterSpacing: "0.08em" }}>
              --:--
            </span>
          ) : isClockedIn ? (
            <span style={{
              fontFamily: "'DSEG7', 'VT323', monospace",
              fontSize: "clamp(2.6rem, 10vw, 4.8rem)",
              color: "#00ff41",
              textShadow: "0 0 12px #00ff41, 0 0 36px #00ff4188, 0 0 70px #00ff4133",
              letterSpacing: "0.06em",
            }}>
              {fmtElapsed(elapsedSeconds)}
            </span>
          ) : (
            <span style={{
              fontFamily: "'DSEG7', 'VT323', monospace",
              fontSize: "clamp(3.5rem, 14vw, 6.5rem)",
              color: "#00ff41",
              textShadow: "0 0 12px #00ff41, 0 0 36px #00ff4188, 0 0 70px #00ff4133",
              letterSpacing: "0.06em",
            }}>
              {fmtWallParts(now).hh}
              <span className="clock-colon-blink">:</span>
              {fmtWallParts(now).mm}
            </span>
          )}
        </div>

        {/* ── Status line ── */}
        <div
          className="tracking-widest uppercase text-center"
          style={{
            fontFamily: "'VT323', monospace",
            fontSize: "1.05rem",
            color: isClockedIn ? "#00ff41" : "#00ff4155",
            textShadow: isClockedIn ? "0 0 8px #00ff41" : "none",
          }}
        >
          {currentLoading
            ? "LOADING…"
            : isClockedIn
            ? <><span className="inline-block w-2 h-2 rounded-full bg-[#00ff41] mr-2 animate-pulse align-middle" />CLOCKED IN SINCE {formatTime(current!.clockedIn)}</>
            : <><Clock className="inline w-4 h-4 mr-1.5 align-middle" />NOT CLOCKED IN</>}
        </div>

        {/* ── Clock In / Out button — fully separate from the face ── */}
        <Button
          size="lg"
          className="gap-2 px-10"
          variant={isClockedIn ? "destructive" : "default"}
          onClick={() => isClockedIn ? clockOutMut.mutate() : clockInMut.mutate()}
          disabled={clockInMut.isPending || clockOutMut.isPending}
        >
          {isClockedIn ? <LogOut className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
          {isClockedIn
            ? (clockOutMut.isPending ? "Clocking out…" : "Clock Out")
            : (clockInMut.isPending ? "Clocking in…" : "Clock In")}
        </Button>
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
