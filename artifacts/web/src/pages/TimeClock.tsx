import { useState, useEffect, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Clock, LogIn, LogOut, Trash2, CalendarDays, Pencil, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { customFetch } from "@workspace/api-client-react";

type TimeEntry = {
  id: string;
  clockedIn: string;
  clockedOut: string | null;
  note: string | null;
};

type TimeSummary = {
  todaySeconds: number;
  weekSeconds: number;
  monthSeconds: number;
  yearSeconds: number;
};

type EditDraft = { clockedIn: string; clockedOut: string };

function fmtElapsed(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0)
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

function fmtWallParts(d: Date): { hh: string; mm: string } {
  return {
    hh: String(d.getHours()).padStart(2, "0"),
    mm: String(d.getMinutes()).padStart(2, "0"),
  };
}

function fmtHm(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h === 0 && m === 0) return "0m";
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function formatHmLong(seconds: number): string {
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

function toDatetimeLocal(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDatetimeLocal(val: string): string {
  return new Date(val).toISOString();
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <Card className="flex-1">
      <CardContent className="px-4 py-3 text-center">
        <div className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium mb-1">
          {label}
        </div>
        <div className="text-2xl font-semibold tabular-nums text-foreground">
          {value}
        </div>
      </CardContent>
    </Card>
  );
}

export default function TimeClockPage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [now, setNow] = useState(() => new Date());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<EditDraft>({ clockedIn: "", clockedOut: "" });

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

  const { data: summary } = useQuery<TimeSummary>({
    queryKey: ["time/summary"],
    queryFn: () => customFetch<TimeSummary>("/api/time/summary"),
    refetchInterval: 60_000,
  });

  const invalidate = useCallback(() => {
    qc.invalidateQueries({ queryKey: ["time/current"] });
    qc.invalidateQueries({ queryKey: ["time/entries"] });
    qc.invalidateQueries({ queryKey: ["time/summary"] });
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
    mutationFn: (id: string) => customFetch(`/api/time/entries/${id}`, { method: "DELETE" }),
    onSuccess: () => { toast({ title: "Entry deleted" }); invalidate(); },
    onError: () => toast({ title: "Failed to delete entry", variant: "destructive" }),
  });

  const patchMut = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, string | null> }) =>
      customFetch<TimeEntry>(`/api/time/entries/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      toast({ title: "Times updated" });
      setEditingId(null);
      invalidate();
    },
    onError: () => toast({ title: "Failed to update times", variant: "destructive" }),
  });

  const startEdit = (entry: TimeEntry) => {
    setEditingId(entry.id);
    setEditDraft({
      clockedIn: toDatetimeLocal(entry.clockedIn),
      clockedOut: entry.clockedOut ? toDatetimeLocal(entry.clockedOut) : "",
    });
  };

  const saveEdit = (entry: TimeEntry) => {
    if (!editDraft.clockedIn) return;
    const body: Record<string, string | null> = {
      clockedIn: fromDatetimeLocal(editDraft.clockedIn),
    };
    if (!entry.clockedOut) {
      // open entry — don't touch clockedOut
    } else if (editDraft.clockedOut) {
      body.clockedOut = fromDatetimeLocal(editDraft.clockedOut);
    } else {
      body.clockedOut = null;
    }
    patchMut.mutate({ id: entry.id, body });
  };

  const isClockedIn = !!current;
  const elapsedSeconds = current ? entryDuration(current, now) : 0;

  // Today's seconds includes the live elapsed if currently clocked in
  const todayDisplay = summary
    ? fmtHm((summary.todaySeconds || 0) + (isClockedIn ? elapsedSeconds : 0))
    : "—";
  const weekDisplay = summary ? fmtHm(summary.weekSeconds || 0) : "—";
  const monthDisplay = summary ? fmtHm(summary.monthSeconds || 0) : "—";

  return (
    <div className="min-h-full bg-background">
      <div className="max-w-2xl mx-auto px-6 py-8 space-y-6">

        {/* ── Page header ── */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">Time Clock</h1>
            <p className="text-sm text-muted-foreground mt-0.5">Track your work sessions</p>
          </div>
          {isClockedIn ? (
            <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider">
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 mr-1.5 animate-pulse" />
              On Shift
            </Badge>
          ) : (
            <Badge variant="secondary" className="px-3 py-1 text-xs font-semibold uppercase tracking-wider">
              Off Shift
            </Badge>
          )}
        </div>

        {/* ── Hours summary bar ── */}
        <div className="flex gap-3">
          <StatCard label="Today" value={todayDisplay} />
          <StatCard label="This Week" value={weekDisplay} />
          <StatCard label="This Month" value={monthDisplay} />
        </div>

        {/* ── Floating neon clock face — kept intentionally retro ── */}
        <div
          className="rounded-2xl overflow-hidden"
          style={{
            background: "linear-gradient(160deg, #060a06 0%, #080c08 60%, #0a0a0a 100%)",
            border: "1px solid rgba(0,255,65,0.08)",
            boxShadow: "0 20px 60px -15px rgba(0,255,65,0.15), 0 8px 25px -8px rgba(0,0,0,0.4)",
          }}
        >
          {/* Thin accent bar at top */}
          <div style={{ height: 2, background: "linear-gradient(90deg, transparent, rgba(0,255,65,0.4), transparent)" }} />

          <div className="flex flex-col items-center gap-5 py-10 px-6">
            {/* Digits */}
            <div className="flex items-center justify-center select-none">
              {currentLoading ? (
                <span style={{ fontFamily: "'DSEG7', 'VT323', monospace", fontSize: "clamp(3.5rem, 14vw, 6rem)", color: "#00ff4120", letterSpacing: "0.08em" }}>
                  --:--
                </span>
              ) : isClockedIn ? (
                <span style={{
                  fontFamily: "'DSEG7', 'VT323', monospace",
                  fontSize: "clamp(3.5rem, 14vw, 6rem)",
                  color: "#00ff41",
                  textShadow: "0 0 20px #00ff41, 0 0 60px #00ff4177, 0 0 100px #00ff4133",
                  letterSpacing: "0.06em",
                }}>
                  {fmtElapsed(elapsedSeconds)}
                </span>
              ) : (
                <span style={{
                  fontFamily: "'DSEG7', 'VT323', monospace",
                  fontSize: "clamp(4rem, 16vw, 7.5rem)",
                  color: "#00ff41",
                  textShadow: "0 0 20px #00ff41, 0 0 60px #00ff4177, 0 0 100px #00ff4133",
                  letterSpacing: "0.06em",
                }}>
                  {fmtWallParts(now).hh}
                  <span className="clock-colon-blink">:</span>
                  {fmtWallParts(now).mm}
                </span>
              )}
            </div>

            {/* Status line */}
            <div
              className="tracking-widest uppercase text-center"
              style={{
                fontFamily: "'VT323', monospace",
                fontSize: "1rem",
                color: isClockedIn ? "#00ff41" : "#00ff4144",
                textShadow: isClockedIn ? "0 0 10px #00ff41" : "none",
                letterSpacing: "0.18em",
              }}
            >
              {currentLoading
                ? "LOADING…"
                : isClockedIn
                ? <><span className="inline-block w-2 h-2 rounded-full bg-[#00ff41] mr-2 animate-pulse align-middle" />CLOCKED IN SINCE {formatTime(current!.clockedIn)}</>
                : <><Clock className="inline w-3.5 h-3.5 mr-1.5 align-middle" />NOT CLOCKED IN</>}
            </div>

            {/* Divider */}
            <div style={{ width: "100%", height: 1, background: "rgba(0,255,65,0.07)" }} />

            {/* Clock In / Out button */}
            <button
              onClick={() => isClockedIn ? clockOutMut.mutate() : clockInMut.mutate()}
              disabled={clockInMut.isPending || clockOutMut.isPending}
              className="flex items-center gap-2.5 px-12 py-3 rounded-xl font-semibold text-sm tracking-widest transition-all disabled:opacity-50 uppercase"
              style={isClockedIn ? {
                background: "rgba(239,68,68,0.1)",
                border: "1px solid rgba(239,68,68,0.45)",
                color: "#f87171",
                boxShadow: "0 0 20px rgba(239,68,68,0.12), inset 0 0 20px rgba(239,68,68,0.04)",
                fontFamily: "'VT323', monospace",
                fontSize: "1.1rem",
                letterSpacing: "0.2em",
              } : {
                background: "rgba(0,255,65,0.06)",
                border: "1px solid rgba(0,255,65,0.3)",
                color: "#00ff41",
                boxShadow: "0 0 20px rgba(0,255,65,0.1), inset 0 0 20px rgba(0,255,65,0.03)",
                fontFamily: "'VT323', monospace",
                fontSize: "1.1rem",
                letterSpacing: "0.2em",
              }}
            >
              {isClockedIn ? <LogOut className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
              {isClockedIn
                ? (clockOutMut.isPending ? "Clocking out…" : "Clock Out")
                : (clockInMut.isPending ? "Clocking in…" : "Clock In")}
            </button>
          </div>

          {/* Thin accent bar at bottom */}
          <div style={{ height: 2, background: "linear-gradient(90deg, transparent, rgba(0,255,65,0.2), transparent)" }} />
        </div>

        {/* ── Recent Sessions ── */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3 pt-4 px-5">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <CalendarDays className="w-4 h-4 text-muted-foreground" />
              Recent Sessions
            </CardTitle>
            <Badge variant="secondary" className="text-[11px] font-medium">
              {entries.length === 0 ? "No sessions" : `${entries.length} session${entries.length === 1 ? "" : "s"}`}
            </Badge>
          </CardHeader>

          <CardContent className="p-0">
            {entries.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <Clock className="w-8 h-8 mx-auto mb-3 text-muted-foreground/40" />
                <p className="text-sm text-muted-foreground">Clock in to start tracking your hours.</p>
              </div>
            ) : (
              <div>
                {entries.map((entry, idx) => {
                  const dur = entryDuration(entry, now);
                  const isOpen = !entry.clockedOut;
                  const isEditing = editingId === entry.id;

                  return (
                    <div
                      key={entry.id}
                      className={`px-5 py-4 ${idx < entries.length - 1 ? "border-b border-border/60" : ""} ${isOpen ? "bg-emerald-500/5" : ""}`}
                    >
                      {isEditing ? (
                        <div className="space-y-3">
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="block mb-1.5 text-xs font-medium text-muted-foreground uppercase tracking-wide">
                                Clock In
                              </label>
                              <Input
                                type="datetime-local"
                                value={editDraft.clockedIn}
                                onChange={(e) => setEditDraft(d => ({ ...d, clockedIn: e.target.value }))}
                                className="h-9 text-xs"
                              />
                            </div>
                            <div>
                              <label className="block mb-1.5 text-xs font-medium text-muted-foreground uppercase tracking-wide">
                                Clock Out {isOpen && <span className="text-muted-foreground/60 normal-case">(active)</span>}
                              </label>
                              <Input
                                type="datetime-local"
                                value={editDraft.clockedOut}
                                onChange={(e) => setEditDraft(d => ({ ...d, clockedOut: e.target.value }))}
                                disabled={isOpen}
                                className="h-9 text-xs"
                              />
                            </div>
                          </div>
                          <div className="flex items-center gap-2 justify-end">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8 px-3 text-xs"
                              onClick={() => setEditingId(null)}
                              disabled={patchMut.isPending}
                            >
                              <X className="w-3 h-3 mr-1" /> Cancel
                            </Button>
                            <Button
                              size="sm"
                              className="h-8 px-3 text-xs"
                              onClick={() => saveEdit(entry)}
                              disabled={patchMut.isPending || !editDraft.clockedIn}
                            >
                              <Check className="w-3 h-3 mr-1" />
                              {patchMut.isPending ? "Saving…" : "Save Changes"}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-4">
                          {/* Left: date + time range */}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-0.5">
                              <span className="text-sm font-medium text-foreground">
                                {formatDate(entry.clockedIn)}
                              </span>
                              {isOpen && (
                                <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/10 text-[10px] font-semibold uppercase tracking-wider px-2 py-0">
                                  Live
                                </Badge>
                              )}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {formatTime(entry.clockedIn)}
                              <span className="text-muted-foreground/50"> — </span>
                              {entry.clockedOut ? formatTime(entry.clockedOut) : "now"}
                            </div>
                          </div>

                          {/* Center: duration pill */}
                          <div
                            className={`text-sm font-semibold tabular-nums px-3 py-1 rounded-full min-w-[5rem] text-center ${
                              isOpen
                                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                                : "bg-muted text-foreground border border-border"
                            }`}
                          >
                            {formatHmLong(dur)}
                          </div>

                          {/* Actions */}
                          <div className="flex items-center gap-1 flex-shrink-0">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-muted-foreground hover:text-foreground"
                              onClick={() => startEdit(entry)}
                              title="Edit times"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10"
                              onClick={() => deleteMut.mutate(entry.id)}
                              disabled={deleteMut.isPending}
                              title="Delete session"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
