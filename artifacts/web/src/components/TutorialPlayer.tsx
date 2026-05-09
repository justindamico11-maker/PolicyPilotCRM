import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  X,
  ChevronLeft,
  Check,
  Sparkles,
  ShieldCheck,
  ArrowRight,
  Hand,
} from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { markTutorialSeen, type UserProfile } from "@/lib/api-users";
import { cn } from "@/lib/utils";

/**
 * Interactive product walkthrough.
 *
 * Instead of an animated "video," this is a real coach-mark overlay
 * that spotlights actual elements in the live UI and advances when
 * the user clicks the highlighted element. Each step has:
 *
 *   - `selector`  CSS selector for the element to highlight (the
 *                 element is found via `data-tour="…"` markers we
 *                 sprinkled through Layout, Pipeline, etc.). Omit
 *                 for centered "modal" steps (welcome / done).
 *   - `title`     Short label shown above the tooltip.
 *   - `body`      One-sentence "what this is" copy.
 *   - `cta`       Imperative micro-instruction ("Click Pipeline").
 *
 * Click-handling: we attach a capture-phase document listener while
 * the step is active and advance whenever the click lands on the
 * highlighted element (or any descendant). We deliberately do NOT
 * preventDefault — the user's click still does its normal thing
 * (navigate, open dialog, focus input), so the tutorial *is* the
 * app being used.
 *
 * Layout: a fixed full-screen container holds 4 dim rectangles
 * around the target's bounding rect (top / right / bottom / left).
 * The center is left empty so pointer events pass through to the
 * actual element. A glowing ring outlines the target. The tooltip
 * card floats next to it on the side with the most viewport room.
 */

type Step = {
  key: string;
  selector?: string;
  title: string;
  body: string;
  cta?: string;
};

