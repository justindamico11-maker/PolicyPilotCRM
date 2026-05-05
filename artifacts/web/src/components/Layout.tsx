import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  Calendar,
  CalendarCheck,
  Upload,
  Settings,
  BarChart3,
  Home,
  LogOut,
  UsersRound,
  ScrollText,
  PlayCircle,
  Bot,
  MessageCircle,
  Mail,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { customFetch, useGetPipelineStats } from "@workspace/api-client-react";
import { useUser, useClerk } from "@clerk/react";
import ThemeToggle from "@/components/ThemeToggle";
import Logo from "@/components/Logo";
import NotificationBell from "@/components/NotificationBell";
import TutorialPlayer, { shouldAutoOpenTutorial } from "@/components/TutorialPlayer";
import { fetchMyProfile, type UserProfile } from "@/lib/api-users";

const NAV = [
  { href: "/", label: "Dashboard", icon: Home },
  { href: "/pipeline", label: "Pipeline", icon: BarChart3 },
  { href: "/messages", label: "Messages", icon: MessageCircle },
  { href: "/clients-only", label: "Appointments", icon: CalendarCheck },
  { href: "/appointments", label: "Google Calendar", icon: Calendar },
  { href: "/email", label: "Gmail", icon: Mail },
  { href: "/drafts", label: "AI Drafts", icon: Bot },
  { href: "/import", label: "Import Leads", icon: Upload },
  { href: "/scripts", label: "Call Scripts", icon: ScrollText },
  { href: "/team", label: "Team", icon: UsersRound },
  { href: "/settings", label: "Settings", icon: Settings },
];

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

  // Pending AI draft count drives the small badge in the nav so the agent sees
  // unread suggestions without leaving the page they're on.
  const { data: pendingDrafts = [] } = useQuery<{ id: string }[]>({
    queryKey: ["ai-drafts", "pending"],
    queryFn: () => customFetch<{ id: string }[]>(`/api/ai/drafts?status=pending`),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  const draftCount = pendingDrafts.length;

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

        {/* Stat tile */}
        {stats && (
          <div className="mx-3 mt-1 p-3 rounded-lg bg-sidebar-accent/60 border border-sidebar-border">
            <div className="flex items-baseline justify-between mb-2">
              <span className="text-xs text-sidebar-foreground/55">Total leads</span>
              <span className="font-display text-2xl text-sidebar-foreground leading-none">
                {stats.total}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                <span className="text-sidebar-foreground/60">{stats.contacts} contacts</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-sidebar-primary" />
                <span className="text-sidebar-foreground/60">{stats.appointmentsThisWeek} appts</span>
              </div>
            </div>
          </div>
        )}

        <nav className="flex-1 px-2 pt-4 space-y-0.5">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = href === "/" ? location === "/" : location.startsWith(href);
            const showDraftBadge = href === "/drafts" && draftCount > 0;
            return (
              <Link key={href} href={href} className={cn(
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
                  {showDraftBadge && (
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-primary/20 text-sidebar-primary">
                      {draftCount}
                    </span>
                  )}
              </Link>
            );
          })}
        </nav>

        {/* Tutorial — pinned bottom, always visible */}
        <div className="px-2 pb-2">
          <button
            type="button"
            onClick={() => setTutorialOpen(true)}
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

      <main className="flex-1 overflow-y-auto">
        {children}
      </main>

      <TutorialPlayer open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
    </div>
  );
}
