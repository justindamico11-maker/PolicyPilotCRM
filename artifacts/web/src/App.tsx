import { useEffect, useRef, useState } from "react";
import { ClerkProvider, SignIn, SignUp, Show, useClerk, useAuth } from "@clerk/react";
import { setAuthTokenGetter } from "@workspace/api-client-react";
import { Switch, Route, useLocation, Router as WouterRouter, Redirect } from "wouter";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import Layout from "@/components/Layout";
import Pipeline from "@/pages/Pipeline";
import HomePage from "@/pages/Home";
import SalesBreakdownPage from "@/pages/SalesBreakdown";
import CallsBreakdownPage from "@/pages/CallsBreakdown";
import LeadDetail from "@/pages/LeadDetail";
import AppointmentsPage from "@/pages/Appointments";
import SettingsPage from "@/pages/Settings";
import TeamPage from "@/pages/Team";
import ScriptsPage from "@/pages/Scripts";
import LinksPage from "@/pages/Links";
import MessagesPage from "@/pages/Messages";
import TimeClockPage from "@/pages/TimeClock";
import EmailPage from "@/pages/Email";
import ExportPage from "@/pages/Export";
import HistoryPage from "@/pages/History";
import NotFound from "@/pages/not-found";
import CompleteProfile from "@/pages/CompleteProfile";
import { fetchMyProfile, isProfileComplete, type UserProfile } from "@/lib/api-users";
import { useQuery } from "@tanstack/react-query";

const clerkPubKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string;
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL as string | undefined;

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || "/"
    : path;
}

if (!clerkPubKey) {
  throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY");
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1 },
  },
});

const clerkAppearance = {
  cssLayerName: "clerk",
  options: {
    logoPlacement: "inside" as const,
    logoLinkUrl: basePath || "/",
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: "#1F457A",
    colorForeground: "#1A2540",
    colorMutedForeground: "#687A8F",
    colorDanger: "#DC2626",
    colorBackground: "#F5F8FC",
    colorInput: "#D8E3EF",
    colorInputForeground: "#1A2540",
    colorNeutral: "#8899AA",
    fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
    borderRadius: "0.5rem",
  },
  elements: {
    rootBox: "w-full flex justify-center",
    cardBox: "bg-white rounded-2xl w-[440px] max-w-full overflow-hidden shadow-lg",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none",
    footer: "!shadow-none !border-0 !bg-transparent !rounded-none",
    headerTitle: "text-[#1A2540] font-bold",
    headerSubtitle: "text-[#687A8F]",
    socialButtonsBlockButtonText: "text-[#1A2540]",
    formFieldLabel: "text-[#1A2540] font-medium",
    footerActionLink: "text-[#1F457A] font-semibold",
    footerActionText: "text-[#687A8F]",
    dividerText: "text-[#8899AA]",
    identityPreviewEditButton: "text-[#1F457A]",
    formFieldSuccessText: "text-green-600",
    alertText: "text-[#1A2540]",
    logoBox: "mb-2",
    logoImage: "h-10 w-auto",
    socialButtonsBlockButton: "border border-[#D8E3EF] bg-white hover:bg-[#F5F8FC]",
    formButtonPrimary: "bg-[#1F457A] hover:bg-[#17355E] text-white",
    formFieldInput: "border-[#D8E3EF] bg-white text-[#1A2540] focus:border-[#1F457A]",
    footerAction: "bg-[#F5F8FC]",
    dividerLine: "bg-[#D8E3EF]",
    alert: "border-[#D8E3EF]",
    otpCodeFieldInput: "border-[#D8E3EF] text-[#1A2540]",
    formFieldRow: "gap-3",
    main: "gap-4",
  },
};

function SignInPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F5F8FC] px-4">
      <SignIn
        routing="path"
        path={`${basePath}/sign-in`}
        signUpUrl={`${basePath}/sign-up`}
        fallbackRedirectUrl={`${basePath}/`}
      />
    </div>
  );
}

function SignUpPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F5F8FC] px-4">
      <SignUp
        routing="path"
        path={`${basePath}/sign-up`}
        signInUrl={`${basePath}/sign-in`}
        fallbackRedirectUrl={`${basePath}/`}
      />
    </div>
  );
}

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const qc = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (prevUserIdRef.current !== undefined && prevUserIdRef.current !== userId) {
        qc.clear();
      }
      prevUserIdRef.current = userId;
    });
    return unsubscribe;
  }, [addListener, qc]);

  return null;
}

