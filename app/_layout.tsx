import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Platform, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import "../global.css";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { useFonts } from "expo-font";
import * as Sentry from "@sentry/react-native";
import { PostHogProvider, usePostHog } from "posthog-react-native";
import { ThemeProvider } from "../providers/ThemeProvider";
import { PreferencesProvider } from "../providers/PreferencesProvider";
import { AuthProvider } from "../providers/AuthProvider";
import {
  EncoreComparisonModalHost,
  PurchasesProvider,
} from "../providers/PurchasesProvider";
import { LearningProvider } from "../providers/LearningProvider";
import { useAuth } from "../hooks/useAuth";
import { SignInScreen } from "../components/SignInScreen";
import { AppErrorBoundary } from "../components/AppErrorBoundary";
import { EncoreDowngradeModalHost } from "../components/EncoreDowngradeModalHost";
import { AppAlertModalHost } from "../components/AppAlertModalHost";
import {
  installGlobalErrorHandlers,
  registerErrorReporter,
} from "../utils/observability";

SplashScreen.preventAutoHideAsync();

const SENTRY_DSN = (process.env.EXPO_PUBLIC_SENTRY_DSN ?? "").trim();

if (SENTRY_DSN) {
  Sentry.init({
    dsn: SENTRY_DSN,
    enabled: !__DEV__,
    sendDefaultPii: false,
    tracesSampleRate: 0.1,
    replaysSessionSampleRate: 0.1,
    replaysOnErrorSampleRate: 1.0,
    integrations: [Sentry.mobileReplayIntegration()],
  });
}

// Auth is the outermost gate for the entire app: nothing under
// app/index.tsx (the permission flow) or app/(tabs) is reachable without a
// signed-in Supabase session. Swapping the whole navigator here - instead
// of a route-level redirect - means a sign-out from deep inside Settings
// drops straight back to the sign-in screen too, from any screen, since
// it's driven by the same `user` state rather than a one-time route check.
function Gate() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return <View className="flex-1 bg-mine-bg" />;
  }

  if (!user) {
    return <SignInScreen />;
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: "#121212" },
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Screen name="(tabs)" />
    </Stack>
  );
}

function ObservabilityBridge() {
  const posthog = usePostHog();

  useEffect(() => {
    const unregisterReporter = registerErrorReporter((payload) => {
      posthog?.capture("App_Error_Captured", {
        error_name: payload.name,
        error_message: payload.message,
        ...(payload.stack ? { stack: payload.stack } : {}),
        ...(typeof payload.isFatal === "boolean"
          ? { is_fatal: payload.isFatal }
          : {}),
        platform: Platform.OS,
        ...payload.context,
      });

      if (SENTRY_DSN && !__DEV__) {
        Sentry.captureException(payload.error, {
          extra: {
            error_name: payload.name,
            safe_message: payload.message,
            is_fatal: payload.isFatal,
            platform: Platform.OS,
            ...payload.context,
          },
        });
      }
    });

    const uninstallHandlers = installGlobalErrorHandlers();
    return () => {
      uninstallHandlers();
      unregisterReporter();
    };
  }, [posthog]);

  return null;
}

function RootLayout() {
  const posthogKey = (process.env.EXPO_PUBLIC_POSTHOG_KEY ?? "").trim();

  const [fontsLoaded, fontError] = useFonts({
    Outfit_400Regular: require("../assets/fonts/Outfit-Regular.ttf"),
    Outfit_500Medium: require("../assets/fonts/Outfit-Medium.ttf"),
    Outfit_600SemiBold: require("../assets/fonts/Outfit-SemiBold.ttf"),
    Outfit_700Bold: require("../assets/fonts/Outfit-Bold.ttf"),
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      void SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <PostHogProvider
      apiKey={posthogKey || "phc_disabled"}
      options={{
        host: process.env.EXPO_PUBLIC_POSTHOG_HOST,
        disabled: !posthogKey,
        captureAppLifecycleEvents: true,
      }}
    >
      <ObservabilityBridge />
      <AuthProvider>
        <PurchasesProvider>
          <ThemeProvider>
            <PreferencesProvider>
              <LearningProvider>
                <SafeAreaProvider>
                  <StatusBar style="light" />
                  <AppErrorBoundary>
                    <Gate />
                  </AppErrorBoundary>
                  <EncoreDowngradeModalHost />
                  <EncoreComparisonModalHost />
                  <AppAlertModalHost />
                </SafeAreaProvider>
              </LearningProvider>
            </PreferencesProvider>
          </ThemeProvider>
        </PurchasesProvider>
      </AuthProvider>
    </PostHogProvider>
  );
}

export default Sentry.wrap(RootLayout);