const STEPS: Step[] = [
  {
    key: "welcome",
    title: "Welcome to PolicyPilot",
    body:
      "I'll walk you through the whole app by pointing at the real buttons. Click whatever's highlighted to move to the next step. You can skip any step, jump back, or close this any time.",
    cta: "Start the tour",
  },
  {
    key: "settings",
    selector: '[data-tour="nav-settings"]',
    title: "Step 1 — Set up your profile",
    body:
      "Open Settings first. This is where you save your phone number (used for call bridging and SMS reminders), your commission rate, your AI assistant settings, and your Google Calendar + Gmail integrations.",
    cta: "Click Settings",
  },
  {
    key: "savedAttachments",
    selector: '[data-tour="saved-attachments"]',
    title: "Save your business card & license",
    body:
      "Upload your business card and insurance license once. From then on you can fire either of them off as an MMS to any lead with a single tap from the Messages tab.",
  },
  {
    key: "stateLicenses",
    selector: '[data-tour="state-licenses"]',
    title: "Add the states you're licensed in",
    body:
      "Top of every page — pick every state you carry a life license in and drop the license number. PolicyPilot uses this to label leads from those states and to populate your e-app links.",
    cta: "Click the state picker",
  },
  {
    key: "search",
    selector: '[data-tour="global-search"]',
    title: "Find any lead instantly",
    body:
      "The search bar at the top finds leads by name, phone, policy number, or last 4 of SSN — and opens their profile right on top of whatever page you're on, so you never lose your place.",
    cta: "Click the search bar",
  },
  {
    key: "pipeline",
    selector: '[data-tour="nav-pipeline"]',
    title: "Your pipeline",
    body:
      "Every lead lives here, sorted into stages: New, Contacted, Appointment, Closed Won, and Not Interested. Drag a card sideways to move it between stages, or open a lead to mark the sale Delivered, Cancelled, or In Progress.",
    cta: "Click Pipeline",
  },
  {
    key: "addLead",
    selector: '[data-tour="add-lead"]',
    title: "Add a lead by hand",
    body:
      "Use this to drop a single lead in fast — name, phone, email, mortgage company, loan amount, beneficiary, the works.",
    cta: "Click Add lead",
  },
  {
    key: "import",
    selector: '[data-tour="import-leads"]',
    title: "Import a whole list",
    body:
      "Got a CSV from a campaign? Drop it in here and PolicyPilot maps the columns and bulk-creates the leads for you in seconds.",
    cta: "Click Import",
  },
  {
    key: "leadProfile",
    title: "Inside a lead profile",
    body:
      "Open any lead and you get everything in one screen: tap-to-call phone, an SMS pill, an email link that pops a compose window in place, the AI Live Script button, the lead's pipeline stage selector, the script picker, and a Notes box. The Call / SMS / Schedule action row sits right at the top.",
  },
  {
    key: "scheduleAppt",
    selector: '[data-tour="schedule-appt"]',
    title: "Book the appointment",
    body:
      "Tap Schedule on any lead to pick a day and time. The appointment is auto-pushed to your connected Google Calendar and an SMS reminder is sent to your phone before it starts.",
  },
  {
    key: "scripts",
    selector: '[data-tour="nav-scripts"]',
    title: "Call Scripts library",
    body:
      "Your full library of opening scripts and rebuttals. When you open one from a lead profile, placeholders like {{first_name}} and {{lender_name}} fill in automatically with that lead's real info — so you read and they hear their own name.",
    cta: "Click Call Scripts",
  },
  {
    key: "messages",
    selector: '[data-tour="nav-messages"]',
    title: "Two-way Messages",
    body:
      "Real two-way SMS with every lead. When a lead writes back the AI drafts a response and can even book the appointment for you. iPhone leads route through iMessage when available.",
    cta: "Click Messages",
  },
  {
    key: "messageTemplates",
    selector: '[data-tour="message-templates"]',
    title: "Message templates",
    body:
      "Tap Templates in the composer to drop in a pre-written first-touch, follow-up, or appointment reminder. Merge tags like {{first_name}} fill in for the lead you're chatting with.",
  },
  {
    key: "quickAttach",
    selector: '[data-tour="quick-attach"]',
    title: "One-tap MMS attachments",
    body:
      "Once your business card and license are saved in Settings, those buttons appear here — fire either one off as an MMS to the current lead in a single click.",
  },
  {
    key: "appointments",
    selector: '[data-tour="nav-appointments"]',
    title: "Google Calendar",
    body:
      "A full-width month view of every booked appointment, kept in sync with Google Calendar both ways. When scheduling, you always use the calendar picker and a time dropdown — no typing dates by hand.",
    cta: "Click Google Calendar",
  },
  {
    key: "email",
    selector: '[data-tour="nav-email"]',
    title: "Gmail inbox",
    body:
      "Your full Gmail inbox lives right inside PolicyPilot. You can also compose a new email straight from a lead profile by clicking their email address — it opens a pre-filled compose popup without leaving the page.",
    cta: "Click Gmail",
  },
  {
    key: "team",
    selector: '[data-tour="nav-team"]',
    title: "Team & overrides",
    body:
      "Invite agents and set an override percentage on your team. When a teammate marks a lead as Delivered, you automatically earn a cut and it lands on your dashboard.",
    cta: "Click Team",
  },
  {
    key: "links",
    selector: '[data-tour="nav-links"]',
    title: "Links",
    body:
      "A pinboard of the URLs you use on every call — e-app portals, carrier underwriting tools, rate calculators. Add your own and they'll be one click away from anywhere in the app.",
    cta: "Click Links",
  },
  {
    key: "timeClock",
    selector: '[data-tour="nav-time-clock"]',
    title: "Time Clock",
    body:
      "Pinned at the very top — clock in when you start the day and clock out when you wrap. Useful if you want to see hours-on versus dials-made or share a daily report with a manager.",
    cta: "Click Time Clock",
  },
  {
    key: "notifications",
    selector: '[data-tour="notifications"]',
    title: "Notifications bell",
    body:
      "The bell lights up when a teammate @mentions you, when a lead writes back, or when an appointment is about to start. Click it any time to see what's new.",
    cta: "Click the bell",
  },
  {
    key: "tutorialButton",
    selector: '[data-tour="tutorial-button"]',
    title: "Replay this tour any time",
    body:
      "If you ever want to see this walkthrough again, the Tutorial button sits right above History, Export Data, and Settings on the sidebar. The tour resets to step 1 every time you open it.",
  },
  {
    key: "history",
    selector: '[data-tour="nav-history"]',
    title: "History",
    body:
      "Every call, text, email, status change, and note across your whole book — searchable and timestamped. Use it to retrace what happened on any lead.",
    cta: "Click History",
  },
  {
    key: "export",
    selector: '[data-tour="nav-export"]',
    title: "Export Data",
    body:
      "One-click CSV exports of your leads, sales, calls, and appointments. Hand them off to a manager, a payroll system, or your own spreadsheet.",
    cta: "Click Export Data",
  },
  {
    key: "dashboard",
    selector: '[data-tour="nav-dashboard"]',
    title: "Back to your dashboard",
    body:
      "Your Dashboard rolls everything up: delivered premium, cancellations, net, and your commission for the month — plus team override earnings if you're a manager. Tap any tile to drill into the leads behind it.",
    cta: "Click Dashboard",
  },
  {
    key: "done",
    title: "You're all set",
    body:
      "That's the whole app. Save your profile, license, and attachments in Settings, drop in your first lead, call or text from their profile, book the appointment, and mark the sale Delivered when it pays out. You can replay this tour any time from the Tutorial button on the sidebar.",
    cta: "Start using PolicyPilot",
  },
];

