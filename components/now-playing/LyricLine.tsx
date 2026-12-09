import React, { memo, useCallback, useEffect, useRef } from "react";
import { Pressable, Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import Animated, {
  useAnimatedStyle,
  withSpring,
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

type LyricLineProps = {
  index: number;
  lines: ResolvedLyricSubLine[];
  isHighlighted: boolean;
  isDimmed: boolean;
  isSynced?: boolean;
  karaokeMode: boolean;
  accentColor: string;
  studyMode?: StudyMode;
  isLineRevealed?: boolean;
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
  onSeekLine?: (index: number) => void;
  onSelectLoopLine?: (index: number) => void;
  onToggleShareLine?: (index: number) => void;
  onOpenDeepDive?: (index: number) => void;
};

const DOUBLE_TAP_WINDOW_MS = 320;
const SINGLE_TAP_SEEK_DELAY_MS = 260;

const GLOW_PILL_BASE_STYLE = {
  paddingHorizontal: 16,
  paddingVertical: 4,
  marginHorizontal: -16,
  borderRadius: 16,
} as const;

export const LyricLine = memo(function LyricLine({
  index,
  lines,
  isHighlighted,
  isDimmed,
  isSynced = true,
  karaokeMode,
  accentColor,
  studyMode = "learn",
  isLineRevealed = false,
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
  onSeekLine,
  onSelectLoopLine,
  onToggleShareLine,
  onOpenDeepDive,
}: LyricLineProps) {
  const lastTapAtRef = useRef(0);
  const pendingSeekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const effectiveStudyMode = shareSelectionMode ? "learn" : studyMode;
  const isInteractiveStudyMode = effectiveStudyMode !== "learn";

  const clearPendingSeek = useCallback(() => {
    if (pendingSeekTimerRef.current) {
      clearTimeout(pendingSeekTimerRef.current);
      pendingSeekTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearPendingSeek();
    return clearPendingSeek;
  }, [clearPendingSeek, studyMode, isSynced, loopSelectionMode, shareSelectionMode]);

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
      clearPendingSeek();
      lastTapAtRef.current = 0;
      onToggleShareLine?.(index);
      return;
    }

    // 1. Chorus A/B Loop selection mode: instant 0ms tap to pick start/end line.
    if (loopSelectionMode !== "idle") {
      clearPendingSeek();
      lastTapAtRef.current = 0;
      onSelectLoopLine?.(index);
      return;
    }

    // 2. Active Study Modes (Blur / Smart Cloze / Immersion): single tap peeks/reveals line.
    if (isInteractiveStudyMode) {
      clearPendingSeek();
      onToggleReveal?.(index);
      return;
    }

    // 3. Normal Learn mode: double-tap (<= 320ms) opens AI Deep Dive; single-tap waits
    // 260ms before seeking so double-tap never causes an accidental audio jump.
    const now = Date.now();
    if (now - lastTapAtRef.current <= DOUBLE_TAP_WINDOW_MS) {
      lastTapAtRef.current = 0;
      clearPendingSeek();
      onOpenDeepDive?.(index);
      return;
    }

    lastTapAtRef.current = now;
    if (isSynced && onSeekLine) {
      clearPendingSeek();
      pendingSeekTimerRef.current = setTimeout(() => {
        pendingSeekTimerRef.current = null;
        onSeekLine(index);
      }, SINGLE_TAP_SEEK_DELAY_MS);
    }
  }, [
    shareSelectionMode,
    loopSelectionMode,
    isInteractiveStudyMode,
    isSynced,
    index,
    clearPendingSeek,
    onToggleShareLine,
    onSelectLoopLine,
    onToggleReveal,
    onOpenDeepDive,
    onSeekLine,
  ]);

  const handleLongPress = useCallback(() => {
    if (shareSelectionMode || loopSelectionMode !== "idle") return;
    if (isInteractiveStudyMode) {
      clearPendingSeek();
      onOpenDeepDive?.(index);
    }
  }, [
    shareSelectionMode,
    loopSelectionMode,
    isInteractiveStudyMode,
    index,
    clearPendingSeek,
    onOpenDeepDive,
  ]);

  const handleOpenExplain = useCallback(() => {
    clearPendingSeek();
    onOpenDeepDive?.(index);
  }, [index, clearPendingSeek, onOpenDeepDive]);

  const popStyle = useAnimatedStyle(
    () => ({
      transform: [
        {
          scale: withSpring(
            karaokeMode && isHighlighted && !shareSelectionMode ? 1.06 : 1,
            {
              damping: 14,
              stiffness: 180,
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
          : "rgba(255,255,255,0.03)"
        : karaokeMode && isHighlighted
          ? `${accentColor}26`
          : isInLoop
            ? `${accentColor}14`
            : "transparent",
    }),
    [
      shareSelectionMode,
      isShareSelected,
      karaokeMode,
      isHighlighted,
      isInLoop,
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

  return (
    <View
      ref={handleRef}
      collapsable={false}
      className="mb-8"
      onLayout={handleLayout}
    >
      <Pressable
        onPress={handlePress}
        onLongPress={handleLongPress}
        delayLongPress={420}
      >
        <Animated.View
          style={[
            GLOW_PILL_BASE_STYLE,
            glowStyle,
            shareSelectionMode
              ? {
                  borderWidth: isShareSelected ? 1.5 : 1,
                  borderColor: isShareSelected
                    ? `${accentColor}99`
                    : "rgba(255,255,255,0.06)",
                  paddingVertical: 10,
                }
              : isInLoop
                ? {
                    borderLeftWidth: 3,
                    borderLeftColor: accentColor,
                    paddingLeft: 13,
                  }
                : undefined,
          ]}
        >
          <Animated.View
            style={popStyle}
            className={shareSelectionMode ? "flex-row items-start" : undefined}
          >
            <View className={shareSelectionMode ? "flex-1 min-w-0" : undefined}>
              {loopEdgeBadge ? (
                <View
                  className="self-start px-2 py-0.5 mb-1 rounded-md"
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
                      className="flex-row items-center self-start px-3 py-1.5 mt-1.5 border rounded-xl border-mine-border bg-mine-card/80"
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

                const primaryOpacity = shareSelectionMode
                  ? isShareSelected
                    ? 1.0
                    : 0.72
                  : isDimmed && !isInLoop
                    ? 0.3
                    : isDimmed
                      ? 0.62
                      : 1.0;

                const secondaryOpacity = shareSelectionMode
                  ? isShareSelected
                    ? 0.95
                    : 0.65
                  : isDimmed && !isInLoop
                    ? 0.3
                    : isDimmed
                      ? 0.55
                      : 1.0;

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
                      ...(!shareSelectionMode && isHighlighted
                        ? { color: accentColor }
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
                    }}
                  >
                    {renderTextContent()}
                  </Text>
                );
              })}

              {!shareSelectionMode &&
              isInteractiveStudyMode &&
              isLineRevealed &&
              onOpenDeepDive &&
              loopSelectionMode === "idle" ? (
                <TouchableOpacity
                  onPress={handleOpenExplain}
                  activeOpacity={0.75}
                  className="flex-row items-center self-start px-3 py-1 mt-2 border rounded-pill"
                  style={{
                    borderColor: `${accentColor}88`,
                    backgroundColor: `${accentColor}1E`,
                  }}
                >
                  <MaterialCommunityIcons
                    name="auto-fix"
                    size={13}
                    color={accentColor}
                  />
                  <Text
                    className="ml-1 text-xs font-outfit-semibold"
                    style={{ color: accentColor }}
                  >
                    Explain
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {shareSelectionMode ? (
              <View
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
                  <Text className="text-xs font-outfit-bold text-[#121212]">
                    {shareSelectionOrder}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </Animated.View>
        </Animated.View>
      </Pressable>
    </View>
  );
});
