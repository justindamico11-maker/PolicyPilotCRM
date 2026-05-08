import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  Calendar,
  Settings,
  BarChart3,
  Home,
  LogOut,
  UsersRound,
  ScrollText,
  PlayCircle,
  MessageCircle,
  Mail,
  GripVertical,
  ArrowUpDown,
  Bookmark,
  Clock,
  Download,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { startOfDay, endOfDay, startOfWeek, endOfWeek, startOfMonth, endOfMonth } from "date-fns";
import { cn } from "@/lib/utils";
import { useActivityPeriod } from "@/lib/calendar-shared";
import { useGetPipelineStats, useListAppointments, getListAppointmentsQueryKey } from "@workspace/api-client-react";
import { useUser, useClerk } from "@clerk/react";
import ThemeToggle from "@/components/ThemeToggle";
import Logo from "@/components/Logo";
import NotificationBell from "@/components/NotificationBell";
import TutorialPlayer, { shouldAutoOpenTutorial } from "@/components/TutorialPlayer";
import GlobalLeadSearch from "@/components/GlobalLeadSearch";
import { StateLicenseSelector } from "@/components/StateLicenseSelector";
import LeadDetail from "@/pages/LeadDetail";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { LeadOverlayProvider, useLeadOverlay } from "@/lib/lead-overlay";
import { fetchMyProfile, type UserProfile } from "@/lib/api-users";

