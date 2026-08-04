import { Link } from "wouter";
import { Users, Calendar, Sparkles, Zap } from "lucide-react";
import ThemeToggle from "@/components/ThemeToggle";
import Logo from "@/components/Logo";

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background flex flex-col text-foreground">
      {/* Header */}
      <header className="px-4 sm:px-6 py-4 flex flex-wrap sm:flex-nowrap items-center gap-3 border-b border-border">
        <div className="flex items-center gap-2">
          <Logo size={28} />
          <span className="font-display text-base">PolicyPilot</span>
        </div>
        <span className="font-mono-label text-muted-foreground ml-2">v1.0</span>
        <div className="flex-1" />
        <ThemeToggle variant="header" className="w-9 h-9" />
        <Link href="/sign-in">
          <span className="text-sm text-muted-foreground hover:text-foreground transition-colors px-3 py-1.5 cursor-pointer">
            Sign in
          </span>
        </Link>
        <Link href="/sign-up">
          <span className="text-sm bg-foreground hover:bg-foreground/90 text-background px-4 py-1.5 rounded-md font-medium transition-colors cursor-pointer inline-block">
            Get started
          </span>
        </Link>
      </header>

      {/* Hero */}
      <main className="flex-1 flex flex-col items-center justify-center px-6 py-16 text-center max-w-4xl mx-auto relative">
        <div className="absolute inset-0 bg-grid opacity-40 pointer-events-none [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />

        <div className="relative flex flex-col items-center">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-border bg-secondary mb-5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            <span className="font-mono-label text-foreground">CRM + AI Call Coach</span>
          </div>

          <h1 className="font-display text-5xl md:text-6xl leading-[1.05] tracking-tight mb-4 max-w-3xl">
            The CRM built for
            <br />
            <span className="text-primary">life insurance agents.</span>
          </h1>

          <p className="text-base md:text-lg text-muted-foreground max-w-xl mb-7 leading-relaxed">
            Manage leads, schedule appointments, and get real-time AI coaching on every call —
            powered by your scripts and your client's profile.
          </p>

          <div className="flex flex-col sm:flex-row gap-2.5 mb-14 w-full sm:w-auto items-center">
            <Link href="/sign-up">
              <div className="flex items-center justify-center bg-primary hover:bg-primary/90 text-primary-foreground h-10 w-48 sm:w-40 rounded-md font-medium transition-colors cursor-pointer">
                Create account
              </div>
            </Link>
            <Link href="/sign-in">
              <div className="flex items-center justify-center border border-border hover:bg-secondary text-foreground h-10 w-48 sm:w-40 rounded-md font-medium transition-colors cursor-pointer">
                Sign in
              </div>
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-3xl w-full">
            {[
              {
                icon: Users,
                title: "Lead pipeline",
                desc: "Drag, filter, and track every prospect through your sales stages.",
              },
              {
                icon: Calendar,
                title: "Appointments",
                desc: "Schedule and confirm with auto-reminders. Never miss a follow-up.",
              },
              {
                icon: Sparkles,
                title: "AI call coach",
                desc: "Live transcript and next-line suggestions during every call.",
              },
            ].map(({ icon: Icon, title, desc }) => (
              <div
                key={title}
                className="bg-card border border-border rounded-lg p-5 text-left hover:border-foreground/20 hover:shadow-sm transition-all"
              >
                <div className="w-8 h-8 rounded-md bg-accent flex items-center justify-center mb-3">
                  <Icon className="w-4 h-4 text-accent-foreground" />
                </div>
                <h3 className="font-semibold text-sm mb-1">{title}</h3>
                <p className="text-muted-foreground text-xs leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </main>

      <footer className="px-6 py-4 border-t border-border flex items-center justify-between">
        <p className="text-xs text-muted-foreground">PolicyPilot © 2026</p>
        <div className="flex items-center gap-1.5">
          <Zap className="w-3 h-3 text-primary" />
          <span className="font-mono-label text-muted-foreground">Built for speed</span>
        </div>
      </footer>
    </div>
  );
}