/** Padding (px) added around the target rect for the spotlight cutout. */
const SPOTLIGHT_PAD = 6;
/** Gap (px) between the target and the floating tooltip. */
const TOOLTIP_GAP = 14;
/** Width of the floating tooltip card. */
const TOOLTIP_WIDTH = 340;

export default function TutorialPlayer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(0);
  const qc = useQueryClient();

  const seen = useMutation({
    mutationFn: markTutorialSeen,
    onSuccess: (profile) => qc.setQueryData(["me"], profile),
  });

  // Reset to step 1 on (re-)open.
  useEffect(() => {
    if (open) setIndex(0);
  }, [open]);

  const step = useMemo(() => STEPS[index]!, [index]);
  const isLast = index === STEPS.length - 1;

  const finish = () => {
    seen.mutate();
    onClose();
  };
  const next = () => setIndex((i) => Math.min(i + 1, STEPS.length - 1));
  const back = () => setIndex((i) => Math.max(i - 1, 0));

  // ─── Locate target & track its rect ───────────────────────────
  const [rect, setRect] = useState<DOMRect | null>(null);
  // Polling: when a step starts, the target may not exist yet (e.g.
  // user just navigated and the page is still mounting). Re-query
  // every animation frame for up to ~3s before falling back to the
  // centered "no target" layout.
  useLayoutEffect(() => {
    if (!open) return;
    if (!step.selector) {
      setRect(null);
      return;
    }
    let raf = 0;
    let cancelled = false;
    const start = performance.now();
    const tick = () => {
      if (cancelled) return;
      const el = document.querySelector(step.selector!) as HTMLElement | null;
      if (el) {
        // Make sure the target is visible before measuring.
        el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
        setRect(el.getBoundingClientRect());
      } else {
        setRect(null);
      }
      // Keep recomputing — cheap and handles the user scrolling,
      // sidebar reflowing, dialogs opening, etc.
      if (!cancelled && performance.now() - start < 60_000) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [open, step.selector, step.key]);

  // ─── Click on target advances the tour ────────────────────────
  // Capture-phase so we run before React's onClick handlers, but
  // we DON'T stopPropagation — the click still fires normally.
  useEffect(() => {
    if (!open || !step.selector) return;
    const onDocClick = (e: MouseEvent) => {
      const el = document.querySelector(step.selector!) as HTMLElement | null;
      if (!el) return;
      const target = e.target as Node | null;
      if (target && el.contains(target)) {
        // Defer so the original handler runs first (navigation,
        // dialog open, etc.) and the next step's polling can pick
        // up the new DOM.
        setTimeout(() => {
          if (isLast) finish();
          else next();
        }, 60);
      }
    };
    document.addEventListener("click", onDocClick, true);
    return () => document.removeEventListener("click", onDocClick, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, step.selector, isLast, index]);

  // Keyboard: Esc closes, ←/→ navigate.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  // ─── Layout the dim rectangles + tooltip around the rect ──────
  const vw = typeof window !== "undefined" ? window.innerWidth : 0;
  const vh = typeof window !== "undefined" ? window.innerHeight : 0;
  const hasTarget = !!rect;
  const cutout = rect
    ? {
        top: Math.max(rect.top - SPOTLIGHT_PAD, 0),
        left: Math.max(rect.left - SPOTLIGHT_PAD, 0),
        right: Math.min(rect.right + SPOTLIGHT_PAD, vw),
        bottom: Math.min(rect.bottom + SPOTLIGHT_PAD, vh),
      }
    : null;

  // Pick the side with most room for the tooltip.
  const tooltipPos = computeTooltipPos(rect, vw, vh);

  return (
    <div
      className="fixed inset-0 z-[100]"
      role="dialog"
      aria-modal="true"
      aria-label="Product walkthrough"
    >
      {hasTarget && cutout ? (
        <>
          {/* 4 dim rectangles forming the cutout. They cover the
              dimmed area but leave the target's rectangle empty so
              the user can actually click it. */}
          <DimRect style={{ top: 0, left: 0, right: 0, height: cutout.top }} onClick={finish} />
          <DimRect
            style={{
              top: cutout.top,
              left: 0,
              width: cutout.left,
              height: cutout.bottom - cutout.top,
            }}
            onClick={finish}
          />
          <DimRect
            style={{
              top: cutout.top,
              left: cutout.right,
              right: 0,
              height: cutout.bottom - cutout.top,
            }}
            onClick={finish}
          />
          <DimRect
            style={{ top: cutout.bottom, left: 0, right: 0, bottom: 0 }}
            onClick={finish}
          />
          {/* Glowing ring around the target (pointer-events: none so
              clicks pass through to the real element). */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.25 }}
            className="pointer-events-none fixed rounded-lg ring-2 ring-primary shadow-[0_0_0_4px_rgba(99,102,241,0.35),0_0_24px_rgba(99,102,241,0.5)]"
            style={{
              top: cutout.top,
              left: cutout.left,
              width: cutout.right - cutout.left,
              height: cutout.bottom - cutout.top,
            }}
          />
          {/* Pulsing "click here" hand near the target. */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, x: [0, -4, 0], y: [0, -4, 0] }}
            transition={{
              opacity: { duration: 0.3 },
              x: { duration: 1.4, repeat: Infinity, ease: "easeInOut" },
              y: { duration: 1.4, repeat: Infinity, ease: "easeInOut" },
            }}
            className="pointer-events-none fixed text-primary drop-shadow-[0_0_8px_rgba(99,102,241,0.8)]"
            style={{
              top: cutout.bottom - 4,
              left: cutout.right - 4,
            }}
          >
            <Hand className="w-6 h-6" strokeWidth={2.5} />
          </motion.div>
        </>
      ) : (
        // No target (welcome / done / target not found yet) — full
        // dim backdrop with the tooltip centered on screen.
        <div
          className="absolute inset-0 bg-black/65 backdrop-blur-[1px]"
          onClick={finish}
        />
      )}

      {/* Tooltip card */}
      <AnimatePresence mode="wait">
        <motion.div
          key={step.key + "-card"}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2 }}
          className={cn(
            "fixed z-[101]",
            !hasTarget && "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2",
          )}
          style={hasTarget ? { ...tooltipPos, width: TOOLTIP_WIDTH } : { width: TOOLTIP_WIDTH }}
          onClick={(e) => e.stopPropagation()}
        >
          <Card
            step={step}
            index={index}
            total={STEPS.length}
            onSkip={finish}
            onNext={isLast ? finish : next}
            onBack={index > 0 ? back : undefined}
            isLast={isLast}
            allowAdvanceButton={!step.selector}
          />
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function DimRect({
  style,
  onClick,
}: {
  style: React.CSSProperties;
  onClick: () => void;
}) {
  return (
    <div
      className="fixed bg-black/65 backdrop-blur-[1px]"
      style={style}
      onClick={onClick}
      aria-hidden
    />
  );
}

