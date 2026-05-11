import { SignUp } from "@clerk/react";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { AnimatedSection } from "@/components/AnimatedSection";
import { Button } from "@/components/ui/button";
import {
  CheckCircle2,
  PhoneCall,
  Zap,
  Clock,
  ShieldCheck,
  BarChart3,
  Layers,
  ArrowRight,
} from "lucide-react";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

const clerkAppearance = {
  cssLayerName: "clerk",
  variables: {
    colorPrimary: "#6366f1",
    colorBackground: "#0f0f17",
    colorInputBackground: "#1a1b26",
    colorInputText: "#f5f5f7",
    colorText: "#f5f5f7",
    colorTextSecondary: "#a3a3b8",
    colorNeutral: "#ffffff",
    colorDanger: "#f43f5e",
    fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
    borderRadius: "0.75rem",
  },
  elements: {
    rootBox: "w-full flex justify-center",
    cardBox:
      "w-full max-w-md !bg-[#11121b]/90 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl shadow-indigo-500/10 overflow-hidden",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none",
    headerTitle: "!text-white !font-bold !text-2xl",
    headerSubtitle: "!text-white/60",
    socialButtonsBlockButton:
      "!border !border-white/15 !bg-white/[0.04] hover:!bg-white/[0.08] !text-white transition-colors",
    socialButtonsBlockButtonText: "!text-white !font-medium",
    socialButtonsBlockButtonText__google: "!text-white !font-medium",
    socialButtonsProviderIcon: "!brightness-100",
    dividerLine: "!bg-white/10",
    dividerText: "!text-white/50",
    formFieldLabel: "!text-white !font-medium",
    formFieldInput:
      "!bg-white/[0.04] !border !border-white/10 !text-white focus:!border-indigo-500 placeholder:!text-white/30",
    formButtonPrimary:
      "!bg-indigo-500 hover:!bg-indigo-600 !text-white !font-semibold transition-colors",
    footer: "!shadow-none !border-0 !bg-transparent",
    footerAction: "!bg-transparent",
    footerActionText: "!text-white/60",
    footerActionLink: "!text-indigo-400 hover:!text-indigo-300 !font-semibold",
    formFieldRow: "gap-3",
    main: "gap-4",
  },
};

function scrollToSignUp() {
  const el = document.getElementById("signup");
  if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
}

