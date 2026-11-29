import { Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useTheme } from "../../hooks/useTheme";

type FloatingLyricActionsProps = {
  isRomanized: boolean;
  onToggleRomanize: () => void;
  onReportSyncIssue: () => void;
  /** Step 5 premium hook (Reads/me.md): save the current track for offline playback. */
  isOfflineSaved: boolean;
  onToggleOffline: () => void;
  /** Phase 1 Blur / Tap-to-Reveal study mode toggle (shown when Translation is enabled in layout). */
  showBlurToggle?: boolean;
  blurTranslations?: boolean;
  onToggleBlur?: () => void;
};

export function FloatingLyricActions({
  isRomanized,
  onToggleRomanize,
  onReportSyncIssue,
  isOfflineSaved,
  onToggleOffline,
  showBlurToggle = false,
  blurTranslations = false,
  onToggleBlur,
}: FloatingLyricActionsProps) {
  const { accentColor } = useTheme();

  return (
    <View className="absolute left-0 right-0 flex-row items-center justify-center gap-2.5 px-4 bottom-6">
      <TouchableOpacity
        onPress={onToggleRomanize}
        className="flex-row items-center rounded-pill border border-mine-border bg-mine-card px-4 py-2.5"
      >
        <MaterialCommunityIcons
          name="translate"
          size={18}
          color={accentColor}
        />
        <Text className="ml-2 text-sm font-outfit-semibold text-mine-white">
          {isRomanized ? "Original" : "Romanise"}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={onReportSyncIssue}
        className="flex-row items-center rounded-pill border border-mine-border bg-mine-card px-4 py-2.5"
      >
        <MaterialCommunityIcons
          name="alert-circle-outline"
          size={18}
          color="#FFFFFF"
        />
        <Text className="ml-2 text-sm font-outfit-semibold text-mine-white">
          Problem?
        </Text>
      </TouchableOpacity>

      {showBlurToggle && onToggleBlur ? (
        <TouchableOpacity
          onPress={onToggleBlur}
          className="items-center justify-center border rounded-full border-mine-border bg-mine-card w-11 h-11"
          style={
            blurTranslations
              ? { borderColor: accentColor, backgroundColor: `${accentColor}22` }
              : undefined
          }
          accessibilityLabel={
            blurTranslations
              ? "Show translations (turn off Blur study mode)"
              : "Blur translations (turn on Tap-to-Reveal study mode)"
          }
        >
          <MaterialCommunityIcons
            name={blurTranslations ? "eye-off-outline" : "eye-outline"}
            size={20}
            color={blurTranslations ? accentColor : "#FFFFFF"}
          />
        </TouchableOpacity>
      ) : null}

      <TouchableOpacity
        onPress={onToggleOffline}
        className="items-center justify-center border rounded-full border-mine-border bg-mine-card w-11 h-11"
      >
        <MaterialCommunityIcons
          name={isOfflineSaved ? "check-circle" : "download-outline"}
          size={20}
          color={isOfflineSaved ? accentColor : "#FFFFFF"}
        />
      </TouchableOpacity>
    </View>
  );
}
