import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useLocation } from "wouter";
import {
  X,
  ChevronLeft,
  ChevronRight,
  Check,
  Phone,
  MessageSquare,
  Bell,
  ShieldCheck,
  UserPlus,
  Sparkles,
  Send,
  Wand2,
  CalendarDays,
  DollarSign,
  Search,
  Users,
  FileText,
  ArrowRight,
} from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { markTutorialSeen, type UserProfile } from "@/lib/api-users";
import { cn } from "@/lib/utils";

/**
 * Self-paced product walkthrough. Replaces the old auto-playing
 * "video" tutorial — agents now move at their own pace, read what
 * each tool does, and can jump straight to the page that hosts it
 * via the per-step "Take me there" button.
 *
 * Each step has:
 *   - an icon + short headline
 *   - one-sentence summary of what the tool is for
 *   - a small numbered list of how to actually use it
 *   - an optional `route` so we can navigate the user to the page
 */
type Step = {
  key: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  summary: string;
  howTo: string[];
  /** If set, the "Take me there" button appears and routes here. */
  route?: string;
  routeLabel?: string;
};

const STEPS: Step[] = [
  {
    key: "welcome",
    icon: ShieldCheck,
    title: "Welcome to PolicyPilot",
    summary:
      "Your CRM for mortgage-protection life-insurance agents. This walkthrough takes about two minutes — click Next to move at your own pace.",
    howTo: [
      "Use Next / Back to step through the most important tools.",
      "Hit Take me there on any step to jump straight to that page.",
      "You can replay this any time from the Tutorial tab in the sidebar.",
    ],
  },
  {
    key: "pipeline",
    icon: Users,
    title: "Pipeline — every lead in one place",
    summary:
      "The Pipeline page shows every lead in the right column for their stage: New, Contacted, Appointment, Sold, and more.",
    howTo: [
      "Drag a lead card sideways to move it between stages.",
      "Tap + Add lead to enter one by hand, or Import CSV to upload a whole list.",
      "Click any card to open the lead's full profile.",
    ],
    route: "/pipeline",
    routeLabel: "Open Pipeline",
  },
  {
    key: "leadProfile",
    icon: UserPlus,
    title: "Lead profile — your command center for one person",
    summary:
      "Everything about a lead lives here: contact info, mortgage details, notes, calls, texts, and outcome buttons.",
    howTo: [
      "Edit any field inline — name, phone, address, mortgage, beneficiary, current insurance.",
      "Use the Notes section to log what happened on each call (you can @mention a teammate).",
      "Tap Sold or Cancelled at the top, enter the annual premium, and your dashboard updates automatically.",
    ],
  },
  {
    key: "scripts",
    icon: FileText,
    title: "Scripts — auto-filled with the lead's info",
    summary:
      "Open a script from a lead profile and placeholders like {{first_name}}, {{lender_name}}, and {{loan_amount}} are replaced with that lead's real info.",
    howTo: [
      "Go to Scripts to add, edit, or reorder your call scripts and rebuttals.",
      "On a lead profile, tap a script to read it with the lead's data already filled in.",
      "Use Show raw if you ever want to see the original wording with the placeholders.",
    ],
    route: "/scripts",
    routeLabel: "Open Scripts",
  },
  {
    key: "calls",
    icon: Phone,
    title: "Calls — dial with the script next to you",
    summary:
      "From any lead profile, tap the phone number to dial. Your selected call script stays open beside the call so you stay on point.",
    howTo: [
      "Tap the phone number on a lead to start a call.",
      "Pick a script from the dropdown — the merged version is what shows on screen.",
      "After the call, drop a note and update the stage in one tap.",
    ],
  },
  {
    key: "messages",
    icon: MessageSquare,
    title: "Two-way texting + AI replies",
    summary:
      "Send SMS to any lead and read replies in the Messages inbox. When a lead writes back, the AI drafts a response — and can even book the appointment for you.",
    howTo: [
      "Go to Messages to see every conversation in one place.",
      "Open a thread to send a text or review the AI-suggested reply.",
      "Tap Send to send the AI draft as-is, or edit it first.",
    ],
    route: "/messages",
    routeLabel: "Open Messages",
  },
  {
    key: "bulkOutreach",
    icon: Send,
    title: "Bulk outreach on autopilot",
    summary:
      "Pick a Fresh and an Aged script and PolicyPilot personalizes and sends each lead the right one — so you can work a whole list in minutes.",
    howTo: [
      "From Pipeline, select multiple leads (or a whole stage).",
      "Choose Bulk text, pick the Fresh and Aged scripts, and review the preview.",
      "Hit Send — replies land in your Messages inbox.",
    ],
    route: "/pipeline",
    routeLabel: "Try it from Pipeline",
  },
  {
    key: "appointments",
    icon: CalendarDays,
    title: "Appointments — synced to your calendar",
    summary:
      "Book a meeting with a lead and it syncs to Google Calendar so you (and the lead) get reminders.",
    howTo: [
      "Open a lead profile and tap Book appointment.",
      "Pick a date / time — the calendar invite goes out automatically.",
      "See everything coming up on the Appointments page.",
    ],
    route: "/appointments",
    routeLabel: "Open Appointments",
  },
  {
    key: "salesDashboard",
    icon: DollarSign,
    title: "Home dashboard — see your cut at a glance",
    summary:
      "The Home page shows sold premium, cancellations, net, and your commission for the month. Open the calendar to look back at any past month.",
    howTo: [
      "Tap any tile (Sold, Cancelled, Net) to drill into the leads behind that number.",
      "Use the month picker to switch periods.",
      "Mark a lead Sold from anywhere and it shows up here instantly.",
    ],
    route: "/",
    routeLabel: "Open Dashboard",
  },
  {
    key: "team",
    icon: Users,
    title: "Team & overrides",
    summary:
      "Set an override % on your team. When a teammate marks a lead Sold, you automatically earn a cut — and it shows on your dashboard.",
    howTo: [
      "Go to Team to invite agents and set each person's override percentage.",
      "Override income shows alongside your personal sold premium on the Home dashboard.",
      "Drill in to see exactly which teammate / lead drove each dollar.",
    ],
    route: "/team",
    routeLabel: "Open Team",
  },
  {
    key: "search",
    icon: Search,
    title: "Find any lead in two keystrokes",
    summary:
      "The search bar at the top of the screen finds leads by name, phone, policy number, or last 4 of SSN — and opens them right where you are.",
    howTo: [
      "Click the search bar (or just start typing) to search across every lead.",
      "Pick a result — the lead opens in a side panel without leaving your current page.",
      "Hit Esc to close it and pick up where you were.",
    ],
  },
  {
    key: "notifications",
    icon: Bell,
    title: "Never miss a reply",
    summary:
      "The bell at the top lights up when a teammate @mentions you or a lead writes back.",
    howTo: [
      "Click the bell to see what's new.",
      "Tap any notification to jump straight to that lead or thread.",
    ],
  },
  {
    key: "done",
    icon: Wand2,
    title: "You're ready to go",
    summary:
      "Add your first lead, send a text, mark a sale, and watch the dashboard light up. You can replay this walkthrough any time from the Tutorial tab.",
    howTo: [
      "Start with Pipeline — add or import a lead.",
      "Open the lead, send a text or make a call with the script.",
      "Mark Sold when the policy issues to see your commission update.",
    ],
    route: "/pipeline",
    routeLabel: "Start with Pipeline",
  },
];

