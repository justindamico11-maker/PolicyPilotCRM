import { Link, useLocation } from "wouter";
import {
  Users,
  Calendar,
  Upload,
  Settings,
  Shield,
  BarChart3,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useGetPipelineStats } from "@workspace/api-client-react";

const NAV = [
  { href: "/", label: "Pipeline", icon: BarChart3 },
  { href: "/appointments", label: "Appointments", icon: Calendar },
  { href: "/import", label: "Import Leads", icon: Upload },
  { href: "/settings", label: "Settings", icon: Settings },
];

export default function Layout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { data: stats } = useGetPipelineStats();

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Sidebar */}
      <aside className="w-60 flex-shrink-0 bg-sidebar flex flex-col">
        {/* Logo */}
        <div className="flex items-center gap-3 px-5 py-5 border-b border-sidebar-border">
          <div className="w-8 h-8 bg-sidebar-primary rounded-lg flex items-center justify-center flex-shrink-0">
            <Shield className="w-4 h-4 text-sidebar-primary-foreground" />
          </div>
          <div>
            <div className="text-sm font-bold text-sidebar-foreground leading-tight">MortgageShield</div>
            <div className="text-xs text-sidebar-foreground/50">CRM</div>
          </div>
        </div>

        {/* Stats pill */}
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

        {/* Nav */}
        <nav className="flex-1 px-3 pt-4 space-y-0.5">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = href === "/" ? location === "/" : location.startsWith(href);
            return (
              <Link key={href} href={href}>
                <a className={cn(
                  "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors",
                  active
                    ? "bg-sidebar-primary text-sidebar-primary-foreground"
                    : "text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent"
                )}>
                  <Icon className="w-4 h-4 flex-shrink-0" />
                  {label}
                </a>
              </Link>
            );
          })}
        </nav>

        <div className="px-4 py-4 border-t border-sidebar-border">
          <p className="text-xs text-sidebar-foreground/30">Mortgage Protection CRM</p>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 overflow-y-auto">
        {children}
      </main>
    </div>
  );
}
