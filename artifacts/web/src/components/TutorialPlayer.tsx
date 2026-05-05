import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  X,
  Play,
  Pause,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Check,
  Phone,
  MessageSquare,
  AtSign,
  Bell,
  ShieldCheck,
  ListChecks,
  UserPlus,
  Sparkles,
  Send,
  Wand2,
  BadgeCheck,
  Loader2,
  XCircle,
  CalendarCheck,
  CalendarDays,
  TrendingUp,
  TrendingDown,
  DollarSign,
  Trophy,
  ChevronLeft as ChevronLeftIcon,
  Search,
  Users,
  Percent,
} from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { markTutorialSeen, type UserProfile } from "@/lib/api-users";
import { cn } from "@/lib/utils";

const CHAPTER_MS = 5500;

type ChapterKey =
  | "welcome"
  | "pipeline"
  | "addLead"
  | "leadProfile"
  | "notes"
  | "calls"
  | "texts"
  | "bulkOutreach"
  | "aiReplies"
  | "outcomeLabels"
  | "salesDashboard"
  | "teamOverrides"
  | "globalSearch"
  | "notifications"
  | "done";

type Chapter = {
  key: ChapterKey;
  title: string;
  subtitle: string;
  Scene: React.FC;
};

const CHAPTERS: Chapter[] = [
  { key: "welcome", title: "Welcome to PolicyPilot", subtitle: "Your CRM built for mortgage-protection life-insurance agents.", Scene: WelcomeScene },
  { key: "pipeline", title: "Your pipeline at a glance", subtitle: "Every lead moves through clear stages — from new lead to policy sold.", Scene: PipelineScene },
  { key: "addLead", title: "Capture leads fast", subtitle: "Add leads one-by-one or import a whole CSV from your campaigns.", Scene: AddLeadScene },
  { key: "leadProfile", title: "Know your lead inside-out", subtitle: "Age shows up next to their phone, and typing a monthly premium auto-fills the annual so you can compare in seconds.", Scene: LeadProfileScene },
  { key: "notes", title: "Notes and @mentions", subtitle: "Document every call. Tag a teammate to loop them in instantly.", Scene: NotesScene },
  { key: "calls", title: "Calls with scripts ready", subtitle: "One click to dial. Your call script stays right next to you.", Scene: CallsScene },
  { key: "texts", title: "Two-way texting built in", subtitle: "Send SMS to leads and see their replies in the timeline.", Scene: TextsScene },
  { key: "bulkOutreach", title: "Outreach on autopilot", subtitle: "Pick a Fresh and an Aged script — PolicyPilot personalizes and sends each lead the right one.", Scene: BulkOutreachScene },
  { key: "aiReplies", title: "AI handles the replies", subtitle: "When a lead writes back, the AI drafts a response and can even book the appointment for you.", Scene: AiRepliesScene },
  { key: "outcomeLabels", title: "Mark Sold or Cancelled", subtitle: "Tap Sold or Cancelled on any lead and enter the annual premium — it flows straight to your dashboard.", Scene: OutcomeLabelsScene },
  { key: "salesDashboard", title: "See your cut at a glance", subtitle: "The Home dashboard shows sold premium, cancellations, net, and your commission. Pop open the calendar to look back at any past month.", Scene: SalesDashboardScene },
  { key: "teamOverrides", title: "Earn override income on your team", subtitle: "Set an override % on your team. Every time a teammate marks a lead Sold, you automatically earn a cut — and it shows up right on your dashboard.", Scene: TeamOverridesScene },
  { key: "globalSearch", title: "Find any lead in two keystrokes", subtitle: "The search bar at the top of your dashboard finds leads by name, phone, policy number, or last 4 of SSN.", Scene: GlobalSearchScene },
  { key: "notifications", title: "Never miss a reply", subtitle: "The bell up top lights up when a teammate tags you or a lead writes back.", Scene: NotificationsScene },
  { key: "done", title: "You're ready to go", subtitle: "Replay this tutorial any time from the Tutorial tab in the sidebar.", Scene: DoneScene },
];

