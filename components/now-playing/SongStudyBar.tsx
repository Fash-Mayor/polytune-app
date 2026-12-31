import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useTheme } from "../../hooks/useTheme";
import type { SongMasteryBreakdown } from "../../types/learning";

type SongStudyBarProps = {
  mastery: SongMasteryBreakdown | null;
  recognizedWords: { knownMatches: number; learningMatches: number };
  cefrLevel?: string;
  hasLessonUnlocked: boolean;
  karaokeMode?: boolean;
  onOpenLesson: () => void;
};

export function SongStudyBar({
  mastery,
  recognizedWords,
  cefrLevel,
  hasLessonUnlocked,
  karaokeMode = false,
  onOpenLesson,
}: SongStudyBarProps) {
  const { accentColor, colors } = useTheme();

  const hasExactMastery = mastery !== null && mastery.totalKeyWords > 0;
  const hasLocalMatches =
    recognizedWords.knownMatches > 0 || recognizedWords.learningMatches > 0;

  return (
    <View
      className={`flex-row items-center justify-between px-4 py-3 border-b ${
        karaokeMode ? "" : "border-mine-border bg-mine-surface/95"
      }`}
      style={
        karaokeMode
          ? {
              backgroundColor: colors.isLight
                ? "rgba(245, 242, 235, 0.88)"
                : `${colors.surface}CC`,
              borderBottomColor: colors.border,
            }
          : undefined
      }
    >
      <View className="flex-1 min-w-0 pr-3">
        {hasExactMastery ? (
          <View>
            <View className="flex-row items-center gap-1.5">
              <MaterialCommunityIcons
                name="check-decagram"
                size={14}
                color={accentColor}
              />
              <Text
                className="text-xs font-outfit-semibold text-mine-white"
                numberOfLines={1}
              >
                {mastery.masteryPercent}% known
                <Text className="font-sans text-mine-muted">
                  {" "}
                  ({mastery.knownCount}/{mastery.totalKeyWords} key words)
                </Text>
              </Text>
              {cefrLevel ? (
                <View className="px-1.5 py-0.5 rounded bg-mine-card border border-mine-border">
                  <Text className="text-[10px] font-outfit-bold text-mine-muted">
                    {cefrLevel}
                  </Text>
                </View>
              ) : null}
            </View>
            <View className="h-1 mt-1.5 overflow-hidden rounded-full bg-mine-card">
              <View
                className="h-full rounded-full"
                style={{
                  width: `${Math.min(100, Math.max(0, mastery.masteryPercent))}%`,
                  backgroundColor: accentColor,
                }}
              />
            </View>
          </View>
        ) : hasLocalMatches ? (
          <View className="flex-row items-center gap-1.5">
            <MaterialCommunityIcons
              name="book-open-page-variant-outline"
              size={14}
              color={accentColor}
            />
            <Text
              className="text-xs font-outfit-medium text-mine-white"
              numberOfLines={1}
            >
              {[
                recognizedWords.knownMatches > 0
                  ? `${recognizedWords.knownMatches} known`
                  : "",
                recognizedWords.learningMatches > 0
                  ? `${recognizedWords.learningMatches} learning`
                  : "",
              ]
                .filter(Boolean)
                .join(" · ")}
              <Text className="font-sans text-mine-muted"> · Lesson for %</Text>
            </Text>
          </View>
        ) : (
          <View className="flex-row items-center gap-1.5">
            <MaterialCommunityIcons
              name="book-open-page-variant-outline"
              size={14}
              color={colors.muted}
            />
            <Text
              className="text-xs font-sans text-mine-muted"
              numberOfLines={1}
            >
              Unlock Song Lesson for Mastery & Quiz
            </Text>
          </View>
        )}
      </View>

      <TouchableOpacity
        onPress={onOpenLesson}
        activeOpacity={0.82}
        className="flex-row items-center px-3 py-1.5 border rounded-pill"
        style={{
          borderColor: `${accentColor}88`,
          backgroundColor: `${accentColor}1E`,
        }}
        accessibilityLabel={
          hasLessonUnlocked
            ? "Open Song Lesson and Quiz"
            : "Unlock Song Lesson and Quiz"
        }
      >
        <MaterialCommunityIcons
          name="school-outline"
          size={15}
          color={accentColor}
        />
        <Text
          className="ml-1.5 text-xs font-outfit-bold"
          style={{ color: accentColor }}
        >
          {hasLessonUnlocked ? "Lesson & Quiz" : "Lesson"}
        </Text>
      </TouchableOpacity>
    </View>
  );
}