export default function TutorialPlayer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [, navigate] = useLocation();
  const qc = useQueryClient();

  const seen = useMutation({
    mutationFn: markTutorialSeen,
    onSuccess: (profile) => qc.setQueryData(["me"], profile),
  });

  // Reset to step 1 every time the tutorial is (re-)opened.
  useEffect(() => {
    if (open) setIndex(0);
  }, [open]);

  // Keyboard shortcuts: ←/→ navigate, Esc closes.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      else if (e.key === "ArrowRight")
        setIndex((i) => Math.min(i + 1, STEPS.length - 1));
      else if (e.key === "ArrowLeft") setIndex((i) => Math.max(i - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const step = useMemo(() => STEPS[index]!, [index]);
  const isLast = index === STEPS.length - 1;
  const Icon = step.icon;

  const finish = () => {
    seen.mutate();
    onClose();
  };

  const takeMeThere = () => {
    if (!step.route) return;
    seen.mutate();
    onClose();
    navigate(step.route);
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Product walkthrough"
      onClick={finish}
    >
      <div
        className="relative w-full max-w-2xl bg-card text-card-foreground rounded-2xl border border-border shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Step pips — clickable, no auto-advance */}
        <div className="flex gap-1 px-4 pt-3" role="tablist" aria-label="Walkthrough steps">
          {STEPS.map((s, i) => (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={`Step ${i + 1}: ${s.title}`}
              onClick={() => setIndex(i)}
              className={cn(
                "flex-1 h-1 rounded-full transition-colors",
                i < index
                  ? "bg-primary"
                  : i === index
                    ? "bg-primary"
                    : "bg-muted hover:bg-muted/70",
              )}
            />
          ))}
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-3 pb-1">
          <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
            <Sparkles className="w-3.5 h-3.5 text-primary" />
            <span>PolicyPilot Walkthrough</span>
            <span className="text-muted-foreground/60">·</span>
            <span>
              Step {index + 1} of {STEPS.length}
            </span>
          </div>
          <button
            type="button"
            onClick={finish}
            className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent"
            aria-label="Close walkthrough"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step body */}
        <AnimatePresence mode="wait">
          <motion.div
            key={step.key}
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="px-6 pt-4 pb-5"
          >
            <div className="flex items-start gap-4">
              <div className="shrink-0 w-12 h-12 rounded-xl bg-gradient-to-br from-primary/20 to-primary/5 border border-primary/30 flex items-center justify-center">
                <Icon className="w-6 h-6 text-primary" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-xl font-semibold text-foreground leading-tight">
                  {step.title}
                </h2>
                <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed">
                  {step.summary}
                </p>
              </div>
            </div>

            <div className="mt-5 rounded-xl border border-border bg-muted/30 p-4">
              <div className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold mb-2.5">
                How to use it
              </div>
              <ol className="space-y-2">
                {step.howTo.map((line, i) => (
                  <li key={i} className="flex gap-2.5 text-sm text-foreground">
                    <span className="shrink-0 w-5 h-5 rounded-full bg-primary/15 text-primary text-[11px] font-semibold flex items-center justify-center mt-0.5">
                      {i + 1}
                    </span>
                    <span className="leading-relaxed">{line}</span>
                  </li>
                ))}
              </ol>
            </div>

            {step.route && (
              <button
                type="button"
                onClick={takeMeThere}
                className="mt-4 inline-flex items-center gap-2 px-3.5 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
              >
                {step.routeLabel ?? "Take me there"}
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </motion.div>
        </AnimatePresence>

        {/* Controls */}
        <div className="flex items-center justify-between gap-2 px-5 py-3 border-t border-border bg-muted/20">
          <button
            type="button"
            onClick={finish}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            Skip walkthrough
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIndex((i) => Math.max(i - 1, 0))}
              disabled={index === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs text-muted-foreground hover:text-foreground hover:bg-accent disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-muted-foreground"
              aria-label="Previous step"
            >
              <ChevronLeft className="w-4 h-4" />
              Back
            </button>
            {isLast ? (
              <button
                type="button"
                onClick={finish}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90"
              >
                <Check className="w-3.5 h-3.5" />
                I'm ready
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIndex((i) => Math.min(i + 1, STEPS.length - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90"
                aria-label="Next step"
              >
                Next
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Tiny utility — used by the sidebar tab to know if the user is new. */
export function shouldAutoOpenTutorial(profile: UserProfile | undefined | null): boolean {
  if (!profile) return false;
  return profile.tutorialSeenAt == null;
}
