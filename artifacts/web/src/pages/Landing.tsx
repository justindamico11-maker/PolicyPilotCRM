import { Link } from "wouter";
import { Users, Calendar, Sparkles, ArrowRight, Zap } from "lucide-react";

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background flex flex-col text-foreground">
      {/* Header */}
      <header className="px-6 py-4 flex items-center gap-3 border-b border-border">
        <div className="flex items-center gap-2">
          <img src="/logo.png" alt="PolicyPilot" className="w-7 h-7 object-contain" />
          <span className="font-display text-base">PolicyPilot</span>
        </div>
        <span className="font-mono-label text-muted-foreground ml-2">v1.0</span>
        <div className="flex-1" />
        <Link href="/sign-in">
          <button className="text-sm text-muted-foreground hover:text-foreground transition-colors px-3 py-1.5">
            Sign in
          </button>
        </Link>
        <Link href="/sign-up">
          <button className="text-sm bg-foreground hover:bg-foreground/90 text-background px-4 py-1.5 rounded-md font-medium transition-colors flex items-center gap-1.5">
            Get started
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </Link>
      </header>

      {/* Hero */}
      <main className="flex-1 flex flex-col items-center justify-center px-6 py-20 text-center max-w-4xl mx-auto relative">
        <div className="absolute inset-0 bg-grid opacity-40 pointer-events-none [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />

        <div className="relative">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-border bg-secondary mb-6">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            <span className="font-mono-label text-foreground">CRM + AI Call Coach</span>
          </div>

          <h1 className="font-display text-5xl md:text-6xl leading-[1.05] tracking-tight mb-5 max-w-3xl">
            The CRM built for
            <br />
            <span className="text-primary">life insurance agents.</span>
          </h1>

          <p className="text-base md:text-lg text-muted-foreground max-w-xl mx-auto mb-8 leading-relaxed">
            Manage leads, schedule appointments, and get real-time AI coaching on every call —
            powered by your scripts and your client's profile.
          </p>

          <div className="flex flex-col sm:flex-row gap-3 mb-16 justify-center">
            <Link href="/sign-up">
              <button className="bg-primary hover:bg-primary/90 text-primary-foreground px-6 py-2.5 rounded-md font-medium transition-colors flex items-center gap-2 min-w-[160px] justify-center">
                Create account
                <ArrowRight className="w-4 h-4" />
              </button>
            </Link>
            <Link href="/sign-in">
              <button className="border border-border hover:bg-secondary text-foreground px-6 py-2.5 rounded-md font-medium transition-colors min-w-[160px]">
                Sign in
              </button>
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
