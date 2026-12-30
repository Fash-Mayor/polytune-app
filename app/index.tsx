import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useState } from "react";
import {
  AppState,
  Image,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useResponsiveLayout } from "../hooks/useResponsiveLayout";
import { useTheme } from "../hooks/useTheme";
import {
  isNotificationAccessEnabled,
  openNotificationAccessSettings,
} from "../modules/expo-ambient-listener";

const LOGO = require("../assets/PolyTuneLogo.png");
const NOTIF_ACCESS_SKIPPED_KEY = "@polytune:notif_access_skipped";

export default function WelcomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height, logoSize, isCompact } = useResponsiveLayout();
  const { accentColor, colors } = useTheme();
  const [checking, setChecking] = useState(true);

  const goToAppIfPermitted = useCallback(
    async (allowSkipped = false) => {
      const granted = await isNotificationAccessEnabled();
      if (granted) {
        void AsyncStorage.removeItem(NOTIF_ACCESS_SKIPPED_KEY).catch(() => {});
        router.replace("/(tabs)");
        return true;
      }
      if (allowSkipped) {
        try {
          const skipped = await AsyncStorage.getItem(NOTIF_ACCESS_SKIPPED_KEY);
          if (skipped === "1") {
            router.replace("/(tabs)");
            return true;
          }
        } catch {
          // Non-fatal storage error; stay on welcome screen.
        }
      }
      return false;
    },
    [router],
  );

  useEffect(() => {
    goToAppIfPermitted(true).finally(() => setChecking(false));
  }, [goToAppIfPermitted]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void goToAppIfPermitted(false);
      }
    });
    return () => sub.remove();
  }, [goToAppIfPermitted]);

  const handleEnableAccess = useCallback(() => {
    void openNotificationAccessSettings();
  }, []);

  const handleSkipForNow = useCallback(async () => {
    try {
      await AsyncStorage.setItem(NOTIF_ACCESS_SKIPPED_KEY, "1");
    } catch {
      // Non-fatal storage error; still let user proceed.
    }
    router.replace("/(tabs)");
  }, [router]);

  if (checking) {
    return <View className="flex-1 bg-mine-bg" />;
  }

  const glowSize = width * 1.15;
  const heroLogoSize = Math.min(logoSize, isCompact ? 104 : 136);

  return (
    <View className="flex-1 bg-mine-bg">
      <View
        pointerEvents="none"
        className="absolute inset-0 items-center"
        style={{ top: height * 0.1 }}
      >
        <View
          style={{
            width: glowSize,
            height: glowSize,
            borderRadius: glowSize / 2,
            backgroundColor: `${accentColor}22`,
          }}
        />
      </View>

      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "space-between",
          paddingTop: insets.top + 16,
          paddingBottom: insets.bottom + 12,
        }}
        showsVerticalScrollIndicator={false}
      >
        <View className="items-center justify-center flex-1 px-8 py-4">
          <Image
            source={LOGO}
            style={{
              width: heroLogoSize,
              height: heroLogoSize,
              marginBottom: isCompact ? 12 : 18,
            }}
            resizeMode="contain"
          />

          <Text
            className="w-full text-center font-outfit-bold text-mine-white"
            style={{
              fontFamily: "Outfit_700Bold",
              includeFontPadding: false,
              fontSize: isCompact ? 34 : 40,
              letterSpacing: 0.5,
            }}
          >
            PolyTune
          </Text>

          <Text
            className="w-full max-w-xs mt-2.5 text-center font-outfit-medium text-mine-white/90"
            style={{
              fontFamily: "Outfit_500Medium",
              includeFontPadding: false,
              fontSize: isCompact ? 15 : 17,
              lineHeight: isCompact ? 22 : 26,
            }}
          >
            Turn Every Song Into a Language Lesson
          </Text>
        </View>

        <View className="flex-shrink-0 px-6">
          <View className="p-4 mb-4 border rounded-2xl border-mine-border bg-mine-card">
            <View className="flex-row items-start">
              <View
                className="items-center justify-center w-8 h-8 mr-3 rounded-lg"
                style={{ backgroundColor: `${accentColor}1E` }}
              >
                <MaterialCommunityIcons
                  name="shield-check-outline"
                  size={18}
                  color={accentColor}
                />
              </View>
              <View className="flex-1">
                <Text className="text-xs font-outfit-bold text-mine-white">
                  Reads music controls only
                </Text>
                <Text className="mt-0.5 text-xs leading-4 font-sans text-mine-muted">
                  Detects the song you&apos;re playing to sync lyrics — never
                  reads chats, emails, or records your audio.
                </Text>
              </View>
            </View>

            <View className="flex-row items-start pt-3 mt-3 border-t border-mine-border">
              <View className="items-center justify-center w-8 h-8 mr-3 rounded-lg bg-amber-500/15">
                <MaterialCommunityIcons
                  name="information-outline"
                  size={18}
                  color="#F59E0B"
                />
              </View>
              <View className="flex-1">
                <Text className="text-xs font-outfit-bold text-amber-300">
                  Android warning heads-up
                </Text>
                <Text className="mt-0.5 text-xs leading-4 font-sans text-mine-muted">
                  Android shows a generic &ldquo;read all notifications&rdquo;
                  prompt for any media listener. PolyTune ignores everything
                  except music controls.
                </Text>
              </View>
            </View>
          </View>

          <TouchableOpacity
            onPress={handleEnableAccess}
            activeOpacity={0.85}
            className="flex-row items-center justify-center px-5 py-4 rounded-pill shadow-glow"
            style={{ backgroundColor: accentColor }}
            accessibilityRole="button"
            accessibilityLabel="Enable notification access"
          >
            <MaterialCommunityIcons
              name="headphones"
              size={20}
              color={colors.onAccent}
            />
            <Text
              numberOfLines={1}
              textBreakStrategy="simple"
              ellipsizeMode="clip"
              maxFontSizeMultiplier={1.2}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
              className="ml-2 text-base font-outfit-bold"
              style={{
                fontFamily: "Outfit_700Bold",
                includeFontPadding: false,
                flexShrink: 1,
                color: colors.onAccent,
              }}
            >
              Enable Notification Access
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => void handleSkipForNow()}
            activeOpacity={0.75}
            hitSlop={{ top: 8, bottom: 8, left: 16, right: 16 }}
            className="items-center justify-center mt-3"
            accessibilityRole="button"
            accessibilityLabel="Skip for now and look up songs manually"
          >
            <Text className="text-xs underline font-outfit-semibold text-mine-muted">
              Skip for now — look up songs manually
            </Text>
          </TouchableOpacity>

          <Text
            className="w-full mt-3 text-center text-[10px] font-outfit-semibold uppercase tracking-[1.5px] text-mine-dim"
            style={{
              fontFamily: "Outfit_600SemiBold",
              includeFontPadding: false,
            }}
          >
            Works with ANY Music Player
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}
