import { Link } from "wouter";
import { Users, Calendar, BarChart3, ShieldCheck } from "lucide-react";

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[hsl(220,45%,14%)] flex flex-col text-[hsl(38,30%,92%)]">
      {/* Header */}
      <header className="px-10 py-6 flex items-center gap-3 border-b border-white/10">
        <img src="/logo.png" alt="PolicyPilot" className="w-8 h-8 object-contain" />
        <span className="font-display text-xl tracking-tight">PolicyPilot</span>
        <span className="ml-2 text-[10px] uppercase tracking-[0.2em] text-[hsl(38,55%,65%)]">
          Private Practice CRM
        </span>
        <div className="flex-1" />
        <Link href="/sign-in">
          <button className="text-sm text-white/70 hover:text-white transition-colors px-4 py-2">
            Sign In
          </button>
        </Link>
        <Link href="/sign-up">
          <button className="text-sm bg-[hsl(38,65%,62%)] hover:bg-[hsl(38,70%,68%)] text-[hsl(220,50%,14%)] px-5 py-2 rounded font-semibold tracking-wide transition-colors">
            Get Started
          </button>
        </Link>
      </header>

      {/* Hero */}
      <main className="flex-1 flex flex-col items-center justify-center px-6 py-20 text-center max-w-5xl mx-auto">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[hsl(38,55%,65%)]/30 bg-[hsl(38,55%,65%)]/5 mb-8">
          <ShieldCheck className="w-3.5 h-3.5 text-[hsl(38,65%,68%)]" />
          <span className="text-[11px] uppercase tracking-[0.18em] text-[hsl(38,55%,75%)]">
            Built for Mortgage Protection Specialists
          </span>
        </div>

        <h1 className="font-display text-6xl md:text-7xl leading-[1.05] tracking-tight mb-6 max-w-3xl">
          Where every conversation
          <br />
          becomes a <em className="text-[hsl(38,65%,68%)] not-italic font-display italic">closed policy</em>.
        </h1>

        <div className="w-12 h-px bg-gradient-to-r from-transparent via-[hsl(38,65%,62%)] to-transparent mb-6" />

        <p className="text-base md:text-lg text-white/60 max-w-xl mb-12 leading-relaxed">
          A refined practice management suite for life insurance agents — pipelines,
          appointments, and a real-time AI call coach that reads from your script and
          your client's profile, all in one elegant workspace.
        </p>

        <div className="flex flex-col sm:flex-row gap-4 mb-20">
          <Link href="/sign-up">
            <button className="bg-[hsl(38,65%,62%)] hover:bg-[hsl(38,70%,68%)] text-[hsl(220,50%,14%)] px-8 py-3.5 rounded font-semibold tracking-wide transition-colors min-w-[180px]">
              Open Your Practice
            </button>
          </Link>
          <Link href="/sign-in">
            <button className="border border-white/20 text-white hover:bg-white/5 px-8 py-3.5 rounded font-medium tracking-wide transition-colors min-w-[180px]">
              Sign In
            </button>
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-white/10 border border-white/10 rounded-lg overflow-hidden max-w-3xl w-full">
          {[
            {
              icon: Users,
              title: "Lead Pipeline",
              desc: "Organize prospects through every stage with the calm clarity of a private ledger.",
            },
            {
              icon: Calendar,
              title: "Appointments",
              desc: "Schedule, confirm, and follow through — without ever losing the client's thread.",
            },
            {
              icon: BarChart3,
              title: "AI Call Coach",
              desc: "Real-time guidance from your own script and the client's full profile, in your ear.",
            },
          ].map(({ icon: Icon, title, desc }) => (
            <div
              key={title}
              className="bg-[hsl(220,45%,14%)] p-7 text-left hover:bg-[hsl(220,40%,17%)] transition-colors"
            >
              <Icon className="w-5 h-5 text-[hsl(38,65%,68%)] mb-4" />
              <h3 className="font-display text-xl mb-2">{title}</h3>
              <p className="text-white/55 text-sm leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>
      </main>

      <footer className="px-10 py-6 border-t border-white/10 flex items-center justify-between">
        <p className="text-xs text-white/50 tracking-wide">
          PolicyPilot · Discreet, deliberate, designed for the agent who plays the long game.
        </p>
        <p className="text-xs text-white/50 tracking-[0.18em] uppercase">Est. 2026</p>
      </footer>
    </div>
  );
}
