import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { showAppAlert } from "../../../utils/appAlert";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SettingsSection } from "../../../components/settings/SettingsSection";
import { SettingsSubHeader } from "../../../components/settings/SettingsSubHeader";
import { VisualColorPicker } from "../../../components/settings/VisualColorPicker";
import { useTheme } from "../../../hooks/useTheme";
import { usePurchases } from "../../../hooks/usePurchases";
import {
  DISCO_THEME_COLORS,
  THEME_PRESETS,
  type ThemeMode,
} from "../../../constants/themePresets";
import { clampAccentForDarkMode } from "../../../utils/color";

function EncorePill({ accentColor }: { accentColor: string }) {
  return (
    <View
      className="flex-row items-center px-2 py-0.5 rounded-md"
      style={{ backgroundColor: `${accentColor}26` }}
    >
      <MaterialCommunityIcons name="crown" size={11} color={accentColor} />
      <Text
        className="ml-1 text-[10px] font-outfit-bold"
        style={{ color: accentColor }}
      >
        ENCORE
      </Text>
    </View>
  );
}

export default function AppearanceSettingsScreen() {
  const insets = useSafeAreaInsets();
  const {
    accentColor,
    themeMode,
    setThemeMode,
    setCustomAccentColor,
    resetTheme,
    isDiscoMode,
  } = useTheme();
  const { isPro, presentPaywall } = usePurchases();
  const [draftAccent, setDraftAccent] = useState(accentColor);
  const [paywallBusy, setPaywallBusy] = useState(false);
  const [isDraggingColorPicker, setIsDraggingColorPicker] = useState(false);

  useEffect(() => {
    if (isDiscoMode) return;
    setDraftAccent(accentColor);
  }, [accentColor, isDiscoMode]);

  const handlePresetSelection = async (
    mode: Exclude<ThemeMode, "custom" | "disco">,
  ) => {
    await setThemeMode(mode);
  };

  const handleDiscoSelection = async () => {
    if (!isPro) {
      if (paywallBusy) return;
      setPaywallBusy(true);
      try {
        const becamePro = await presentPaywall({ feature: "themes" });
        if (becamePro) {
          await setThemeMode("disco");
        }
      } catch (e: any) {
        showAppAlert(
          "Upgrade failed",
          e?.message ?? "Something went wrong. Please try again.",
        );
      } finally {
        setPaywallBusy(false);
      }
      return;
    }

    await setThemeMode("disco");
  };

  const handleCustomApply = async () => {
    const safeHex = clampAccentForDarkMode(draftAccent).hex;

    if (!isPro) {
      if (paywallBusy) return;
      setPaywallBusy(true);
      try {
        const becamePro = await presentPaywall({ feature: "themes" });
        if (becamePro) {
          await setCustomAccentColor(safeHex);
          showAppAlert(
            "Theme Updated",
            "Your custom accent color has been saved.",
          );
        }
      } catch (e: any) {
        showAppAlert(
          "Upgrade failed",
          e?.message ?? "Something went wrong. Please try again.",
        );
      } finally {
        setPaywallBusy(false);
      }
      return;
    }

    await setCustomAccentColor(safeHex);
    showAppAlert("Theme Updated", "Your custom accent color has been saved.");
  };

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-mine-bg"
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <ScrollView
        className="flex-1 bg-mine-bg"
        scrollEnabled={!isDraggingColorPicker}
        contentContainerStyle={{
          paddingTop: insets.top + 12,
          paddingBottom: insets.bottom + 36,
          paddingHorizontal: 20,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <SettingsSubHeader
          title="Theme"
          description="Pick a curated theme preset or dial in your own PolyTune accent color."
        />

        <SettingsSection
          icon="palette-outline"
          title="Presets"
          description="4 vibrant dark-mode themes included free for everyone."
          accentColor={accentColor}
        >
          <View className="gap-3">
            {THEME_PRESETS.map((preset) => {
              const selected = themeMode === preset.id && !isDiscoMode;
              return (
                <TouchableOpacity
                  key={preset.id}
                  onPress={() => void handlePresetSelection(preset.id)}
                  className="flex-row items-center justify-between px-4 py-3 border rounded-xl"
                  style={{
                    borderColor: selected ? accentColor : "#3F3F46",
                    backgroundColor: selected ? `${accentColor}18` : "#252525",
                  }}
                >
                  <View className="flex-1">
                    <Text className="text-sm font-outfit-semibold text-mine-white">
                      {preset.name}
                    </Text>
                    <Text className="mt-1 font-sans text-xs text-mine-muted">
                      {preset.description}
                    </Text>
                  </View>
                  <View
                    className="w-5 h-5 ml-3 border rounded-full border-white/30"
                    style={{ backgroundColor: preset.accent }}
                  />
                </TouchableOpacity>
              );
            })}

            <TouchableOpacity
              onPress={() => void handleDiscoSelection()}
              disabled={paywallBusy}
              className="flex-row items-center justify-between px-4 py-3 border rounded-xl"
              style={{
                borderColor: isDiscoMode ? accentColor : "#3F3F46",
                backgroundColor: isDiscoMode ? `${accentColor}18` : "#252525",
              }}
            >
              <View className="flex-1 pr-2">
                <View className="flex-row items-center gap-2">
                  <Text className="text-sm font-outfit-semibold text-mine-white">
                    Disco Mode
                  </Text>
                  {!isPro ? <EncorePill accentColor={accentColor} /> : null}
                </View>
                <Text className="mt-1 font-sans text-xs text-mine-muted">
                  The accent color shifts through a rainbow.
                </Text>
              </View>
              <View className="flex-row gap-1.5 ml-2">
                {DISCO_THEME_COLORS.slice(0, 4).map((color) => (
                  <View
                    key={color}
                    className="w-4 h-4 border rounded-full border-white/30"
                    style={{ backgroundColor: color }}
                  />
                ))}
              </View>
            </TouchableOpacity>
          </View>
        </SettingsSection>

        <SettingsSection
          icon="eyedropper-variant"
          title="Custom Color Studio"
          description="Tap a swatch or slide the rainbow & brightness bars to find your shade."
          accentColor={accentColor}
        >
          {!isPro ? (
            <View className="flex-row items-center justify-between mb-1">
              <Text className="text-xs font-sans text-mine-muted">
                Preview freely • Applying custom shades unlocks with Encore
              </Text>
              <EncorePill accentColor={accentColor} />
            </View>
          ) : null}

          <VisualColorPicker
            value={draftAccent}
            onChange={setDraftAccent}
            onDragStateChange={setIsDraggingColorPicker}
          />

          <TouchableOpacity
            onPress={() => void handleCustomApply()}
            disabled={paywallBusy}
            className="flex-row items-center justify-center px-4 py-3.5 mt-5 rounded-pill"
            style={{
              backgroundColor: clampAccentForDarkMode(draftAccent).hex,
              opacity: paywallBusy ? 0.65 : 1,
            }}
          >
            {!isPro ? (
              <MaterialCommunityIcons
                name="crown"
                size={16}
                color="#121212"
                style={{ marginRight: 6 }}
              />
            ) : null}
            <Text className="text-sm text-center font-outfit-bold text-mine-bg">
              {paywallBusy
                ? "Loading..."
                : isPro
                  ? "Apply Custom Color"
                  : "Unlock & Apply Color"}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => void resetTheme()}
            className="px-4 py-3 mt-3 border rounded-pill border-mine-border"
          >
            <Text className="text-sm text-center font-outfit-semibold text-mine-white">
              Reset to Classic Green
            </Text>
          </TouchableOpacity>
        </SettingsSection>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
