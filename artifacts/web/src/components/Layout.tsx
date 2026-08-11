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
  History as HistoryIcon,
  Menu,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { startOfDay, endOfDay, startOfWeek, endOfWeek, startOfMonth, endOfMonth } from "date-fns";
import { cn } from "@/lib/utils";
import { useActivityPeriod } from "@/lib/calendar-shared";
import { useGetPipelineStats, useListAppointments, getListAppointmentsQueryKey } from "@workspace/api-client-react";
import { useUser, useClerk } from "@clerk/react";
import ThemeToggle from "@/components/ThemeToggle";
import NotificationBell from "@/components/NotificationBell";
import Logo from "@/components/Logo";
import TutorialPlayer, { shouldAutoOpenTutorial } from "@/components/TutorialPlayer";
import GlobalLeadSearch from "@/components/GlobalLeadSearch";
import { StateLicenseSelector } from "@/components/StateLicenseSelector";
import LeadDetail from "@/pages/LeadDetail";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { LeadOverlayProvider, useLeadOverlay } from "@/lib/lead-overlay";
import { fetchMyProfile, type UserProfile } from "@/lib/api-users";

// Time Clock is pinned at the very top — above Dashboard.
const PINNED_TOP = { href: "/time-clock", label: "Time Clock", icon: Clock };
// Dashboard is always pinned second and can't be reordered.
const PINNED = { href: "/", label: "Dashboard", icon: Home };
// Everything below is reorderable via drag-and-drop. Order is
// persisted in localStorage so it sticks across sessions.
const REORDERABLE = [
  { href: "/pipeline", label: "Leads", icon: BarChart3 },
  { href: "/messages", label: "Messages", icon: MessageCircle },
  { href: "/appointments", label: "Google Calendar", icon: Calendar },
  { href: "/email", label: "Gmail", icon: Mail },
  { href: "/scripts", label: "Call Scripts", icon: ScrollText },
  { href: "/team", label: "Team", icon: UsersRound },
  { href: "/links", label: "Links", icon: Bookmark },
] as const;
type NavItem = (typeof REORDERABLE)[number];
const NAV_ORDER_KEY = "policypilot.nav.order.v2";

// Each tab gets its own icon color so the agent can find a tab at a
// glance without reading the labels — same trick Slack/Notion use in
// their sidebars. Colors are intentionally saturated (500-shade) so
// they read on both the light and dark sidebar backgrounds. The
// hover and active row states still use the sidebar-primary
// background, so the colored glyph just sits inside that highlight.
const ICON_COLOR: Record<string, string> = {
  "/time-clock": "text-amber-500",
  "/": "text-indigo-500",
  "/pipeline": "text-emerald-500",
  "/messages": "text-blue-500",
  "/appointments": "text-red-500",
  "/email": "text-rose-500",
  "/scripts": "text-purple-500",
  "/team": "text-cyan-500",
  "/links": "text-yellow-500",
  "/history": "text-slate-400",
  "/export": "text-teal-500",
  "/settings": "text-orange-500",
};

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
      {/* No-overlay portal so the rest of the app stays visible behind
          the lead profile (no dark backdrop). Centered popup sized to
          match the Pipeline → lead profile content column. */}
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className="fixed inset-0 z-40 bg-black/30 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
        />
        <DialogPrimitive.Content
          data-testid="lead-overlay-dialog"
          className={cn(
            "fixed left-[50%] top-[50%] z-50 translate-x-[-50%] translate-y-[-50%]",
            "w-full h-[100dvh] sm:w-[95vw] max-w-3xl sm:max-h-[90vh] overflow-y-auto scrollbar-hide [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]",
            "bg-muted/40 dark:bg-background border border-border sm:rounded-lg shadow-2xl p-0 gap-0",
            "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
          )}
        >
          <DialogPrimitive.Close className="fixed sm:absolute right-3 top-3 z-10 rounded-sm bg-background/80 p-1 opacity-80 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring">
            <X className="h-4 w-4" />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
          {/* Visually hidden title for a11y — LeadDetail renders its own
              visible header. */}
          <DialogTitle className="sr-only">Lead profile</DialogTitle>
          {leadId && (
            <LeadDetail leadIdProp={leadId} embedded onClose={closeLead} />
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </Dialog>
  );
}

