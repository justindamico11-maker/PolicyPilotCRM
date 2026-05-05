import { Link, useLocation } from "wouter";
import {
  Users,
  Calendar,
  Upload,
  Settings,
  BarChart3,
  LogOut,
  UsersRound,
  ScrollText,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useGetPipelineStats } from "@workspace/api-client-react";
import { useUser, useClerk } from "@clerk/react";

const NAV = [
  { href: "/", label: "Pipeline", icon: BarChart3 },
  { href: "/appointments", label: "Appointments", icon: Calendar },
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

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <aside className="w-64 flex-shrink-0 bg-sidebar flex flex-col">
        {/* Brand wordmark */}
        <div className="px-6 pt-6 pb-5 border-b border-sidebar-border">
          <div className="flex items-center gap-3">
            <img src="/logo.png" alt="PolicyPilot" className="w-8 h-8 object-contain flex-shrink-0" />
            <div>
              <div className="font-display text-lg text-sidebar-foreground leading-none tracking-tight">
                PolicyPilot
              </div>
              <div className="text-[10px] uppercase tracking-[0.22em] text-sidebar-primary/80 mt-1.5">
                Private Practice
              </div>
            </div>
          </div>
        </div>

        {/* Stat tile */}
        {stats && (
          <div className="mx-5 mt-5 p-4 rounded-md border border-sidebar-border bg-sidebar-accent/40">
            <div className="text-[10px] uppercase tracking-[0.18em] text-sidebar-foreground/55 mb-2">
              Book of Business
            </div>
            <div className="font-display text-3xl text-sidebar-foreground leading-none">
              {stats.total}
              <span className="text-xs ml-2 text-sidebar-foreground/50 font-sans">leads</span>
            </div>
            <div className="mt-3 pt-3 border-t border-sidebar-border/60 grid grid-cols-2 gap-2 text-[11px] text-sidebar-foreground/60">
              <div>
                <div className="text-sidebar-primary font-medium">{stats.contacts}</div>
                <div>contacts</div>
              </div>
              <div>
                <div className="text-sidebar-primary font-medium">{stats.appointmentsThisWeek}</div>
                <div>this week</div>
              </div>
            </div>
          </div>
        )}

        {/* Section label */}
        <div className="px-6 pt-6 pb-2 text-[10px] uppercase tracking-[0.22em] text-sidebar-foreground/55">
          Workspace
        </div>

        <nav className="flex-1 px-3 space-y-0.5">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = href === "/" ? location === "/" : location.startsWith(href);
            return (
              <Link key={href} href={href} className={cn(
                  "group flex items-center gap-3 px-3 py-2.5 rounded-md text-sm transition-colors relative",
                  active
                    ? "bg-sidebar-accent text-sidebar-foreground font-medium"
                    : "text-sidebar-foreground/65 hover:text-sidebar-foreground hover:bg-sidebar-accent/50"
                )}>
                  {active && (
                    <span className="absolute left-0 top-2 bottom-2 w-[2px] rounded-full bg-sidebar-primary" />
                  )}
                  <Icon className={cn("w-4 h-4 flex-shrink-0", active ? "text-sidebar-primary" : "")} />
                  {label}
              </Link>
            );
          })}
        </nav>

        {/* Footer / user */}
        <div className="px-5 pt-4 pb-5 border-t border-sidebar-border">
          {user && (
            <div className="mb-3 flex items-center gap-3">
              <div className="w-8 h-8 rounded-full border border-sidebar-primary/40 bg-sidebar-primary/10 flex items-center justify-center text-xs font-semibold text-sidebar-primary flex-shrink-0 font-display">
                {(user.primaryEmailAddress?.emailAddress?.[0] ?? "A").toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-sidebar-foreground truncate">
                  {user.primaryEmailAddress?.emailAddress ?? "Agent"}
                </p>
                <p className="text-[10px] uppercase tracking-[0.18em] text-sidebar-foreground/55 mt-0.5">
                  Licensed Agent
                </p>
              </div>
            </div>
          )}
          <button
            onClick={() => signOut()}
            className="flex items-center gap-2 text-xs text-sidebar-foreground/50 hover:text-sidebar-primary transition-colors w-full"
          >
            <LogOut className="w-3 h-3" />
            Sign out
          </button>
        </div>
      </aside>

      <main className="flex-1 overflow-y-auto">
        {children}
      </main>
    </div>
  );
}