export default function TutorialPlayer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [progress, setProgress] = useState(0);
  const tickRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  // Saved progress (ms into the current chapter) when the user pauses, so
  // resuming continues from where we left off. Reset to 0 whenever we move
  // to a new chapter (auto-advance, jumpTo, or replay).
  const elapsedAtPauseRef = useRef<number>(0);
  // Mirror `index` in a ref so the long-lived rAF loop and the cleanup
  // function can read the current chapter without forcing the effect to
  // re-run on every chapter change (which would otherwise corrupt the
  // pause-elapsed bookkeeping when auto-advancing).
  const indexRef = useRef(0);
  indexRef.current = index;
  const qc = useQueryClient();

  const seen = useMutation({
    mutationFn: markTutorialSeen,
    onSuccess: (profile) => qc.setQueryData(["me"], profile),
  });

  // Reset state when (re-)opened.
  useEffect(() => {
    if (!open) return;
    setIndex(0);
    setPlaying(true);
    setProgress(0);
    elapsedAtPauseRef.current = 0;
  }, [open]);

  // Drive the per-chapter progress bar via rAF so it animates smoothly and
  // we can pause/resume cleanly. Advances to the next chapter at 100%.
  // NOTE: depends only on [open, playing] — chapter changes are handled
  // inside the loop via indexRef + resetting startedAtRef, so this effect
  // does NOT re-run (and its cleanup does NOT fire) on every chapter swap.
  useEffect(() => {
    if (!open || !playing) {
      if (tickRef.current != null) cancelAnimationFrame(tickRef.current);
      return;
    }
    startedAtRef.current = performance.now() - elapsedAtPauseRef.current;
    const loop = () => {
      const elapsed = performance.now() - startedAtRef.current;
      const ratio = Math.min(elapsed / CHAPTER_MS, 1);
      setProgress(ratio);
      if (ratio >= 1) {
        if (indexRef.current < CHAPTERS.length - 1) {
          // Reset the timer for the next chapter and keep the loop running.
          elapsedAtPauseRef.current = 0;
          startedAtRef.current = performance.now();
          setIndex((i) => i + 1);
          setProgress(0);
        } else {
          // Last chapter finished — stop the loop; effect cleanup resets state.
          elapsedAtPauseRef.current = 0;
          startedAtRef.current = performance.now();
          setPlaying(false);
          return;
        }
      }
      tickRef.current = requestAnimationFrame(loop);
    };
    tickRef.current = requestAnimationFrame(loop);
    return () => {
      if (tickRef.current != null) cancelAnimationFrame(tickRef.current);
      // Save how far into the current chapter we were so a later resume
      // continues from the same spot. Only meaningful when pausing; on
      // close/open the open-effect resets this to 0 anyway.
      elapsedAtPauseRef.current = Math.min(
        performance.now() - startedAtRef.current,
        CHAPTER_MS,
      );
    };
  }, [open, playing]);

  // Esc closes the modal.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      else if (e.key === "ArrowRight") jumpTo(Math.min(index + 1, CHAPTERS.length - 1));
      else if (e.key === "ArrowLeft") jumpTo(Math.max(index - 1, 0));
      else if (e.key === " ") {
        e.preventDefault();
        setPlaying((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, index]);

  const jumpTo = (next: number) => {
    setIndex(next);
    setProgress(0);
    elapsedAtPauseRef.current = 0;
    // The rAF loop reads startedAtRef directly, so resetting it here makes
    // the next frame measure 0ms elapsed for the new chapter.
    startedAtRef.current = performance.now();
  };

  const finish = () => {
    seen.mutate();
    onClose();
  };

  const replay = () => {
    setIndex(0);
    setProgress(0);
    elapsedAtPauseRef.current = 0;
    startedAtRef.current = performance.now();
    setPlaying(true);
  };

  const chapter = useMemo(() => CHAPTERS[index]!, [index]);
  const isLast = index === CHAPTERS.length - 1;

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Product tutorial"
      onClick={finish}
    >
      <div
        className="relative w-full max-w-3xl bg-card text-card-foreground rounded-2xl border border-border shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Chapter progress bars */}
        <div className="flex gap-1 px-4 pt-3">
          {CHAPTERS.map((c, i) => (
            <button
              key={c.key}
              type="button"
              aria-label={`Jump to chapter ${i + 1}: ${c.title}`}
              onClick={() => jumpTo(i)}
              className="flex-1 h-1 rounded-full bg-muted overflow-hidden hover:bg-muted/70"
            >
              <div
                className="h-full bg-primary transition-[width] duration-150"
                style={{
                  width:
                    i < index ? "100%" : i === index ? `${progress * 100}%` : "0%",
                }}
              />
            </button>
          ))}
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-3 pb-2">
          <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
            <Sparkles className="w-3.5 h-3.5 text-primary" />
            <span>PolicyPilot Tutorial</span>
            <span className="text-muted-foreground/60">·</span>
            <span>
              Chapter {index + 1} of {CHAPTERS.length}
            </span>
          </div>
          <button
            type="button"
            onClick={finish}
            className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent"
            aria-label="Close tutorial"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Stage */}
        <div className="relative w-full aspect-video bg-gradient-to-br from-primary/5 via-background to-background overflow-hidden">
          <AnimatePresence mode="wait">
            <motion.div
              key={chapter.key}
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.02 }}
              transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
              className="absolute inset-0"
            >
              <chapter.Scene />
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Caption */}
        <div className="px-6 pt-4 pb-2 min-h-[88px]">
          <AnimatePresence mode="wait">
            <motion.div
              key={chapter.key + "-caption"}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.3 }}
            >
              <h2 className="text-lg font-semibold text-foreground">{chapter.title}</h2>
              <p className="text-sm text-muted-foreground mt-1">{chapter.subtitle}</p>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Controls */}
        <div className="flex items-center justify-between gap-2 px-5 py-3 border-t border-border bg-muted/20">
          <button
            type="button"
            onClick={finish}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            Skip tutorial
          </button>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => jumpTo(Math.max(index - 1, 0))}
              disabled={index === 0}
              className="w-8 h-8 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent disabled:opacity-30 disabled:hover:bg-transparent"
              aria-label="Previous chapter"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setPlaying((v) => !v)}
              className="w-8 h-8 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent"
              aria-label={playing ? "Pause" : "Play"}
            >
              {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={replay}
              className="w-8 h-8 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent"
              aria-label="Replay from start"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                index < CHAPTERS.length - 1 ? jumpTo(index + 1) : finish()
              }
              className="w-8 h-8 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent"
              aria-label={isLast ? "Finish" : "Next chapter"}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={finish}
            className={cn(
              "px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors",
              isLast
                ? "bg-primary text-primary-foreground hover:bg-primary/90"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {isLast ? (
              <>
                <Check className="w-3.5 h-3.5" />
                I'm ready
              </>
            ) : (
              "Got it"
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------------- scenes ---------------------- */

function SceneFrame({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("absolute inset-0 flex items-center justify-center p-8", className)}>
      {children}
    </div>
  );
}

function WelcomeScene() {
  return (
    <SceneFrame>
      <div className="flex flex-col items-center text-center">
        <motion.div
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 220, damping: 18 }}
          className="w-20 h-20 rounded-2xl bg-gradient-to-br from-primary to-primary/70 flex items-center justify-center shadow-xl shadow-primary/30"
        >
          <ShieldCheck className="w-10 h-10 text-primary-foreground" />
        </motion.div>
        <motion.h3
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25, duration: 0.6 }}
          className="text-3xl font-bold text-foreground mt-6"
        >
          Protect more families.
        </motion.h3>
        <motion.p
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.55, duration: 0.6 }}
          className="text-sm text-muted-foreground mt-2 max-w-md"
        >
          A 60-second tour of how PolicyPilot helps you work your mortgage-protection
          leads end-to-end.
        </motion.p>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1.1, duration: 0.4 }}
          className="mt-5 flex items-center gap-2 text-[11px] text-muted-foreground"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
          Tutorial playing
        </motion.div>
      </div>
    </SceneFrame>
  );
}

function PipelineScene() {
  const stages = ["New", "Contacted", "Appointment", "Sold"];
  return (
    <SceneFrame>
      <div className="w-full max-w-2xl">
        <div className="grid grid-cols-4 gap-3">
          {stages.map((s, i) => (
            <motion.div
              key={s}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 + i * 0.08, duration: 0.4 }}
              className="rounded-lg bg-card border border-border p-2.5 min-h-[140px] shadow-sm"
            >
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-muted-foreground mb-2">
                <span>{s}</span>
                <span className="px-1.5 py-0.5 rounded-full bg-primary/10 text-primary text-[9px] font-semibold">
                  {[8, 5, 3, 2][i]}
                </span>
              </div>
              <div className="space-y-1.5">
                {Array.from({ length: 2 }).map((_, j) => (
                  <motion.div
                    key={j}
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: 0.4 + i * 0.08 + j * 0.07, duration: 0.3 }}
                    className="rounded-md bg-muted/40 p-1.5"
                  >
                    <div className="h-1.5 w-3/4 rounded bg-foreground/20 mb-1" />
                    <div className="h-1 w-1/2 rounded bg-foreground/10" />
                  </motion.div>
                ))}
              </div>
            </motion.div>
          ))}
        </div>
        {/* Card flying from "New" → "Contacted" */}
        <motion.div
          initial={{ x: "0%", y: 60, opacity: 0, scale: 0.9 }}
          animate={{
            x: ["0%", "0%", "26%", "26%"],
            y: [60, 60, 60, 60],
            opacity: [0, 1, 1, 0],
            scale: [0.9, 1.05, 1.05, 0.95],
          }}
          transition={{ duration: 4, times: [0, 0.2, 0.8, 1], delay: 1.2, ease: "easeInOut" }}
          className="absolute left-[8%] top-[55%] w-32 rounded-md bg-primary/15 border border-primary/40 px-2 py-1.5 shadow-lg"
        >
          <div className="text-[10px] font-semibold text-primary truncate">Maria Lopez</div>
          <div className="text-[9px] text-primary/70">Mortgage protection · $450K</div>
        </motion.div>
      </div>
    </SceneFrame>
  );
}