export default function Layout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { data: stats } = useGetPipelineStats();
  const { user } = useUser();
  const { signOut } = useClerk();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Reuses the cached profile from <ProfileGate>.
  const { data: profile } = useQuery<UserProfile>({
    queryKey: ["me"],
    queryFn: fetchMyProfile,
    staleTime: 30_000,
  });

  // Calendar feed powers the split appts/tasks counts in the stat
  // tile. Cached and shared with the calendar page via the same key.
  const { data: allAppts = [] } = useListAppointments({
    query: {
      queryKey: getListAppointmentsQueryKey(),
      staleTime: 30_000,
    },
  });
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
      {/* Mobile Nav Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div
            role="button"
            aria-label="Close menu"
            tabIndex={-1}
            className="fixed inset-0 bg-black/50 cursor-pointer"
            onClick={() => setMobileMenuOpen(false)}
            onTouchEnd={(e) => {
              // iOS Safari doesn't reliably fire click on non-interactive
              // overlays; close on touchend as well.
              e.preventDefault();
              setMobileMenuOpen(false);
            }}
            data-testid="mobile-nav-backdrop"
          />
          <div className="relative w-64 max-w-sm bg-sidebar h-full shadow-xl flex flex-col animate-in slide-in-from-left-full duration-200">
            <button
              onClick={() => setMobileMenuOpen(false)}
              className="absolute right-4 top-5 p-1 text-sidebar-foreground/50 hover:text-sidebar-foreground"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="flex-1 overflow-y-auto pb-4">
              {/* PolicyPilot brand header */}
              <Link
                href="/"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-3 px-4 pt-5 pb-3 hover:opacity-80 transition-opacity"
              >
                <Logo size={36} />
                <span className="text-2xl font-bold tracking-tight text-sidebar-foreground">
                  PolicyPilot
                </span>
              </Link>
              
              <div className="px-2 pb-2 border-b border-sidebar-border/60">
                <ThemeToggle variant="sidebar" />
              </div>

              <nav className="flex-1 px-2 pt-2 space-y-0.5">
                {[PINNED_TOP, PINNED, ...orderedNav].map(({ href, label, icon: Icon }) => {
                  const active = href === "/" ? location === "/" : location.startsWith(href);
                  return (
                    <Link
                      key={href}
                      href={href}
                      onClick={() => setMobileMenuOpen(false)}
                      data-testid={`mobile-nav-item-${href.replace(/\//g, "") || "home"}`}
                      data-tour={`nav-${href.replace(/\//g, "") || "dashboard"}`}
                      className={cn(
                        "group flex items-center gap-2.5 px-3 py-2 rounded-md text-sm transition-colors",
                        active
                          ? "bg-sidebar-primary/15 text-sidebar-foreground font-medium"
                          : "text-sidebar-foreground/65 hover:text-sidebar-foreground hover:bg-sidebar-accent/60"
                      )}
                    >
                      <Icon className={cn("w-4 h-4 flex-shrink-0 transition-colors", ICON_COLOR[href] ?? "text-sidebar-foreground/50")} />
                      <span className="flex-1">{label}</span>
                    </Link>
                  );
                })}
              </nav>

              <div className="px-2 pb-2 mt-4 space-y-0.5 border-t border-sidebar-border/60 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setTutorialOpen(true);
                    setMobileMenuOpen(false);
                  }}
                  data-testid="mobile-tutorial-button"
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm transition-colors text-sidebar-foreground/65 hover:text-sidebar-foreground hover:bg-sidebar-accent/60"
                >
                  <PlayCircle className="w-4 h-4 flex-shrink-0 text-pink-500" />
                  Tutorial
                </button>
                {[
                  { href: "/history", label: "History", icon: HistoryIcon },
                  { href: "/export", label: "Export Data", icon: Download },
                  { href: "/settings", label: "Settings", icon: Settings },
                ].map(({ href, label, icon: Icon }) => {
                  const active = location === href;
                  return (
                    <Link
                      key={href}
                      href={href}
                      onClick={() => setMobileMenuOpen(false)}
                      data-testid={`mobile-nav-item-${href.replace(/\//g, "")}`}
                      data-tour={`nav-${href.replace(/\//g, "")}`}
                      className={cn(
                        "group w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm transition-colors",
                        active
                          ? "bg-sidebar-primary/15 text-sidebar-foreground font-medium"
                          : "text-sidebar-foreground/65 hover:text-sidebar-foreground hover:bg-sidebar-accent/60"
                      )}
                    >
                      <Icon className={cn("w-4 h-4 flex-shrink-0", ICON_COLOR[href] ?? "text-sidebar-foreground/50")} />
                      {label}
                    </Link>
                  );
                })}
              </div>

              {/* User */}
              <div className="px-3 pt-3 mt-2 border-t border-sidebar-border space-y-1">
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
                <button
                  onClick={() => signOut()}
                  className="flex items-center gap-2 text-xs text-sidebar-foreground/50 hover:text-sidebar-foreground transition-colors w-full px-3 py-2"
                >
                  <LogOut className="w-3 h-3" />
                  Sign out
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <aside className="hidden md:flex w-60 flex-shrink-0 bg-sidebar flex-col">
        {/* PolicyPilot brand header — sits at the very top of the
            sidebar, above the Time Clock tab. Used to live in the main
            dashboard header. */}
        <Link
          href="/"
          className="flex items-center gap-3 px-4 pt-5 pb-3 hover:opacity-80 transition-opacity"
          aria-label="PolicyPilot home"
        >
          <Logo size={36} />
          <span className="text-2xl font-bold tracking-tight text-sidebar-foreground">
            PolicyPilot
          </span>
        </Link>

        {/* Dark mode toggle — sits between the brand and the nav, with
            its own subtle divider so it reads as a top-level control
            rather than another nav item. */}
        <div className="px-2 pb-2 border-b border-sidebar-border/60">
          <ThemeToggle variant="sidebar" />
        </div>

        <nav className="flex-1 px-2 pt-2 space-y-0.5">
          {/* Time Clock — pinned above Dashboard, never draggable.
              Notification bell sits inline on the right side of this row. */}
          {(() => {
            const { href, label, icon: Icon } = PINNED_TOP;
            const active = location.startsWith("/time-clock");
            return (
              <Link href={href} data-tour="nav-time-clock" className={cn(
                  "group flex items-center gap-2.5 px-3 py-2 rounded-md text-sm transition-colors",
                  active
                    ? "bg-sidebar-primary/15 text-sidebar-foreground font-medium"
                    : "text-sidebar-foreground/65 hover:text-sidebar-foreground hover:bg-sidebar-accent/60"
                )}>
                <Icon className={cn(
                  "w-4 h-4 flex-shrink-0 transition-colors",
                  ICON_COLOR[href] ?? "text-sidebar-foreground/50",
                )} />
                <span className="flex-1">{label}</span>
              </Link>
            );
          })()}
          {/* Dashboard is pinned — never draggable. Notification bell
              sits inline on the right side of this row. */}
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
                  ICON_COLOR[href] ?? "text-sidebar-foreground/50",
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
                    ICON_COLOR[href] ?? "text-sidebar-foreground/50",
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
            <ArrowUpDown className="w-4 h-4 flex-shrink-0 text-violet-500" />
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
            <PlayCircle className="w-4 h-4 flex-shrink-0 text-pink-500" />
            Tutorial
            {profile && profile.tutorialSeenAt == null && (
              <span className="ml-auto text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-primary/20 text-sidebar-primary">
                New
              </span>
            )}
          </button>
          {/* History / Export / Settings — pinned below Tutorial,
              Settings sits at the very bottom per agent request. */}
          {[
            { href: "/history", label: "History", icon: HistoryIcon },
            { href: "/export", label: "Export Data", icon: Download },
            { href: "/settings", label: "Settings", icon: Settings },
          ].map(({ href, label, icon: Icon }) => {
            const active = location === href;
            return (
              <Link
                key={href}
                href={href}
                data-tour={`nav-${href.replace(/\//g, "")}`}
                className={cn(
                  "group w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm transition-colors",
                  active
                    ? "bg-sidebar-primary/15 text-sidebar-foreground font-medium"
                    : "text-sidebar-foreground/65 hover:text-sidebar-foreground hover:bg-sidebar-accent/60",
                )}
              >
                <Icon className={cn(
                  "w-4 h-4 flex-shrink-0",
                  ICON_COLOR[href] ?? "text-sidebar-foreground/50",
                )} />
                {label}
              </Link>
            );
          })}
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
          <div className="sticky top-0 z-30 flex items-center gap-2 md:gap-3 px-3 md:px-6 py-2 border-b border-violet-900 bg-violet-800 dark:bg-transparent dark:border-violet-500/20 dark:bg-gradient-to-r dark:from-violet-500/15 dark:via-indigo-500/15 dark:to-blue-500/15 dark:backdrop-blur" data-tour="topbar">
            <button
              className="md:hidden p-1.5 text-white/80 hover:text-white"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div data-tour="state-licenses" className="hidden sm:block">
              <StateLicenseSelector />
            </div>
            <div className="flex-1" />
            <NotificationBell />
            <div className="w-auto md:w-80 md:max-w-[40%]">
              <GlobalLeadSearch />
            </div>
          </div>
          {children}
          <LeadOverlayDialog />
        </LeadOverlayProvider>
      </main>

      <TutorialPlayer open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
    </div>
  );
}
