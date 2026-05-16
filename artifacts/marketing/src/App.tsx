import { Switch, Route, Router as WouterRouter, Redirect, useLocation } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ClerkProvider } from "@clerk/react";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import SignInLanding from "@/pages/SignInLanding";
import SignUpLanding from "@/pages/SignUpLanding";
import Landing from "@/pages/Landing";
import { ThemeProvider } from "@/lib/theme";

const queryClient = new QueryClient();

const clerkPubKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string;
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL as string | undefined;

if (!clerkPubKey) {
  throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY");
}

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || "/"
    : path;
}

function isOutsideBase(to: string): boolean {
  if (!basePath) return false;
  if (/^https?:\/\//i.test(to)) return true;
  return to.startsWith("/") && !to.startsWith(basePath + "/") && to !== basePath;
}

function Router() {
  return (
    <Switch>
      <Route path="/sign-in/*?" component={SignInLanding} />
      <Route path="/sign-up/*?" component={SignUpLanding} />
      <Route path="/" component={Landing} />
      <Route component={NotFound} />
    </Switch>
  );
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();
  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      routerPush={(to) => {
        if (isOutsideBase(to)) {
          window.location.assign(to);
          return;
        }
        setLocation(stripBase(to));
      }}
      routerReplace={(to) => {
        if (isOutsideBase(to)) {
          window.location.replace(to);
          return;
        }
        setLocation(stripBase(to), { replace: true });
      }}
    >
      <Router />
    </ClerkProvider>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider defaultTheme="dark" storageKey="policypilot-theme">
        <TooltipProvider>
          <WouterRouter base={basePath}>
            <ClerkProviderWithRoutes />
          </WouterRouter>
          <Toaster />
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
