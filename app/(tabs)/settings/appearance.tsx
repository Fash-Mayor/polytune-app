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
  THEME_SURFACES,
  type ThemeMode,
} from "../../../constants/themePresets";
import {
  clampAccentForDarkMode,
  resolveAppThemePalette,
} from "../../../utils/color";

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
    rawAccentColor,
    surface,
    colors,
    themeMode,
    setThemeMode,
    setSurface,
    setCustomAccentColor,
    resetTheme,
    isDiscoMode,
  } = useTheme();
  const { isPro, presentPaywall } = usePurchases();
  const [draftAccent, setDraftAccent] = useState(rawAccentColor);
  const [paywallBusy, setPaywallBusy] = useState(false);
  const [isDraggingColorPicker, setIsDraggingColorPicker] = useState(false);

  useEffect(() => {
    if (isDiscoMode) return;
    setDraftAccent(rawAccentColor);
  }, [rawAccentColor, isDiscoMode]);

  const previewApplyColors = resolveAppThemePalette(
    clampAccentForDarkMode(draftAccent).hex,
    surface,
    false,
  );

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
          description="Pick your app look, accent preset, or dial in your own PolyTune color."
        />

        <SettingsSection
          icon="theme-light-dark"
          title="App Look"
          description="Choose how backgrounds, cards, and text respond to your theme."
          accentColor={accentColor}
        >
          <View className="flex-row gap-2.5">
            {THEME_SURFACES.map((option) => {
              const selected = surface === option.id;
              const preview = resolveAppThemePalette(
                rawAccentColor,
                option.id,
                false,
              );
              return (
                <TouchableOpacity
                  key={option.id}
                  onPress={() => void setSurface(option.id)}
                  activeOpacity={0.82}
                  className="flex-1 p-2 border rounded-2xl"
                  style={{
                    borderColor: selected ? accentColor : colors.border,
                    backgroundColor: selected
                      ? `${accentColor}16`
                      : colors.card,
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${option.name} app look`}
                >
                  {/* Mini App Surface Preview */}
                  <View
                    className="p-2 mb-2 border rounded-xl"
                    style={{
                      backgroundColor: preview.bg,
                      borderColor: preview.border,
                    }}
                  >
                    <View
                      className="w-8 h-1.5 rounded-full"
                      style={{ backgroundColor: preview.text, opacity: 0.9 }}
                    />
                    <View
                      className="p-1.5 mt-1.5 border rounded-lg"
                      style={{
                        backgroundColor: preview.card,
                        borderColor: preview.border,
                      }}
                    >
                      <View
                        className="w-10 h-1 rounded-full"
                        style={{ backgroundColor: preview.muted, opacity: 0.7 }}
                      />
                      <View
                        className="w-full h-2.5 mt-1.5 rounded-full"
                        style={{ backgroundColor: preview.accent }}
                      />
                    </View>
                  </View>

                  <View className="flex-row items-center justify-between px-0.5">
                    <Text
                      numberOfLines={1}
                      className="text-xs font-outfit-bold text-mine-white"
                      style={{
                        color: selected ? accentColor : colors.text,
                        includeFontPadding: false,
                      }}
                    >
                      {option.shortName}
                    </Text>
                    {selected ? (
                      <MaterialCommunityIcons
                        name="check-circle"
                        size={14}
                        color={accentColor}
                      />
                    ) : null}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </SettingsSection>

        <SettingsSection
          icon="palette-outline"
          title="Presets"
          description="Curated accent colors paired with your App Look."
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
                    borderColor: selected ? accentColor : colors.border,
                    backgroundColor: selected
                      ? `${accentColor}18`
                      : colors.card,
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
                    className="w-5 h-5 ml-3 border rounded-full"
                    style={{
                      backgroundColor: preset.accent,
                      borderColor: colors.border,
                    }}
                  />
                </TouchableOpacity>
              );
            })}

            <TouchableOpacity
              onPress={() => void handleDiscoSelection()}
              disabled={paywallBusy}
              className="flex-row items-center justify-between px-4 py-3 border rounded-xl"
              style={{
                borderColor: isDiscoMode ? accentColor : colors.border,
                backgroundColor: isDiscoMode ? `${accentColor}18` : colors.card,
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
                    className="w-4 h-4 border rounded-full"
                    style={{
                      backgroundColor: color,
                      borderColor: colors.border,
                    }}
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
              backgroundColor: previewApplyColors.accent,
              opacity: paywallBusy ? 0.65 : 1,
            }}
          >
            {!isPro ? (
              <MaterialCommunityIcons
                name="crown"
                size={16}
                color={previewApplyColors.onAccent}
                style={{ marginRight: 6 }}
              />
            ) : null}
            <Text
              className="text-sm text-center font-outfit-bold"
              style={{ color: previewApplyColors.onAccent }}
            >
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
              Reset to Classic Green &amp; Obsidian Dark
            </Text>
          </TouchableOpacity>
        </SettingsSection>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
