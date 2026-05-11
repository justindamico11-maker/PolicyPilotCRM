import { SignIn } from "@clerk/react";
import { AnimatedSection } from "@/components/AnimatedSection";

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
      "!border !border-white/10 !bg-white/[0.03] hover:!bg-white/[0.07] !text-white transition-colors",
    socialButtonsBlockButtonText: "!text-white !font-medium",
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
    identityPreviewEditButton: "!text-indigo-400",
    formFieldSuccessText: "!text-emerald-400",
    alertText: "!text-white",
    formFieldRow: "gap-3",
    main: "gap-4",
  },
};

export default function SignInLanding() {
  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-background text-foreground font-sans">
      {/* Ambient background — subtle grid + violet glow */}
      <div className="absolute inset-0 bg-grid opacity-40 pointer-events-none" />
      <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[900px] h-[600px] bg-primary/20 rounded-full blur-[140px] pointer-events-none" />

      <div className="relative z-10 min-h-screen flex flex-col">
        {/* Top bar with brand */}
        <header className="px-6 md:px-10 py-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img src={`${basePath}/logo.svg`} alt="PolicyPilot" className="h-7 w-7" />
            <span className="text-lg font-semibold tracking-tight">PolicyPilot</span>
          </div>
          <div className="hidden sm:flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <span className="flex h-2 w-2 rounded-full bg-primary animate-pulse" />
            Now in early access
          </div>
        </header>

        {/* Centered single-column layout: pitch above, sign-in form below */}
        <main className="flex-1 flex items-start justify-center px-6 py-8 md:py-12">
          <div className="w-full max-w-md flex flex-col items-center gap-8">
            <AnimatedSection direction="up" className="w-full text-center">
              <h1 className="text-4xl md:text-5xl font-bold tracking-tight leading-[1.05] mb-4">
                The CRM Built{" "}
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-indigo-400">
                  For Life.
                </span>
              </h1>
              <p className="text-base md:text-lg text-muted-foreground leading-relaxed">
                Sign in to PolicyPilot — the focused CRM for mortgage protection
                agents.
              </p>
            </AnimatedSection>

            <AnimatedSection direction="up" delay={0.15} className="w-full">
              <SignIn
                routing="path"
                path={`${basePath}/sign-in`}
                signUpUrl={`${basePath}/sign-up`}
                fallbackRedirectUrl="/"
                appearance={clerkAppearance}
              />
            </AnimatedSection>
          </div>
        </main>

        <footer className="px-6 md:px-10 py-6 text-xs text-muted-foreground/70 text-center">
          &copy; {new Date().getFullYear()} PolicyPilot. The CRM Built For Life.
        </footer>
      </div>
    </div>
  );
}