/** Pick the best side for the tooltip given the target's rect. */
function computeTooltipPos(
  rect: DOMRect | null,
  vw: number,
  vh: number,
): { top: number; left: number } {
  if (!rect) return { top: vh / 2 - 100, left: vw / 2 - TOOLTIP_WIDTH / 2 };
  // Try right of the target first (sidebar items live on the
  // left), then left, then below, then above.
  const tryRight = rect.right + TOOLTIP_GAP;
  const tryBelow = rect.bottom + TOOLTIP_GAP;
  if (tryRight + TOOLTIP_WIDTH < vw - 16) {
    return {
      top: clamp(rect.top, 16, vh - 240),
      left: tryRight,
    };
  }
  const tryLeft = rect.left - TOOLTIP_GAP - TOOLTIP_WIDTH;
  if (tryLeft > 16) {
    return {
      top: clamp(rect.top, 16, vh - 240),
      left: tryLeft,
    };
  }
  if (tryBelow + 200 < vh - 16) {
    return {
      top: tryBelow,
      left: clamp(rect.left, 16, vw - TOOLTIP_WIDTH - 16),
    };
  }
  return {
    top: clamp(rect.top - 220, 16, vh - 220),
    left: clamp(rect.left, 16, vw - TOOLTIP_WIDTH - 16),
  };
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

function Card({
  step,
  index,
  total,
  onSkip,
  onNext,
  onBack,
  isLast,
  allowAdvanceButton,
}: {
  step: Step;
  index: number;
  total: number;
  onSkip: () => void;
  onNext: () => void;
  onBack?: () => void;
  isLast: boolean;
  allowAdvanceButton: boolean;
}) {
  const isFirst = index === 0;
  return (
    <div className="rounded-xl bg-card text-card-foreground border border-border shadow-2xl overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-4 pt-3 pb-1">
        <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-muted-foreground">
          {isFirst ? (
            <ShieldCheck className="w-3.5 h-3.5 text-primary" />
          ) : (
            <Sparkles className="w-3.5 h-3.5 text-primary" />
          )}
          <span>Walkthrough</span>
          <span className="text-muted-foreground/60">·</span>
          <span>
            {index + 1} of {total}
          </span>
        </div>
        <button
          type="button"
          onClick={onSkip}
          className="w-6 h-6 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent"
          aria-label="Close walkthrough"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Body */}
      <div className="px-4 pb-3">
        <h3 className="text-base font-semibold text-foreground">{step.title}</h3>
        <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed">
          {step.body}
        </p>
        {step.cta && (
          <div className="mt-3 inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-primary/10 text-primary text-xs font-medium">
            <ArrowRight className="w-3.5 h-3.5" />
            {step.cta}
          </div>
        )}
      </div>

      {/* Progress pips */}
      <div className="flex gap-1 px-4 pb-2">
        {Array.from({ length: total }).map((_, i) => (
          <span
            key={i}
            className={cn(
              "flex-1 h-1 rounded-full",
              i < index ? "bg-primary" : i === index ? "bg-primary" : "bg-muted",
            )}
          />
        ))}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-border bg-muted/20">
        <button
          type="button"
          onClick={onSkip}
          className="text-[11px] text-muted-foreground hover:text-foreground px-2 py-1"
        >
          Skip tour
        </button>
        <div className="flex items-center gap-1">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-muted-foreground hover:text-foreground hover:bg-accent"
              aria-label="Previous step"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Back
            </button>
          )}
          {/* Centered welcome / done get an explicit advance button.
              Targeted steps advance only when the user clicks the
              highlighted element — but we still show a small "Skip
              this step" so they aren't stuck if the target is hidden
              (e.g. a dialog covers it). */}
          {allowAdvanceButton ? (
            <button
              type="button"
              onClick={onNext}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {isLast ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Finish
                </>
              ) : (
                <>
                  {step.cta ?? "Next"}
                  <ArrowRight className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={onNext}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-muted-foreground hover:text-foreground hover:bg-accent"
              title="Can't see the highlighted element? Skip ahead."
            >
              Skip step
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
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
