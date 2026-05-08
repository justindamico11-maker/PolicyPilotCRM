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

type EditDraft = { clockedIn: string; clockedOut: string };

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

/** Convert ISO string to value usable by <input type="datetime-local"> */
function toDatetimeLocal(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Convert datetime-local value back to ISO string */
function fromDatetimeLocal(val: string): string {
  return new Date(val).toISOString();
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

  return (
    <div
      className="p-6 max-w-4xl mx-auto space-y-6"
      style={{ minHeight: "100%", background: "linear-gradient(160deg, #060a06 0%, #080c08 60%, #0a0a0a 100%)" }}
    >
      <div>
        <h1 className="text-2xl font-bold" style={{ color: "#00ff4199" }}>Time Clock</h1>
        <p className="text-sm" style={{ color: "#00ff4144" }}>Clock in and out — each session is logged below with date and time.</p>
      </div>

      {/* Clock section — no border, floats on the dark page */}
      <div className="flex flex-col items-center gap-6 py-8">
        {/* ── Floating digits ── */}
        <div className="flex items-center justify-center select-none">
          {currentLoading ? (
            <span style={{ fontFamily: "'DSEG7', 'VT323', monospace", fontSize: "clamp(3rem, 12vw, 5.5rem)", color: "#00ff4130", letterSpacing: "0.08em" }}>
              --:--
            </span>
          ) : isClockedIn ? (
            <span style={{
              fontFamily: "'DSEG7', 'VT323', monospace",
              fontSize: "clamp(3rem, 12vw, 5.5rem)",
              color: "#00ff41",
              textShadow: "0 0 16px #00ff41, 0 0 48px #00ff4199, 0 0 90px #00ff4144",
              letterSpacing: "0.06em",
            }}>
              {fmtElapsed(elapsedSeconds)}
            </span>
          ) : (
            <span style={{
              fontFamily: "'DSEG7', 'VT323', monospace",
              fontSize: "clamp(4rem, 16vw, 7.5rem)",
              color: "#00ff41",
              textShadow: "0 0 16px #00ff41, 0 0 48px #00ff4199, 0 0 90px #00ff4144",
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

        {/* ── Button — neon outline style, dark-mode ready ── */}
        <button
          onClick={() => isClockedIn ? clockOutMut.mutate() : clockInMut.mutate()}
          disabled={clockInMut.isPending || clockOutMut.isPending}
          className="flex items-center gap-2 px-10 py-3 rounded-xl font-semibold text-sm tracking-wide transition-all disabled:opacity-50"
          style={isClockedIn ? {
            background: "rgba(239,68,68,0.12)",
            border: "1px solid rgba(239,68,68,0.5)",
            color: "#f87171",
            boxShadow: "0 0 16px rgba(239,68,68,0.15)",
          } : {
            background: "rgba(0,255,65,0.07)",
            border: "1px solid rgba(0,255,65,0.35)",
            color: "#00ff41",
            boxShadow: "0 0 16px rgba(0,255,65,0.12)",
          }}
        >
          {isClockedIn ? <LogOut className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
          {isClockedIn
            ? (clockOutMut.isPending ? "Clocking out…" : "Clock Out")
            : (clockInMut.isPending ? "Clocking in…" : "Clock In")}
        </button>
      </div>

      {/* Recent entries */}
      <div className="rounded-xl overflow-hidden" style={{ background: "#0e0e0e", border: "1px solid #1e1e1e" }}>
        <div className="px-5 py-3 flex items-center gap-2" style={{ borderBottom: "1px solid #1e1e1e" }}>
          <CalendarDays className="w-4 h-4" style={{ color: "#00ff4166" }} />
          <h2 className="text-sm font-semibold" style={{ color: "#00ff4199" }}>Recent Sessions</h2>
          <span className="text-xs ml-1" style={{ color: "#00ff4144" }}>
            {entries.length === 0 ? "No sessions yet" : `${entries.length} sessions`}
          </span>
        </div>

        {entries.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm" style={{ color: "#00ff4144" }}>
            Clock in to start tracking your hours.
          </div>
        ) : (
          <div>
            {entries.map((entry) => {
              const dur = entryDuration(entry, now);
              const isOpen = !entry.clockedOut;
              const isEditing = editingId === entry.id;

              return (
                <div key={entry.id} className="px-5 py-3" style={{ borderBottom: "1px solid #181818" }}>
                  {isEditing ? (
                    /* ── Edit mode ── */
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="text-[10px] uppercase tracking-wide mb-1 block" style={{ color: "#00ff4155" }}>
                            Clock In
                          </label>
                          <input
                            type="datetime-local"
                            value={editDraft.clockedIn}
                            onChange={(e) => setEditDraft(d => ({ ...d, clockedIn: e.target.value }))}
                            className="w-full rounded-md px-2 py-1.5 text-xs"
                            style={{
                              background: "#141414",
                              border: "1px solid rgba(0,255,65,0.25)",
                              color: "#00ff41",
                              outline: "none",
                            }}
                          />
                        </div>
                        <div>
                          <label className="text-[10px] uppercase tracking-wide mb-1 block" style={{ color: "#00ff4155" }}>
                            Clock Out {isOpen && <span style={{ color: "#00ff4133" }}>(active)</span>}
                          </label>
                          <input
                            type="datetime-local"
                            value={editDraft.clockedOut}
                            onChange={(e) => setEditDraft(d => ({ ...d, clockedOut: e.target.value }))}
                            disabled={isOpen}
                            className="w-full rounded-md px-2 py-1.5 text-xs disabled:opacity-30"
                            style={{
                              background: "#141414",
                              border: "1px solid rgba(0,255,65,0.25)",
                              color: "#00ff41",
                              outline: "none",
                            }}
                          />
                        </div>
                      </div>
                      <div className="flex items-center gap-2 justify-end">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-3 text-xs hover:bg-rose-950/40"
                          style={{ color: "#ffffff55" }}
                          onClick={() => setEditingId(null)}
                          disabled={patchMut.isPending}
                        >
                          <X className="w-3 h-3 mr-1" /> Cancel
                        </Button>
                        <button
                          onClick={() => saveEdit(entry)}
                          disabled={patchMut.isPending || !editDraft.clockedIn}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium transition-all disabled:opacity-40"
                          style={{
                            background: "rgba(0,255,65,0.1)",
                            border: "1px solid rgba(0,255,65,0.3)",
                            color: "#00ff41",
                          }}
                        >
                          <Check className="w-3 h-3" />
                          {patchMut.isPending ? "Saving…" : "Save"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* ── Display mode ── */
                    <div className="flex items-center gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium" style={{ color: "#00ff4199" }}>
                            {formatDate(entry.clockedIn)}
                          </span>
                          {isOpen && (
                            <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded" style={{ background: "rgba(0,255,65,0.1)", color: "#00ff41", border: "1px solid rgba(0,255,65,0.25)" }}>
                              Active
                            </span>
                          )}
                        </div>
                        <div className="text-xs mt-0.5" style={{ color: "#00ff4155" }}>
                          {formatTime(entry.clockedIn)}
                          {" — "}
                          {entry.clockedOut ? formatTime(entry.clockedOut) : "now"}
                        </div>
                      </div>
                      <div className="text-sm font-semibold tabular-nums min-w-[5rem] text-right" style={{ color: "#00ff4199" }}>
                        {formatHm(dur)}
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 hover:bg-emerald-950/40 flex-shrink-0"
                        style={{ color: "#00ff4166" }}
                        onClick={() => startEdit(entry)}
                        title="Edit times"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 hover:bg-rose-950/40 flex-shrink-0"
                        style={{ color: "#ffffff33" }}
                        onClick={() => deleteMut.mutate(entry.id)}
                        disabled={deleteMut.isPending}
                        title="Delete session"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
