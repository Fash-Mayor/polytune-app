import React, { memo, useCallback, useEffect } from "react";
import { Pressable, Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import type { LayoutChangeEvent } from "react-native";
import type { LineKind } from "../../types/lyrics";
import type { StudyMode } from "../../types/learning";
import type { ClozeSegment } from "../../utils/smartCloze";

export type ResolvedLyricSubLine = {
  kind: LineKind;
  text: string;
};

export type LoopSelectionMode = "idle" | "pickA" | "pickB";

export type KaraokeProximity = "active" | "next" | "upcoming" | "past";

export type KaraokeSweepConfig = {
  initialProgress: number;
  remainingMs: number;
  isPlaying: boolean;
  sweepKey: string;
};

type LyricLineProps = {
  index: number;
  lines: ResolvedLyricSubLine[];
  isHighlighted: boolean;
  isDimmed: boolean;
  isSynced?: boolean;
  karaokeMode: boolean;
  karaokeProximity?: KaraokeProximity;
  karaokeSweep?: KaraokeSweepConfig | null;
  accentColor: string;
  onAccentColor?: string;
  isLightMode?: boolean;
  studyMode?: StudyMode;
  isLineRevealed?: boolean;
  isLineSelected?: boolean;
  clozeSegments?: readonly ClozeSegment[];
  loopSelectionMode?: LoopSelectionMode;
  isInLoop?: boolean;
  isLoopStart?: boolean;
  isLoopEnd?: boolean;
  shareSelectionMode?: boolean;
  isShareSelected?: boolean;
  shareSelectionOrder?: number | null;
  onRowLayout: (index: number, event: LayoutChangeEvent) => void;
  onRowRef?: (index: number, node: View | null) => void;
  onToggleReveal?: (index: number) => void;
  onSelectLine?: (index: number) => void;
  onSeekLine?: (index: number) => void;
  onSelectLoopLine?: (index: number) => void;
  onToggleShareLine?: (index: number) => void;
  onOpenDeepDive?: (index: number) => void;
};

const GLOW_PILL_BASE_STYLE = {
  paddingHorizontal: 16,
  paddingVertical: 4,
  marginHorizontal: -16,
  borderRadius: 16,
} as const;

const KARAOKE_PILL_BASE_STYLE = {
  paddingHorizontal: 10,
  paddingVertical: 12,
  marginHorizontal: -4,
  borderRadius: 18,
  borderWidth: 1,
} as const;

export const LyricLine = memo(function LyricLine({
  index,
  lines,
  isHighlighted,
  isDimmed,
  isSynced = true,
  karaokeMode,
  karaokeProximity,
  karaokeSweep = null,
  accentColor,
  onAccentColor = "#121212",
  isLightMode = false,
  studyMode = "learn",
  isLineRevealed = false,
  isLineSelected = false,
  clozeSegments,
  loopSelectionMode = "idle",
  isInLoop = false,
  isLoopStart = false,
  isLoopEnd = false,
  shareSelectionMode = false,
  isShareSelected = false,
  shareSelectionOrder = null,
  onRowLayout,
  onRowRef,
  onToggleReveal,
  onSelectLine,
  onSeekLine,
  onSelectLoopLine,
  onToggleShareLine,
  onOpenDeepDive,
}: LyricLineProps) {
  const effectiveStudyMode = shareSelectionMode ? "learn" : studyMode;
  const isInteractiveStudyMode = effectiveStudyMode !== "learn";
  const isKaraokeStage = karaokeMode && !shareSelectionMode;

  const sweepProgress = useSharedValue(0);
  const sweepTrackWidth = useSharedValue(0);

  useEffect(() => {
    if (!karaokeSweep) {
      cancelAnimation(sweepProgress);
      sweepProgress.value = 0;
      return;
    }

    cancelAnimation(sweepProgress);
    sweepProgress.value = karaokeSweep.initialProgress;

    if (karaokeSweep.isPlaying && karaokeSweep.remainingMs > 60) {
      sweepProgress.value = withTiming(1, {
        duration: karaokeSweep.remainingMs,
        easing: Easing.linear,
      });
    }

    return () => {
      cancelAnimation(sweepProgress);
    };
  }, [karaokeSweep, sweepProgress]);

  const sweepFillStyle = useAnimatedStyle(() => {
    const w = sweepTrackWidth.value;
    if (w <= 0) {
      return { transform: [{ translateX: -1000 }], opacity: 0 };
    }
    return {
      transform: [{ translateX: -w * (1 - sweepProgress.value) }],
      opacity: 1,
    };
  });

  const handleRef = useCallback(
    (node: View | null) => {
      onRowRef?.(index, node);
    },
    [index, onRowRef],
  );

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      onRowLayout(index, event);
    },
    [index, onRowLayout],
  );

  const handlePress = useCallback(() => {
    // 0. Share Lyrics Card inline selection mode: instant 0ms toggle.
    if (shareSelectionMode) {
      onToggleShareLine?.(index);
      return;
    }

    // 1. Chorus A/B Loop selection mode: instant 0ms tap to pick start/end line.
    if (loopSelectionMode !== "idle") {
      onSelectLoopLine?.(index);
      return;
    }

    // 2. Active Study Modes (Blur / Smart Cloze / Immersion): instant 0ms peek/reveal toggle.
    if (isInteractiveStudyMode) {
      onToggleReveal?.(index);
      return;
    }

    // 3. Normal Learn mode: 0ms primary action (seek when synced, select line to show ✦).
    onSelectLine?.(index);
    if (isSynced && onSeekLine) {
      onSeekLine(index);
    }
  }, [
    shareSelectionMode,
    loopSelectionMode,
    isInteractiveStudyMode,
    isSynced,
    index,
    onToggleShareLine,
    onSelectLoopLine,
    onToggleReveal,
    onSelectLine,
    onSeekLine,
  ]);

  const handleLongPress = useCallback(() => {
    if (shareSelectionMode || loopSelectionMode !== "idle" || !onOpenDeepDive) {
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    onOpenDeepDive(index);
  }, [shareSelectionMode, loopSelectionMode, index, onOpenDeepDive]);

  const handleOpenExplain = useCallback(() => {
    onOpenDeepDive?.(index);
  }, [index, onOpenDeepDive]);

  const popStyle = useAnimatedStyle(
    () => ({
      transform: [
        {
          scale: withSpring(
            karaokeMode && isHighlighted && !shareSelectionMode ? 1.03 : 1,
            {
              damping: 15,
              stiffness: 185,
            },
          ),
        },
      ],
    }),
    [karaokeMode, isHighlighted, shareSelectionMode],
  );

  const glowStyle = useAnimatedStyle(
    () => ({
      backgroundColor: shareSelectionMode
        ? isShareSelected
          ? `${accentColor}22`
          : isLightMode
            ? "rgba(20, 20, 22, 0.04)"
            : "rgba(255,255,255,0.03)"
        : karaokeMode && isHighlighted
          ? `${accentColor}26`
          : isInLoop
            ? `${accentColor}14`
            : !isSynced && isLineSelected
              ? `${accentColor}16`
              : "transparent",
    }),
    [
      shareSelectionMode,
      isShareSelected,
      isLightMode,
      karaokeMode,
      isHighlighted,
      isInLoop,
      isSynced,
      isLineSelected,
      accentColor,
    ],
  );

  const loopEdgeBadge =
    !shareSelectionMode && isLoopStart && isLoopEnd
      ? "LOOP A·B"
      : !shareSelectionMode && isLoopStart
        ? "LOOP A"
        : !shareSelectionMode && isLoopEnd
          ? "LOOP B"
          : null;

  const hasClozeMask =
    effectiveStudyMode === "cloze" &&
    Array.isArray(clozeSegments) &&
    clozeSegments.some((seg) => seg.masked);

  const showExplainButton =
    !shareSelectionMode &&
    loopSelectionMode === "idle" &&
    Boolean(onOpenDeepDive) &&
    (isHighlighted ||
      isLineSelected ||
      (isInteractiveStudyMode && isLineRevealed));

  const resolvedProximity: KaraokeProximity =
    karaokeProximity ?? (isHighlighted ? "active" : "upcoming");

  return (
    <View
      ref={handleRef}
      collapsable={false}
      className="mb-8"
      onLayout={handleLayout}
    >
      <Animated.View
        style={[
          isKaraokeStage ? KARAOKE_PILL_BASE_STYLE : GLOW_PILL_BASE_STYLE,
          glowStyle,
          shareSelectionMode
            ? {
                borderWidth: isShareSelected ? 1.5 : 1,
                borderColor: isShareSelected
                  ? `${accentColor}99`
                  : isLightMode
                    ? "rgba(20, 20, 22, 0.12)"
                    : "rgba(255,255,255,0.06)",
                paddingVertical: 10,
              }
            : {
                ...(isKaraokeStage
                  ? {
                      borderColor: isHighlighted
                        ? `${accentColor}55`
                        : "transparent",
                    }
                  : {}),
                ...(isInLoop
                  ? {
                      borderLeftWidth: 3,
                      borderLeftColor: accentColor,
                      paddingLeft: 13,
                    }
                  : {}),
              },
        ]}
      >
        <Animated.View style={popStyle} className="flex-row items-start">
          <Pressable
            onPress={handlePress}
            onLongPress={handleLongPress}
            delayLongPress={350}
            className="flex-1 min-w-0"
          >
            {loopEdgeBadge ? (
              <View
                className={`${isKaraokeStage ? "self-center" : "self-start"} px-2 py-0.5 mb-1 rounded-md`}
                style={{ backgroundColor: `${accentColor}28` }}
              >
                <Text
                  className="text-[10px] tracking-wider font-outfit-bold"
                  style={{ color: accentColor }}
                >
                  {loopEdgeBadge}
                </Text>
              </View>
            ) : null}

            {lines.map(({ kind, text }, idx) => {
              // Blur mode hides translation until tapped
              if (
                effectiveStudyMode === "blur" &&
                kind === "tr" &&
                !isLineRevealed
              ) {
                return (
                  <View
                    key={`${kind}-${idx}`}
                    className={`flex-row items-center ${
                      isKaraokeStage ? "self-center" : "self-start"
                    } px-3 py-1.5 mt-1.5 border rounded-xl border-mine-border bg-mine-card/80`}
                    style={{ opacity: isDimmed ? 0.35 : 0.85 }}
                  >
                    <MaterialCommunityIcons
                      name="eye-off-outline"
                      size={14}
                      color="#A1A1AA"
                    />
                    <Text className="ml-1.5 text-xs font-outfit-medium text-mine-muted">
                      Tap to reveal translation
                    </Text>
                  </View>
                );
              }

              // Immersion mode hides romanisation & translation temporarily until peeked
              if (
                effectiveStudyMode === "immersion" &&
                kind !== "o" &&
                !isLineRevealed
              ) {
                return null;
              }

              // Smart Cloze masks 1-2 target words inline in the original line
              const renderTextContent = () => {
                if (kind === "o" && hasClozeMask && clozeSegments) {
                  return clozeSegments.map((seg, sIdx) => {
                    if (!seg.masked) {
                      return (
                        <React.Fragment key={`seg-${sIdx}`}>
                          {seg.text}
                        </React.Fragment>
                      );
                    }
                    if (isLineRevealed) {
                      return (
                        <Text
                          key={`seg-${sIdx}`}
                          style={{
                            color: accentColor,
                            textDecorationLine: "underline",
                          }}
                        >
                          {seg.text}
                        </Text>
                      );
                    }
                    return (
                      <Text
                        key={`seg-${sIdx}`}
                        style={{
                          color: accentColor,
                          backgroundColor: `${accentColor}24`,
                          textDecorationLine: "underline",
                        }}
                      >
                        {" ____ "}
                      </Text>
                    );
                  });
                }
                return text;
              };

              const karaokePrimaryOpacity =
                resolvedProximity === "active"
                  ? 1.0
                  : resolvedProximity === "next"
                    ? 0.66
                    : resolvedProximity === "past"
                      ? 0.2
                      : 0.36;
              const karaokeSecondaryOpacity =
                resolvedProximity === "active"
                  ? 1.0
                  : resolvedProximity === "next"
                    ? 0.56
                    : resolvedProximity === "past"
                      ? 0.18
                      : 0.3;

              const primaryOpacity = shareSelectionMode
                ? isShareSelected
                  ? 1.0
                  : 0.72
                : isKaraokeStage && isSynced
                  ? isInLoop && isDimmed
                    ? 0.62
                    : karaokePrimaryOpacity
                  : isDimmed && !isInLoop
                    ? 0.3
                    : isDimmed
                      ? 0.62
                      : 1.0;

              const secondaryOpacity = shareSelectionMode
                ? isShareSelected
                  ? 0.95
                  : 0.65
                : isKaraokeStage && isSynced
                  ? isInLoop && isDimmed
                    ? 0.55
                    : karaokeSecondaryOpacity
                  : isDimmed && !isInLoop
                    ? 0.3
                    : isDimmed
                      ? 0.55
                      : 1.0;

              const karaokeTextAlign = isKaraokeStage
                ? ({ textAlign: "center" } as const)
                : undefined;

              return idx === 0 ? (
                <Text
                  key={`${kind}-${idx}`}
                  className={`text-[25px] font-outfit-semibold leading-9 pb-1 ${
                    shareSelectionMode
                      ? kind === "r"
                        ? "text-mine-muted"
                        : "text-mine-white"
                      : isDimmed
                        ? "text-mine-muted"
                        : kind === "r"
                          ? "text-mine-muted"
                          : "text-mine-white"
                  }`}
                  style={{
                    opacity: primaryOpacity,
                    ...karaokeTextAlign,
                    ...(!shareSelectionMode && isHighlighted
                      ? {
                          color: accentColor,
                          ...(isKaraokeStage
                            ? {
                                textShadowColor: `${accentColor}88`,
                                textShadowOffset: { width: 0, height: 0 },
                                textShadowRadius: 12,
                              }
                            : {}),
                        }
                      : {}),
                  }}
                >
                  {renderTextContent()}
                </Text>
              ) : (
                <Text
                  key={`${kind}-${idx}`}
                  className={`mt-1 text-[21px] font-outfit-medium leading-7 pb-1 ${
                    (!shareSelectionMode && isDimmed) || kind === "r"
                      ? "text-mine-muted"
                      : "text-mine-white"
                  }`}
                  style={{
                    opacity: secondaryOpacity,
                    ...karaokeTextAlign,
                  }}
                >
                  {renderTextContent()}
                </Text>
              );
            })}
          </Pressable>

          {shareSelectionMode ? (
            <Pressable
              onPress={handlePress}
              hitSlop={8}
              className="items-center justify-center w-6 h-6 mt-1.5 ml-3 rounded-full"
              style={
                isShareSelected
                  ? { backgroundColor: accentColor }
                  : {
                      borderWidth: 1.5,
                      borderColor: "#52525B",
                      backgroundColor: "transparent",
                    }
              }
            >
              {isShareSelected && shareSelectionOrder !== null ? (
                <Text
                  className="text-xs font-outfit-bold"
                  style={{ color: onAccentColor }}
                >
                  {shareSelectionOrder}
                </Text>
              ) : null}
            </Pressable>
          ) : !isKaraokeStage && loopSelectionMode === "idle" && onOpenDeepDive ? (
            <View className="items-center w-8 pt-1 ml-2.5">
              {showExplainButton ? (
                <TouchableOpacity
                  onPress={handleOpenExplain}
                  activeOpacity={0.75}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Explain lyric line"
                  className="items-center justify-center w-8 h-8 border rounded-full"
                  style={{
                    borderColor: `${accentColor}66`,
                    backgroundColor: `${accentColor}1E`,
                  }}
                >
                  <MaterialCommunityIcons
                    name="star-four-points"
                    size={16}
                    color={accentColor}
                  />
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
        </Animated.View>

        {isKaraokeStage &&
        loopSelectionMode === "idle" &&
        onOpenDeepDive &&
        showExplainButton ? (
          <TouchableOpacity
            onPress={handleOpenExplain}
            activeOpacity={0.75}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Explain lyric line"
            className="items-center justify-center border rounded-full w-7 h-7"
            style={{
              position: "absolute",
              top: -12,
              right: 8,
              zIndex: 10,
              borderColor: `${accentColor}88`,
              backgroundColor: isLightMode
                ? "rgba(255, 255, 255, 0.94)"
                : "rgba(18, 18, 22, 0.88)",
            }}
          >
            <MaterialCommunityIcons
              name="star-four-points"
              size={14}
              color={accentColor}
            />
          </TouchableOpacity>
        ) : null}

        {karaokeSweep ? (
          <View
            pointerEvents="none"
            onLayout={(e) => {
              sweepTrackWidth.value = e.nativeEvent.layout.width;
            }}
            style={{
              position: "absolute",
              bottom: 0,
              left: 12,
              right: 12,
              height: 3,
              borderRadius: 999,
              overflow: "hidden",
              backgroundColor: isLightMode
                ? "rgba(20, 20, 22, 0.14)"
                : "rgba(255, 255, 255, 0.14)",
            }}
          >
            <Animated.View
              style={[
                {
                  width: "100%",
                  height: "100%",
                  borderRadius: 999,
                  backgroundColor: accentColor,
                },
                sweepFillStyle,
              ]}
            />
          </View>
        ) : null}
      </Animated.View>
    </View>
  );
});