function AddLeadScene() {
  return (
    <SceneFrame>
      <div className="w-full max-w-md">
        <motion.div
          initial={{ opacity: 0, y: 20, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.5 }}
          className="rounded-xl bg-card border border-border p-5 shadow-xl"
        >
          <div className="flex items-center gap-2 mb-4">
            <div className="w-8 h-8 rounded-lg bg-primary/15 flex items-center justify-center">
              <UserPlus className="w-4 h-4 text-primary" />
            </div>
            <div className="text-sm font-semibold">New lead</div>
          </div>
          {[
            { label: "Name", value: "Marcus Bennett" },
            { label: "Phone", value: "+1 (555) 220-9148" },
            { label: "Mortgage", value: "$385,000 · 30yr fixed" },
            { label: "Source", value: "Facebook campaign" },
          ].map((f, i) => (
            <motion.div
              key={f.label}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.4 + i * 0.18, duration: 0.35 }}
              className="mb-2 last:mb-0"
            >
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">
                {f.label}
              </div>
              <div className="rounded-md border border-border bg-muted/30 px-2.5 py-1.5 text-xs">
                {f.value}
              </div>
            </motion.div>
          ))}
          <motion.button
            type="button"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 1.3, duration: 0.3 }}
            className="mt-4 w-full rounded-md bg-primary text-primary-foreground text-xs font-semibold py-2"
          >
            Save lead
          </motion.button>
        </motion.div>
      </div>
    </SceneFrame>
  );
}

function LeadProfileScene() {
  // Animated lead profile that demos the two newest enhancements:
  //   1. The "· Age 42" badge that auto-appears next to the phone
  //      number once a date of birth is on file.
  //   2. The Current Insurance section, where typing a Monthly Payment
  //      auto-fills the Annual Premium (= monthly × 12) so the agent
  //      can compare against the policy they want to write.
  // Timing is choreographed inside a single CHAPTER_MS window:
  //   0.0–0.6  card fades in (header + phone)
  //   0.6–1.4  Age badge fades in next to the phone with a soft pulse
  //   1.4–2.2  Current Insurance section reveals
  //   2.2–3.2  Yes / Carrier / Policy Type populate one after another
  //   3.2–4.2  Monthly Payment "$150" types in
  //   4.2–5.0  Annual Premium "$1,800" auto-fills with a highlight
  return (
    <SceneFrame>
      <div className="w-full max-w-md">
        <motion.div
          initial={{ opacity: 0, y: 16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.5 }}
          className="rounded-xl bg-card border border-border p-4 shadow-xl space-y-3"
        >
          {/* Lead header — name + phone + age badge */}
          <div>
            <div className="text-sm font-semibold text-foreground">
              Marcus Bennett
            </div>
            <div className="text-xs text-muted-foreground flex items-center">
              <span>+1 (555) 220-9148</span>
              <motion.span
                initial={{ opacity: 0, x: -4 }}
                animate={{
                  opacity: 1,
                  x: 0,
                  backgroundColor: [
                    "rgba(16,185,129,0)",
                    "rgba(16,185,129,0.18)",
                    "rgba(16,185,129,0)",
                  ],
                }}
                transition={{
                  delay: 0.7,
                  duration: 0.4,
                  backgroundColor: { delay: 0.7, duration: 1.2 },
                }}
                className="ml-2 px-1 rounded text-[11px] font-medium text-foreground"
              >
                · Age 42
              </motion.span>
            </div>
          </div>

          {/* Current Insurance section */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 1.4, duration: 0.4 }}
            className="rounded-lg border border-border bg-white"
          >
            <div className="flex items-center gap-2 px-3 py-2 border-b border-border">
              <ShieldCheck className="w-3.5 h-3.5 text-primary" />
              <span className="text-[11px] font-semibold uppercase tracking-wide text-foreground">
                Current Insurance
              </span>
              <span className="ml-auto text-[10px] text-muted-foreground">
                4/4
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 p-3">
              {[
                { label: "Has Current Insurance", value: "Yes", delay: 2.2 },
                { label: "Insurance Company", value: "State Farm", delay: 2.5 },
                { label: "Policy Type", value: "Term Life", delay: 2.85 },
              ].map((f) => (
                <motion.div
                  key={f.label}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: f.delay, duration: 0.3 }}
                  className="space-y-1"
                >
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground">
                    {f.label}
                  </div>
                  <div className="rounded-md border border-border bg-muted/30 px-2 py-1 text-[11px] font-medium text-foreground">
                    {f.value}
                  </div>
                </motion.div>
              ))}

              {/* Monthly Payment — types in */}
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 3.15, duration: 0.3 }}
                className="space-y-1"
              >
                <div className="text-[9px] uppercase tracking-wider text-muted-foreground">
                  Monthly Payment
                </div>
                <div className="rounded-md border border-primary/40 bg-primary/5 px-2 py-1 text-[11px] font-medium text-foreground min-h-[24px]">
                  <TypingText text="$150" delay={3.35} stepMs={140} />
                </div>
              </motion.div>

              {/* Annual Premium — auto-fills with a highlight pulse */}
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 3.15, duration: 0.3 }}
                className="space-y-1 col-span-2"
              >
                <div className="flex items-center justify-between">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground">
                    Annual Premium
                  </div>
                  <motion.span
                    initial={{ opacity: 0 }}
                    animate={{ opacity: [0, 1, 1, 0] }}
                    transition={{
                      delay: 4.2,
                      duration: 1.4,
                      times: [0, 0.15, 0.7, 1],
                    }}
                    className="text-[9px] font-semibold text-emerald-700"
                  >
                    auto-filled
                  </motion.span>
                </div>
                <motion.div
                  initial={{
                    backgroundColor: "rgba(0,0,0,0)",
                    borderColor: "hsl(var(--border))",
                  }}
                  animate={{
                    backgroundColor: [
                      "rgba(16,185,129,0)",
                      "rgba(16,185,129,0.18)",
                      "rgba(16,185,129,0)",
                    ],
                  }}
                  transition={{ delay: 4.2, duration: 1.2 }}
                  className="rounded-md border border-border bg-muted/30 px-2 py-1 text-[11px] font-medium text-foreground min-h-[24px]"
                >
                  <motion.span
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: 4.2, duration: 0.2 }}
                  >
                    $1,800
                  </motion.span>
                </motion.div>
              </motion.div>
            </div>
          </motion.div>
        </motion.div>
      </div>
    </SceneFrame>
  );
}

