import { SignUp } from "@clerk/react";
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
      "w-full max-w-md mx-auto !bg-[#11121b]/90 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl shadow-indigo-500/10 overflow-hidden",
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
    formFieldRow: "gap-3",
    main: "gap-4",
  },
};

export default function SignUpLanding() {
  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-background text-foreground font-sans">
      <div className="absolute inset-0 bg-grid opacity-40 pointer-events-none" />
      <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[900px] h-[600px] bg-primary/20 rounded-full blur-[140px] pointer-events-none" />

      <div className="relative z-10 min-h-screen flex flex-col">
        <header className="px-6 md:px-10 py-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img src={`${basePath}/logo.svg`} alt="PolicyPilot" className="h-7 w-7" />
            <span className="text-lg font-semibold tracking-tight">PolicyPilot</span>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-6 md:px-10 py-10">
          <AnimatedSection direction="up" className="w-full max-w-md">
            <div className="text-center mb-8">
              <h1 className="text-3xl md:text-4xl font-bold tracking-tight leading-tight mb-3">
                Create your{" "}
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-indigo-400">
                  PolicyPilot
                </span>{" "}
                account
              </h1>
              <p className="text-muted-foreground">
                The CRM Built For Life. Get started in under a minute.
              </p>
            </div>
            <SignUp
              routing="path"
              path={`${basePath}/sign-up`}
              signInUrl={`${basePath}/sign-in`}
              fallbackRedirectUrl="/"
              appearance={clerkAppearance}
            />
          </AnimatedSection>
        </main>

        <footer className="px-6 md:px-10 py-6 text-xs text-muted-foreground/70 text-center">
          &copy; {new Date().getFullYear()} PolicyPilot. The CRM Built For Life.
        </footer>
      </div>
    </div>
  );
}
