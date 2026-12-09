import { Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useTheme } from "../../hooks/useTheme";
import type { StudyMode } from "../../types/learning";

type FloatingLyricActionsProps = {
  isRomanized: boolean;
  onToggleRomanize: () => void;
  onReportSyncIssue: () => void;
  /** Step 5 premium hook (Reads/me.md): save the current track for offline playback. */
  isOfflineSaved: boolean;
  onToggleOffline: () => void;
  /** Phase 3 Progressive 4-mode Study Switcher (Learn / Blur / Smart Cloze / Immersion). */
  studyMode?: StudyMode;
  onPressStudyMode?: () => void;
  /** Phase 2B Chorus A/B Loop control (shown on synced tracks; Pro-gated). */
  showLoopButton?: boolean;
  isLoopActive?: boolean;
  isLoopPicking?: boolean;
  isPro?: boolean;
  onPressLoop?: () => void;
};

const STUDY_MODE_ICONS: Record<
  StudyMode,
  keyof typeof MaterialCommunityIcons.glyphMap
> = {
  learn: "eye-outline",
  blur: "eye-off-outline",
  cloze: "puzzle-outline",
  immersion: "glasses",
};

const STUDY_MODE_LABELS: Record<StudyMode, string> = {
  learn: "Choose Study Mode (currently Learn)",
  blur: "Study Mode: Blur Translation",
  cloze: "Study Mode: Smart Cloze",
  immersion: "Study Mode: Immersion",
};

export function FloatingLyricActions({
  isRomanized,
  onToggleRomanize,
  onReportSyncIssue,
  isOfflineSaved,
  onToggleOffline,
  studyMode = "learn",
  onPressStudyMode,
  showLoopButton = false,
  isLoopActive = false,
  isLoopPicking = false,
  isPro = false,
  onPressLoop,
}: FloatingLyricActionsProps) {
  const { accentColor } = useTheme();
  const loopHighlighted = isLoopActive || isLoopPicking;
  const studyModeActive = studyMode !== "learn";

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

      {showLoopButton && onPressLoop ? (
        <TouchableOpacity
          onPress={onPressLoop}
          className="relative items-center justify-center border rounded-full border-mine-border bg-mine-card w-11 h-11"
          style={
            loopHighlighted
              ? { borderColor: accentColor, backgroundColor: `${accentColor}22` }
              : undefined
          }
          accessibilityLabel={
            isLoopActive
              ? "Clear Chorus A/B loop"
              : isLoopPicking
                ? "Cancel loop line selection"
                : isPro
                  ? "Loop chorus lines (A/B)"
                  : "Loop chorus lines (PolyTune Encore)"
          }
        >
          <MaterialCommunityIcons
            name={isLoopActive ? "repeat-once" : "repeat"}
            size={20}
            color={loopHighlighted ? accentColor : "#FFFFFF"}
          />
          {!isPro ? (
            <View
              className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full items-center justify-center border border-mine-bg"
              style={{ backgroundColor: accentColor }}
            >
              <MaterialCommunityIcons name="crown" size={9} color="#121212" />
            </View>
          ) : null}
        </TouchableOpacity>
      ) : null}

      {onPressStudyMode ? (
        <TouchableOpacity
          onPress={onPressStudyMode}
          className="items-center justify-center border rounded-full border-mine-border bg-mine-card w-11 h-11"
          style={
            studyModeActive
              ? { borderColor: accentColor, backgroundColor: `${accentColor}22` }
              : undefined
          }
          accessibilityLabel={STUDY_MODE_LABELS[studyMode]}
        >
          <MaterialCommunityIcons
            name={STUDY_MODE_ICONS[studyMode]}
            size={20}
            color={studyModeActive ? accentColor : "#FFFFFF"}
          />
        </TouchableOpacity>
      ) : null}

      <TouchableOpacity
        onPress={onToggleOffline}
        className="items-center justify-center border rounded-full border-mine-border bg-mine-card w-11 h-11"
        accessibilityLabel={
          isOfflineSaved ? "Remove offline lyrics" : "Save lyrics offline"
        }
      >
        <MaterialCommunityIcons
          name={isOfflineSaved ? "check-circle" : "download-outline"}
          size={20}
          color={isOfflineSaved ? accentColor : "#FFFFFF"}
        />
      </TouchableOpacity>

      <TouchableOpacity
        onPress={onReportSyncIssue}
        className="items-center justify-center border rounded-full border-mine-border bg-mine-card w-11 h-11"
        accessibilityLabel="Report a lyrics or sync issue"
      >
        <MaterialCommunityIcons
          name="alert-circle-outline"
          size={20}
          color="#FFFFFF"
        />
      </TouchableOpacity>
    </View>
  );
}