/** Tiny "typewriter" used by LeadProfileScene to make the Monthly
 *  Payment field feel like it's being typed — small detail, but it
 *  sells the auto-fill behavior because the agent visibly sees the
 *  trigger before the annual lights up. */
function TypingText({
  text,
  delay = 0,
  stepMs = 120,
}: {
  text: string;
  delay?: number;
  stepMs?: number;
}) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    setShown(0);
    const start = setTimeout(() => {
      let i = 0;
      const id = setInterval(() => {
        i += 1;
        setShown(i);
        if (i >= text.length) clearInterval(id);
      }, stepMs);
      // Stash the interval id on the timeout so we can clear both.
      (start as unknown as { _id?: ReturnType<typeof setInterval> })._id = id;
    }, delay * 1000);
    return () => {
      clearTimeout(start);
      const id = (start as unknown as { _id?: ReturnType<typeof setInterval> })._id;
      if (id) clearInterval(id);
    };
  }, [text, delay, stepMs]);
  return (
    <>
      {text.slice(0, shown)}
      {shown < text.length && (
        <span className="inline-block w-[1px] h-3 align-middle bg-foreground/60 ml-0.5 animate-pulse" />
      )}
    </>
  );
}

function NotesScene() {
  return (
    <SceneFrame>
      <div className="w-full max-w-md space-y-3">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="rounded-xl bg-card border border-border p-4 shadow-md"
        >
          <div className="flex items-center justify-between text-[11px] text-muted-foreground mb-2">
            <span className="font-medium text-foreground">Jordan Rivers</span>
            <span>just now</span>
          </div>
          <div className="text-sm leading-relaxed">
            Spoke with Marcus — wants to compare a 20yr term and a return-of-premium option.{" "}
            <motion.span
              initial={{ backgroundColor: "rgba(0,0,0,0)" }}
              animate={{ backgroundColor: "rgba(31,69,122,0.18)" }}
              transition={{ delay: 0.9, duration: 0.4 }}
              className="rounded px-1 font-semibold text-primary"
            >
              @Sasha
            </motion.span>{" "}
            can you pull a quick quote?
          </div>
        </motion.div>
        <motion.div
          initial={{ opacity: 0, x: 10 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 1.4, duration: 0.4 }}
          className="flex items-start gap-2.5 rounded-lg border border-primary/30 bg-primary/5 p-3"
        >
          <div className="w-8 h-8 rounded-full bg-primary/15 flex items-center justify-center flex-shrink-0">
            <AtSign className="w-4 h-4 text-primary" />
          </div>
          <div className="text-xs">
            <div className="font-semibold text-foreground">Sasha gets a notification</div>
            <div className="text-muted-foreground mt-0.5">
              "Jordan Rivers mentioned you in a note"
            </div>
          </div>
        </motion.div>
      </div>
    </SceneFrame>
  );
}

function CallsScene() {
  return (
    <SceneFrame>
      <div className="w-full max-w-2xl grid grid-cols-2 gap-4">
        <motion.div
          initial={{ opacity: 0, x: -16 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.45 }}
          className="rounded-xl bg-card border border-border p-4 shadow-md"
        >
          <div className="flex items-center gap-2 mb-3">
            <motion.div
              animate={{ scale: [1, 1.1, 1] }}
              transition={{ duration: 1.6, repeat: Infinity }}
              className="w-9 h-9 rounded-full bg-emerald-500/15 flex items-center justify-center"
            >
              <Phone className="w-4 h-4 text-emerald-600" />
            </motion.div>
            <div>
              <div className="text-sm font-semibold">Marcus Bennett</div>
              <div className="text-[11px] text-muted-foreground">Calling…</div>
            </div>
          </div>
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
            Live duration
          </div>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.4 }}
            className="font-mono text-lg text-foreground"
          >
            00:42
          </motion.div>
        </motion.div>
        <motion.div
          initial={{ opacity: 0, x: 16 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.45, delay: 0.2 }}
          className="rounded-xl bg-card border border-border p-4 shadow-md"
        >
          <div className="flex items-center gap-2 mb-3">
            <ListChecks className="w-4 h-4 text-primary" />
            <div className="text-sm font-semibold">Mortgage Protection script</div>
          </div>
          {[
            "Confirm mortgage balance and term",
            "Ask about spouse and dependents",
            "Position 20yr term vs return-of-premium",
            "Set the appointment",
          ].map((line, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, x: 6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.5 + i * 0.18, duration: 0.3 }}
              className="flex items-start gap-2 text-xs text-muted-foreground mb-1.5"
            >
              <span className="mt-1 w-1 h-1 rounded-full bg-primary flex-shrink-0" />
              {line}
            </motion.div>
          ))}
        </motion.div>
      </div>
    </SceneFrame>
  );
}

function TextsScene() {
  const messages = [
    { from: "you", body: "Hi Marcus, this is Jordan with PolicyPilot — got a sec?", delay: 0.2 },
    { from: "lead", body: "Sure, what's up?", delay: 1.2 },
    { from: "you", body: "Wanted to share two protection options for your $385K mortgage.", delay: 2.2 },
    { from: "lead", body: "Send them over, I'll take a look tonight.", delay: 3.4 },
  ];
  return (
    <SceneFrame>
      <div className="w-full max-w-md rounded-xl bg-card border border-border p-3 shadow-md">
        <div className="flex items-center gap-2 px-2 py-1.5 mb-2 text-xs text-muted-foreground border-b border-border">
          <MessageSquare className="w-3.5 h-3.5" />
          <span>SMS · Marcus Bennett</span>
        </div>
        <div className="space-y-2 px-1 py-1">
          {messages.map((m, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ delay: m.delay, duration: 0.3 }}
              className={cn(
                "max-w-[80%] rounded-2xl px-3 py-1.5 text-xs",
                m.from === "you"
                  ? "ml-auto bg-primary text-primary-foreground"
                  : "mr-auto bg-muted text-foreground",
              )}
            >
              {m.body}
            </motion.div>
          ))}
        </div>
      </div>
    </SceneFrame>
  );
}

