import { Link } from "wouter";
import { Shield, Users, Calendar, BarChart3 } from "lucide-react";

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[#1A2F52] flex flex-col">
      <header className="px-8 py-5 flex items-center gap-3 border-b border-white/10">
        <div className="w-8 h-8 bg-blue-400 rounded-lg flex items-center justify-center">
          <Shield className="w-4 h-4 text-[#1A2F52]" />
        </div>
        <span className="text-white font-bold text-lg">MortgageShield CRM</span>
        <div className="flex-1" />
        <Link href="/sign-in">
          <button className="text-sm text-blue-300 hover:text-white transition-colors px-4 py-2 rounded-lg hover:bg-white/10">
            Sign In
          </button>
        </Link>
        <Link href="/sign-up">
          <button className="text-sm bg-blue-500 hover:bg-blue-400 text-white px-4 py-2 rounded-lg font-medium transition-colors">
            Get Started
          </button>
        </Link>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center px-6 py-16 text-center">
        <div className="w-16 h-16 bg-blue-500/20 rounded-2xl flex items-center justify-center mb-6">
          <Shield className="w-8 h-8 text-blue-400" />
        </div>
        <h1 className="text-4xl font-bold text-white mb-4">
          Mortgage Protection CRM
        </h1>
        <p className="text-lg text-blue-200 max-w-md mb-10">
          Manage your leads, schedule appointments, and close more mortgage protection policies — all in one place.
        </p>

        <div className="flex flex-col sm:flex-row gap-4 mb-16">
          <Link href="/sign-up">
            <button className="bg-blue-500 hover:bg-blue-400 text-white px-8 py-3 rounded-xl font-semibold text-base transition-colors">
              Create Account
            </button>
          </Link>
          <Link href="/sign-in">
            <button className="border border-white/20 text-white hover:bg-white/10 px-8 py-3 rounded-xl font-semibold text-base transition-colors">
              Sign In
            </button>
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 max-w-2xl w-full">
          {[
            { icon: Users, title: "Lead Management", desc: "Import and organize your leads with powerful pipeline stages" },
            { icon: Calendar, title: "Appointments", desc: "Schedule and track client appointments with automatic reminders" },
            { icon: BarChart3, title: "Pipeline Tracking", desc: "Visualize your sales pipeline and track progress at a glance" },
          ].map(({ icon: Icon, title, desc }) => (
            <div key={title} className="bg-white/5 rounded-xl p-5 text-left border border-white/10">
              <Icon className="w-5 h-5 text-blue-400 mb-3" />
              <h3 className="text-white font-semibold text-sm mb-1">{title}</h3>
              <p className="text-blue-200/70 text-xs leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>
      </main>

      <footer className="px-8 py-4 border-t border-white/10 text-center">
        <p className="text-xs text-blue-200/40">Mortgage Protection CRM · Your data, your leads</p>
      </footer>
    </div>
  );
}
