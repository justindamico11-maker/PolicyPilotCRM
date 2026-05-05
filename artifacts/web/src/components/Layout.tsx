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
      <aside className="w-60 flex-shrink-0 bg-sidebar flex flex-col">
        <div className="flex items-center gap-3 px-5 py-5 border-b border-sidebar-border">
          <img src="/logo.png" alt="PolicyPilot" className="w-8 h-8 object-contain flex-shrink-0" />
          <div>
            <div className="text-sm font-bold text-sidebar-foreground leading-tight">PolicyPilot</div>
            <div className="text-xs text-sidebar-foreground/50">CRM</div>
          </div>
        </div>

        {stats && (
          <div className="mx-4 mt-4 px-3 py-2.5 bg-sidebar-accent rounded-lg">
            <div className="text-xs text-sidebar-foreground/60 mb-1">Total Leads</div>
            <div className="text-2xl font-bold text-sidebar-primary">{stats.total}</div>
            <div className="flex gap-3 mt-1 text-xs text-sidebar-foreground/50">
              <span>{stats.contacts} contacts</span>
              <span>{stats.appointmentsThisWeek} appts this week</span>
            </div>
          </div>
        )}

        <nav className="flex-1 px-3 pt-4 space-y-0.5">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = href === "/" ? location === "/" : location.startsWith(href);
            return (
              <Link key={href} href={href} className={cn(
                  "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors",
                  active
                    ? "bg-sidebar-primary text-sidebar-primary-foreground"
                    : "text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent"
                )}>
                  <Icon className="w-4 h-4 flex-shrink-0" />
                  {label}
              </Link>
            );
          })}
        </nav>

        <div className="px-4 py-4 border-t border-sidebar-border">
          {user && (
            <div className="mb-3 flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-sidebar-primary/20 flex items-center justify-center text-xs font-bold text-sidebar-primary flex-shrink-0">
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
            className="flex items-center gap-2 text-xs text-sidebar-foreground/50 hover:text-sidebar-foreground/80 transition-colors w-full"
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