function NotificationsScene() {
  return (
    <SceneFrame>
      <div className="w-full max-w-sm relative">
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          className="flex items-center gap-2 mb-3"
        >
          <div className="relative">
            <Bell className="w-6 h-6 text-foreground" />
            <motion.span
              initial={{ scale: 0 }}
              animate={{ scale: [0, 1.2, 1] }}
              transition={{ delay: 0.6, duration: 0.5 }}
              className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center"
            >
              2
            </motion.span>
          </div>
          <span className="text-sm font-semibold">Notifications</span>
        </motion.div>
        <div className="rounded-xl bg-card border border-border shadow-md overflow-hidden">
          {[
            { Icon: AtSign, title: "Jordan mentioned you in a note", body: "Can you pull a quote?", color: "primary" as const, delay: 0.9 },
            { Icon: MessageSquare, title: "New text from Marcus Bennett", body: "Send them over, I'll take a look tonight.", color: "emerald" as const, delay: 1.5 },
          ].map((item, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: item.delay, duration: 0.35 }}
              className="flex gap-2.5 p-3 border-b border-border/50 last:border-b-0 bg-primary/5"
            >
              <span
                className={cn(
                  "w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0",
                  item.color === "primary"
                    ? "bg-primary/15 text-primary"
                    : "bg-emerald-500/15 text-emerald-600",
                )}
              >
                <item.Icon className="w-3.5 h-3.5" />
              </span>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-semibold text-foreground">{item.title}</div>
                <div className="text-[11px] text-muted-foreground truncate">{item.body}</div>
              </div>
              <span className="w-1.5 h-1.5 rounded-full bg-primary self-center" />
            </motion.div>
          ))}
        </div>
      </div>
    </SceneFrame>
  );
}

function BulkOutreachScene() {
  const fanMessages = [
    { name: "Maria Lopez", body: "Hi Maria — congrats on the new home!", delay: 1.6, x: -110, rot: -8 },
    { name: "Marcus Bennett", body: "Hey Marcus, quick question about your $385K mortgage…", delay: 1.85, x: 0, rot: 0 },
    { name: "Priya Shah", body: "Hi Priya — circling back on protecting your loan.", delay: 2.1, x: 110, rot: 8 },
  ];
  return (
    <SceneFrame>
      <div className="w-full max-w-2xl">
        <div className="grid grid-cols-2 gap-3">
          {[
            { label: "Fresh script", tint: "emerald", body: "Hi {{firstName}} — congrats on the new home!" },
            { label: "Aged script", tint: "amber", body: "Hey {{firstName}}, circling back on your {{mortgageCompany}} loan." },
          ].map((s, i) => (
            <motion.div
              key={s.label}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 + i * 0.15, duration: 0.4 }}
              className="rounded-xl bg-card border border-border p-3 shadow-sm"
            >
              <div className="flex items-center justify-between mb-2">
                <span
                  className={cn(
                    "text-[10px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded-full",
                    s.tint === "emerald"
                      ? "bg-emerald-500/15 text-emerald-700"
                      : "bg-amber-500/20 text-amber-700",
                  )}
                >
                  {s.label}
                </span>
                <Check className="w-3.5 h-3.5 text-primary" />
              </div>
              <div className="text-[11px] text-muted-foreground leading-snug">{s.body}</div>
            </motion.div>
          ))}
        </div>
        <motion.button
          type="button"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.7, duration: 0.35 }}
          className="mt-3 w-full rounded-md bg-primary text-primary-foreground text-xs font-semibold py-2 flex items-center justify-center gap-1.5"
        >
          <Send className="w-3.5 h-3.5" />
          Send to 247 leads
        </motion.button>
        <div className="relative h-24 mt-2">
          {fanMessages.map((m, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 0, x: 0, rotate: 0, scale: 0.85 }}
              animate={{
                opacity: [0, 1, 1, 0.85],
                y: [0, -16, -28, -28],
                x: [0, m.x * 0.4, m.x, m.x],
                rotate: [0, m.rot * 0.5, m.rot, m.rot],
                scale: [0.85, 1, 1, 1],
              }}
              transition={{ duration: 2.2, delay: m.delay, times: [0, 0.4, 0.7, 1], ease: "easeOut" }}
              className="absolute left-1/2 top-1 -translate-x-1/2 w-44 rounded-2xl bg-primary text-primary-foreground px-3 py-1.5 shadow-lg"
            >
              <div className="text-[10px] font-semibold opacity-90 truncate">{m.name}</div>
              <div className="text-[10px] opacity-80 truncate">{m.body}</div>
            </motion.div>
          ))}
        </div>
      </div>
    </SceneFrame>
  );
}

function AiRepliesScene() {
  return (
    <SceneFrame>
      <div className="w-full max-w-md space-y-2">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          className="mr-auto max-w-[80%] rounded-2xl bg-muted text-foreground px-3 py-1.5 text-xs"
        >
          Yeah Thursday at 3pm works for me.
        </motion.div>
        <motion.div
          initial={{ opacity: 0, y: 8, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ delay: 0.9, duration: 0.4 }}
          className="rounded-xl border border-primary/40 bg-primary/5 p-3 shadow-md"
        >
          <div className="flex items-center gap-2 mb-2">
            <span className="w-7 h-7 rounded-full bg-primary/15 flex items-center justify-center">
              <Wand2 className="w-3.5 h-3.5 text-primary" />
            </span>
            <div className="flex-1">
              <div className="text-[11px] font-semibold text-foreground">AI draft ready</div>
              <div className="text-[10px] text-muted-foreground">Marcus Bennett · just now</div>
            </div>
            <span className="text-[9px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700">
              Picked time
            </span>
          </div>
          <div className="text-[11px] text-foreground leading-snug bg-card rounded-md p-2 border border-border">
            Perfect — you're booked for Thursday at 3:00 PM. I'll send a reminder. Looking forward to it!
          </div>
          <div className="flex items-center gap-1.5 mt-2">
            <motion.button
              type="button"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 1.6, duration: 0.3 }}
              className="flex-1 rounded-md bg-primary text-primary-foreground text-[10px] font-semibold py-1.5 flex items-center justify-center gap-1"
            >
              <Send className="w-3 h-3" />
              Send
            </motion.button>
            <motion.button
              type="button"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 1.7, duration: 0.3 }}
              className="rounded-md border border-border text-[10px] py-1.5 px-2"
            >
              Edit
            </motion.button>
            <motion.button
              type="button"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 1.8, duration: 0.3 }}
              className="rounded-md border border-border text-[10px] py-1.5 px-2 text-muted-foreground"
            >
              Dismiss
            </motion.button>
          </div>
        </motion.div>
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 2.4, duration: 0.4 }}
          className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2"
        >
          <CalendarCheck className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          <div className="text-[11px] text-foreground">
            <span className="font-semibold">Auto-book on:</span>
            <span className="text-muted-foreground"> appointment added to your calendar</span>
          </div>
        </motion.div>
      </div>
    </SceneFrame>
  );
}

