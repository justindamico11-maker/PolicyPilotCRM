import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from "@expo-google-fonts/inter";
import { ClerkProvider, ClerkLoaded, useAuth } from "@clerk/expo";
import { tokenCache } from "@clerk/expo/token-cache";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect } from "react";
import { Platform } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { setBaseUrl, setAuthTokenGetter } from "@workspace/api-client-react";
import { setAuthTokenGetter as setLocalAuthTokenGetter } from "@/lib/authToken";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ClerkAuthFlow } from "@/components/ClerkAuthFlow";
import { LeadsProvider } from "@/context/LeadsContext";
import { TimePeriodProvider } from "@/lib/time-period";

setBaseUrl(`https://${process.env.EXPO_PUBLIC_DOMAIN}`);

if (Platform.OS !== "web") {
  SplashScreen.preventAutoHideAsync();
}

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY!;
const proxyUrl = process.env.EXPO_PUBLIC_CLERK_PROXY_URL || undefined;

const queryClient = new QueryClient();

function RootLayoutNav() {
  return (
    <Stack screenOptions={{ headerBackTitle: "Back" }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="lead/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="search" options={{ headerShown: false, presentation: "modal" }} />
      <Stack.Screen name="notifications" />
      <Stack.Screen name="settings" options={{ headerShown: false }} />
      <Stack.Screen name="upload" options={{ headerShown: false }} />
      <Stack.Screen name="email" options={{ headerShown: false }} />
      <Stack.Screen name="scripts" options={{ headerShown: false }} />
      <Stack.Screen name="team" options={{ headerShown: false }} />
      <Stack.Screen name="time-clock" options={{ headerShown: false }} />
      <Stack.Screen name="links" options={{ headerShown: false }} />
      <Stack.Screen name="history" options={{ headerShown: false }} />
      <Stack.Screen name="export" options={{ headerShown: false }} />
      <Stack.Screen name="appointments" options={{ headerShown: false }} />
      <Stack.Screen name="sales/[tile]" options={{ headerShown: false }} />
      <Stack.Screen name="calls/index" options={{ headerShown: false }} />
      <Stack.Screen name="calls/[outcome]" options={{ headerShown: false }} />
    </Stack>
  );
}

function AuthenticatedApp() {
  const { isSignedIn, isLoaded, getToken } = useAuth();

  useEffect(() => {
    if (isSignedIn) {
      const fn = () => getToken();
      setAuthTokenGetter(fn);
      setLocalAuthTokenGetter(fn);
    } else {
      setAuthTokenGetter(null);
      setLocalAuthTokenGetter(null);
    }
  }, [isSignedIn, getToken]);

  if (!isLoaded) return null;

  if (!isSignedIn) {
    return <ClerkAuthFlow />;
  }

  return (
    <LeadsProvider getToken={getToken}>
      <TimePeriodProvider>
        <RootLayoutNav />
      </TimePeriodProvider>
    </LeadsProvider>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  useEffect(() => {
    if ((fontsLoaded || fontError) && Platform.OS !== "web") {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <GestureHandlerRootView>
            <KeyboardProvider>
              <ClerkProvider
                publishableKey={publishableKey}
                tokenCache={tokenCache}
                proxyUrl={proxyUrl}
              >
                <ClerkLoaded>
                  <AuthenticatedApp />
                </ClerkLoaded>
              </ClerkProvider>
            </KeyboardProvider>
          </GestureHandlerRootView>
        </QueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
