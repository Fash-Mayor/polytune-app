import { Stack, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Platform, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import "../global.css";
import * as SplashScreen from "expo-splash-screen";
import * as Notifications from "expo-notifications";
import { useEffect, useRef } from "react";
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
import { usePurchases } from "../hooks/usePurchases";
import { useTheme } from "../hooks/useTheme";
import { SignInScreen } from "../components/SignInScreen";
import { AppErrorBoundary } from "../components/AppErrorBoundary";
import { EncoreDowngradeModalHost } from "../components/EncoreDowngradeModalHost";
import { TrialEndingModalHost } from "../components/TrialEndingModalHost";
import { AppAlertModalHost } from "../components/AppAlertModalHost";
import { TRIAL_ENDING_ACTION } from "../services/reminderService";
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
function ThemedStatusBar() {
  const { colors } = useTheme();
  return <StatusBar style={colors.isLight ? "dark" : "light"} />;
}

function Gate() {
  const { user, isLoading } = useAuth();
  const { colors } = useTheme();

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
        contentStyle: { backgroundColor: colors.bg },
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

function NotificationResponseBridge() {
  const router = useRouter();
  const { user } = useAuth();
  const { isPaidPro, presentPaywall } = usePurchases();
  const handledIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (Platform.OS === "web" || !user) return;

    const handleResponse = (
      response: Notifications.NotificationResponse | null | undefined,
    ) => {
      if (!response) return;
      const id = response.notification?.request?.identifier;
      if (id) {
        if (handledIdsRef.current.has(id)) return;
        handledIdsRef.current.add(id);
      }

      const data = response.notification?.request?.content?.data as
        | { action?: string; route?: string }
        | undefined;

      if (data?.action === TRIAL_ENDING_ACTION && !isPaidPro) {
        void presentPaywall({ feature: "general" }).catch(() => {});
        return;
      }

      if (data?.route === "/learn") {
        router.push("/(tabs)/learn");
      }
    };

    void Notifications.getLastNotificationResponseAsync()
      .then(handleResponse)
      .catch(() => {});

    const subscription =
      Notifications.addNotificationResponseReceivedListener(handleResponse);

    return () => {
      subscription.remove();
    };
  }, [user, isPaidPro, presentPaywall, router]);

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
                  <ThemedStatusBar />
                  <AppErrorBoundary>
                    <NotificationResponseBridge />
                    <Gate />
                  </AppErrorBoundary>
                  <EncoreDowngradeModalHost />
                  <TrialEndingModalHost />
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