function OutcomeLabelsScene() {
  // Four outcome buttons exactly as they appear on the LeadDetail
  // Outcome card. Sold and Cancelled are highlighted because tapping
  // them prompts for the annual premium — the key new behavior we
  // want the agent to learn.
  const buttons: Array<{
    key: "sold" | "in_progress" | "dead" | "cancelled";
    label: string;
    Icon: typeof BadgeCheck;
    tint: string;
    activeTint: string;
  }> = [
    { key: "sold", label: "Sold", Icon: BadgeCheck, tint: "text-emerald-700", activeTint: "bg-emerald-500/15 border-emerald-500/40" },
    { key: "in_progress", label: "In Progress", Icon: Loader2, tint: "text-amber-700", activeTint: "bg-amber-500/15 border-amber-500/40" },
    { key: "dead", label: "Dead", Icon: XCircle, tint: "text-rose-700", activeTint: "bg-rose-500/15 border-rose-500/40" },
    { key: "cancelled", label: "Cancelled", Icon: XCircle, tint: "text-rose-700", activeTint: "bg-rose-500/15 border-rose-500/40" },
  ];

  return (
    <SceneFrame>
      <div className="w-full max-w-md relative">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="rounded-xl bg-card border border-border p-4 shadow-md"
        >
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="text-sm font-semibold text-foreground">Marcus Bennett</div>
              <div className="text-[10px] text-muted-foreground">Mortgage protection · $385K</div>
            </div>
            <span className="text-[9px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700">
              Sold
            </span>
          </div>
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1.5">
            Outcome
          </div>
          <div className="grid grid-cols-2 gap-2">
            {buttons.map((b, i) => (
              <motion.div
                key={b.key}
                initial={{ opacity: 0, y: 6 }}
                animate={{
                  opacity: 1,
                  y: 0,
                  // Sold (i=0) lights up at 1.0s to show the user "tapping" it.
                  // Cancelled (i=3) lights up at 3.7s so the dialog flow can
                  // feature a second outcome and reinforce the pattern.
                  ...(i === 0 || i === 3
                    ? { boxShadow: ["0 0 0 0 rgba(16,185,129,0)", "0 0 0 4px rgba(16,185,129,0.15)", "0 0 0 0 rgba(16,185,129,0)"] }
                    : {}),
                }}
                transition={{
                  delay: 0.15 + i * 0.08,
                  duration: 0.35,
                  ...(i === 0 ? { boxShadow: { delay: 1.0, duration: 0.6 } } : {}),
                  ...(i === 3 ? { boxShadow: { delay: 3.7, duration: 0.6 } } : {}),
                }}
                className={cn(
                  "rounded-md border px-2 py-2 flex items-center gap-1.5 text-[11px] font-medium",
                  // The "active" tint on Sold lights on after the first tap.
                  i === 0 ? `${b.activeTint} ${b.tint}` : "border-border bg-card text-muted-foreground",
                )}
              >
                <b.Icon className={cn("w-3.5 h-3.5", b.key === "in_progress" && "animate-spin")} />
                {b.label}
                {b.key === "sold" && (
                  <span className="ml-auto text-[9px] font-semibold text-emerald-700">$3,840</span>
                )}
              </motion.div>
            ))}
          </div>
        </motion.div>

        {/* Premium-entry dialog pops up the first time Sold is tapped */}
        <motion.div
          initial={{ opacity: 0, y: 14, scale: 0.96 }}
          animate={{
            opacity: [0, 1, 1, 0],
            y: [14, 0, 0, -6],
            scale: [0.96, 1, 1, 0.97],
          }}
          transition={{ duration: 2.4, delay: 1.3, times: [0, 0.2, 0.85, 1] }}
          className="absolute left-1/2 -translate-x-1/2 -bottom-2 w-64 rounded-xl bg-card border border-emerald-500/40 shadow-2xl p-3 z-10"
        >
          <div className="flex items-center gap-2 mb-2">
            <BadgeCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span className="text-xs font-semibold text-foreground">Mark as Sold</span>
          </div>
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
            Annual premium
          </div>
          <div className="rounded-md border border-border bg-muted/30 px-2 py-1.5 text-xs flex items-center gap-1">
            <span className="text-muted-foreground">$</span>
            <motion.span
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 1.7, duration: 0.3 }}
              className="font-semibold text-foreground"
            >
              3,840
            </motion.span>
          </div>
          <button
            type="button"
            className="mt-2 w-full rounded-md bg-primary text-primary-foreground text-[10px] font-semibold py-1.5"
          >
            Save
          </button>
        </motion.div>
      </div>
    </SceneFrame>
  );
}