export default function SignUpLanding() {
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col font-sans overflow-x-hidden">
      <Header />

      <main className="flex-1">
        {/* Hero Section with sign-up form */}
        <section className="relative pt-28 pb-20 md:pt-36 md:pb-28 overflow-hidden bg-grid">
          <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[600px] bg-primary/20 rounded-full blur-[120px] pointer-events-none" />

          <div className="container mx-auto px-4 md:px-6 relative z-10">
            <div className="grid lg:grid-cols-2 gap-12 lg:gap-16 items-center max-w-6xl mx-auto">
              {/* Pitch */}
              <AnimatedSection direction="up" className="text-center lg:text-left">
                <div className="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-sm font-medium text-primary mb-8 backdrop-blur-sm">
                  <span className="flex h-2 w-2 rounded-full bg-primary mr-2 animate-pulse" />
                  Now in early access
                </div>
                <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight mb-6 leading-[1.05]">
                  The CRM Built{" "}
                  <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-indigo-400">
                    For Life.
                  </span>
                </h1>
                <p className="text-lg md:text-xl text-muted-foreground mb-8 leading-relaxed max-w-xl mx-auto lg:mx-0">
                  Stop juggling six different tools. Dial leads, track
                  appointments, send compliant texts, and close more policies —
                  all from one focused, uncompromising workspace.
                </p>
                <ul className="flex flex-col gap-3 text-sm text-muted-foreground items-start mx-auto lg:mx-0 max-w-md text-left">
                  {[
                    "Power-dialer + click-to-call",
                    "TCPA-aware texting and templates",
                    "Appointments, calendar, follow-ups in one place",
                    "Built specifically for mortgage protection agents",
                  ].map((item, i) => (
                    <li key={i} className="flex items-center gap-3">
                      <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
                      {item}
                    </li>
                  ))}
                </ul>
              </AnimatedSection>

              {/* Sign-up form */}
              <AnimatedSection
                direction="up"
                delay={0.15}
                className="w-full"
                id="signup"
              >
                <SignUp
                  routing="path"
                  path={`${basePath}/sign-up`}
                  signInUrl={`${basePath}/sign-in`}
                  fallbackRedirectUrl="/"
                  appearance={clerkAppearance}
                />
              </AnimatedSection>
            </div>
          </div>
        </section>

        {/* The Problem Section */}
        <section className="py-24 bg-card border-y border-border/30">
          <div className="container mx-auto px-4 md:px-6">
            <AnimatedSection className="max-w-3xl mx-auto text-center mb-16">
              <h2 className="text-3xl md:text-4xl font-bold mb-4">
                You're a hustler, not an IT admin.
              </h2>
              <p className="text-lg text-muted-foreground">
                Most insurance CRMs feel like they were built in 2014. They're
                bloated, slow, and force you to click through 10 screens just to
                log a call. We built PolicyPilot because you deserve better.
              </p>
            </AnimatedSection>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-5xl mx-auto">
              {[
                {
                  icon: <Layers className="h-6 w-6 text-primary" />,
                  title: "One Uncluttered Workspace",
                  desc: "Ditch the spreadsheet + dialer + texting app combo. Everything you need is right here, without the noise.",
                },
                {
                  icon: <Zap className="h-6 w-6 text-primary" />,
                  title: "Blazing Fast Workflows",
                  desc: "Designed for speed. Keyboard shortcuts, instant search, and zero loading spinners. Keep your momentum.",
                },
                {
                  icon: <ShieldCheck className="h-6 w-6 text-primary" />,
                  title: "Built For Our Industry",
                  desc: "We understand mortgage protection. Lead types, carrier appointments, underwriting statuses — it's native.",
                },
              ].map((feature, i) => (
                <AnimatedSection
                  key={i}
                  delay={i * 0.1}
                  className="p-6 rounded-xl border border-border/50 bg-background/50 hover:bg-card transition-colors"
                >
                  <div className="h-12 w-12 rounded-lg bg-primary/10 flex items-center justify-center mb-4">
                    {feature.icon}
                  </div>
                  <h3 className="text-xl font-semibold mb-2">{feature.title}</h3>
                  <p className="text-muted-foreground">{feature.desc}</p>
                </AnimatedSection>
              ))}
            </div>
          </div>
        </section>

        {/* Feature 1: Pipeline */}
        <section className="py-24 overflow-hidden">
          <div className="container mx-auto px-4 md:px-6">
            <div className="flex flex-col md:flex-row items-center gap-12 md:gap-24">
              <AnimatedSection direction="right" className="flex-1 order-2 md:order-1">
                <div className="relative rounded-2xl border border-border bg-card/30 p-2 shadow-2xl">
                  <div className="absolute -inset-0.5 rounded-2xl bg-gradient-to-br from-primary/20 to-transparent opacity-50 blur-xl" />
                  <img
                    src={`${basePath}/images/feature-pipeline.png`}
                    alt="Sales Pipeline"
                    className="rounded-xl relative z-10 w-full"
                  />
                </div>
              </AnimatedSection>
              <AnimatedSection direction="left" className="flex-1 order-1 md:order-2">
                <div className="inline-flex items-center rounded-full border border-border bg-card px-3 py-1 text-sm font-medium mb-6">
                  <BarChart3 className="w-4 h-4 mr-2 text-primary" /> Visual Pipeline
                </div>
                <h2 className="text-3xl md:text-5xl font-bold tracking-tight mb-6">
                  Know exactly where every dollar is.
                </h2>
                <p className="text-lg text-muted-foreground mb-8">
                  Stop letting leads slip through the cracks. Drag and drop
                  leads through stages, track potential commission, and see
                  your entire book of business at a glance.
                </p>
                <ul className="space-y-4">
                  {[
                    "Customizable lead stages",
                    "Automated stage progression on activity",
                    "Real-time commission projections",
                    "Stale lead highlighting",
                  ].map((item, i) => (
                    <li key={i} className="flex items-center text-muted-foreground">
                      <CheckCircle2 className="w-5 h-5 text-primary mr-3 shrink-0" />
                      {item}
                    </li>
                  ))}
                </ul>
              </AnimatedSection>
            </div>
          </div>
        </section>

        {/* Feature 2: Communications */}
        <section className="py-24 bg-card/30 border-y border-border/30">
          <div className="container mx-auto px-4 md:px-6">
            <div className="flex flex-col md:flex-row items-center gap-12 md:gap-24">
              <AnimatedSection direction="right" className="flex-1">
                <div className="inline-flex items-center rounded-full border border-border bg-card px-3 py-1 text-sm font-medium mb-6">
                  <PhoneCall className="w-4 h-4 mr-2 text-primary" /> Integrated Comms
                </div>
                <h2 className="text-3xl md:text-5xl font-bold tracking-tight mb-6">
                  Dial. Text. Close. Without switching tabs.
                </h2>
                <p className="text-lg text-muted-foreground mb-8">
                  The phone is your lifeline. We built a world-class dialer and
                  compliant SMS engine directly into the CRM. Every call
                  logged. Every text saved.
                </p>
                <ul className="space-y-4">
                  {[
                    "Local presence dialing",
                    "Compliant 10DLC text messaging",
                    "Automated follow-up sequences",
                    "One-click voicemail drops",
                  ].map((item, i) => (
                    <li key={i} className="flex items-center text-muted-foreground">
                      <CheckCircle2 className="w-5 h-5 text-primary mr-3 shrink-0" />
                      {item}
                    </li>
                  ))}
                </ul>
              </AnimatedSection>
              <AnimatedSection direction="left" className="flex-1">
                <div className="relative rounded-2xl border border-border bg-card/30 p-2 shadow-2xl">
                  <div className="absolute -inset-0.5 rounded-2xl bg-gradient-to-bl from-primary/20 to-transparent opacity-50 blur-xl" />
                  <img
                    src={`${basePath}/images/feature-comm.png`}
                    alt="Communications Interface"
                    className="rounded-xl relative z-10 w-full"
                  />
                </div>
              </AnimatedSection>
            </div>
          </div>
        </section>

        {/* Feature 3: Calendar */}
        <section className="py-24 overflow-hidden">
          <div className="container mx-auto px-4 md:px-6">
            <div className="flex flex-col md:flex-row items-center gap-12 md:gap-24">
              <AnimatedSection direction="right" className="flex-1 order-2 md:order-1">
                <div className="relative rounded-2xl border border-border bg-card/30 p-2 shadow-2xl">
                  <div className="absolute -inset-0.5 rounded-2xl bg-gradient-to-br from-primary/20 to-transparent opacity-50 blur-xl" />
                  <img
                    src={`${basePath}/images/feature-calendar.png`}
                    alt="Calendar Schedule"
                    className="rounded-xl relative z-10 w-full"
                  />
                </div>
              </AnimatedSection>
              <AnimatedSection direction="left" className="flex-1 order-1 md:order-2">
                <div className="inline-flex items-center rounded-full border border-border bg-card px-3 py-1 text-sm font-medium mb-6">
                  <Clock className="w-4 h-4 mr-2 text-primary" /> Smart Scheduling
                </div>
                <h2 className="text-3xl md:text-5xl font-bold tracking-tight mb-6">
                  Own your week. Protect your time.
                </h2>
                <p className="text-lg text-muted-foreground mb-8">
                  A calendar that actually understands how insurance agents
                  work. Block off dial time, route in-home appointments, and
                  send automated reminders to reduce no-shows.
                </p>
                <ul className="space-y-4">
                  {[
                    "Google Calendar & Outlook sync",
                    "Automated SMS/Email reminders",
                    "Geographic route mapping",
                    "Client self-scheduling links",
                  ].map((item, i) => (
                    <li key={i} className="flex items-center text-muted-foreground">
                      <CheckCircle2 className="w-5 h-5 text-primary mr-3 shrink-0" />
                      {item}
                    </li>
                  ))}
                </ul>
              </AnimatedSection>
            </div>
          </div>
        </section>

        {/* Bottom CTA — scroll back to sign-up */}
        <section className="py-32 relative bg-grid">
          <div className="absolute inset-0 bg-primary/5" />
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[400px] bg-primary/20 rounded-full blur-[100px] pointer-events-none" />

          <div className="container mx-auto px-4 md:px-6 relative z-10">
            <AnimatedSection className="max-w-3xl mx-auto text-center bg-background/80 backdrop-blur-xl p-8 md:p-16 rounded-3xl border border-border/50 shadow-2xl">
              <h2 className="text-4xl md:text-5xl font-bold tracking-tight mb-6">
                Ready to upgrade your workflow?
              </h2>
              <p className="text-xl text-muted-foreground mb-10 max-w-xl mx-auto">
                Create your account in under a minute. We're onboarding agents
                in batches to ensure a white-glove experience.
              </p>
              <div className="flex justify-center">
                <Button
                  size="lg"
                  onClick={scrollToSignUp}
                  className="text-base font-semibold"
                  data-testid="button-scroll-to-signup"
                >
                  Create your account
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </div>
            </AnimatedSection>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
