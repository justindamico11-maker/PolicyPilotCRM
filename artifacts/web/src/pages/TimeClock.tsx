import { useState, useEffect, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Clock, LogIn, LogOut, Trash2, CalendarDays, Pencil, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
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
    <div
      className="flex-1 rounded-xl px-4 py-3 text-center"
      style={{ background: "rgba(0,255,65,0.04)", border: "1px solid rgba(0,255,65,0.1)" }}
    >
      <div className="text-[10px] uppercase tracking-widest mb-1" style={{ color: "#00ff4155", fontFamily: "'VT323', monospace", fontSize: "0.8rem" }}>
        {label}
      </div>
      <div className="text-xl font-bold tabular-nums" style={{ color: "#00ff41cc", fontFamily: "'VT323', monospace", fontSize: "1.5rem", letterSpacing: "0.05em" }}>
        {value}
      </div>
    </div>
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
    <div
      className="min-h-full"
      style={{ background: "linear-gradient(160deg, #060a06 0%, #080c08 60%, #0a0a0a 100%)" }}
    >
      <div className="max-w-2xl mx-auto px-6 py-8 space-y-6">

        {/* ── Page header ── */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight" style={{ color: "#00ff4199" }}>Time Clock</h1>
            <p className="text-xs mt-0.5" style={{ color: "#00ff4140" }}>Track your work sessions</p>
          </div>
          <div
            className="text-[10px] uppercase tracking-widest px-3 py-1 rounded-full"
            style={{
              fontFamily: "'VT323', monospace",
              fontSize: "0.75rem",
              color: isClockedIn ? "#00ff41" : "#00ff4144",
              background: isClockedIn ? "rgba(0,255,65,0.1)" : "rgba(0,255,65,0.04)",
              border: isClockedIn ? "1px solid rgba(0,255,65,0.3)" : "1px solid rgba(0,255,65,0.1)",
            }}
          >
            {isClockedIn
              ? <><span className="inline-block w-1.5 h-1.5 rounded-full bg-[#00ff41] mr-1.5 align-middle" style={{ boxShadow: "0 0 6px #00ff41" }} />ON SHIFT</>
              : "OFF SHIFT"}
          </div>
        </div>

        {/* ── Hours summary bar ── */}
        <div className="flex gap-3">
          <StatCard label="Today" value={todayDisplay} />
          <StatCard label="This Week" value={weekDisplay} />
          <StatCard label="This Month" value={monthDisplay} />
        </div>

        {/* ── Clock face panel ── */}
        <div
          className="rounded-2xl overflow-hidden"
          style={{ background: "rgba(0,255,65,0.02)", border: "1px solid rgba(0,255,65,0.08)" }}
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
        <div className="rounded-2xl overflow-hidden" style={{ background: "#0c0c0c", border: "1px solid rgba(0,255,65,0.08)" }}>
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-3.5" style={{ borderBottom: "1px solid rgba(0,255,65,0.07)" }}>
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4" style={{ color: "#00ff4155" }} />
              <span className="text-sm font-semibold" style={{ color: "#00ff4188" }}>Recent Sessions</span>
            </div>
            <span
              className="text-[11px] px-2.5 py-0.5 rounded-full"
              style={{
                color: "#00ff4155",
                background: "rgba(0,255,65,0.05)",
                border: "1px solid rgba(0,255,65,0.1)",
                fontFamily: "'VT323', monospace",
                fontSize: "0.85rem",
              }}
            >
              {entries.length === 0 ? "NO SESSIONS" : `${entries.length} SESSIONS`}
            </span>
          </div>

          {entries.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <Clock className="w-8 h-8 mx-auto mb-3" style={{ color: "#00ff4118" }} />
              <p className="text-sm" style={{ color: "#00ff4133" }}>Clock in to start tracking your hours.</p>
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
                    className="px-5 py-4"
                    style={{
                      borderBottom: idx < entries.length - 1 ? "1px solid rgba(0,255,65,0.05)" : "none",
                      background: isOpen ? "rgba(0,255,65,0.025)" : "transparent",
                    }}
                  >
                    {isEditing ? (
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block mb-1.5" style={{ color: "#00ff4155", fontFamily: "'VT323', monospace", fontSize: "0.8rem", letterSpacing: "0.12em" }}>
                              CLOCK IN
                            </label>
                            <input
                              type="datetime-local"
                              value={editDraft.clockedIn}
                              onChange={(e) => setEditDraft(d => ({ ...d, clockedIn: e.target.value }))}
                              className="w-full rounded-lg px-3 py-2 text-xs"
                              style={{ background: "#141414", border: "1px solid rgba(0,255,65,0.2)", color: "#00ff41aa", outline: "none" }}
                            />
                          </div>
                          <div>
                            <label className="block mb-1.5" style={{ color: "#00ff4155", fontFamily: "'VT323', monospace", fontSize: "0.8rem", letterSpacing: "0.12em" }}>
                              CLOCK OUT {isOpen && <span style={{ color: "#00ff4128" }}>(active)</span>}
                            </label>
                            <input
                              type="datetime-local"
                              value={editDraft.clockedOut}
                              onChange={(e) => setEditDraft(d => ({ ...d, clockedOut: e.target.value }))}
                              disabled={isOpen}
                              className="w-full rounded-lg px-3 py-2 text-xs disabled:opacity-30"
                              style={{ background: "#141414", border: "1px solid rgba(0,255,65,0.2)", color: "#00ff41aa", outline: "none" }}
                            />
                          </div>
                        </div>
                        <div className="flex items-center gap-2 justify-end">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-3 text-xs"
                            style={{ color: "#ffffff44" }}
                            onClick={() => setEditingId(null)}
                            disabled={patchMut.isPending}
                          >
                            <X className="w-3 h-3 mr-1" /> Cancel
                          </Button>
                          <button
                            onClick={() => saveEdit(entry)}
                            disabled={patchMut.isPending || !editDraft.clockedIn}
                            className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-medium transition-all disabled:opacity-40"
                            style={{ background: "rgba(0,255,65,0.08)", border: "1px solid rgba(0,255,65,0.25)", color: "#00ff41" }}
                          >
                            <Check className="w-3 h-3" />
                            {patchMut.isPending ? "Saving…" : "Save Changes"}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-4">
                        {/* Left: date + time range */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-0.5">
                            <span className="text-sm font-medium" style={{ color: "#00ff4199" }}>
                              {formatDate(entry.clockedIn)}
                            </span>
                            {isOpen && (
                              <span
                                className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full"
                                style={{ background: "rgba(0,255,65,0.1)", color: "#00ff41", border: "1px solid rgba(0,255,65,0.2)" }}
                              >
                                Live
                              </span>
                            )}
                          </div>
                          <div className="text-xs" style={{ color: "#00ff4144" }}>
                            {formatTime(entry.clockedIn)}
                            <span style={{ color: "#00ff4122" }}> — </span>
                            {entry.clockedOut ? formatTime(entry.clockedOut) : "now"}
                          </div>
                        </div>

                        {/* Center: duration pill */}
                        <div
                          className="text-xs font-semibold tabular-nums px-3 py-1 rounded-full"
                          style={{
                            color: isOpen ? "#00ff41" : "#00ff4188",
                            background: isOpen ? "rgba(0,255,65,0.1)" : "rgba(0,255,65,0.05)",
                            border: isOpen ? "1px solid rgba(0,255,65,0.2)" : "1px solid rgba(0,255,65,0.08)",
                            fontFamily: "'VT323', monospace",
                            fontSize: "0.9rem",
                            letterSpacing: "0.05em",
                            minWidth: "4.5rem",
                            textAlign: "center",
                          }}
                        >
                          {formatHmLong(dur)}
                        </div>

                        {/* Actions */}
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 rounded-lg"
                            style={{ color: "#00ff4144" }}
                            onClick={() => startEdit(entry)}
                            title="Edit times"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 rounded-lg hover:bg-rose-950/40"
                            style={{ color: "#ffffff22" }}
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
        </div>
      </div>
    </div>
  );
}