function SalesDashboardScene() {
  const tiles = [
    { label: "Leads Sold", value: "$11,420", sub: "3 sold this week", Icon: TrendingUp, accent: "bg-emerald-50 text-emerald-700" },
    { label: "Cancellations", value: "$1,280", sub: "1 cancelled", Icon: TrendingDown, accent: "bg-rose-50 text-rose-700" },
    { label: "Annual Premium", value: "$10,140", sub: "Sold − cancelled", Icon: DollarSign, accent: "bg-indigo-50 text-indigo-700" },
    { label: "Your Commission", value: "$1,521", sub: "15% of annual premium", Icon: Trophy, accent: "bg-amber-50 text-amber-700" },
  ];
  // Highlighted month in the calendar popover.
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  return (
    <SceneFrame>
      <div className="w-full max-w-2xl relative">
        {/* Period selector + calendar trigger row */}
        <div className="flex items-center justify-between mb-2">
          <div className="text-xs font-semibold text-foreground">Dashboard</div>
          <div className="flex items-center gap-1.5">
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
              className="text-[10px] rounded-md border border-border bg-card px-2 py-1 text-muted-foreground flex items-center gap-1"
            >
              This Week
            </motion.div>
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{
                opacity: 1,
                y: 0,
                boxShadow: ["0 0 0 0 rgba(31,69,122,0)", "0 0 0 3px rgba(31,69,122,0.18)", "0 0 0 0 rgba(31,69,122,0)"],
              }}
              transition={{ duration: 0.3, delay: 0.1, boxShadow: { delay: 2.0, duration: 0.6 } }}
              className="text-[10px] rounded-md border border-border bg-card px-2 py-1 text-foreground flex items-center gap-1"
            >
              <CalendarDays className="w-3 h-3" />
              Pick month
            </motion.div>
          </div>
        </div>

        {/* KPI tiles */}
        <div className="grid grid-cols-4 gap-2">
          {tiles.map((t, i) => (
            <motion.div
              key={t.label}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 + i * 0.1, duration: 0.4 }}
              className="rounded-lg bg-card border border-border p-2.5 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <span className="text-[9px] uppercase tracking-wider text-muted-foreground font-medium">
                  {t.label}
                </span>
                <div className={cn("w-5 h-5 rounded-md flex items-center justify-center", t.accent)}>
                  <t.Icon className="w-2.5 h-2.5" />
                </div>
              </div>
              <div className="text-base font-bold text-foreground tabular-nums mt-1.5">
                {t.value}
              </div>
              <div className="text-[9px] text-muted-foreground">{t.sub}</div>
            </motion.div>
          ))}
        </div>

        {/* Recent sold list — kept minimal so the calendar popover is the hero */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.7, duration: 0.4 }}
          className="mt-2 rounded-lg bg-card border border-border p-2.5"
        >
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1.5">
            Recent Sold &amp; Cancelled
          </div>
          {[
            { name: "Marcus Bennett", premium: "+$3,840", tone: "emerald", delay: 0.9 },
            { name: "Maria Lopez", premium: "+$4,200", tone: "emerald", delay: 1.05 },
            { name: "Priya Shah", premium: "−$1,280", tone: "rose", delay: 1.2 },
          ].map((row) => (
            <motion.div
              key={row.name}
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: row.delay, duration: 0.3 }}
              className="flex items-center justify-between py-0.5"
            >
              <span className="text-[11px] text-foreground">{row.name}</span>
              <span
                className={cn(
                  "text-[11px] font-semibold tabular-nums",
                  row.tone === "emerald" ? "text-emerald-700" : "text-rose-700",
                )}
              >
                {row.premium}
              </span>
            </motion.div>
          ))}
        </motion.div>

        {/* Calendar popover — slides in from the "Pick month" button to
            show the agent how to look back at history. April lights up
            as the "selected" month so it feels like a real interaction. */}
        <motion.div
          initial={{ opacity: 0, scale: 0.92, y: -6 }}
          animate={{
            opacity: [0, 1, 1, 0],
            scale: [0.92, 1, 1, 0.96],
            y: [-6, 0, 0, -4],
          }}
          transition={{ duration: 3.2, delay: 2.2, times: [0, 0.15, 0.85, 1] }}
          className="absolute right-0 top-9 w-56 rounded-xl bg-card border border-border shadow-2xl p-2.5 z-10"
        >
          <div className="flex items-center justify-between mb-2">
            <ChevronLeftIcon className="w-3 h-3 text-muted-foreground" />
            <span className="text-[11px] font-semibold text-foreground">2026</span>
            <ChevronRight className="w-3 h-3 text-muted-foreground" />
          </div>
          <div className="grid grid-cols-3 gap-1">
            {months.map((m, i) => {
              const isSelected = i === 3; // April
              const isFuture = i > 4; // hide future-ish months
              return (
                <motion.div
                  key={m}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: isFuture ? 0.35 : 1 }}
                  transition={{ delay: 2.4 + i * 0.02, duration: 0.2 }}
                  className={cn(
                    "rounded-md text-[10px] py-1 text-center border",
                    isSelected
                      ? "bg-primary text-primary-foreground border-primary font-semibold"
                      : "border-transparent text-foreground",
                  )}
                >
                  {m}
                </motion.div>
              );
            })}
          </div>
        </motion.div>
      </div>
    </SceneFrame>
  );
}

function TeamOverridesScene() {
  // Three teammate sales animate in one by one, each adding to a
  // running "Override Earned" total at the top — visually selling the
  // pitch that you earn every time a member of your team closes.
  const sales = [
    { name: "Sam Rivera", premium: "$3,200", override: "+$320", delay: 0.7 },
    { name: "Priya Shah", premium: "$2,800", override: "+$280", delay: 1.3 },
    { name: "Marcus Bennett", premium: "$4,500", override: "+$450", delay: 1.9 },
  ];
  return (
    <SceneFrame>
      <div className="w-full max-w-xl relative">
        {/* Owner's "Team Overrides" tile — the running total the agent
            is building toward. */}
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="rounded-xl border border-violet-200 bg-violet-50/70 p-4 mb-3 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-md bg-violet-200/80 flex items-center justify-center">
                <Users className="w-4 h-4 text-violet-700" />
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-violet-900/70 font-semibold">
                  Override Earned
                </div>
                <div className="text-[10px] text-violet-900/60">From your team's sales</div>
              </div>
            </div>
            <motion.div
              key="total"
              className="text-2xl font-bold text-violet-700 tabular-nums"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.3 }}
            >
              <motion.span
                animate={{
                  // Steps up as each sale lands.
                  opacity: [0, 1, 1, 1, 1, 1, 1],
                }}
              >
                <CountUpSteps
                  steps={["$0", "$0", "$320", "$320", "$600", "$600", "$1,050"]}
                  delays={[0, 0.6, 0.7, 1.2, 1.3, 1.8, 1.9]}
                />
              </motion.span>
            </motion.div>
          </div>

          {/* Override % editor pill — taught visually so they know
              where this money comes from. */}
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.25, duration: 0.4 }}
            className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-violet-300 bg-white px-2 py-1 text-[10px] font-semibold text-violet-800"
          >
            <Percent className="w-3 h-3" />
            10% override on every member sale
          </motion.div>
        </motion.div>

        {/* Per-teammate sale rows — each one slides in and the override
            amount on the right pulses to draw the eye. */}
        <div className="rounded-xl border border-border bg-card p-3 space-y-1.5">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
            Teammate Sales (this week)
          </div>
          {sales.map((s) => (
            <motion.div
              key={s.name}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: s.delay, duration: 0.35 }}
              className="flex items-center justify-between py-1"
            >
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 rounded-full bg-muted flex items-center justify-center text-[10px] font-semibold text-foreground/70 flex-shrink-0">
                  {s.name[0]}
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-foreground truncate">
                    {s.name}
                  </div>
                  <div className="text-[9px] text-muted-foreground">
                    Sold · {s.premium} annual premium
                  </div>
                </div>
              </div>
              <motion.span
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{
                  scale: [0.9, 1.15, 1],
                  opacity: 1,
                }}
                transition={{ delay: s.delay + 0.05, duration: 0.5 }}
                className="text-[12px] font-semibold tabular-nums text-violet-700"
              >
                {s.override}
              </motion.span>
            </motion.div>
          ))}
        </div>
      </div>
    </SceneFrame>
  );
}