// Time Clock is pinned at the very top — above Dashboard.
const PINNED_TOP = { href: "/time-clock", label: "Time Clock", icon: Clock };
// Dashboard is always pinned second and can't be reordered.
const PINNED = { href: "/", label: "Dashboard", icon: Home };
// Everything below is reorderable via drag-and-drop. Order is
// persisted in localStorage so it sticks across sessions.
const REORDERABLE = [
  { href: "/pipeline", label: "Pipeline", icon: BarChart3 },
  { href: "/messages", label: "Messages", icon: MessageCircle },
  { href: "/appointments", label: "Google Calendar", icon: Calendar },
  { href: "/email", label: "Gmail", icon: Mail },
  { href: "/scripts", label: "Call Scripts", icon: ScrollText },
  { href: "/team", label: "Team", icon: UsersRound },
  { href: "/links", label: "Links", icon: Bookmark },
  { href: "/export", label: "Export Data", icon: Download },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;
type NavItem = (typeof REORDERABLE)[number];
const NAV_ORDER_KEY = "policypilot.nav.order.v2";

/**
 * Global lead-profile overlay. Lives in Layout so any page (or the
 * search bar above) can pop a lead profile over the current view
 * without losing the agent's context. Clicking the backdrop or the
 * dialog's close button dismisses it and the underlying page is
 * still right there. */
function LeadOverlayDialog() {
  const { leadId, closeLead } = useLeadOverlay();
  return (
    <Dialog open={!!leadId} onOpenChange={(o) => { if (!o) closeLead(); }}>
      <DialogContent
        className="max-w-5xl w-[95vw] max-h-[92vh] overflow-y-auto p-0 gap-0"
        data-testid="lead-overlay-dialog"
      >
        {/* Visually hidden title for a11y — LeadDetail renders its own
            visible header. */}
        <DialogTitle className="sr-only">Lead profile</DialogTitle>
        {leadId && (
          <LeadDetail leadIdProp={leadId} embedded onClose={closeLead} />
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function Layout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { data: stats } = useGetPipelineStats();
  const { user } = useUser();
  const { signOut } = useClerk();

  // Reuses the cached profile from <ProfileGate>.
  const { data: profile } = useQuery<UserProfile>({
    queryKey: ["me"],
    queryFn: fetchMyProfile,
    staleTime: 30_000,
  });

  // Calendar feed powers both the split appts/tasks counts in the
  // stat tile and the "Today" section below it. Cached and shared
  // with the calendar page via the same query key.
  const { data: allAppts = [] } = useListAppointments({
    query: {
      queryKey: getListAppointmentsQueryKey(),
      staleTime: 30_000,
    },
  });
  // The Total leads tile's "tasks" count tracks the same window the
  // user picked in the dashboard's Outreach Activity dropdown
  // (Today / This Week / This Month). The label updates to match.
  const period = useActivityPeriod();
  const { taskWindow, taskWindowLabel } = useMemo(() => {
    const now = new Date();
    if (period === "week") {
      return {
        taskWindow: { start: startOfWeek(now, { weekStartsOn: 1 }), end: endOfWeek(now, { weekStartsOn: 1 }) },
        taskWindowLabel: "this week",
      };
    }
    if (period === "month") {
      return {
        taskWindow: { start: startOfMonth(now), end: endOfMonth(now) },
        taskWindowLabel: "this month",
      };
    }
    return {
      taskWindow: { start: startOfDay(now), end: endOfDay(now) },
      taskWindowLabel: "today",
    };
  }, [period]);
  const { apptCount, taskCount } = useMemo(() => {
    let apptCount = 0;
    let taskCount = 0;
    const winStart = taskWindow.start.getTime();
    const winEnd = taskWindow.end.getTime();
    for (const a of allAppts) {
      const t = new Date(a.date).getTime();
      if (a.leadId) {
        apptCount++;
      } else if (t >= winStart && t <= winEnd) {
        // Tasks (leadless events) only count when they fall inside
        // the window selected in the Outreach Activity dropdown.
        taskCount++;
      }
    }
    return { apptCount, taskCount };
  }, [allAppts, taskWindow]);

  // ─── Reorderable nav ──────────────────────────────────────────
  // Persist the user's preferred order. We store hrefs (stable IDs)
  // and rebuild the item list from REORDERABLE so any new entries we
  // ship later get appended without losing the saved order.
  const [order, setOrder] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(NAV_ORDER_KEY);
      if (!raw) return REORDERABLE.map((n) => n.href);
      const parsed = JSON.parse(raw) as string[];
      const valid = parsed.filter((h) => REORDERABLE.some((n) => n.href === h));
      const missing = REORDERABLE.filter((n) => !valid.includes(n.href)).map((n) => n.href);
      return [...valid, ...missing];
    } catch {
      return REORDERABLE.map((n) => n.href);
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(NAV_ORDER_KEY, JSON.stringify(order));
    } catch {
      // localStorage may be unavailable (private mode); fail silent.
    }
  }, [order]);
  const orderedNav: NavItem[] = useMemo(
    () => order
      .map((h) => REORDERABLE.find((n) => n.href === h))
      .filter((n): n is NavItem => !!n),
    [order],
  );
  // Reorder is opt-in: the user clicks "Rearrange" at the bottom to
  // enter edit mode (grips appear, items become draggable). This
  // prevents accidental drags during normal navigation.
  const [editMode, setEditMode] = useState(false);
  const [dragHref, setDragHref] = useState<string | null>(null);
  const [dragOverHref, setDragOverHref] = useState<string | null>(null);
  const onDragStart = (href: string) => (e: React.DragEvent) => {
    setDragHref(href);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", href);
  };
  const onDragOverItem = (href: string) => (e: React.DragEvent) => {
    if (!dragHref || dragHref === href) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDragOverHref(href);
  };
  const onDropItem = (href: string) => (e: React.DragEvent) => {
    e.preventDefault();
    if (!dragHref || dragHref === href) {
      setDragHref(null); setDragOverHref(null); return;
    }
    setOrder((cur) => {
      const next = cur.filter((h) => h !== dragHref);
      const idx = next.indexOf(href);
      if (idx < 0) return cur;
      next.splice(idx, 0, dragHref);
      return next;
    });
    setDragHref(null); setDragOverHref(null);
  };
  const onDragEnd = () => { setDragHref(null); setDragOverHref(null); };

  const [tutorialOpen, setTutorialOpen] = useState(false);
  // Auto-open the tutorial the very first time we see a profile that has
  // never marked it seen. Once dismissed, the API call updates the cache so
  // this effect won't re-fire.
  useEffect(() => {
    if (shouldAutoOpenTutorial(profile)) setTutorialOpen(true);
  }, [profile]);

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <aside className="w-60 flex-shrink-0 bg-sidebar flex flex-col">
        {/* Brand */}
        <div className="px-4 pt-4 pb-3 flex items-center gap-2.5">
          <Logo size={28} className="text-sidebar-primary flex-shrink-0" />
          <div className="font-display text-sm text-sidebar-foreground">PolicyPilot</div>
          <div className="ml-auto flex items-center gap-1.5">
            <NotificationBell />
            <span className="font-mono-label text-sidebar-foreground/40">v1.0</span>
          </div>
        </div>

        {/* Stat tile — clicking the tile jumps to the Pipeline page
            so the agent can drill in from the at-a-glance summary. */}
        {stats && (
          <Link
            href="/pipeline"
            className="block mx-3 mt-1 rounded-xl bg-sidebar-accent/50 border border-sidebar-border hover:bg-sidebar-accent/80 hover:border-sidebar-primary/30 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-primary/50 overflow-hidden"
            data-testid="stat-total-leads"
            aria-label={`Total leads: ${stats.total}. Open Pipeline.`}
          >
            {/* Top row: label + count */}
            <div className="flex items-center justify-between px-4 pt-3 pb-2">
              <span className="text-[11px] font-medium uppercase tracking-wider text-sidebar-foreground/45">
                Total Leads
              </span>
              <span className="text-3xl font-bold text-sidebar-foreground tabular-nums leading-none">
                {stats.total}
              </span>
            </div>
            {/* Divider */}
            <div className="mx-4 border-t border-sidebar-border/60" />
            {/* Stats row */}
            <div className="flex items-center gap-2 px-4 py-2.5">
              <span className="flex items-center gap-1 text-[11px] font-medium text-emerald-400 bg-emerald-400/10 px-2 py-0.5 rounded-full">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 flex-shrink-0" />
                {stats.contacts} contacts
              </span>
              <span className="flex items-center gap-1 text-[11px] font-medium text-sidebar-primary bg-sidebar-primary/10 px-2 py-0.5 rounded-full">
                <span className="w-1.5 h-1.5 rounded-full bg-sidebar-primary flex-shrink-0" />
                {apptCount} appts
              </span>
              <span
                className="flex items-center gap-1 text-[11px] font-medium text-amber-400 bg-amber-400/10 px-2 py-0.5 rounded-full"
                title={`Tasks scheduled ${taskWindowLabel}`}
                data-testid="stat-tasks"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0" />
                {taskCount} tasks
              </span>
            </div>
          </Link>
        )}

        <nav className="flex-1 px-2 pt-4 space-y-0.5">
          {/* Time Clock — pinned above Dashboard, never draggable. */}
          {(() => {
            const { href, label, icon: Icon } = PINNED_TOP;
            const active = location.startsWith("/time-clock");
            return (
              <Link href={href} className={cn(
                  "group flex items-center gap-2.5 px-3 py-2 rounded-md text-sm transition-colors",
                  active
                    ? "bg-sidebar-primary/15 text-sidebar-foreground font-medium"
                    : "text-sidebar-foreground/65 hover:text-sidebar-foreground hover:bg-sidebar-accent/60"
                )}>
                <Icon className={cn(
                  "w-4 h-4 flex-shrink-0 transition-colors",
                  active ? "text-sidebar-primary" : "text-sidebar-foreground/50 group-hover:text-sidebar-foreground/80"
                )} />
                <span className="flex-1">{label}</span>
              </Link>
            );
          })()}
          {/* Dashboard is pinned — never draggable. */}
          {(() => {
            const { href, label, icon: Icon } = PINNED;
            const active = location === "/";
            return (
              <Link href={href} data-tour="nav-dashboard" className={cn(
                  "group flex items-center gap-2.5 px-3 py-2 rounded-md text-sm transition-colors",
                  active
                    ? "bg-sidebar-primary/15 text-sidebar-foreground font-medium"
                    : "text-sidebar-foreground/65 hover:text-sidebar-foreground hover:bg-sidebar-accent/60"
                )}>
                <Icon className={cn(
                  "w-4 h-4 flex-shrink-0 transition-colors",
                  active ? "text-sidebar-primary" : "text-sidebar-foreground/50 group-hover:text-sidebar-foreground/80"
                )} />
                <span className="flex-1">{label}</span>
              </Link>
            );
          })()}
          {/* Reorderable items — grips and dragging only enabled in
              edit mode (toggle is the "Rearrange" button below). */}
          {orderedNav.map(({ href, label, icon: Icon }) => {
            const active = location.startsWith(href);
            const isDragging = dragHref === href;
            const isOver = dragOverHref === href && dragHref !== href;
            return (
              <div
                key={href}
                onDragOver={editMode ? onDragOverItem(href) : undefined}
                onDrop={editMode ? onDropItem(href) : undefined}
                onDragLeave={() => setDragOverHref((cur) => (cur === href ? null : cur))}
                className={cn(
                  "rounded-md transition-all",
                  isOver && editMode && "ring-1 ring-sidebar-primary/60",
                  isDragging && "opacity-40",
                )}
                data-testid={`nav-item-${href.replace(/\//g, "") || "home"}`}
                data-tour={`nav-${href.replace(/\//g, "")}`}
              >
                <Link
                  href={href}
                  className={cn(
                    "group flex items-center gap-1 pr-3 py-2 rounded-md text-sm transition-colors",
                    !editMode && "pl-3",
                    active
                      ? "bg-sidebar-primary/15 text-sidebar-foreground font-medium"
                      : "text-sidebar-foreground/65 hover:text-sidebar-foreground hover:bg-sidebar-accent/60"
                  )}
                >
                  {editMode && (
                    <span
                      draggable
                      onDragStart={onDragStart(href)}
                      onDragEnd={onDragEnd}
                      onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
                      className="px-1 cursor-grab active:cursor-grabbing text-sidebar-foreground/40 hover:text-sidebar-foreground/80"
                      title="Drag to reorder"
                      aria-label={`Drag ${label}`}
                    >
                      <GripVertical className="w-3.5 h-3.5" />
                    </span>
                  )}
                  <Icon className={cn(
                    "w-4 h-4 flex-shrink-0 transition-colors",
                    active ? "text-sidebar-primary" : "text-sidebar-foreground/50 group-hover:text-sidebar-foreground/80"
                  )} />
                  <span className="flex-1 ml-1.5">{label}</span>
                </Link>
              </div>
            );
          })}
        </nav>

        {/* Rearrange toggle + Tutorial — pinned bottom. */}
        <div className="px-2 pb-2 space-y-0.5">
          <button
            type="button"
            onClick={() => setEditMode((v) => !v)}
            className={cn(
              "w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm transition-colors",
              editMode
                ? "bg-sidebar-primary/15 text-sidebar-foreground font-medium"
                : "text-sidebar-foreground/65 hover:text-sidebar-foreground hover:bg-sidebar-accent/60",
            )}
            data-testid="btn-rearrange"
          >
            <ArrowUpDown className={cn(
              "w-4 h-4 flex-shrink-0",
              editMode ? "text-sidebar-primary" : "text-sidebar-foreground/50",
            )} />
            {editMode ? "Done rearranging" : "Rearrange"}
          </button>
          <button
            type="button"
            onClick={() => setTutorialOpen(true)}
            data-tour="tutorial-button"
            className={cn(
              "group w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm transition-colors",
              "text-sidebar-foreground/65 hover:text-sidebar-foreground hover:bg-sidebar-accent/60",
            )}
          >
            <PlayCircle className="w-4 h-4 flex-shrink-0 text-sidebar-foreground/50 group-hover:text-sidebar-primary" />
            Tutorial
            {profile && profile.tutorialSeenAt == null && (
              <span className="ml-auto text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-primary/20 text-sidebar-primary">
                New
              </span>
            )}
          </button>
        </div>

        {/* User */}
        <div className="px-3 pt-3 pb-3 border-t border-sidebar-border space-y-1">
          {user && (
            <div className="mb-1 flex items-center gap-2.5 px-1">
              <div className="w-7 h-7 rounded-md bg-sidebar-primary/20 flex items-center justify-center text-xs font-semibold text-sidebar-primary flex-shrink-0">
                {(user.primaryEmailAddress?.emailAddress?.[0] ?? "A").toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-sidebar-foreground truncate">
                  {user.primaryEmailAddress?.emailAddress ?? "Agent"}
                </p>
              </div>
            </div>
          )}
          <ThemeToggle variant="sidebar" />
          <button
            onClick={() => signOut()}
            className="flex items-center gap-2 text-xs text-sidebar-foreground/50 hover:text-sidebar-foreground transition-colors w-full px-3 py-2"
          >
            <LogOut className="w-3 h-3" />
            Sign out
          </button>
        </div>
      </aside>

      <main className="flex-1 overflow-y-auto bg-background dark:bg-[#07070a]">
        <LeadOverlayProvider>
          {/* Sticky top bar — global lead search lives here so the
              agent can jump to any lead from every tab without
              navigating away from their current page. */}
          <div className="sticky top-0 z-30 flex items-center gap-3 px-6 py-2 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70" data-tour="topbar">
            <div className="flex-1">
              <GlobalLeadSearch />
            </div>
            <StateLicenseSelector />
          </div>
          {children}
          <LeadOverlayDialog />
        </LeadOverlayProvider>
      </main>

      <TutorialPlayer open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
    </div>
  );
}