function ProfileGate() {
  const { signOut } = useClerk();
  const {
    data: profile,
    isLoading,
    isError,
    refetch,
  } = useQuery<UserProfile>({
    queryKey: ["me"],
    queryFn: fetchMyProfile,
    staleTime: 30_000,
    retry: 2,
    retryDelay: 1500,
  });

  // Lead-profile drilldown renders as a modal overlay on top of
  // whatever page the user came from (pipeline, dashboard, messages,
  // etc.) so dismissing the overlay returns them to that page in the
  // exact state they left it. We track the most recent non-lead
  // location and feed it as the "background" location to the Switch.
  // Hooks must run unconditionally — keep them above the early returns.
  const [location, setLocation] = useLocation();
  const leadMatch = location.match(/^\/leads\/([^/?#]+)/);
  const isLeadOverlay = !!leadMatch;
  const leadId = leadMatch?.[1];
  const prevLocRef = useRef<string>("/pipeline");
  useEffect(() => {
    if (!isLeadOverlay) prevLocRef.current = location;
  }, [location, isLeadOverlay]);
  const backgroundLocation = isLeadOverlay ? prevLocRef.current : location;
  const dismissLead = () => setLocation(prevLocRef.current);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">
        Loading your profile...
      </div>
    );
  }

  if (isError || !profile) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 text-sm text-muted-foreground">
        <p>Your session has expired. Please sign in again.</p>
        <button
          onClick={() => signOut()}
          className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:opacity-90"
        >
          Sign out and sign back in
        </button>
      </div>
    );
  }

  if (!isProfileComplete(profile)) {
    return <CompleteProfile initial={profile} onComplete={() => refetch()} />;
  }

  return (
    <Layout>
      <Switch location={backgroundLocation}>
        <Route path="/" component={HomePage} />
        {/* Sales-tile drilldown renders as an overlay on top of the
            dashboard so the Home page stays visible behind a dim
            backdrop and the breakdown reads like a popped-out card. */}
        <Route path="/sales/:tile">
          <>
            <HomePage />
            <SalesBreakdownPage />
          </>
        </Route>
        <Route path="/calls/:outcome" component={CallsBreakdownPage} />
        <Route path="/pipeline" component={Pipeline} />
        {/* Import flow lives inside the Pipeline page now; keep a
            redirect so any bookmarked /import links still land somewhere
            useful instead of 404'ing. */}
        <Route path="/import"><Redirect to="/pipeline" /></Route>
        <Route path="/appointments">
          <AppointmentsPage />
        </Route>
        <Route path="/team" component={TeamPage} />
        <Route path="/links" component={LinksPage} />
        <Route path="/scripts" component={ScriptsPage} />
        <Route path="/messages" component={MessagesPage} />
        <Route path="/email" component={EmailPage} />
        <Route path="/settings" component={SettingsPage} />
        <Route path="/time-clock" component={TimeClockPage} />
        <Route path="/export" component={ExportPage} />
        <Route path="/history" component={HistoryPage} />
        <Route component={NotFound} />
      </Switch>
      {isLeadOverlay && leadId && (
        <div
          className="fixed inset-0 z-50 bg-black/15 backdrop-blur-[2px] overflow-y-auto animate-in fade-in duration-150 flex items-start justify-center p-4"
          onClick={dismissLead}
          data-testid="lead-detail-backdrop"
        >
          <div
            className="w-full max-w-2xl my-8 bg-card/35 backdrop-blur-xl border border-border/40 rounded-2xl shadow-2xl animate-in zoom-in-95 duration-150 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <LeadDetail leadIdProp={leadId} embedded onClose={dismissLead} />
          </div>
        </div>
      )}
    </Layout>
  );
}

function AuthTokenBridge({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!isLoaded) return;
    if (isSignedIn) {
      setAuthTokenGetter(() => getToken());
      setReady(true);
    } else {
      setAuthTokenGetter(null);
      setReady(true);
    }
    return () => {
      setAuthTokenGetter(null);
    };
  }, [isLoaded, isSignedIn, getToken]);

  if (!isLoaded || !ready) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">
        Loading...
      </div>
    );
  }

  return <>{children}</>;
}

function RedirectToMarketing() {
  useEffect(() => {
    window.location.replace("/welcome/sign-up");
  }, []);
  return (
    <div className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">
      Redirecting...
    </div>
  );
}

function AuthenticatedApp() {
  return (
    <AuthTokenBridge>
      <Show when="signed-in">
        <ProfileGate />
      </Show>
      <Show when="signed-out">
        <RedirectToMarketing />
      </Show>
    </AuthTokenBridge>
  );
}

function AppRouter() {
  return (
    <Switch>
      <Route path="/sign-in/*?" component={SignInPage} />
      <Route path="/sign-up/*?" component={SignUpPage} />
      <Route component={AuthenticatedApp} />
    </Switch>
  );
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();

  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signUp: {
          start: {
            title: "Create your account",
            subtitle: "Get started with PolicyPilot",
          },
        },
        signIn: {
          start: {
            title: "Welcome back",
            subtitle: "Sign in to PolicyPilot",
          },
        },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <ClerkQueryClientCacheInvalidator />
        <TooltipProvider>
          <AppRouter />
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      <ClerkProviderWithRoutes />
    </WouterRouter>
  );
}

export default App;