/**
 * Tiny helper for the override-earned counter — flips between text
 * snapshots at the given delays so the number visibly steps up as
 * each teammate sale lands. Pure presentational, used only by
 * TeamOverridesScene above.
 */
function CountUpSteps({ steps, delays }: { steps: string[]; delays: number[] }) {
  const [idx, setIdx] = useState(0);
  useEffect(() => {
    const timers = delays.map((d, i) =>
      window.setTimeout(() => setIdx(i), d * 1000),
    );
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [delays]);
  return <>{steps[idx]}</>;
}

function GlobalSearchScene() {
  // The dashboard header search demo — a phone number gets typed into
  // a focused input one character at a time, then a results dropdown
  // animates open below it with a few matching leads. Sells the "find
  // anyone in two keystrokes" promise.
  const typed = "555-0142";
  const [shown, setShown] = useState("");
  useEffect(() => {
    setShown("");
    const timers: number[] = [];
    for (let i = 1; i <= typed.length; i++) {
      timers.push(window.setTimeout(() => setShown(typed.slice(0, i)), 400 + i * 90));
    }
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, []);

  const results = [
    { name: "Maria Lopez", meta: "(415) 555-0142 · POL-9921", stage: "Sold" },
    { name: "Carlos Reyes", meta: "(212) 555-0142 · SSN •4421", stage: "Contacted" },
    { name: "Jasmine Park", meta: "(305) 555-0142 · POL-3340", stage: "Appt Set" },
  ];

  return (
    <SceneFrame>
      <div className="w-full max-w-lg relative">
        {/* Mock dashboard header — title on the left, search on the
            right where it actually lives in the real app. */}
        <div className="flex items-center justify-between mb-2">
          <div className="text-xs font-semibold text-foreground">Dashboard</div>
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{
              opacity: 1,
              y: 0,
              boxShadow: [
                "0 0 0 0 rgba(31,69,122,0)",
                "0 0 0 3px rgba(31,69,122,0.18)",
                "0 0 0 3px rgba(31,69,122,0.18)",
              ],
            }}
            transition={{ duration: 0.4, boxShadow: { delay: 0.3, duration: 0.6 } }}
            className="relative w-64 rounded-md border border-border bg-card"
          >
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <div className="pl-7 pr-2 py-1.5 text-[11px] text-foreground tabular-nums min-h-[26px] flex items-center">
              {shown}
              <motion.span
                animate={{ opacity: [1, 0, 1] }}
                transition={{ duration: 0.9, repeat: Infinity }}
                className="inline-block w-[1px] h-3 bg-foreground/70 ml-[1px]"
              />
            </div>
          </motion.div>
        </div>

        {/* Result dropdown — slides down once the user has typed enough
            to look like a real query. */}
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 1.6, duration: 0.4 }}
          className="absolute right-0 top-9 w-72 rounded-md border border-border bg-popover shadow-xl overflow-hidden z-10"
        >
          {results.map((r, i) => (
            <motion.div
              key={r.name}
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 1.7 + i * 0.12, duration: 0.3 }}
              className={cn(
                "px-2.5 py-2 flex items-center justify-between gap-2 border-b border-border last:border-b-0",
                i === 0 && "bg-accent/60",
              )}
            >
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-foreground truncate">
                  {r.name}
                </div>
                <div className="text-[9px] text-muted-foreground truncate">{r.meta}</div>
              </div>
              <span className="text-[8px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground flex-shrink-0">
                {r.stage}
              </span>
            </motion.div>
          ))}
        </motion.div>

        {/* Footnote of searchable fields — drives home the four ways
            you can find a lead. */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 2.6, duration: 0.4 }}
          className="absolute left-0 right-0 -bottom-2 flex justify-center gap-1.5 flex-wrap"
        >
          {["Name", "Phone", "Policy #", "Last 4 SSN"].map((label, i) => (
            <motion.span
              key={label}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 2.7 + i * 0.08, duration: 0.3 }}
              className="text-[9px] font-medium px-1.5 py-0.5 rounded-full bg-primary/10 text-primary"
            >
              {label}
            </motion.span>
          ))}
        </motion.div>
      </div>
    </SceneFrame>
  );
}

function DoneScene() {
  return (
    <SceneFrame>
      <div className="flex flex-col items-center text-center">
        <motion.div
          initial={{ scale: 0, rotate: -90 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ type: "spring", stiffness: 200, damping: 15 }}
          className="w-20 h-20 rounded-full bg-emerald-500/15 flex items-center justify-center"
        >
          <Check className="w-10 h-10 text-emerald-600" strokeWidth={3} />
        </motion.div>
        <motion.h3
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4, duration: 0.5 }}
          className="text-2xl font-bold mt-5"
        >
          That's the basics.
        </motion.h3>
        <motion.p
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.7, duration: 0.5 }}
          className="text-sm text-muted-foreground mt-2 max-w-md"
        >
          Add your first lead, send a text, mark a sale, and watch your dashboard
          light up. You can replay this any time from the Tutorial tab in the sidebar.
        </motion.p>
        {/* Subtle confetti dots */}
        {Array.from({ length: 14 }).map((_, i) => (
          <motion.span
            key={i}
            initial={{ opacity: 0, y: 0, x: 0 }}
            animate={{
              opacity: [0, 1, 0],
              y: [0, -60 - Math.random() * 40, -120],
              x: [(i - 7) * 14, (i - 7) * 22, (i - 7) * 30],
              rotate: [0, Math.random() * 240],
            }}
            transition={{ duration: 2.4, delay: 0.5 + i * 0.05, repeat: Infinity, repeatDelay: 1.6 }}
            className={cn(
              "absolute top-1/2 left-1/2 w-1.5 h-1.5 rounded-sm",
              ["bg-primary", "bg-emerald-500", "bg-amber-400", "bg-rose-400"][i % 4],
            )}
          />
        ))}
      </div>
    </SceneFrame>
  );
}

/** Tiny utility — used by the sidebar tab to know if the user is new. */
export function shouldAutoOpenTutorial(profile: UserProfile | undefined | null): boolean {
  if (!profile) return false;
  return profile.tutorialSeenAt == null;
}
